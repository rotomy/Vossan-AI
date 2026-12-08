import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  pruneDeletedAccountTombstones,
  pruneExpiredAccountLifecycleEvents,
  registerAccount,
  loginAccount,
} from './authService';
import type { D1DatabaseLike, D1PreparedStatementLike, MeridianWorkerEnv } from './types';

interface RecordedLifecycleEvent {
  id: string;
  userId: string;
  accountIdHash: string;
  eventType: string;
  metadataJson: string;
  createdAtMs: number;
}

interface MockUserRow {
  user_id: string;
  account_id_hash: string;
  email: string;
  password_hash: string;
  password_salt: string;
  display_name: string;
  handle: string;
  public_bio: string;
  status: 'active' | 'deleted';
  current_sync_epoch: number;
  has_premium_entitlement: number;
  subscription_status: string;
  created_at_ms: number;
  updated_at_ms: number;
  age_band?: string | null;
  turns_18_month?: string | null;
  leaderboard_opted_in?: number | null;
}

interface MockSessionRow {
  session_hash: string;
  user_id: string;
  device_id: string;
  created_at_ms: number;
  expires_at_ms: number;
  revoked_at_ms: number | null;
}

function createLightweightMockD1() {
  const users = new Map<string, MockUserRow>();
  const sessions = new Map<string, MockSessionRow>();
  const lifecycleEvents: RecordedLifecycleEvent[] = [];
  let lifecycleDeleteCalls = 0;
  let tombstoneReceiptDeleteCalls = 0;
  let tombstoneUserDeleteCalls = 0;

  interface BoundQuery {
    sql: string;
    params: unknown[];
  }

  function executeRun(query: BoundQuery) {
    const normalized = query.sql.replace(/\s+/g, ' ').trim();

    if (normalized.startsWith('DELETE FROM account_lifecycle_events')) {
      lifecycleDeleteCalls += 1;
      return { success: true, meta: { changes: 3 } };
    }

    if (normalized.startsWith('DELETE FROM account_deletion_receipts')) {
      tombstoneReceiptDeleteCalls += 1;
      return { success: true, meta: { changes: 2 } };
    }

    if (normalized.startsWith('DELETE FROM users WHERE user_id IN')) {
      tombstoneUserDeleteCalls += 1;
      return { success: true, meta: { changes: 2 } };
    }

    if (normalized.startsWith('INSERT INTO users')) {
      const [
        userId,
        accountIdHash,
        email,
        passwordHash,
        passwordSalt,
        displayName,
        handle,
        ageBand,
        turns18Month,
        leaderboardOptedIn,
        createdAtMs,
        updatedAtMs,
      ] = query.params as [
        string,
        string,
        string,
        string,
        string,
        string,
        string,
        string,
        string | null,
        number,
        number,
        number,
      ];
      users.set(userId, {
        user_id: userId,
        account_id_hash: accountIdHash,
        age_band: ageBand,
        turns_18_month: turns18Month,
        leaderboard_opted_in: leaderboardOptedIn,
        email,
        password_hash: passwordHash,
        password_salt: passwordSalt,
        display_name: displayName,
        handle,
        public_bio: '',
        status: 'active',
        current_sync_epoch: 1,
        has_premium_entitlement: 0,
        subscription_status: 'preview_free',
        created_at_ms: createdAtMs,
        updated_at_ms: updatedAtMs,
      });
      return { success: true, meta: { changes: 1 } };
    }

    if (normalized.startsWith('INSERT INTO user_sessions')) {
      const [sessionHash, userId, deviceId, createdAtMs, expiresAtMs] = query.params as [
        string,
        string,
        string,
        number,
        number,
      ];
      sessions.set(sessionHash, {
        session_hash: sessionHash,
        user_id: userId,
        device_id: deviceId,
        created_at_ms: createdAtMs,
        expires_at_ms: expiresAtMs,
        revoked_at_ms: null,
      });
      return { success: true, meta: { changes: 1 } };
    }

    if (normalized.startsWith('INSERT INTO account_lifecycle_events')) {
      const match = normalized.match(/VALUES\s*\(\?,\s*\?,\s*\?,\s*'([^']+)',\s*\?,\s*\?\)/);
      const eventType = match?.[1] ?? 'unknown';
      const [id, userId, accountIdHash, metadataJson, createdAtMs] = query.params as [
        string,
        string,
        string,
        string,
        number,
      ];
      lifecycleEvents.push({
        id,
        userId,
        accountIdHash,
        eventType,
        metadataJson,
        createdAtMs,
      });
      return { success: true, meta: { changes: 1 } };
    }

    return { success: true, meta: { changes: 1 } };
  }

  function executeFirst<T>(query: BoundQuery): T | null {
    const normalized = query.sql.replace(/\s+/g, ' ').trim();

    if (normalized.startsWith('SELECT user_id FROM users WHERE email = ?')) {
      const email = query.params[0] as string;
      for (const user of users.values()) {
        if (user.email === email) return { user_id: user.user_id } as T;
      }
      return null;
    }

    if (normalized.startsWith('SELECT user_id FROM users WHERE handle = ?')) {
      const handle = query.params[0] as string;
      for (const user of users.values()) {
        if (user.handle === handle) return { user_id: user.user_id } as T;
      }
      return null;
    }

    if (normalized.includes('FROM user_sessions s') && normalized.includes('WHERE s.session_hash = ?')) {
      const sessionHash = query.params[0] as string;
      const session = sessions.get(sessionHash);
      if (!session) return null;
      const user = users.get(session.user_id);
      if (!user) return null;
      return {
        ...user,
        session_device_id: session.device_id,
        session_expires_at_ms: session.expires_at_ms,
        session_revoked_at_ms: session.revoked_at_ms,
        device_revoked_at_ms: null,
      } as T;
    }

    return null;
  }

  function makePrepared(sql: string, boundParams: unknown[] = []): D1PreparedStatementLike & { __query: BoundQuery } {
    const query: BoundQuery = { sql, params: boundParams };
    return {
      __query: query,
      bind(...values: unknown[]) {
        return makePrepared(sql, values);
      },
      async first<T = Record<string, unknown>>() {
        return executeFirst<T>(query);
      },
      async all<T = Record<string, unknown>>() {
        return { results: [] as T[], success: true };
      },
      async run<T = Record<string, unknown>>() {
        return { ...executeRun(query), results: [] as T[] };
      },
    };
  }

  const db: D1DatabaseLike = {
    prepare(sql: string) {
      return makePrepared(sql);
    },
    async batch<T = unknown>(statements: D1PreparedStatementLike[]) {
      const results = [];
      for (const stmt of statements) {
        const res = await stmt.run();
        results.push({ ...res, results: [] as T[] });
      }
      return results;
    },
    async exec() {
      return { count: 0, duration: 0 };
    },
  };

  return {
    db,
    lifecycleEvents,
    getCounts: () => ({
      lifecycleDeleteCalls,
      tombstoneReceiptDeleteCalls,
      tombstoneUserDeleteCalls,
    }),
  };
}

