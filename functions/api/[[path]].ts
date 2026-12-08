/**
 * Cloudflare Pages Function — Minimal `/api/*` Service Binding Proxy.
 *
 * Architecture guarantees:
 * - Invoked ONLY for `/api/*` requests (enforced by `public/_routes.json` -> `dist/_routes.json`).
 * - Static HTML, JS, CSS, fonts, icons, PWA files, and SPA routes never invoke this Function.
 * - Reads `request.cf?.country`, strips any client-supplied `X-Vossan-Country` header,
 *   and forwards the edge-derived country via `X-Vossan-Country` to the Worker.
 * - Preserves method, path, query string, cookies, CSRF headers, streaming SSE bodies,
 *   and `Set-Cookie` headers verbatim.
 */

export interface ServiceBindingFetcher {
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
}

export interface PagesApiProxyEnv {
  MERIDIAN_API?: ServiceBindingFetcher;
}

export interface CloudflareRequestProperties {
  country?: string;
}

export type PagesRequest = Request & {
  cf?: CloudflareRequestProperties;
};

export interface PagesFunctionContext {
  request: PagesRequest;
  env: PagesApiProxyEnv;
}

const NO_STORE_CACHE_CONTROL = 'no-store, no-cache, must-revalidate, private';
const TRUSTED_COUNTRY_HEADER = 'X-Vossan-Country';

function deriveEdgeCountry(request: PagesRequest): string {
  const raw = request.cf?.country;
  if (typeof raw !== 'string') return 'XX';
  const normalized = raw.trim().toUpperCase();
  return /^[A-Z0-9]{2}$/.test(normalized) ? normalized : 'XX';
}

export async function forwardApiRequest(
  request: PagesRequest,
  env: PagesApiProxyEnv,
): Promise<Response> {
  if (!env.MERIDIAN_API || typeof env.MERIDIAN_API.fetch !== 'function') {
    return new Response(
      JSON.stringify({
        code: 'BACKEND_SERVICE_UNBOUND',
        message: 'Backend API service binding (MERIDIAN_API) is not configured for this Pages environment.',
        retryable: false,
      }),
      {
        status: 503,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': NO_STORE_CACHE_CONTROL,
          'X-Content-Type-Options': 'nosniff',
        },
      },
    );
  }

  // Strip any client-supplied country header and forward the Cloudflare edge-derived country.
  const forwardedHeaders = new Headers(request.headers);
  forwardedHeaders.delete(TRUSTED_COUNTRY_HEADER);
  forwardedHeaders.set(TRUSTED_COUNTRY_HEADER, deriveEdgeCountry(request));

  const forwardedRequest = new Request(request, { headers: forwardedHeaders });
  const upstreamResponse = await env.MERIDIAN_API.fetch(forwardedRequest);

  // Preserve status, Set-Cookie, and streaming bodies verbatim; ensure API responses are never cached.
  if (upstreamResponse.headers.has('cache-control')) {
    return upstreamResponse;
  }

  const headers = new Headers(upstreamResponse.headers);
  headers.set('Cache-Control', NO_STORE_CACHE_CONTROL);
  return new Response(upstreamResponse.body, {
    status: upstreamResponse.status,
    statusText: upstreamResponse.statusText,
    headers,
  });
}

export async function onRequest(context: PagesFunctionContext): Promise<Response> {
  return forwardApiRequest(context.request, context.env);
}
