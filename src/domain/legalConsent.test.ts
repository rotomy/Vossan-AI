import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  createInitialLegalConsentState,
  evaluateTermsAcceptance,
  getLegalPolicyById,
  getLegalPolicyBySlug,
  isPublicPolicyOrExemptRoute,
  LEGAL_POLICY_CATALOG,
  OFFICIAL_CONTACT_EMAIL,
  recordPolicyAcceptance,
  validateTermsAcceptanceProof,
  type LegalPolicyDefinition,
} from './legalConsent';

const FORBIDDEN_BRACKET_PLACEHOLDERS = [
  '[LEGAL ENTITY NAME]',
  '[REGISTERED ADDRESS]',
  '[PRIVACY CONTACT EMAIL]',
  '[SUPPORT EMAIL]',
  '[GOVERNING LAW]',
  '[EFFECTIVE DATE]',
  '[TBD]',
];

describe('legalConsent — first-use acceptance & auditable records', () => {
  it('requires Terms acceptance initially with empty history and optionalAnalytics disabled', () => {
    const initial = createInitialLegalConsentState();
    assert.equal(initial.schemaVersion, 1);
    assert.deepEqual(initial.acceptanceHistory, []);
    assert.equal(initial.optionalAnalytics.available, false);
    assert.equal(initial.optionalAnalytics.granted, false);
    assert.equal(initial.updatedAtIso, null);

    const evaluation = evaluateTermsAcceptance(initial);
    assert.equal(evaluation.status, 'acceptance_required');
    assert.equal(evaluation.requiresAcceptance, true);
    assert.equal(evaluation.latestRecord, null);
    assert.equal(evaluation.previousVersion, null);
    assert.equal(evaluation.currentPolicyVersion, '3.0.0');
    assert.equal(evaluation.currentMaterialRevision, 3);
  });

  it('stores auditable acceptance record with zero PII fields', () => {
    const initial = createInitialLegalConsentState();
    const acceptedAtIso = '2026-12-01T12:00:00.000Z';
    const next = recordPolicyAcceptance(initial, {
      policyId: 'terms',
      acceptanceType: 'first_use_terms',
      acceptedAtIso,
    });

    assert.equal(next.acceptanceHistory.length, 1);
    const record = next.acceptanceHistory[0]!;
    assert.deepEqual(Object.keys(record).sort(), [
      'acceptanceType',
      'acceptedAtIso',
      'materialRevision',
      'policyId',
      'policyVersion',
    ]);
    assert.equal(record.policyId, 'terms');
    assert.equal(record.policyVersion, '3.0.0');
    assert.equal(record.materialRevision, 3);
    assert.equal(record.acceptedAtIso, acceptedAtIso);
    assert.equal(record.acceptanceType, 'first_use_terms');
    assert.equal(next.optionalAnalytics.available, false);
    assert.equal(next.optionalAnalytics.granted, false);
    assert.equal(next.updatedAtIso, acceptedAtIso);
  });
});

describe('legalConsent — policy version changes & renewal history', () => {
  it('does not re-prompt for unchanged policy, prompts on material revision bump, and preserves history on re-acceptance', () => {
    const initial = createInitialLegalConsentState();
    const acceptedV1 = recordPolicyAcceptance(initial, {
      policyId: 'terms',
      acceptanceType: 'first_use_terms',
      acceptedAtIso: '2026-12-01T10:00:00.000Z',
    });

    const evalV2 = evaluateTermsAcceptance(acceptedV1);
    assert.equal(evalV2.status, 'accepted');
    assert.equal(evalV2.requiresAcceptance, false);
    assert.equal(evalV2.currentPolicyVersion, '3.0.0');
    assert.equal(evalV2.currentMaterialRevision, 3);
    assert.equal(evalV2.latestRecord?.policyVersion, '3.0.0');

    // Simulate material revision bump to v4
    const catalogV4: LegalPolicyDefinition[] = LEGAL_POLICY_CATALOG.map((policy) =>
      policy.id === 'terms'
        ? {
            ...policy,
            version: '4.0.0',
            materialRevision: 4,
          }
        : policy,
    );

    const evalRenewal = evaluateTermsAcceptance(acceptedV1, catalogV4);
    assert.equal(evalRenewal.status, 'renewal_required');
    assert.equal(evalRenewal.requiresAcceptance, true);
    assert.equal(evalRenewal.previousVersion, '3.0.0');
    assert.equal(evalRenewal.currentPolicyVersion, '4.0.0');
    assert.equal(evalRenewal.currentMaterialRevision, 4);

    // Re-accepting appends new record while preserving historical v3 record
    const acceptedV4 = recordPolicyAcceptance(acceptedV1, {
      policyId: 'terms',
      acceptanceType: 'terms_renewal',
      acceptedAtIso: '2026-12-02T10:00:00.000Z',
      catalog: catalogV4,
    });

    assert.equal(acceptedV4.acceptanceHistory.length, 2);
    assert.equal(acceptedV4.acceptanceHistory[0]!.policyVersion, '3.0.0');
    assert.equal(acceptedV4.acceptanceHistory[0]!.materialRevision, 3);
    assert.equal(acceptedV4.acceptanceHistory[1]!.policyVersion, '4.0.0');
    assert.equal(acceptedV4.acceptanceHistory[1]!.materialRevision, 4);
    assert.equal(acceptedV4.acceptanceHistory[1]!.acceptanceType, 'terms_renewal');

    const evalAfterRenewal = evaluateTermsAcceptance(acceptedV4, catalogV4);
    assert.equal(evalAfterRenewal.status, 'accepted');
    assert.equal(evalAfterRenewal.requiresAcceptance, false);
    assert.equal(evalAfterRenewal.latestRecord?.policyVersion, '4.0.0');
  });
});