function createTestEnv(db: D1DatabaseLike): MeridianWorkerEnv {
  return {
    ENVIRONMENT: 'test',
    ALLOWED_ORIGINS: 'https://vossan.test',
    PREVIEW_PREMIUM_FREE_FOR_ALL: 'true',
    MERIDIAN_DB: db,
  };
}

describe('legalConsentServer — independent 24h GC throttling', () => {
  it('runs lifecycle event GC and deleted-account tombstone GC independently on the same DB instance', async () => {
    const mock = createLightweightMockD1();
    const t0 = Date.parse('2026-12-01T12:00:00.000Z');
    const oneHour = 60 * 60 * 1000;
    const twentyFiveHours = 25 * 60 * 60 * 1000;

    // 1. Running lifecycle event GC must NOT block tombstone GC on the same DB
    const lifecycleRun1 = await pruneExpiredAccountLifecycleEvents({ db: mock.db, nowMs: t0 });
    assert.equal(lifecycleRun1.ran, true);
    assert.equal(lifecycleRun1.deletedCount, 3);

    const tombstoneRun1 = await pruneDeletedAccountTombstones({ db: mock.db, nowMs: t0 });
    assert.equal(tombstoneRun1.ran, true);
    assert.equal(tombstoneRun1.deletedCount, 2);

    // 2. Within 24h window, each independently throttles itself
    const lifecycleThrottled = await pruneExpiredAccountLifecycleEvents({ db: mock.db, nowMs: t0 + oneHour });
    assert.equal(lifecycleThrottled.ran, false);
    assert.equal(lifecycleThrottled.deletedCount, 0);

    const tombstoneThrottled = await pruneDeletedAccountTombstones({ db: mock.db, nowMs: t0 + oneHour });
    assert.equal(tombstoneThrottled.ran, false);
    assert.equal(tombstoneThrottled.deletedCount, 0);

    // 3. After 24h window passes, both run again independently
    const lifecycleRun2 = await pruneExpiredAccountLifecycleEvents({ db: mock.db, nowMs: t0 + twentyFiveHours });
    assert.equal(lifecycleRun2.ran, true);
    assert.equal(lifecycleRun2.deletedCount, 3);

    const tombstoneRun2 = await pruneDeletedAccountTombstones({ db: mock.db, nowMs: t0 + twentyFiveHours });
    assert.equal(tombstoneRun2.ran, true);
    assert.equal(tombstoneRun2.deletedCount, 2);

    const counts = mock.getCounts();
    assert.equal(counts.lifecycleDeleteCalls, 2);
    assert.equal(counts.tombstoneReceiptDeleteCalls, 2);
    assert.equal(counts.tombstoneUserDeleteCalls, 2);
  });

describe('legalConsentServer — registerAccount Terms acceptance enforcement & audit trail', () => {
  it('rejects accepted: false with 400 TERMS_ACCEPTANCE_REQUIRED', async () => {
    const mock = createLightweightMockD1();
    const env = createTestEnv(mock.db);

    const result = await registerAccount({
      db: mock.db,
      env,
      email: 'declined@example.com',
      password: 'StrongPassword123!',
      birthYear: 1995,
        birthMonth: 6,
        displayName: 'Declined User',
      termsAcceptance: {
        policyId: 'terms',
        policyVersion: '3.0.0',
        materialRevision: 3,
        accepted: false,
      },
      nowMs: Date.parse('2026-12-01T12:00:00.000Z'),
    });

    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.equal(result.status, 400);
      assert.equal(result.code, 'TERMS_ACCEPTANCE_REQUIRED');
    }
    assert.equal(mock.lifecycleEvents.length, 0);
  });

  it('accepts valid termsAcceptance and writes a PII-free terms_accepted audit event', async () => {
    const mock = createLightweightMockD1();
    const env = createTestEnv(mock.db);

    const result = await registerAccount({
      db: mock.db,
      env,
      email: 'accepted@example.com',
      password: 'StrongPassword123!',
      birthYear: 1995,
        birthMonth: 6,
        displayName: 'Accepted User',
      termsAcceptance: {
        policyId: 'terms',
        policyVersion: '3.0.0',
        materialRevision: 3,
        accepted: true,
      },
      nowMs: Date.parse('2026-12-01T12:00:00.000Z'),
    });

    assert.equal(result.ok, true);
    const termsEvents = mock.lifecycleEvents.filter((evt) => evt.eventType === 'terms_accepted');
    assert.equal(termsEvents.length, 1);

    const metadata = JSON.parse(termsEvents[0]!.metadataJson) as Record<string, unknown>;
    assert.deepEqual(Object.keys(metadata).sort(), ['materialRevision', 'policyId', 'policyVersion']);
    assert.equal(metadata.policyId, 'terms');
    assert.equal(metadata.policyVersion, '3.0.0');
    assert.equal(metadata.materialRevision, 3);
    assert.equal(termsEvents[0]!.metadataJson.includes('accepted@example.com'), false);
    assert.equal(termsEvents[0]!.metadataJson.includes('Accepted User'), false);
  });

  it('rejects registration when termsAcceptance is omitted entirely', async () => {
    const mock = createLightweightMockD1();
    const env = createTestEnv(mock.db);

    const result = await registerAccount({
      db: mock.db,
      env,
      email: 'legacy@example.com',
      password: 'StrongPassword123!',
      birthYear: 1995,
        birthMonth: 6,
        displayName: 'Legacy User',
      nowMs: Date.parse('2026-12-01T12:00:00.000Z'),
    });

    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.equal(result.status, 400);
      assert.equal(result.code, 'TERMS_ACCEPTANCE_REQUIRED');
    }
    const termsEvents = mock.lifecycleEvents.filter((evt) => evt.eventType === 'terms_accepted');
    assert.equal(termsEvents.length, 0);
  });

  it('rejects a stale policy version or revision with TERMS_VERSION_MISMATCH', async () => {
    const mock = createLightweightMockD1();
    const env = createTestEnv(mock.db);

    const result = await registerAccount({
      db: mock.db,
      env,
      email: 'stale@example.com',
      password: 'StrongPassword123!',
      birthYear: 1995,
        birthMonth: 6,
        displayName: 'Stale User',
      termsAcceptance: {
        policyId: 'terms',
        policyVersion: '2.0.0',
        materialRevision: 2,
        accepted: true,
      },
      nowMs: Date.parse('2026-12-01T12:00:00.000Z'),
    });

    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.equal(result.status, 400);
      assert.equal(result.code, 'TERMS_VERSION_MISMATCH');
    }
    assert.equal(mock.lifecycleEvents.length, 0);
  });

  it('rejects a malformed acceptance payload', async () => {
    const mock = createLightweightMockD1();
    const env = createTestEnv(mock.db);

    const result = await registerAccount({
      db: mock.db,
      env,
      email: 'malformed@example.com',
      password: 'StrongPassword123!',
      birthYear: 1995,
        birthMonth: 6,
        displayName: 'Malformed User',
      termsAcceptance: { policyId: 'terms', policyVersion: '3.0.0' },
      nowMs: Date.parse('2026-12-01T12:00:00.000Z'),
    });

    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.equal(result.status, 400);
      assert.equal(result.code, 'TERMS_ACCEPTANCE_REQUIRED');
    }
    assert.equal(mock.lifecycleEvents.length, 0);
  });
  it('does not require Terms acceptance at login (non-registration flows are unaffected)', async () => {
    // Registration enforces acceptance; login must not. Verified structurally so this check
    // does not depend on the lightweight mock reproducing PBKDF2 verification.
    const source = fs.readFileSync(
      path.resolve(process.cwd(), 'src/server/cloudflare/authService.ts'),
      'utf8',
    );

    const registerIdx = source.indexOf('export async function registerAccount');
    const loginIdx = source.indexOf('export async function loginAccount');
    assert.ok(registerIdx !== -1 && loginIdx !== -1);

    const loginBlock = source.slice(loginIdx, loginIdx + 4000);
    assert.equal(loginBlock.includes('validateTermsAcceptanceProof'), false);
    assert.equal(loginBlock.includes('TERMS_ACCEPTANCE_REQUIRED'), false);

    // And the mandatory gate exists in registerAccount.
    const registerBlock = source.slice(registerIdx, loginIdx);
    assert.match(registerBlock, /validateTermsAcceptanceProof\(params\.termsAcceptance\)/);
  });
  });
});

