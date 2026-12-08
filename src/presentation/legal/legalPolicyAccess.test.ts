import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { APP_CONFIG } from '../../config/appConfig';
import { LEGAL_POLICY_CATALOG } from '../../domain/legalConsent';
import { AD_PLACEMENTS } from '../../infrastructure/ads/adConfig';
import { INSTALL_DISMISS_STORAGE_KEY as PWA_INSTALL_DISMISS_STORAGE_KEY } from '../../infrastructure/pwa/pwaInstallController';
import { LegalPolicyDetailPage, PolicyCenterPage } from '../pages/LegalPolicyPages';
import { ADS_ENV_KEYS, loadAdsEnv } from '../../../scripts/verify-ads-config';

const ROOT = process.cwd();

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.resolve(ROOT, relPath), 'utf8');
}

describe('legalPolicyAccess — public routes, navigation, footer, onboarding, settings, registration & kill switch', () => {
  it('public routes stay outside the lazy app runtime and app runtime retains the legal route definitions', () => {
    const appSource = readRepoFile('src/App.tsx');
    const runtimeSource = readRepoFile('src/AppRuntime.tsx');

    assert.match(runtimeSource, /<LegalConsentProvider>/);
    assert.match(runtimeSource, /<Route\s+path="\/legal"\s+element=\{<PolicyCenterPage\s*\/>\}\s*\/>/);
    assert.match(runtimeSource, /<Route\s+path="\/legal\/:slug"\s+element=\{<LegalPolicyDetailPage\s*\/>\}\s*\/>/);
    assert.match(appSource, /const AppRuntime = lazy\(\(\) => import\('\.\/AppRuntime'\)\)/);
    assert.doesNotMatch(appSource, /AppProvider|PremiumProvider|LegalConsentProvider|AppShell/);

    const legalRouteIndex = runtimeSource.indexOf('path="/legal"');
    const legalSlugRouteIndex = runtimeSource.indexOf('path="/legal/:slug"');
    const appShellRouteIndex = runtimeSource.indexOf('element={<AppShell />}');

    assert.ok(legalRouteIndex !== -1 && legalSlugRouteIndex !== -1 && appShellRouteIndex !== -1);
    assert.ok(
      legalRouteIndex < appShellRouteIndex && legalSlugRouteIndex < appShellRouteIndex,
      '/legal and /legal/:slug must be registered as standalone routes outside AppShell',
    );
  });

  it('src/presentation/layout/AppShell.tsx includes /legal in Workspace nav and mounts LegalFooter and LegalAcceptanceGate', () => {
    const appShellSource = readRepoFile('src/presentation/layout/AppShell.tsx');

    assert.match(appShellSource, /to:\s*'\/legal'/);
    assert.match(appShellSource, /<LegalFooter\b/);
    assert.match(appShellSource, /<LegalAcceptanceGate\b/);
  });

  it('src/presentation/components/LegalFooter.tsx renders links to /legal, all 9 policy routes, and /settings#privacy-consent', () => {
    const footerSource = readRepoFile('src/presentation/components/LegalFooter.tsx');

    assert.match(footerSource, /to="\/legal"/);
    assert.match(footerSource, /LEGAL_POLICY_CATALOG\.map\(/);
    assert.match(footerSource, /to=\{policy\.route\}/);
    assert.match(footerSource, /to="\/settings#privacy-consent"/);
    assert.equal(LEGAL_POLICY_CATALOG.length, 9);
  });

  it('welcome consent dialog renders an unchecked welcome-terms-checkbox and the landing page keeps LegalFooter', () => {
    const consentSource = readRepoFile('src/presentation/marketing/WelcomeConsentDialog.tsx');
    const welcomeSource = readRepoFile('src/presentation/pages/WelcomePage.tsx');
    const launchFlowSource = readRepoFile('src/AppWelcomeLaunchFlow.tsx');
    const appSource = readRepoFile('src/App.tsx');
    const chromeSource = readRepoFile('src/presentation/marketing/MarketingChrome.tsx');

    assert.match(consentSource, /const\s+\[termsChecked,\s*setTermsChecked\]\s*=\s*useState\(false\)/);
    assert.match(consentSource, /data-testid="welcome-terms-checkbox"/);
    assert.match(consentSource, /data-testid="welcome-start-calibration"/);
    assert.match(consentSource, /data-testid="welcome-skip-dashboard"/);
    // Legal behavior: the same acceptTerms + acknowledgePrivacy calls as before the redesign.
    assert.match(launchFlowSource, /acceptTerms\(termsEvaluation\.status === 'renewal_required' \? 'terms_renewal' : 'first_use_terms'\)/);
    assert.match(launchFlowSource, /acknowledgePrivacy\(\)/);
    assert.match(appSource, /lazy\(\(\) => import\('\.\/AppWelcomeLaunchFlow'\)\)/);
    assert.match(welcomeSource, /new Event\('vossan:launch'\)/);
    assert.match(welcomeSource, /<MarketingLayout\b/);
    assert.match(chromeSource, /<LegalFooter\b/);
  });

  it('src/presentation/pages/WorkspacePages.tsx mounts ConsentManagementSection in SettingsPage and links to /legal in PrivacyPage', () => {
    const workspaceSource = readRepoFile('src/presentation/pages/WorkspacePages.tsx');

    const settingsStart = workspaceSource.indexOf('export const SettingsPage');
    const privacyStart = workspaceSource.indexOf('export const PrivacyPage');
    assert.ok(settingsStart !== -1 && privacyStart !== -1);

    const settingsSlice = workspaceSource.slice(settingsStart, privacyStart);
    const privacySlice = workspaceSource.slice(privacyStart);

    assert.match(settingsSlice, /<ConsentManagementSection\s*\/>/);
    assert.match(privacySlice, /<Link\s+to="\/legal">/);
    for (const policy of LEGAL_POLICY_CATALOG) {
      assert.ok(
        privacySlice.includes(`to="${policy.route}"`),
        `PrivacyPage should link to ${policy.route}`,
      );
    }
  });

  it('consent withdrawal flows use the domain revocation function instead of clearing the entire consent map', () => {
    const consentSection = readRepoFile('src/presentation/components/ConsentManagementSection.tsx');
    const privacyPage = readRepoFile('src/presentation/pages/WorkspacePages.tsx');

    assert.match(consentSection, /revokeDisclosureConsent\(current, identity, purpose\)/);
    assert.match(consentSection, /data-testid=\{`withdraw-ai-consent-\$\{target\.key\}`\}/);
    assert.match(consentSection, /data-testid="withdraw-all-ai-consent"/);
    assert.match(privacyPage, /revokeDisclosureConsent\(next, identity, record\.purpose\)/);
    assert.equal(consentSection.includes('aiDisclosures: {}'), false);
    assert.equal(privacyPage.includes('aiDisclosures: {}'), false);
  });

  it('src/presentation/components/ProfilePremiumSection.tsx renders unchecked register-terms-checkbox and forwards termsAcceptance', () => {
    const profilePremiumSource = readRepoFile('src/presentation/components/ProfilePremiumSection.tsx');

    assert.match(
      profilePremiumSource,
      /const\s+\[registerTermsAccepted,\s*setRegisterTermsAccepted\]\s*=\s*useState\(false\)/,
    );
    assert.match(profilePremiumSource, /data-testid="register-terms-checkbox"/);
    assert.match(profilePremiumSource, /termsAcceptance:\s*\{/);
  });

  it('enables the AdSense integration, preserves the publisher ID, publishes zero slots, and loads no ad script from index.html', () => {
    assert.equal(APP_CONFIG.ads.enabled, true);

    const appConfigSource = readRepoFile('src/config/appConfig.ts');
    assert.match(appConfigSource, /ads:\s*\{[\s\S]*?enabled:\s*true\b/);

    // No ad script is referenced statically: adsbygoogle.js is only ever injected at runtime,
    // and only after consent plus a valid publisher and at least one published slot ID.
    const indexHtml = readRepoFile('index.html');
    assert.equal(indexHtml.includes('adsbygoogle.js'), false);
    assert.equal(indexHtml.includes('pagead2.googlesyndication.com'), false);

    // The existing publisher ID is preserved and no slot IDs are invented anywhere in
    // version-controlled config, which is what keeps real ad traffic at zero.
    const buildEnv = loadAdsEnv(ROOT, 'production');
    assert.equal(buildEnv[ADS_ENV_KEYS.publisherId], 'ca-pub-7845634971708717');
    const publishedSlots = Object.values(ADS_ENV_KEYS.slots).filter(
      (key) => typeof buildEnv[key] === 'string' && buildEnv[key].trim().length > 0,
    );
    assert.deepEqual(publishedSlots, [], 'no AdSense slot IDs may be invented for review');

    // Enabling the integration must not introduce an additional application-level review switch.
    const adsSource = readRepoFile('src/infrastructure/ads/adConfig.ts') +
      readRepoFile('src/infrastructure/ads/adSenseRuntime.ts');
    assert.equal(/reviewOnly|adsReviewMode|REVIEW_ONLY/.test(adsSource), false);
    assert.equal(Object.keys(AD_PLACEMENTS).length, 5);
  });

  it('documents the exact browser storage keys, ads-enabled-but-no-ad-units runtime, and Premium self-declaration record', () => {
    const cookieStorage = readRepoFile('docs/legal/COOKIE_AND_BROWSER_STORAGE.md');
    const thirdParty = readRepoFile('docs/legal/THIRD_PARTY_SERVICES.md');
    const privacyPolicy = readRepoFile('docs/legal/PRIVACY_POLICY_DRAFT.md');

    assert.match(cookieStorage, /`vossan_legal_consent_v1`/);
    assert.match(cookieStorage, /`vossan_pwa_install_dismissed_at_v1`/);
    assert.match(cookieStorage, /no in-app key-specific delete control/);
    assert.match(cookieStorage, /removes the key, or writes `'0'` when `removeItem` is unavailable/);

    const cookiePolicy = LEGAL_POLICY_CATALOG.find((policy) => policy.id === 'cookies');
    assert.ok(cookiePolicy, 'the published cookies policy must exist');
    const cookiePolicyText = JSON.stringify(cookiePolicy);
    assert.ok(cookiePolicyText.includes('vossan_legal_consent_v1'));
    assert.ok(
      cookiePolicyText.includes(PWA_INSTALL_DISMISS_STORAGE_KEY),
      'the published cookies policy must name the real PWA install-dismissal storage key used by the app',
    );

    assert.match(thirdParty, /ca-pub-7845634971708717/);
    assert.match(thirdParty, /Integration enabled, no ad units published/);
    assert.match(thirdParty, /no `adsbygoogle\.js` or advertising request is initiated/);
    assert.equal(APP_CONFIG.ads.enabled, true);

    assert.match(privacyPolicy, /premium_age_of_majority_declared/);
    assert.match(privacyPolicy, /assuranceLevel: "self_declared"/);
    assert.match(privacyPolicy, /isLegalProofOfAge: false/);
    assert.match(privacyPolicy, /stores no age, no date of birth, and no age range/);
  });

  it('does not render internal pre-launch approval headings, status labels, or notices on /legal or /legal/:slug pages', () => {
    const forbiddenPublicPhrases = [
      'Operator Review Items Pending Before Public Launch',
      'The following operator-specific details are not yet finalized in this pre-launch build',
      'Pre-Launch Technical Disclosures — Pending Operator Approval',
      'Pending Operator Approval',
      'Pre-Launch Disclosure — Pending Operator Finalization',
      'Effective date pending approval',
      'Pending operator approval before public launch',
      'Pre-Launch Operator Details Pending Approval',
      'Pre-Launch Operator Terms Pending Approval',
      'Retention Schedules Pending Operator Approval',
      'Finalized Policy',
      'Pre-Launch',
      'prelaunch',
      'Awaiting Review',
      'Operator Review',
    ];

    const centerHtml = renderToStaticMarkup(
      React.createElement(
        MemoryRouter,
        { initialEntries: ['/legal'] },
        React.createElement(
          Routes,
          null,
          React.createElement(Route, {
            path: '/legal',
            element: React.createElement(PolicyCenterPage),
          }),
        ),
      ),
    );

    assert.ok(centerHtml.includes('Plain-language technical disclosures'));
    for (const policy of LEGAL_POLICY_CATALOG) {
      const escapedTitle = policy.title.replaceAll('&', '&amp;');
      assert.ok(centerHtml.includes(escapedTitle), `/legal must render ${policy.title}`);
    }
    for (const phrase of forbiddenPublicPhrases) {
      assert.equal(centerHtml.includes(phrase), false, `/legal must not render "${phrase}"`);
    }

    for (const policy of LEGAL_POLICY_CATALOG) {
      const detailHtml = renderToStaticMarkup(
        React.createElement(
          MemoryRouter,
          { initialEntries: [policy.route] },
          React.createElement(
            Routes,
            null,
            React.createElement(Route, {
              path: '/legal/:slug',
              element: React.createElement(LegalPolicyDetailPage),
            }),
          ),
        ),
      );

      assert.ok(detailHtml.includes(policy.summary), `${policy.route} must render policy summary`);
      assert.ok(
        detailHtml.includes(policy.sections[0]!.heading),
        `${policy.route} must render substantive section headings`,
      );
      assert.ok(detailHtml.includes(`v${policy.version}`), `${policy.route} must preserve policy version`);
      for (const phrase of forbiddenPublicPhrases) {
        assert.equal(
          detailHtml.includes(phrase),
          false,
          `${policy.route} must not render "${phrase}"`,
        );
      }
    }
  });
});
