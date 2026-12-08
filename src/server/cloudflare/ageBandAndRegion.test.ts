import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { forwardApiRequest } from '../../../functions/api/[[path]]';
import { getEffectiveAgeBand, resolveAgeBand } from '../../domain/ageBand';
import { BLOCKED_LAUNCH_COUNTRIES, evaluateRegionStatus } from '../../domain/regionPolicy';
import { getLegalPolicyById } from '../../domain/legalConsent';
import path from 'node:path';
import { createInMemorySyncCoordinatorNamespace, LocalSqliteD1Database } from '../localD1Adapter';
import { createMeridianWorkerHandler } from './worker';
import { UserSyncCoordinatorDO } from './userSyncCoordinatorDO';
import type { DurableObjectNamespaceLike, DurableObjectStateLike, MeridianWorkerEnv } from './types';

const ORIGIN = 'https://vossan-ai.pages.dev';
const TERMS_POLICY = getLegalPolicyById('terms')!;
const TERMS_ACCEPTANCE = {
  policyId: 'terms' as const,
  policyVersion: TERMS_POLICY.version,
  materialRevision: TERMS_POLICY.materialRevision,
  accepted: true,
  acceptedAtIso: '2026-12-08T00:00:00.000Z',
};

function createFakeSyncDO(): DurableObjectNamespaceLike {
  const instances = new Map<string, UserSyncCoordinatorDO>();
  return {
    idFromName: (name: string) => ({ toString: () => name }),
    get: (id) => {
      const key = id.toString();
      let inst = instances.get(key);
      if (!inst) {
        const kv = new Map<string, unknown>();
        const state: DurableObjectStateLike = {
          id,
          storage: {
            get: async <T = unknown>(k: string) => kv.get(k) as T | undefined,
            put: async (k: string, v: unknown) => { kv.set(k, v); },
            delete: async (k: string) => kv.delete(k),
            deleteAll: async () => { kv.clear(); },
            setAlarm: async () => {},
            deleteAlarm: async () => {},
          },
          blockConcurrencyWhile: async (cb) => cb(),
        };
        inst = new UserSyncCoordinatorDO(state);
        instances.set(key, inst);
      }
      return {
        fetch: (input, init) => inst!.fetch(input instanceof Request ? input : new Request(input, init)),
      };
    },
  };
}

function setupEnv(nowMs = Date.parse('2026-12-08T12:00:00.000Z'), envOverrides?: Partial<MeridianWorkerEnv>) {
  const db = new LocalSqliteD1Database(':memory:');
  db.applyMigrationsDir(path.resolve(process.cwd(), 'migrations'));
  const env: MeridianWorkerEnv = {
    ENVIRONMENT: 'production',
    PREVIEW_PREMIUM_FREE_FOR_ALL: 'true',
    ALLOWED_ORIGINS: ORIGIN,
    MERIDIAN_DB: db,
    USER_SYNC_COORDINATOR: createInMemorySyncCoordinatorNamespace(() => nowMs),
    ...envOverrides,
  };
  const worker = createMeridianWorkerHandler({ now: () => nowMs });
  return { db, env, worker };
}

async function req(
  worker: ReturnType<typeof createMeridianWorkerHandler>,
  env: MeridianWorkerEnv,
  method: string,
  path: string,
  opts?: { body?: unknown; country?: string | null; cookie?: string },
) {
  const headers: Record<string, string> = {
    Origin: ORIGIN,
    'X-Meridian-Requested-With': 'meridian-web',
    'CF-Connecting-IP': '198.51.100.55',
  };
  if (opts?.country !== null) {
    headers['X-Vossan-Country'] = opts?.country ?? 'US';
  }
  if (opts?.cookie) headers.Cookie = opts.cookie;
  let body: string | undefined;
  if (opts?.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(opts.body);
  }
  const res = await worker.fetch(new Request(`${ORIGIN}${path}`, { method, headers, body }), env);
  const setCookie = res.headers.get('set-cookie') ?? '';
  const cookie = setCookie ? setCookie.split(';')[0] : opts?.cookie ?? '';
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return { res, json, cookie };
}