describe('legalConsentServer — POST /api/sync/push consent withdrawal enforcement', () => {
  it('checks x-vossan-sync-consent header on POST /api/sync/push and returns 403 SYNC_CONSENT_REQUIRED when denied', async () => {
    const premiumRoutesPath = path.resolve(process.cwd(), 'src/server/cloudflare/premiumRoutes.ts');
    const source = fs.readFileSync(premiumRoutesPath, 'utf8');

    const syncPushIndex = source.indexOf("pathname === '/api/sync/push' && method === 'POST'");
    assert.ok(syncPushIndex !== -1, 'Expected POST /api/sync/push handler in premiumRoutes.ts');
    const syncPushBlock = source.slice(syncPushIndex, syncPushIndex + 600);

    assert.match(syncPushBlock, /request\.headers\.get\('x-vossan-sync-consent'\)/);
    assert.match(syncPushBlock, /syncConsentHeader\s*===\s*'denied'/);
    assert.match(syncPushBlock, /respondJson\(403,\s*\{[\s\S]*code:\s*'SYNC_CONSENT_REQUIRED'/);

    // When runtime dependencies (e.g. zod via node_modules) are installed, also execute handlePremiumApiRoute live
    let handlePremiumApiRoute: typeof import('./premiumRoutes').handlePremiumApiRoute | null = null;
    try {
      const mod = await import('./premiumRoutes');
      handlePremiumApiRoute = mod.handlePremiumApiRoute;
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code !== 'ERR_MODULE_NOT_FOUND') {
        throw err;
      }
    }

    if (handlePremiumApiRoute) {
      const mock = createLightweightMockD1();
      const env = createTestEnv(mock.db);
      const nowMs = Date.parse('2026-12-01T12:00:00.000Z');

      const reg = await registerAccount({
        db: mock.db,
        env,
        email: 'sync-user@example.com',
        password: 'StrongPassword123!',
        birthYear: 1995,
        birthMonth: 6,
        displayName: 'Sync User',
        termsAcceptance: {
          policyId: 'terms',
          policyVersion: '3.0.0',
          materialRevision: 3,
          accepted: true,
        },
        nowMs,
      });
      assert.equal(reg.ok, true);
      if (!reg.ok) return;

      const req = new Request('https://vossan.test/api/sync/push', {
        method: 'POST',
        headers: {
          Cookie: `meridian_auth_sid=${reg.sessionToken}`,
          'Content-Type': 'application/json',
          'x-vossan-sync-consent': 'denied',
          'X-Vossan-Country': 'US',
        },
        body: JSON.stringify({
          deviceId: reg.deviceId,
          cursor: { syncEpoch: 1, lastServerSeq: 0 },
          mutations: [],
        }),
      });

      const response = await handlePremiumApiRoute({
        request: req,
        url: new URL(req.url),
        method: 'POST',
        pathname: '/api/sync/push',
        env,
        category: 'sync_push',
        requestId: 'req-sync-consent-test',
        nowMs,
        respondJson: (status, payload, extraHeaders) =>
          new Response(JSON.stringify(payload), {
            status,
            headers: { 'Content-Type': 'application/json', ...(extraHeaders ?? {}) },
          }),
      });

      assert.equal(response.status, 403);
      const body = (await response.json()) as Record<string, unknown>;
      assert.equal(body.code, 'SYNC_CONSENT_REQUIRED');
    }
  });
});
