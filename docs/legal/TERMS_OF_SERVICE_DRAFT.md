# Terms of Service

> **DRAFT — LEGAL REVIEW REQUIRED.** This draft describes the intended product model. It is not legal advice, is not approved by counsel, and must not be published until counsel completes review and all open items below are resolved. This revision records owner-provided decisions and factual U.S. legal research dated 2026-12-03; it does **not** assert legal compliance or approval.

**Effective date of this revision:** December 5, 2026  
**Provider / operator identity:** Individual operator (sole proprietor) operating under the product/website name **Vossan AI**, based in the **State of Texas, United States**.  
**Contact:** `vossan.contact@gmail.com`  
**Governing law / venue:** **State of Texas, United States** (without regard to conflict-of-law principles). Mandatory consumer-protection, privacy, and minor-protection laws in your jurisdiction remain unaffected where applicable. See section 11.

## 1. Service scope and feature-level eligibility

Vossan AI is an independent AI-powered interface and local-first productivity workspace. Vossan AI is not an AI model provider and is not Google, Gemini, or an official partner of any AI provider. Features may include local workspace tools, optional cloud sync, leaderboard, community, and optional third-party AI provider integrations using user-provided credentials or supported server configurations. The service is provided on an as-available basis; uptime, availability, and data durability commitments are not made unless a separate written agreement says otherwise.

Vossan AI does not require a global country, region, or age-band declaration to use its local-first workspace. Eligibility information is requested only where a specific feature genuinely requires it. Vossan AI does not collect dates of birth or any age value, and does not infer your legal jurisdiction from your IP address. Optional cloud accounts, sync, backup, and account deletion retain authentication, isolation, encryption, export, and deletion protections without a global age or region gate. **Stating that Vossan AI collects no age or jurisdiction information is not a statement that it collects no personal information at all:** account, session, device, and structured sync metadata are processed as described in the [Privacy Policy](./PRIVACY_POLICY_DRAFT.md). Section 1.1 addresses children and minors, and section 1.2 records the obligations this document does not claim to resolve. See [Eligibility & Provider Policy](./ELIGIBILITY_AND_PROVIDER_POLICY.md).

### 1.1 Children and minors (ages 13-17)

**Intended Audience (13+).** Vossan AI is designed and operated for users aged **13 and older** and is **not directed to children under 13**. The workspace uses productivity tracking, study/goal planning, and optional progress mechanics (XP, levels, badges, achievements, challenges) appropriate for teen and adult learners. We do not knowingly collect personal information from children under 13.

**Users under 13.** Users under 13 may not create a Vossan AI cloud account or use Free Premium, Paid Premium, Sync, Leaderboard, or Community features. The local-first open-source workspace requires no account and transmits no workspace data to Vossan AI. Because Vossan AI does not collect dates of birth and has not implemented a verifiable parental consent (VPC) mechanism, if Vossan AI obtains actual knowledge that a cloud account holder is under 13, we will disable the account and delete its server-side personal information upon request via `vossan.contact@gmail.com`.

**Minor Accounts (13-17) & Default Non-Personalized Advertising.** Because Vossan AI welcomes users aged 13 and older without collecting dates of birth, **Vossan AI applies youth-protective advertising defaults to every user**:
- **No Behavioral Ad Profiling:** When Free Premium advertising (Google AdSense) is active, Vossan AI defaults to requesting **Non-Personalized Ads only** (`adsbygoogle.requestNonPersonalizedAds = 1` in `src/presentation/components/AdSenseSlot.tsx`). Vossan AI does not sell personal information or enable cross-site behavioral ad targeting.
- **Paid Checkout Age Requirement:** Paid Premium ($0.99/month) requires an age-of-majority self-declaration at Stripe Checkout (or purchase by a parent/guardian where required by applicable law).
- **Provider-Specific AI Rules:** Third-party BYOK AI providers (such as Google Gemini API) enforce their own minimum age (e.g., 18+) and regional rules independently of Vossan AI.

Where an age-appropriate design regime applies, it offers a covered business a choice between estimating the age of child users and applying the privacy and data protections afforded to children to **all** consumers (Cal. Civ. Code § 1798.99.31(a)(5)). Because the owner has prohibited age collection, **Vossan AI's stated posture is the second option: minor-directed protections are applied to every user rather than determined user by user.** This posture is the only one available to Vossan AI without new collection, and it is stated here as an intention for counsel to validate, not as a completed implementation. Assembly Bill 2246 (Chapter 187, Statutes of 2026) repeals and re-adds that title effective January 1, 2027; it retains the same age-estimation-or-apply-to-all choice, now cross-referenced to the Digital Age Assurance Act (Cal. Civ. Code §§ 1798.500 et seq.), and adds that **a contract provision entered into by a child or a child's parent or guardian as a result of a design feature of a covered service is voidable at the child's election** — which includes the provisions of a terms-of-service agreement. Vossan AI therefore does not represent that this document is enforceable against a minor in California, and whether its design features fall within that title is a legal question counsel must decide. No such determination has been made, and Vossan AI makes no representation that these Terms satisfy any age-appropriate design statute.