describe('legalConsent — public policy catalog integrity & route exemptions', () => {
  it('exposes all 6 required policies with stable URLs', () => {
    const expectedRoutes: Record<string, string> = {
      privacy: '/legal/privacy',
      terms: '/legal/terms',
      advertising: '/legal/advertising',
      cookies: '/legal/cookies',
      third_party_services: '/legal/third-party-services',
      data_retention: '/legal/data-retention',
    };

    assert.equal(LEGAL_POLICY_CATALOG.length, 9);
    for (const [id, route] of Object.entries(expectedRoutes)) {
      const policy = getLegalPolicyById(id as LegalPolicyDefinition['id']);
      assert.ok(policy, `Missing policy: ${id}`);
      assert.equal(policy.route, route);
      assert.equal(getLegalPolicyBySlug(policy.slug)?.id, policy.id);
    }
  });

  it('contains zero raw bracket placeholders anywhere in policy titles, summaries, sections, or pending items', () => {
    for (const policy of LEGAL_POLICY_CATALOG) {
      const texts: string[] = [
        policy.title,
        policy.shortTitle,
        policy.summary,
        ...policy.pendingOperatorItems,
        ...policy.sections.flatMap((section) => [
          section.heading,
          ...section.paragraphs,
          ...(section.bullets ?? []),
        ]),
      ];

      for (const text of texts) {
        for (const placeholder of FORBIDDEN_BRACKET_PLACEHOLDERS) {
          assert.equal(
            text.includes(placeholder),
            false,
            `Policy "${policy.id}" must not contain raw placeholder "${placeholder}"`,
          );
        }
      }
    }
  });

  it('classifies public policy and exempt routes vs gated workspace routes accurately', () => {
    const exemptRoutes = [
      '/legal',
      '/legal/privacy',
      '/legal/terms',
      '/legal/advertising',
      '/legal/cookies',
      '/legal/third-party-services',
      '/legal/data-retention',
      '/privacy',
      '/about',
      '/contact',
      '/pricing',
      '/data',
      '/welcome',
      '/onboarding',
    ];

    for (const route of exemptRoutes) {
      assert.equal(isPublicPolicyOrExemptRoute(route), true, `Expected ${route} to be public/exempt`);
    }

    assert.equal(OFFICIAL_CONTACT_EMAIL, 'vossan.contact@gmail.com');
    const privacyText = getLegalPolicyById('privacy')!.sections.flatMap((s) => s.paragraphs).join(' ');
    const termsText = getLegalPolicyById('terms')!.sections.flatMap((s) => s.paragraphs).join(' ');
    assert.ok(privacyText.includes(OFFICIAL_CONTACT_EMAIL));
    assert.ok(termsText.includes(OFFICIAL_CONTACT_EMAIL));

    const gatedRoutes = ['/', '/coach', '/habits', '/settings'];
    for (const route of gatedRoutes) {
      assert.equal(isPublicPolicyOrExemptRoute(route), false, `Expected ${route} to be gated`);
    }
  });
});

describe('legalConsent — validateTermsAcceptanceProof', () => {
  it('rejects missing proof, accepted: false, wrong policyId, and stale materialRevision', () => {
    const missing = validateTermsAcceptanceProof(undefined);
    assert.equal(missing.ok, false);
    if (!missing.ok) assert.equal(missing.code, 'TERMS_ACCEPTANCE_REQUIRED');

    const notAccepted = validateTermsAcceptanceProof({
      policyId: 'terms',
      policyVersion: '3.0.0',
      materialRevision: 3,
      accepted: false,
    });
    assert.equal(notAccepted.ok, false);
    if (!notAccepted.ok) assert.equal(notAccepted.code, 'TERMS_ACCEPTANCE_REQUIRED');

    const wrongPolicy = validateTermsAcceptanceProof({
      policyId: 'privacy',
      policyVersion: '3.0.0',
      materialRevision: 3,
      accepted: true,
    });
    assert.equal(wrongPolicy.ok, false);
    if (!wrongPolicy.ok) assert.equal(wrongPolicy.code, 'TERMS_ACCEPTANCE_REQUIRED');

    const staleRevision = validateTermsAcceptanceProof({
      policyId: 'terms',
      policyVersion: '1.0.0-prelaunch',
      materialRevision: 1,
      accepted: true,
    });
    assert.equal(staleRevision.ok, false);
    if (!staleRevision.ok) assert.equal(staleRevision.code, 'TERMS_VERSION_MISMATCH');
  });

  it('accepts valid current proof', () => {
    const valid = validateTermsAcceptanceProof({
      policyId: 'terms',
      policyVersion: '3.0.0',
      materialRevision: 3,
      accepted: true,
      acceptedAtIso: '2026-12-01T12:00:00.000Z',
    });
    assert.equal(valid.ok, true);
    if (valid.ok) {
      assert.equal(valid.record.policyId, 'terms');
      assert.equal(valid.record.policyVersion, '3.0.0');
      assert.equal(valid.record.materialRevision, 3);
      assert.equal(valid.record.accepted, true);
      assert.equal(valid.record.acceptedAtIso, '2026-12-01T12:00:00.000Z');
    }
  });
});