describe('PR 2 — Neutral Age Bands, Fail-Closed Region Guard, Health Consent & Paid Gate', () => {
  it('1. Resolves age bands and auto-graduates 13_15 -> 16_17 -> 18_plus clearing turns_18_month', () => {
    const now = new Date('2026-12-08T00:00:00.000Z');
    assert.equal(resolveAgeBand(2015, 6, now), 'under_13');

    const youngTeen = resolveAgeBand(2012, 6, now);
    assert.ok(typeof youngTeen === 'object' && youngTeen.ageBand === '13_15');
    assert.equal(youngTeen.turns18Month, '2030-06');

    // Auto-graduate to 16_17 in June 2028
    const at16 = getEffectiveAgeBand(youngTeen, new Date('2028-06-01T00:00:00.000Z'));
    assert.equal(at16.ageBand, '16_17');
    assert.equal(at16.graduated, true);
    assert.equal(at16.turns18Month, '2030-06');

    // Auto-graduate to 18_plus in June 2030 and clear turns18Month to null
    const at18 = getEffectiveAgeBand(
      { ageBand: at16.ageBand, turns18Month: at16.turns18Month },
      new Date('2030-06-01T00:00:00.000Z'),
    );
    assert.equal(at18.ageBand, '18_plus');
    assert.equal(at18.turns18Month, null);
    assert.equal(at18.graduated, true);
  });

  it('2. Rejects under-13 registration with 403 under_minimum_age without storing email or creating a users row', async () => {
    const { db, env, worker } = setupEnv();
    const reg = await req(worker, env, 'POST', '/api/auth/register', {
      body: {
        email: 'child@example.com',
        password: 'StrongPassword123!',
        displayName: 'Young User',
        birthYear: 2016,
        birthMonth: 5,
        termsAcceptance: TERMS_ACCEPTANCE,
      },
    });
    assert.equal(reg.res.status, 403);
    assert.equal(reg.json.code, 'under_minimum_age');

    const countRow = await db.prepare('SELECT COUNT(*) AS cnt FROM users').first<{ cnt: number }>();
    assert.equal(Number(countRow?.cnt ?? -1), 0, 'Must never insert any users row for under-13');
  });

  it('3. Blocks self-editing age_band, hard-blocks 13_15 health sync, and gates Paid Premium off by default', async () => {
    const { env, worker } = setupEnv();
    const teen = await req(worker, env, 'POST', '/api/auth/register', {
      body: {
        email: 'teen14@example.com',
        password: 'StrongPassword123!',
        displayName: 'Teen Fourteen',
        deviceId: 'dev-teen-14',
        birthYear: 2012,
        birthMonth: 6,
        termsAcceptance: TERMS_ACCEPTANCE,
      },
    });
    assert.equal(teen.res.status, 201);
    const user = teen.json.user as { ageBand: string; leaderboardOptedIn: boolean };
    assert.equal(user.ageBand, '13_15');
    assert.equal(user.leaderboardOptedIn, false, '13_15 must default to hidden on leaderboard');

    // Attempt to mutate ageBand -> 403 age_locked_contact_support
    const mutateAge = await req(worker, env, 'PATCH', '/api/auth/profile', {
      cookie: teen.cookie,
      body: { ageBand: '18_plus' },
    });
    assert.equal(mutateAge.res.status, 403);
    assert.equal(mutateAge.json.code, 'age_locked_contact_support');

    // Attempt to enable health data sync for 13_15 -> 403
    const enableHealth = await req(worker, env, 'PATCH', '/api/auth/profile', {
      cookie: teen.cookie,
      body: { healthDataSyncConsented: true },
    });
    assert.equal(enableHealth.res.status, 403);
    assert.equal(enableHealth.json.code, 'health_data_sync_blocked_for_age_band');

    // Attempt to push workout sync mutation for 13_15 -> 403
    const pushHealth = await req(worker, env, 'POST', '/api/sync/push', {
      cookie: teen.cookie,
      body: {
        deviceId: 'dev-teen-14',
        cursor: { serverSeq: 0, updatedAtIso: '2026-12-08T12:00:00.000Z' },
        mutations: [
          {
            mutationId: 'mut-workout-1',
            entityType: 'workout',
            entityId: 'w-1',
            op: 'upsert',
            baseVersion: 0,
            clientUpdatedAtMs: Date.parse('2026-12-08T12:00:00.000Z'),
            payload: { title: 'Run' },
          },
        ],
      },
    });
    assert.equal(pushHealth.res.status, 403);
    assert.equal(pushHealth.json.code, 'health_data_sync_blocked_for_age_band');

    // Paid Premium checkout returns 503 by default when ENABLE_PAID_PREMIUM is unset
    const checkout = await req(worker, env, 'POST', '/api/billing/checkout', {
      cookie: teen.cookie,
      body: {},
    });
    assert.equal(checkout.res.status, 503);
    assert.equal(checkout.json.code, 'paid_premium_unavailable');
  });

  it('4. Strips client-spoofed X-Vossan-Country in Pages proxy and fails closed for EU27+UK+CH+unknown/XX/T1', async () => {
    assert.equal(BLOCKED_LAUNCH_COUNTRIES.size, 32);
    assert.equal(evaluateRegionStatus('DE').restricted, true);
    assert.equal(evaluateRegionStatus('GB').restricted, true);
    assert.equal(evaluateRegionStatus('CH').restricted, true);
    assert.equal(evaluateRegionStatus('XX').restricted, true);
    assert.equal(evaluateRegionStatus('T1').restricted, true);
    assert.equal(evaluateRegionStatus('').restricted, true);
    assert.equal(evaluateRegionStatus('US').restricted, false);
    assert.equal(evaluateRegionStatus('AU').teenCommunityAllowed, false);

    const { env, worker } = setupEnv();
    // Spoofed X-Vossan-Country: US with real edge request.cf.country = 'DE'
    const spoofedReq = Object.assign(
      new Request(`${ORIGIN}/api/region-status`, {
        method: 'GET',
        headers: { Origin: ORIGIN, 'X-Vossan-Country': 'US' },
      }),
      { cf: { country: 'DE' } },
    );
    const proxiedRes = await forwardApiRequest(spoofedReq, {
      MERIDIAN_API: {
        fetch: (input, init) => worker.fetch(input instanceof Request ? input : new Request(input, init), env),
      },
    });
    assert.equal(proxiedRes.status, 200);
    const status = (await proxiedRes.json()) as Record<string, unknown>;
    assert.equal(status.country, 'DE');
    assert.equal(status.restricted, true);
    assert.equal(status.cloudAllowed, false);
    assert.equal(status.adsAllowed, false);
    assert.equal(status.geminiAllowed, false);

    // Missing country header fails closed on registration
    const blockedReg = await req(worker, env, 'POST', '/api/auth/register', {
      country: null,
      body: {
        email: 'unknown@example.com',
        password: 'StrongPassword123!',
        displayName: 'Unknown Region',
        birthYear: 1995,
        birthMonth: 6,
        termsAcceptance: TERMS_ACCEPTANCE,
      },
    });
    assert.equal(blockedReg.res.status, 403);
    assert.equal(blockedReg.json.code, 'REGION_RESTRICTED');
  });
});