Nothing in these Terms waives, limits, or conditions any statutory right of a minor, a parent, or a guardian, including any right to review or delete personal information, and nothing transfers Vossan AI's legal obligations to a user or guardian. Where a parent or guardian acts for a minor, Vossan AI does not treat an unverified assertion of being a parent or guardian as proof of legal authority to act, and may require evidence of that authority permitted by law. Because Vossan AI does not collect guardian identity, a request that cannot be handled without collecting it is recorded as a conflict below rather than resolved by assumption.

### 1.2 Conflicts these Terms cannot resolve

These are recorded as unresolved conflicts, not as compliance statements. None is closed by the wording above, and each remains tracked under P0-5.

| Conflict | Why contract wording is insufficient |
|---|---|
| Verifiable parental consent (16 C.F.R. § 312.5) requires a consent mechanism and parental identity evidence that the owner has prohibited collecting. | VPC is an operational method; no clause can supply it. |
| The "mixed audience" age-screening pathway (16 C.F.R. § 312.2) is available only where **no** personal information is collected from any visitor before age information is collected. | Vossan AI collects an email address and persistent session and device identifiers at account creation with no preceding age step, so this pathway is presently unavailable. |
| Actual knowledge under COPPA can arise without an age field — from support correspondence, or from a user's own writing in reflections, journal entries, or AI Coach messages. | Declining to ask for age does not prevent actual knowledge from arising and creates no exemption. |
| Whether Vossan AI is "likely to be accessed by children" depends on audience composition and on platform features that exist in source: public profiles, user posts, comments, and reports served by `/api/community/*` and `/api/leaderboard` (`src/server/cloudflare/premiumRoutes.ts`). | Classification is a legal and evidentiary determination; none has been made. |
| Google Gemini API Additional Terms restrict API clients directed toward or likely to be accessed by individuals under 18, while Vossan AI applies no platform age gate and keeps Gemini available behind a per-provider 18+ confirmation. | The restriction belongs to the provider's own terms and cannot be lifted by Vossan AI's Terms; the owner's no-collection constraint leaves the tension unresolved (section 5). |
| The Premium checkout age-of-majority declaration is a self-declaration stored as a boolean attestation (`src/server/cloudflare/billingService.ts:239-245`), not proof of age, and contract capacity rules for minors are set by state law. | A stored self-declaration neither establishes capacity nor displaces the state rules that govern a minor's ability to contract. |

## 2. Plans & Preview Transition

Vossan AI offers three tiers:

- **Free (Local-First Open-Source BYOK) —** free local workspace (`IndexedDB`) and BYOK AI with zero server calls and zero advertising. Client source code is licensed under the **Apache License 2.0**.
- **Free Premium (Ad-Supported, 13+) —** free hosted tier where opting into **non-personalized advertising (Google AdSense)** unlocks **Multi-Device Sync**, **Leaderboard**, and **Community** without paying.
- **Paid Premium (Ad-Free, $0.99/month) —** optional monthly subscription that unlocks **Multi-Device Sync**, **Leaderboard**, and **Community** with zero advertising.

**Preview-to-AdSense Transition:** While Google AdSense site review is pending, `PREVIEW_PREMIUM_FREE_FOR_ALL=true` allows opted-in Free Premium users to access Sync, Leaderboard, and Community at no charge and with no live ads served. **Once Google AdSense approves the site and ad slot IDs (`VITE_ADSENSE_SLOT_*`) are published, opted-in Free Premium users will automatically begin seeing non-personalized ads.** You may opt out at any time by disabling Free Premium Mode (returning to ad-free Local-First BYOK) or upgrading to Paid Premium ($0.99/month, ad-free).

## 3. User responsibilities

You are responsible for providing accurate information when a specific feature requests it (for example, a provider-specific eligibility declaration or the Premium age-of-majority declaration), for maintaining access to your device and browser storage, and for safeguarding your API keys, passwords, recovery keys, and devices. Do not use the service to violate law, infringe rights, harass others, upload malicious content, or attempt to bypass security, eligibility, or consent controls. Where you are a parent or guardian supervising a minor's use, that supervision does not transfer Vossan AI's own legal obligations to you, and does not by itself establish your legal authority to act for that minor (section 1.1).

## 4. Account security

Account security depends on your credentials and device security. Cloud sessions may be revoked, devices may be removed, and recovery may require a user-held Recovery Key. If you lose all enrolled devices and your Recovery Key, encrypted cloud data may be unrecoverable. Vossan AI cannot decrypt E2EE payloads.

## 5. AI-generated content and third-party providers

