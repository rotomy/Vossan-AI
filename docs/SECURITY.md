# Security

## Secret & API Key Isolation
- **Free Local-First BYOK (default path, `DirectBrowserAIProvider`)**: user-provided keys are stored in browser `localStorage` on the current device under `meridian.local.ai.config.v1`. They are **never hard-coded into client bundles**, **never transmitted to Vossan AI backend services** (`/api/*`, `SessionCoordinatorDO`, D1, KV, R2), and are sent only from the browser directly to the configured external AI provider (`generativelanguage.googleapis.com` via `x-goog-api-key`, or the user's HTTPS custom provider via `Authorization: Bearer`). Keys are never placed in URLs, query strings, logs, or unredacted error messages.
- **Browser-local storage is not a vault.** A key in `localStorage` is readable by the device owner, browser DevTools, any same-origin script, and browser extensions with site access. It is **not** equivalent to hardware-backed key storage. Users on shared or untrusted devices should clear their key after use.
- **Explicit server-proxy path (`server.ts`, `HttpGeminiProvider`)**: `GEMINI_API_KEY` is read exclusively inside `server.ts` from `process.env`; session-bound keys live only in server memory. This path is opt-in and is never used as a silent fallback for direct browser requests.
- **JSON exports exclude credentials.** `buildExportPayload` recursively strips any key matching `/api[-_]?key|secret|token|password|passphrase/i` at every nesting depth (objects and arrays), so BYOK keys, auth tokens, session credentials, and encryption key material cannot leak through local or cloud export payloads.

## Third-Party AI Disclosure & Advertising Consent
- **Transmission-boundary disclosure**: `ThirdPartyAIDisclosureGate` is shared between UI preferences and `DirectBrowserAIProvider`. Missing, invalid, or revoked consent blocks the network request before it is sent. This covers direct Gemini, custom OpenAI-compatible providers, image analysis, and coach/workspace conversations. Microphone permission is never treated as third-party data consent.
- **Advertising consent defaults to denied**: `PremiumLocalState.adConsentState` is `unknown` / `granted` / `denied`; `unknown` and `denied` both block ad scripts and ad network requests. Enabling Premium Mode does not grant ad consent. The AdSense integration is enabled (`ADS_ENABLED=true`) so Google can detect and review the site, but zero slot IDs are published, so `probeAvailability` fails closed with `config_missing` before any script or network work. No `adsbygoogle.js` request is made.
- **No analytics/tracking SDKs** are present in the current client source.

## Retention & Deletion Evidence
- `account_lifecycle_events` are pruned in bounded, idempotent batches after a proposed 90-day retention period (`ACCOUNT_LIFECYCLE_RETENTION_MS`), pending legal/business approval. Deletion receipts and deleted `users` tombstones are retained separately for a proposed 365 days (`DELETED_ACCOUNT_TOMBSTONE_RETENTION_MS`) and then removed by `pruneDeletedAccountTombstones`; this period also requires approval.
- Account deletion receipts distinguish revocation, user-data deletion request, completed synchronous D1 hard-delete, pending Cloudflare backup window, and preserved local workspace data. A receipt never claims that platform backups were physically purged.

## Input Validation & Safe Rendering
- All domain mutations (habits, goals, tasks, challenges) and backup imports are validated with Zod (`src/domain/schemas.ts`).
- Server-side `/api/ai/generate` and `/api/ai/chat/stream` validate request bodies, allowed MIME types (`image/jpeg`, `image/png`, `image/webp`), and enforce a 5 MB image payload limit.
- AI Markdown responses render through `MarkdownView` using pure React elements—zero `dangerouslySetInnerHTML`, zero raw HTML injection.

## Camera & User Privacy
- Posture & Ergonomics mirror runs strictly in-browser (`navigator.mediaDevices.getUserMedia`) and never transmits video frames.
- Controlled AI context privacy toggles (`preferences.aiPrivacy`) govern which local categories are summarized when invoking AI features.


## Admin Moderation Endpoints (`/api/admin/*`)

- Every `/api/admin/*` endpoint MUST sit behind **Cloudflare Access with MFA required** in production.
- The Worker verifies `ADMIN_MODERATION_SECRET` using constant-time comparison (fail-closed `503` when unset, `403` when invalid).
- `Cf-Access-Authenticated-User-Email` is trusted ONLY after verifying the signed `Cf-Access-Jwt-Assertion` JWT signature, `iss` (`CF_ACCESS_TEAM_DOMAIN`), and `aud` (`CF_ACCESS_AUD`) against Cloudflare Access JWKS; otherwise the email header is ignored and audit logs record `actor = 'admin-secret'`.
