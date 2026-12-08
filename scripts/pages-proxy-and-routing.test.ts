import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { forwardApiRequest, onRequest } from '../functions/api/[[path]]';
import { createMeridianWorkerHandler } from '../src/server/cloudflare/worker';
import { LocalSqliteD1Database } from '../src/server/localD1Adapter';
import type { MeridianWorkerEnv } from '../src/server/cloudflare/types';
import { getLegalPolicyById, type TermsAcceptanceProof } from '../src/domain/legalConsent';

/** Registration requires Terms acceptance; built from live policy metadata. */
const PAGES_PROXY_TERMS_ACCEPTANCE: TermsAcceptanceProof = (() => {
  const termsPolicy = getLegalPolicyById('terms');
  if (!termsPolicy) throw new Error('Terms policy metadata unavailable');
  return {
    policyId: 'terms',
    policyVersion: termsPolicy.version,
    materialRevision: termsPolicy.materialRevision,
    accepted: true,
    acceptedAtIso: '2026-11-30T18:30:00.000Z',
  };
})();

const PREVIEW_HOST = ['preview', 'vossan-ai', 'pages', 'dev'].join('.');
const PREVIEW_ORIGIN = `https://${PREVIEW_HOST}`;
const MAIN_PAGES_ORIGIN = `https://${['vossan-ai', 'pages', 'dev'].join('.')}`;

function matchesPagesRoutes(
  pathname: string,
  routes: { include: string[]; exclude: string[] },
): boolean {
  const matchRule = (rule: string) => {
    if (rule.endsWith('/*')) {
      const prefix = rule.slice(0, -1);
      return pathname.startsWith(prefix);
    }
    return pathname === rule;
  };
  if (routes.exclude.some(matchRule)) return false;
  return routes.include.some(matchRule);
}

