# UK Online Safety Act — Illegal Content Risk Assessment (Pre-Expansion Record)
Last updated: December 2026

- **Current Launch Posture:** UK (`GB`) is fail-closed blocked at the Cloudflare Pages/Worker boundary for cloud accounts, sync, hosted Community, ads, and Gemini BYOK (`ALLOW_EEA_UK_CLOUD=false`, `ALLOW_EEA_UK_COMMUNITY=false`). Local-first offline use involves zero user-to-user interaction.
- **Controls Ready Prior to Any Future UK Expansion:** Age-segmented text-only Community (no images, no links, no DMs), normalized evasion-resistant safety filters, 1-tap Report & Block, brigading protection, soft-hide + 1-year `legal_hold`, NCMEC reporting runbook, and 4-step strike ladder with human appeals.
