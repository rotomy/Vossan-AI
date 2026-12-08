/**
 * Neutral Age-Band Resolution & Auto-Graduation Domain Logic (L0 Domain).
 *
 * Privacy-by-design invariants:
 * - Full date of birth is never persisted.
 * - Only `age_band` ('13_15' | '16_17' | '18_plus') and, for minors only, `turns_18_month` ('YYYY-MM') are stored.
 * - Once an account reaches 18+, `turns_18_month` is automatically cleared to `null`.
 * - `turns_16_month` is derived dynamically as `turns_18_month - 24 months` so accounts auto-graduate
 *   `13_15 -> 16_17 -> 18_plus` without storing full DOB.
 */

export type AgeBand = '13_15' | '16_17' | '18_plus';
export type CommunitySegment = 'teen' | 'adult';

export const SIGNUP_AGE_BLOCKED_STORAGE_KEY = 'vossan_signup_age_blocked';

export interface ResolvedAgeBand {
  readonly ageBand: AgeBand;
  readonly turns18Month: string | null;
}

export type AgeBandResolutionResult = 'under_13' | 'invalid' | ResolvedAgeBand;

export interface EffectiveAgeBandResult {
  readonly ageBand: AgeBand;
  readonly turns18Month: string | null;
  readonly graduated: boolean;
}

export function resolveAgeBand(
  birthYear: unknown,
  birthMonth: unknown,
  nowDate: Date = new Date(),
): AgeBandResolutionResult {
  if (
    typeof birthYear !== 'number' ||
    typeof birthMonth !== 'number' ||
    !Number.isInteger(birthYear) ||
    !Number.isInteger(birthMonth)
  ) {
    return 'invalid';
  }

  const nowYear = nowDate.getUTCFullYear();
  const nowMonth = nowDate.getUTCMonth() + 1;

  if (birthMonth < 1 || birthMonth > 12) return 'invalid';
  if (birthYear < 1900 || birthYear > nowYear) return 'invalid';
  if (birthYear === nowYear && birthMonth > nowMonth) return 'invalid';

  const ageMonths = (nowYear - birthYear) * 12 + (nowMonth - birthMonth);

  if (ageMonths < 13 * 12) {
    return 'under_13';
  }

  if (ageMonths >= 18 * 12) {
    return {
      ageBand: '18_plus',
      turns18Month: null,
    };
  }

  const turns18Month = `${birthYear + 18}-${String(birthMonth).padStart(2, '0')}`;
  if (ageMonths >= 16 * 12) {
    return {
      ageBand: '16_17',
      turns18Month,
    };
  }

  return {
    ageBand: '13_15',
    turns18Month,
  };
}

export function getEffectiveAgeBand(
  user: {
    readonly ageBand?: AgeBand | null;
    readonly turns18Month?: string | null;
  },
  nowDate: Date = new Date(),
): EffectiveAgeBandResult {
  const storedBand: AgeBand = user.ageBand ?? '18_plus';
  const storedTurns18 = user.turns18Month ?? null;

  if (storedBand === '18_plus') {
    return {
      ageBand: '18_plus',
      turns18Month: null,
      graduated: storedTurns18 !== null,
    };
  }

  if (!storedTurns18 || !/^\d{4}-(0[1-9]|1[0-2])$/.test(storedTurns18)) {
    return {
      ageBand: storedBand,
      turns18Month: storedTurns18,
      graduated: false,
    };
  }

  const [t18YearStr, t18MonthStr] = storedTurns18.split('-');
  const t18Year = Number(t18YearStr);
  const t18Month = Number(t18MonthStr);
  const nowYear = nowDate.getUTCFullYear();
  const nowMonth = nowDate.getUTCMonth() + 1;

  const monthsUntil18 = (t18Year - nowYear) * 12 + (t18Month - nowMonth);

  if (monthsUntil18 <= 0) {
    return {
      ageBand: '18_plus',
      turns18Month: null,
      graduated: true,
    };
  }

  if (monthsUntil18 <= 24) {
    return {
      ageBand: '16_17',
      turns18Month: storedTurns18,
      graduated: storedBand === '13_15',
    };
  }

  return {
    ageBand: '13_15',
    turns18Month: storedTurns18,
    graduated: false,
  };
}

export function getCommunitySegmentForAgeBand(ageBand: AgeBand): CommunitySegment {
  return ageBand === '18_plus' ? 'adult' : 'teen';
}

export function isMinorAgeBand(ageBand: AgeBand | null | undefined): boolean {
  return ageBand === '13_15' || ageBand === '16_17';
}

export function isHealthDataSyncHardBlocked(ageBand: AgeBand | null | undefined): boolean {
  return ageBand === '13_15';
}

/**
 * Default leaderboard visibility by age band:
 * - `13_15` defaults to hidden (opted out) and can explicitly opt in.
 * - `16_17` and `18_plus` default to visible (nickname-only) with a one-tap hide toggle.
 */
export function getDefaultLeaderboardOptIn(ageBand: AgeBand): boolean {
  return ageBand !== '13_15';
}
