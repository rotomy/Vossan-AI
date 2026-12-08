# Vossan AI — Owner Pre-Launch Non-Code Checklist
Last updated: December 2026

Complete these operator tasks before opening public US launch:

- [ ] **LLC Formation & Legal Entity:** Form operator LLC and replace `TODO_OPERATOR: LLC legal name` in `src/domain/legalConsent.ts` and Terms of Service.
- [ ] **DMCA Designated Agent Registration ($6):** Register Designated Agent with the US Copyright Office (`copyright.gov/dmca-directory/`) and replace `TODO_OPERATOR: fill after Copyright Office registration` in `/legal/copyright`.
- [ ] **NCMEC ESP Registration:** Register Vossan AI as an Electronic Service Provider (ESP) with NCMEC CyberTipline.
- [ ] **Google AdSense Sensitive Categories:** In AdSense Blocking Controls, block sensitive categories including weight-loss, dieting, dating, alcohol, and gambling; confirm Non-Personalized Ads default.
- [ ] **Custom Domain & Abuse Inbox (48h SLA):** Configure production domain, verify `vossan.contact@gmail.com` monitoring for `[ABUSE]`, `[TAKEDOWN]`, `[APPEAL]`, `[PARENT REQUEST]`, and `[LEGAL REQUEST]` with a 48-hour response target.
- [ ] **Cloudflare Access + MFA on `/api/admin/*`:** Put `/api/admin/*` behind Cloudflare Access with MFA required; set `ADMIN_MODERATION_SECRET`, `CF_ACCESS_TEAM_DOMAIN`, and `CF_ACCESS_AUD` in Worker secrets/vars.
- [ ] **Counsel Review:** Review finalized Terms, Privacy Policy, Consumer Health Data Privacy Policy, Copyright/DMCA Policy, Community Guidelines, and Google Gemini API consumer/under-18 Terms posture with qualified legal counsel.
