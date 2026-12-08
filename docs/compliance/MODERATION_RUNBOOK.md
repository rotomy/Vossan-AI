# Vossan AI Moderation, Emergency & Law Enforcement Runbook
Last updated: December 2026

## 1. Admin Access Security
- All `/api/admin/*` endpoints require `ADMIN_MODERATION_SECRET` AND must sit behind Cloudflare Access with MFA enforced (`CF_ACCESS_TEAM_DOMAIN` + `CF_ACCESS_AUD`).
- Verified `Cf-Access-Jwt-Assertion` JWTs attribute actions to the verified moderator email; unverified email headers are ignored (`actor = 'admin-secret'`).

## 2. Imminent-Harm & Self-Harm Emergencies
- Reports involving credible threats to life or self-harm with a stated plan enter the **urgent queue**.
- The reporting UI immediately displays crisis resources (988 Suicide & Crisis Lifeline, Crisis Text Line HOME to 741741, 911).
- For credible imminent threats to life or safety, contact local emergency services or submit an emergency tip to the FBI (`tips.fbi.gov`) disclosing only the minimum necessary data (account email, timestamps, relevant post text).

## 3. Severe Violations (Immediate Permanent Ban)
- CSAM or sexual content involving minors, sexual content aimed at a teen-segment user, credible threats of violence, or doxxing skip the strike ladder: immediate permanent ban + `legal_hold = 1` + urgent queue + NCMEC procedure (`docs/compliance/CSAM_NCMEC_reporting_procedure.md`).

## 4. Law Enforcement & Legal Data Requests
- Accepted only via `vossan.contact@gmail.com` with subject `[LEGAL REQUEST]`.
- Require valid legal process (subpoena, court order, warrant) except for verified emergency disclosure requests.
- Log every incoming legal request, legal basis, reviewer, and disclosure in the moderation audit trail.