AI outputs may be inaccurate, incomplete, or inappropriate and are not professional medical, legal, financial, or mental-health advice. AI features depend on third-party providers with independent eligibility rules. Each provider enforces its own terms, minimum age, regional rules, and client restrictions. Google Gemini API requires API users to be 18 or older and is subject to Google's regional restrictions; Vossan AI asks for a Gemini-specific confirmation and does not verify Google account age. Custom OpenAI-compatible providers are governed by their own terms and remain restricted unless Vossan AI has verified the provider's rules; a local declaration alone does not establish eligibility. Third-party AI data-sharing disclosure consent is also required before transmission. Context-selection controls do not guarantee removal of all personal information.

**Unresolved provider tension (recorded, not resolved).** The Gemini API Additional Terms also restrict API *clients* that are directed toward or likely to be accessed by individuals under 18, and that restriction is not lifted by a per-user confirmation or by these Terms. Vossan AI applies no platform-wide age gate, so whether the deployed service is "likely to be accessed by individuals under 18" is a legal question the owner's no-collection constraint leaves open. See section 1.2 and P0-8 in `docs/RELEASE_BLOCKER_REGISTER.md`.

## 6. Data export and deletion

Local data can be exported or reset from Data Management. Cloud account deletion revokes sessions/devices and deletes application-level D1 data, while Cloudflare backup windows may retain residual copies until platform recovery expires. Local workspace data is preserved unless you separately reset it. See the Privacy Policy and Data Retention & Deletion draft.

## 7. Suspension and termination

We may suspend or terminate access for security, abuse, legal, or operational reasons. You may stop using the service at any time and may delete your cloud account. Provisions that by nature should survive termination (for example disclaimers, liability limits, and dispute terms) survive.

## 8. Intellectual property

The service software, branding, and original content are owned by Vossan AI (an unregistered public-facing product and website name) or its licensors. You retain rights in your own content. You grant only the limited rights needed to operate features you enable. Open-source dependencies remain subject to their licenses; see the repository notices and dependency licenses.

## 9. Disclaimers and liability

TO THE MAXIMUM EXTENT PERMITTED BY LAW, THE SERVICE IS PROVIDED “AS IS” AND “AS AVAILABLE” WITHOUT WARRANTIES. LIABILITY LIMITATIONS, EXCLUSIONS, AND ANY MANDATORY CONSUMER RIGHTS MUST BE DRAFTED AND APPROVED BY COUNSEL FOR THE RELEVANT JURISDICTIONS.

## 10. Paid Subscription (Paid Premium — $0.99/month)

Paid Premium pays solely for Vossan AI's hosted ad-free Sync, Leaderboard, and Community services. The open-source local-first client remains free under Apache License 2.0, and third-party BYOK AI provider usage charges remain separate and billed directly by your chosen AI provider.

- **Price & Billing Cycle:** **$0.99 USD per month**, billed monthly in advance via **Stripe Checkout**.
- **Auto-Renewal:** Your subscription **automatically renews** each month at $0.99 USD (plus applicable taxes) unless you cancel before the end of your current billing period. We will provide clear advance notice before any price change takes effect.
- **Easy Cancellation:** You may cancel at any time—without penalty or friction—using the in-app **Manage Billing (Stripe Billing Portal)** button or by emailing `vossan.contact@gmail.com`. Cancellation stops future charges and takes effect at the end of your current paid billing period.
- **Entitlement Timing:** Ad-free Paid Premium activates automatically upon verified Stripe webhook confirmation and remains active through the end of your paid billing period. If a renewal payment fails, Stripe may retry according to its dunning schedule before downgrading the account.
- **Refunds & Statutory Withdrawal Rights:** Monthly subscription charges are generally non-refundable once a billing cycle begins, except: (a) where a mandatory statutory refund or withdrawal right applies in your jurisdiction (including applicable EU/UK consumer withdrawal rights unless expressly waived for immediate digital performance); (b) in cases of duplicate billing or verified technical error; or (c) as approved in good faith by contacting `vossan.contact@gmail.com` within 7 days of charge.
- **Taxes & Chargebacks:** Applicable sales tax, VAT, or GST is calculated and collected by Stripe at checkout where required. Before initiating a card chargeback, please contact `vossan.contact@gmail.com` so we can resolve billing issues promptly; fraudulent chargebacks may result in suspension of hosted account features.
- **Age of Majority:** Before checkout, you must confirm that you have reached the age of majority in your jurisdiction (or have a parent/guardian complete checkout where required by law).

## 11. Governing law and disputes

These Terms and any dispute arising out of or relating to the service are governed by the laws of the **State of Texas, United States**, without regard to its conflict-of-law rules. Any judicial proceeding that cannot be resolved informally via `vossan.contact@gmail.com` shall be brought in the state or federal courts located in the **State of Texas**, and you and Vossan AI consent to personal jurisdiction and venue in those courts.

**Preservation of mandatory statutory rights:** Nothing in this section overrides mandatory consumer-protection, data-privacy, automatic-renewal, or minor-protection statutes that apply independently to you in your home jurisdiction.

## 12. Changes and contact

Terms may be updated with a new effective date once counsel approves selection. Contact: `vossan.contact@gmail.com`.
