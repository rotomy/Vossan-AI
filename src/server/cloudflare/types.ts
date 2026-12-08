/**
 * Cloudflare Workers Environment & Binding Interfaces (L2 Server).
 *
 * Self-contained TypeScript interfaces matching Cloudflare Workers runtime APIs
 * (Durable Objects, Rate Limiting bindings, Static Assets, Secrets, Vars) so
 * application & Worker code typechecks cleanly both with and without `@cloudflare/workers-types`.
 */

export interface WorkersRateLimitOutcome {
  success: boolean;
}

export interface WorkersRateLimitBinding {
  limit(options: { key: string; delta?: number }): Promise<WorkersRateLimitOutcome>;
}

export interface WorkersAssetsBinding {
  fetch(request: Request | string): Promise<Response>;
}

export interface DurableObjectIdLike {
  toString(): string;
}

export interface DurableObjectStubLike {
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
}

export interface DurableObjectNamespaceLike {
  idFromName(name: string): DurableObjectIdLike;
  get(id: DurableObjectIdLike): DurableObjectStubLike;
}

export interface DurableObjectStorageLike {
  get<T = unknown>(key: string): Promise<T | undefined>;
  put<T = unknown>(key: string, value: T): Promise<void>;
  delete(key: string): Promise<boolean>;
  deleteAll(): Promise<void>;
  setAlarm(scheduledTime: number | Date): Promise<void>;
  deleteAlarm(): Promise<void>;
}

export interface DurableObjectStateLike {
  id: DurableObjectIdLike;
  storage: DurableObjectStorageLike;
  blockConcurrencyWhile<T>(callback: () => Promise<T>): Promise<T>;
}

export interface ExecutionContextLike {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
}

export interface D1PreparedStatementLike {
  bind(...values: unknown[]): D1PreparedStatementLike;
  first<T = Record<string, unknown>>(colName?: string): Promise<T | null>;
  run<T = Record<string, unknown>>(): Promise<D1ResultLike<T>>;
  all<T = Record<string, unknown>>(): Promise<D1ResultLike<T>>;
}

export interface D1ResultLike<T = Record<string, unknown>> {
  results: T[];
  success: boolean;
  meta?: {
    changes?: number;
    last_row_id?: number;
    rows_read?: number;
    rows_written?: number;
  };
}

export interface D1DatabaseLike {
  prepare(query: string): D1PreparedStatementLike;
  batch<T = Record<string, unknown>>(statements: D1PreparedStatementLike[]): Promise<D1ResultLike<T>[]>;
  exec(query: string): Promise<{ count: number; duration: number }>;
}

export interface MeridianWorkerEnv {
  // Environment & Deployment Mode
  ENVIRONMENT?: 'development' | 'preview' | 'production' | string;
  ALLOWED_ORIGINS?: string;
  CUSTOM_PROVIDER_ALLOWED_HOSTS?: string;
  VERIFY_CUSTOM_DNS_VIA_DOH?: string;
  REQUIRE_STRICT_CSRF_TOKEN?: string;
  TURNSTILE_ENABLED?: string;
  /** Unset by default; only set if operator has documented contractual clearance for restricted providers */
  OPERATOR_APPROVED_PROVIDERS?: string;
  TURNSTILE_FAIL_MODE?: 'closed' | 'degraded_strict_limit' | string;
  TURNSTILE_EXPECTED_HOSTNAME?: string;
  /** During the current free feature-preview release, defaults to 'true' */
  PREVIEW_PREMIUM_FREE_FOR_ALL?: string;
  /** Launch region-gating & paid-tier feature flags (all default false / fail-closed) */
  ALLOW_EEA_UK_CLOUD?: string;
  ALLOW_EEA_UK_COMMUNITY?: string;
  CERTIFIED_CMP_ACTIVE?: string;
  ENABLE_PAID_PREMIUM?: string;

  // Gemini Model Pool & Timeout Overrides
  MERIDIAN_GEMINI_ENABLE_MODELS?: string;
  MERIDIAN_GEMINI_DISABLE_MODELS?: string;
  MERIDIAN_GEMINI_SAFETY_MARGIN?: string;
  MERIDIAN_GEMINI_DECISION_1_ENABLED?: string;
  MERIDIAN_GEMINI_GENERATE_TIMEOUT_MS?: string;
  MERIDIAN_GEMINI_COMPLEX_GENERATE_TIMEOUT_MS?: string;
  MERIDIAN_GEMINI_STREAM_FIRST_EVENT_TIMEOUT_MS?: string;
  MERIDIAN_GEMINI_STREAM_TOTAL_TIMEOUT_MS?: string;

  // Cloudflare Secrets (NEVER committed in wrangler.jsonc)
  GEMINI_API_KEY?: string;
  SESSION_ENCRYPTION_KEY?: string;
  CSRF_SIGNING_SECRET?: string;
  TURNSTILE_SECRET_KEY?: string;
  /** Server-side payment webhook signing secret (Stripe signing secret `whsec_...`) */
  PAYMENT_WEBHOOK_SECRET?: string;

  // Centralized Monthly Billing Configuration (server-controlled; never hardcoded in client)
  BILLING_PROVIDER?: 'stripe' | string;
  BILLING_PRODUCT_ID?: string;
  BILLING_MONTHLY_PRICE_ID?: string;
  BILLING_CURRENCY?: string;
  BILLING_DISPLAY_PRICE?: string;
  STRIPE_SECRET_KEY?: string;
  STRIPE_WEBHOOK_SECRET?: string;
  /** Optional override for Stripe API base URL (used in automated tests; defaults to https://api.stripe.com) */
  STRIPE_API_BASE_URL?: string;

  // Cloudflare D1 Relational Database (Premium accounts, sync, XP ledger mirror, community)
  MERIDIAN_DB?: D1DatabaseLike;

  // Cloudflare Durable Objects (SQLite-backed)
  SESSION_COORDINATOR?: DurableObjectNamespaceLike;
  GLOBAL_QUOTA_COORDINATOR?: DurableObjectNamespaceLike;
  USER_SYNC_COORDINATOR?: DurableObjectNamespaceLike;

  // Cloudflare Native Workers Rate Limiting Bindings (Edge PoP-local)
  EDGE_API_RATE_LIMITER?: WorkersRateLimitBinding;
  EDGE_AI_RATE_LIMITER?: WorkersRateLimitBinding;
  EDGE_AUTH_TEST_RATE_LIMITER?: WorkersRateLimitBinding;

  // Cloudflare Workers Static Assets (./dist)
  ASSETS?: WorkersAssetsBinding;
}