describe('Cloudflare Pages Frontend + Service Binding API Proxy', () => {
  it('1. _routes.json excludes all static HTML, JS, CSS, fonts, icons, and PWA assets from Pages Functions', () => {
    const publicRoutes = JSON.parse(
      fs.readFileSync(path.join(process.cwd(), 'public/_routes.json'), 'utf8'),
    ) as { version: number; include: string[]; exclude: string[] };

    assert.equal(publicRoutes.version, 1);
    assert.deepEqual(publicRoutes.include, ['/api/*']);
    assert.deepEqual(publicRoutes.exclude, []);

    const staticPaths = [
      '/',
      '/index.html',
      '/profile',
      '/habits',
      '/planner',
      '/leaderboard',
      '/community',
      '/assets/index-abc123.js',
      '/assets/index-abc123.css',
      '/sw.js',
      '/registerSW.js',
      '/manifest.webmanifest',
      '/icon.svg',
      '/pwa-192x192.png',
      '/pwa-512x512.png',
      '/apple-touch-icon.png',
      '/robots.txt',
    ];
    for (const p of staticPaths) {
      assert.equal(matchesPagesRoutes(p, publicRoutes), false, `Static route ${p} must NOT invoke Pages Functions`);
    }

    const apiPaths = ['/api/auth/me', '/api/auth/register', '/api/sync/push', '/api/leaderboard', '/api/ai/chat/stream'];
    for (const p of apiPaths) {
      assert.equal(matchesPagesRoutes(p, publicRoutes), true, `API route ${p} MUST invoke Pages Functions`);
    }
  });

  it('2. Returns 503 with Cache-Control: no-store when MERIDIAN_API Service Binding is unbound', async () => {
    const req = new Request(`${PREVIEW_ORIGIN}/api/auth/me`);
    const res = await onRequest({ request: req, env: {} });
    assert.equal(res.status, 503);
    assert.ok(res.headers.get('cache-control')?.includes('no-store'));
    const body = (await res.json()) as { code: string };
    assert.equal(body.code, 'BACKEND_SERVICE_UNBOUND');
  });

  it('3. Forwards method, path, query, body, cookies, and CSRF headers verbatim to bound Worker', async () => {
    const capturedRef: { req: Request | null } = { req: null };
    const fakeBinding = {
      async fetch(input: RequestInfo | URL): Promise<Response> {
        capturedRef.req = input as Request;
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      },
    };

    const req = new Request(`${PREVIEW_ORIGIN}/api/community/posts/post_1?page=2`, {
      method: 'PATCH',
      headers: {
        Origin: PREVIEW_ORIGIN,
        Cookie: 'meridian_auth_sid=abcdef0123456789',
        'X-Meridian-Requested-With': 'meridian-web',
        'X-Meridian-CSRF-Token': 'csrf-token-sample',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ title: 'Updated' }),
    });

    const res = await forwardApiRequest(req, { MERIDIAN_API: fakeBinding });
    assert.equal(res.status, 200);
    assert.ok(res.headers.get('cache-control')?.includes('no-store'), 'Proxy must ensure uncacheable API responses');
    assert.ok(capturedRef.req, 'Expected Service Binding fetch to be invoked');
    assert.equal(capturedRef.req.method, 'PATCH');
    assert.equal(capturedRef.req.url, `${PREVIEW_ORIGIN}/api/community/posts/post_1?page=2`);
    assert.equal(capturedRef.req.headers.get('cookie'), 'meridian_auth_sid=abcdef0123456789');
    assert.equal(capturedRef.req.headers.get('x-meridian-requested-with'), 'meridian-web');
    assert.equal(capturedRef.req.headers.get('x-meridian-csrf-token'), 'csrf-token-sample');
    assert.equal(await capturedRef.req.text(), JSON.stringify({ title: 'Updated' }));
  });

  it('4. End-to-end proxy -> backend Worker preserves meridian_auth_sid cookie security, CSRF, and auth on pages.dev origin', async () => {
    const db = new LocalSqliteD1Database(':memory:');
    db.applyMigrationsDir(path.resolve(process.cwd(), 'migrations'));
    const workerHandler = createMeridianWorkerHandler({ onAuditLog: () => {} });
    const workerEnv: MeridianWorkerEnv = {
      ENVIRONMENT: 'preview',
      PREVIEW_PREMIUM_FREE_FOR_ALL: 'true',
      ALLOWED_ORIGINS: `${PREVIEW_ORIGIN},${MAIN_PAGES_ORIGIN}`,
      MERIDIAN_DB: db,
    };

    const serviceBinding = {
      fetch: (input: RequestInfo | URL, init?: RequestInit) =>
        workerHandler.fetch(input instanceof Request ? input : new Request(input, init), workerEnv),
    };

    const regReq = Object.assign(new Request(`${PREVIEW_ORIGIN}/api/auth/register`, {
      method: 'POST',
      headers: {
        Origin: PREVIEW_ORIGIN,
        'X-Meridian-Requested-With': 'meridian-web',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        email: 'pages-proxy-e2e@example.com',
        password: 'StrongPagesPassword123!',
        displayName: 'Pages Tester',
        termsAcceptance: PAGES_PROXY_TERMS_ACCEPTANCE,
        birthYear: 1995,
        birthMonth: 6,
      }),
    }), { cf: { country: 'US' } });
    const regRes = await onRequest({ request: regReq, env: { MERIDIAN_API: serviceBinding } });
    assert.equal(regRes.status, 201);
    assert.ok(regRes.headers.get('cache-control')?.includes('no-store'));

    const setCookie = regRes.headers.get('set-cookie') ?? '';
    assert.ok(setCookie.startsWith('meridian_auth_sid='), `Expected meridian_auth_sid cookie, got: ${setCookie}`);
    assert.ok(setCookie.includes('Path=/'));
    assert.ok(setCookie.includes('HttpOnly'));
    assert.ok(setCookie.includes('SameSite=Lax'));
    assert.ok(setCookie.includes('Secure'), 'Expected Secure flag on HTTPS pages.dev origin');
    assert.ok(!/Domain=/i.test(setCookie), 'Expected host-only cookie with no broad Domain attribute');

    const cookiePair = setCookie.split(';')[0];

    const meReq = new Request(`${PREVIEW_ORIGIN}/api/auth/me`, {
      method: 'GET',
      headers: { Cookie: cookiePair, 'X-Meridian-Requested-With': 'meridian-web' },
    });
    const meRes = await onRequest({ request: meReq, env: { MERIDIAN_API: serviceBinding } });
    assert.equal(meRes.status, 200);
    assert.ok(meRes.headers.get('cache-control')?.includes('no-store'));
    const meJson = (await meRes.json()) as { authenticated: boolean; user?: { email: string } };
    assert.equal(meJson.authenticated, true);
    assert.equal(meJson.user?.email, 'pages-proxy-e2e@example.com');

    const evilReq = new Request(`${PREVIEW_ORIGIN}/api/auth/logout`, {
      method: 'POST',
      headers: {
        Origin: 'https://evil-attacker.invalid',
        Cookie: cookiePair,
        'Content-Type': 'application/json',
      },
      body: '{}',
    });
    const evilRes = await onRequest({ request: evilReq, env: { MERIDIAN_API: serviceBinding } });
    assert.equal(evilRes.status, 403);
  });

  it('5. Passes streaming SSE responses through without buffering', async () => {
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode('data: {"type":"delta","text":"hello"}\n\n'));
        controller.enqueue(encoder.encode('data: {"type":"done"}\n\n'));
        controller.close();
      },
    });
    const fakeBinding = {
      async fetch(): Promise<Response> {
        return new Response(stream, {
          status: 200,
          headers: {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache, no-store, no-transform, private',
          },
        });
      },
    };
    const res = await onRequest({
      request: new Request(`${PREVIEW_ORIGIN}/api/ai/chat/stream`, { method: 'POST' }),
      env: { MERIDIAN_API: fakeBinding },
    });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'text/event-stream; charset=utf-8');
    assert.ok(res.headers.get('cache-control')?.includes('no-store'));
    const text = await res.text();
    assert.ok(text.includes('"delta"') && text.includes('"done"'));
  });

  it('6. Service Worker config excludes /api/ from navigateFallback so API responses are never cached as static assets', () => {
    const viteSrc = fs.readFileSync(path.join(process.cwd(), 'vite.config.ts'), 'utf8');
    assert.ok(viteSrc.includes('navigateFallbackDenylist') && viteSrc.includes('/^\\/api\\//'));
  });
});
