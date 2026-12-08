/**
 * US-First Fail-Closed Launch Region Policy (L0 Domain).
 *
 * - Blocked set (32 ISO-3166-1 alpha-2 codes): EU27 + EEA EFTA (IS, LI, NO) + GB + CH.
 * - Teen segment additionally blocks AU (Australia).
 * - Unknown / empty / 'XX' / Tor ('T1') are treated as blocked (fail-closed).
 * - Local-first offline workspace remains 100% open globally.
 */

export const TRUSTED_COUNTRY_HEADER = 'X-Vossan-Country';

export const BLOCKED_LAUNCH_COUNTRIES: ReadonlySet<string> = new Set([
  // EU27
  'AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR',
  'DE', 'GR', 'HU', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL',
  'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE',
  // EEA EFTA
  'IS', 'LI', 'NO',
  // UK & Switzerland
  'GB', 'CH',
]);

export const TEEN_EXTRA_BLOCKED_COUNTRIES: ReadonlySet<string> = new Set([
  'AU',
]);

export interface RegionPolicyFlags {
  readonly allowEeaUkCloud?: boolean;
  readonly allowEeaUkCommunity?: boolean;
  readonly certifiedCmpActive?: boolean;
}

export interface RegionStatus {
  readonly country: string;
  readonly restricted: boolean;
  readonly teenCommunityRestricted: boolean;
  readonly cloudAllowed: boolean;
  readonly communityAllowed: boolean;
  readonly teenCommunityAllowed: boolean;
  readonly adsAllowed: boolean;
  readonly geminiAllowed: boolean;
}

export function normalizeCountryCode(raw: string | null | undefined): string {
  if (!raw || typeof raw !== 'string') return 'XX';
  const cleaned = raw.trim().toUpperCase();
  if (!/^[A-Z0-9]{2}$/.test(cleaned)) return 'XX';
  return cleaned;
}

export function isUnknownOrBlockedCountry(countryCode: string): boolean {
  if (!countryCode || countryCode === 'XX' || countryCode === 'T1') {
    return true;
  }
  return BLOCKED_LAUNCH_COUNTRIES.has(countryCode);
}

export function evaluateRegionStatus(
  rawCountry: string | null | undefined,
  flags?: RegionPolicyFlags,
): RegionStatus {
  const country = normalizeCountryCode(rawCountry);
  const restricted = isUnknownOrBlockedCountry(country);
  const teenCommunityRestricted = restricted || TEEN_EXTRA_BLOCKED_COUNTRIES.has(country);

  const allowEeaUkCloud = Boolean(flags?.allowEeaUkCloud);
  const allowEeaUkCommunity = Boolean(flags?.allowEeaUkCommunity);
  const certifiedCmpActive = Boolean(flags?.certifiedCmpActive);

  return {
    country,
    restricted,
    teenCommunityRestricted,
    cloudAllowed: !restricted || allowEeaUkCloud,
    communityAllowed: !restricted || allowEeaUkCommunity,
    teenCommunityAllowed: !teenCommunityRestricted || allowEeaUkCommunity,
    adsAllowed: !restricted || certifiedCmpActive,
    geminiAllowed: !restricted,
  };
}
