# Vossan AI Incident & Breach Response Plan
Last updated: December 2026

## 1. Triage & Containment (0-4 hours)
1. Identify affected systems (Cloudflare Worker, D1 database, Pages, Durable Objects, or admin credentials).
2. Rotate compromised secrets (`ADMIN_MODERATION_SECRET`, `CSRF_SIGNING_SECRET`, `SESSION_ENCRYPTION_KEY`) and revoke active sessions if session tokens are exposed.
3. Preserve logs and forensic snapshots with `legal_hold = 1` where applicable.

## 2. Scope Assessment (4-24 hours)
1. Determine whether unencrypted personal information (emails, synced records, moderation logs) was accessed or exfiltrated.
2. Note: local-first IndexedDB workspaces and client-side E2EE ciphertext without recovery keys remain protected on-device.

## 3. Notification (US State Breach Laws)
1. Notify affected users without unreasonable delay and within the strictest applicable US state deadline (e.g., 30-45 days).
2. Notify applicable State Attorneys General when statutory thresholds are met.
3. Send user notices from `vossan.contact@gmail.com` detailing what happened, what data was involved, steps taken, and protective actions users can take.

## 4. Post-Mortem
Document root cause, timeline, and structural fixes (automated tests, stricter CSP/Access rules) within 7 days of containment.
