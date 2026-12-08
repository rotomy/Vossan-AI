/**
 * Premium Mode Domain Contracts — Auth, Devices, Sync DTOs, Leaderboard, Community,
 * and Future Payment/Subscription Integration Boundaries (L0 Domain).
 *
 * Pure TypeScript: ZERO React, Dexie, D1, Cloudflare, or network dependencies.
 */

import type {
  AccountDeletionReceipt,
  AccountLifecycleStatus,
  ServerSyncRecord,
  SyncConflictRecord,
  SyncCursor,
  SyncEntityType,
  SyncMutationEnvelope,
} from './syncContracts';
import type { DaySessionRecord, XPRewardRecord } from './types';

/** Maximum structured cloud backup payload accepted by the client and server. */
export const MAX_CLOUD_BACKUP_BYTES = 2 * 1024 * 1024;

/** Highest backup envelope schema version this build can safely restore. */
export const MAX_SUPPORTED_BACKUP_SCHEMA_VERSION = 7;

/* -------------------------------------------------------------------------- */
/* Future Payment & Subscription Integration Boundary                         */
/* -------------------------------------------------------------------------- */

export type SubscriptionStatus =
  | 'none'
  | 'preview_free'
  | 'active'
  | 'past_due'
  | 'canceled'
  | 'expired';

export type SubscriptionLifecycleEventType =
  | 'subscription_created'
  | 'subscription_renewed'
  | 'subscription_canceled'
  | 'subscription_expired'
  | 'entitlement_revoked';

export interface ServerEntitlementSnapshot {
  readonly accountIdHash: string;
  /** Strictly server-verified paid subscription entitlement. Never set by client toggle. */
  readonly hasPremiumEntitlement: boolean;
  readonly subscriptionStatus: SubscriptionStatus;
  readonly previewModeFreeForAll: boolean;
  readonly provider: string | null;
  readonly currentPeriodEndIso: string | null;
  readonly cancelAtPeriodEnd?: boolean;
  readonly billingInterval?: 'month' | null;
  readonly verifiedAtIso: string;
}

export interface BillingPublicConfig {
  readonly provider: string | null;
  readonly available: boolean;
  readonly billingInterval: 'month';
  readonly currency: string | null;
  readonly displayPrice: string | null;
  readonly productIdConfigured: boolean;
  readonly priceIdConfigured: boolean;
  readonly portalSupported: boolean;
  readonly unavailableReason: string | null;
}

export interface CloudBackupMetadata {
  readonly backupId: string;
  readonly deviceId: string;
  readonly backupType: 'initial' | 'incremental';
  readonly parentBackupId: string | null;
  readonly backupVersion: number;
  readonly schemaVersion: number;
  readonly syncEpoch: number;
  readonly checksumSha256: string;
  readonly encrypted: boolean;
  readonly entityCounts: Record<string, number>;
  readonly byteSize: number;
  readonly createdAtIso: string;
}

export interface CloudBackupRestorePayload extends CloudBackupMetadata {
  readonly integrityVerified: boolean;
  readonly payload: Record<string, unknown>;
}

export interface SubscriptionLifecycleEvent {
  readonly eventId: string;
  readonly provider: string;
  readonly type: SubscriptionLifecycleEventType;
  readonly accountIdHash: string;
  readonly providerSubscriptionId?: string;
  readonly currentPeriodEndIso?: string;
  readonly occurredAtIso: string;
  readonly signatureVerified: boolean;
}

export interface PaymentProviderPort {
  readonly providerId: string;
  readonly configured: boolean;
  createCheckoutSession(params: {
    userId: string;
    accountIdHash: string;
    returnUrl: string;
  }): Promise<{ checkoutUrl: string }>;
  createBillingPortalSession(params: {
    userId: string;
    accountIdHash: string;
    returnUrl: string;
  }): Promise<{ portalUrl: string }>;
  verifyAndParseWebhook(params: {
    rawBody: string;
    signatureHeader: string;
  }): Promise<SubscriptionLifecycleEvent>;
}

export interface EntitlementStorePort {
  getEntitlement(userId: string): Promise<ServerEntitlementSnapshot | null>;
  applyVerifiedLifecycleEvent(event: SubscriptionLifecycleEvent): Promise<ServerEntitlementSnapshot>;
}

/* -------------------------------------------------------------------------- */
/* Account Identity & Device Management                                       */
/* -------------------------------------------------------------------------- */

export type DevicePlatform = 'web' | 'pwa_desktop' | 'pwa_mobile';

import type { AgeBand } from './ageBand';

export interface AuthenticatedAccount {
  readonly userId: string;
  readonly accountIdHash: string;
  readonly email: string;
  readonly emailVerifiedAtIso?: string | null;
  readonly displayName: string;
  readonly handle: string;
  readonly publicBio: string;
  readonly equippedBadgeId: string | null;
  readonly status: AccountLifecycleStatus;
  readonly syncEpoch: number;
  readonly hasPremiumEntitlement: boolean;
  readonly subscriptionStatus: SubscriptionStatus;
  readonly createdAtIso: string;
  readonly ageBand?: AgeBand;
  readonly healthDataSyncConsented?: boolean;
  readonly leaderboardOptedIn?: boolean;
}

export interface DeviceRevokeResponse {
  readonly revoked: boolean;
  readonly alreadyRevoked?: boolean;
  readonly rotationRequired?: boolean;
  readonly deviceId: string;
}

export type EmailDeliveryUiState =
  | 'idle'
  | 'requested'
  | 'pending'
  | 'verified'
  | 'recovery_requested'
  | 'unavailable';

/**
 * Explicitly controlled public profile fields.
 * NEVER includes email, reflections, AI Coach history, or private workspace records.
 */
export interface PublicCommunityProfile {
  readonly userId: string;
  readonly handle: string;
  readonly displayName: string;
  readonly bio: string;
  readonly level: number;
  readonly title: string;
  readonly equippedBadgeId: string | null;
  readonly verifiedXp: number;
  readonly joinedAtIso: string;
  readonly postCount?: number;
}

export interface RegisteredDeviceInfo {
  readonly deviceId: string;
  readonly label: string;
  readonly platform: DevicePlatform;
  readonly registeredAtIso: string;
  readonly lastSeenAtIso: string;
  readonly lastSyncAtIso: string | null;
  readonly revokedAtIso: string | null;
  readonly isCurrentDevice?: boolean;
}

/* -------------------------------------------------------------------------- */
/* Multi-Device Sync Wire Contracts                                           */
/* -------------------------------------------------------------------------- */

export interface SyncConsentFlags {
  readonly multiDeviceSyncEnabled: boolean;
  readonly syncReflections: boolean;
  readonly syncCoachHistory: boolean;
}

export interface SyncPushAcceptedItem {
  readonly mutationId: string;
  readonly entityType: SyncEntityType;
  readonly entityId: string;
  readonly version: number;
  readonly serverSeq: number;
}

export interface SyncPushConflictItem {
  readonly conflict: SyncConflictRecord;
  readonly serverRecord?: ServerSyncRecord;
}

export interface SyncPushResponse {
  readonly accepted: readonly SyncPushAcceptedItem[];
  readonly duplicateMutationIds: readonly string[];
  /** Deterministic metadata for already-applied duplicate mutations (backward-compatible extension) */
  readonly replayed?: readonly SyncPushAcceptedItem[];
  readonly conflicts: readonly SyncPushConflictItem[];
  readonly cursor: SyncCursor;
  readonly syncEpoch: number;
}

export interface LocalSyncConflictEntry {
  readonly id: string;
  readonly entityType: SyncEntityType;
  readonly entityId: string;
  readonly localPayload: Record<string, unknown> | null;
  readonly serverRecord: ServerSyncRecord;
  readonly conflict: SyncConflictRecord;
  readonly detectedAtIso: string;
}

export interface SyncStatusSummary {
  readonly authenticated: boolean;
  readonly syncEnabled: boolean;
  readonly syncEpoch: number;
  readonly lastServerSeq: number;
  readonly lastSyncedAtIso: string | null;
  readonly pendingOutboxCount: number;
  readonly unresolvedConflictCount: number;
  readonly state: 'local_only' | 'idle' | 'syncing' | 'error' | 'conflict';
  readonly lastError: string | null;
}

export interface AuthenticatedSessionInfo {
  readonly sessionIdPrefix: string;
  readonly deviceId: string | null;
  readonly createdAtIso: string;
  readonly expiresAtIso: string;
  readonly lastSeenAtIso: string;
  readonly revokedAtIso: string | null;
  readonly isCurrentSession: boolean;
}

export interface CloudAccountExportE2eeMetadata {
  readonly initialized: boolean;
  readonly currentKeyVersion: number;
  readonly rotationRequired: boolean;
  readonly hasRecoveryBlob: boolean;
  readonly encryptedSensitiveRecordCount: number;
  readonly sensitivePayloadNote: string;
}

export interface CloudAccountExportManifest {
  readonly format: 'vossan-cloud-account-export';
  readonly version: 1;
  readonly generatedAtIso: string;
  readonly included: readonly string[];
  readonly excluded: readonly string[];
  readonly counts: Record<string, number>;
  readonly sensitiveDataHandling: string;
}

export interface CloudAccountExportPayload {
  readonly exportedAtIso: string;
  readonly manifest: CloudAccountExportManifest;
  readonly account: AuthenticatedAccount;
  readonly devices: readonly RegisteredDeviceInfo[];
  readonly syncRecords: readonly ServerSyncRecord[];
  readonly xpLedgerEntries: readonly XPRewardRecord[];
  readonly daySessions: readonly DaySessionRecord[];
  readonly communityPosts: readonly CommunityPostRecord[];
  readonly communityComments: readonly CommunityCommentRecord[];
  readonly e2eeMetadata?: CloudAccountExportE2eeMetadata;
}

export type AccountDeletionResponse = AccountDeletionReceipt;

/* -------------------------------------------------------------------------- */
/* Premium Leaderboard Contracts                                              */
/* -------------------------------------------------------------------------- */

export type LeaderboardPeriod = 'weekly' | 'monthly' | 'all_time';

export const LEADERBOARD_TIE_BREAKER_RULE =
  'Ranked by verified period XP (descending), then all-time verified XP (descending), then committed reward count (descending), then earliest commit timestamp (ascending).';

export interface LeaderboardEntry {
  readonly rank: number;
  readonly userId: string;
  readonly handle: string;
  readonly displayName: string;
  readonly level: number;
  readonly title: string;
  readonly equippedBadgeId: string | null;
  readonly periodXp: number;
  readonly verifiedXp: number;
  readonly committedRewardCount: number;
  readonly lastCommittedAtIso: string | null;
}

export interface LeaderboardPageResponse {
  readonly period: LeaderboardPeriod;
  readonly periodKey: string;
  readonly tieBreakerRule: string;
  readonly page: number;
  readonly pageSize: number;
  readonly totalEntries: number;
  readonly hasMore: boolean;
  readonly entries: readonly LeaderboardEntry[];
  readonly currentUserEntry: LeaderboardEntry | null;
}

/* -------------------------------------------------------------------------- */
/* Premium Community Contracts                                                */
/* -------------------------------------------------------------------------- */

export type CommunityPostCategory =
  | 'milestone'
  | 'habit_tip'
  | 'reflection_prompt'
  | 'accountability'
  | 'question';

export type CommunityReportReason =
  | 'spam'
  | 'harassment'
  | 'inappropriate'
  | 'misinformation'
  | 'other';

export interface CommunityPostRecord {
  readonly id: string;
  readonly author: PublicCommunityProfile;
  readonly category: CommunityPostCategory;
  readonly title: string;
  readonly body: string;
  readonly status: 'active' | 'hidden_by_moderation';
  readonly commentCount: number;
  readonly isOwnPost: boolean;
  readonly edited: boolean;
  readonly createdAtIso: string;
  readonly updatedAtIso: string;
}

export interface CommunityCommentRecord {
  readonly id: string;
  readonly postId: string;
  readonly author: PublicCommunityProfile;
  readonly body: string;
  readonly status: 'active' | 'hidden_by_moderation';
  readonly isOwnComment: boolean;
  readonly edited: boolean;
  readonly createdAtIso: string;
  readonly updatedAtIso: string;
}

export interface CommunityFeedResponse {
  readonly page: number;
  readonly pageSize: number;
  readonly totalCount: number;
  readonly hasMore: boolean;
  readonly posts: readonly CommunityPostRecord[];
}

export interface CommunityPostDetailResponse {
  readonly post: CommunityPostRecord;
  readonly comments: readonly CommunityCommentRecord[];
  readonly commentsPage: number;
  readonly commentsPageSize: number;
  readonly commentsHasMore: boolean;
}

/* -------------------------------------------------------------------------- */
/* Pure Domain Validation & XP Ledger Integrity Helpers                       */
/* -------------------------------------------------------------------------- */

export const PREMIUM_VALIDATION_LIMITS = {
  maxPostTitleLength: 140,
  minPostTitleLength: 3,
  maxPostBodyLength: 3_000,
  minPostBodyLength: 5,
  maxCommentBodyLength: 1_200,
  minCommentBodyLength: 1,
  maxReportDetailsLength: 500,
  maxSingleXpRewardAmount: 500,
  maxLeaderboardPageSize: 50,
  maxCommunityPageSize: 30,
  autoHideReportThreshold: 3,
} as const;

const DISALLOWED_ABUSE_PATTERNS: readonly RegExp[] = [
  /https?:\/\/[^\s]+(?:\s+https?:\/\/[^\s]+){3,}/i, // Link-spam flood (4+ URLs)
  /(.)\1{24,}/, // Repeated character flood
];

export function checkCommunityContentModeration(text: string): { allowed: boolean; reason?: string } {
  const trimmed = text.trim();
  if (!trimmed) {
    return { allowed: false, reason: 'Content cannot be empty.' };
  }
  for (const pattern of DISALLOWED_ABUSE_PATTERNS) {
    if (pattern.test(trimmed)) {
      return {
        allowed: false,
        reason: 'Content triggered automated spam/abuse filtering. Please revise and try again.',
      };
    }
  }
  return { allowed: true };
}

/**
 * Validates an incoming XP ledger sync mutation payload before allowing it into
 * the server-side `xp_ledger_entries` mirror used by the leaderboard.
 */
export function validateXpLedgerSyncPayload(
  payload: Record<string, unknown> | undefined,
): { valid: boolean; error?: string; normalized?: XPRewardRecord } {
  if (!payload || typeof payload !== 'object') {
    return { valid: false, error: 'Missing XP ledger payload.' };
  }
  const id = typeof payload.id === 'string' ? payload.id.trim() : '';
  const idempotencyKey = typeof payload.idempotencyKey === 'string' ? payload.idempotencyKey.trim() : '';
  const sourceType = typeof payload.sourceType === 'string' ? payload.sourceType.trim() : '';
  const sourceEntityId = typeof payload.sourceEntityId === 'string' ? payload.sourceEntityId.trim() : '';
  const sessionDayId = typeof payload.sessionDayId === 'string' ? payload.sessionDayId.trim() : '';
  const xpAmount = typeof payload.xpAmount === 'number' ? payload.xpAmount : NaN;
  const status = payload.status;
  const createdAt = typeof payload.createdAt === 'string' ? payload.createdAt : '';

  if (!id || !idempotencyKey || !sourceType || !sourceEntityId) {
    return { valid: false, error: 'XP ledger entry missing required identity fields.' };
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(sessionDayId)) {
    return { valid: false, error: 'Invalid sessionDayId format.' };
  }
  if (!Number.isInteger(xpAmount) || xpAmount < 0 || xpAmount > PREMIUM_VALIDATION_LIMITS.maxSingleXpRewardAmount) {
    return {
      valid: false,
      error: `xpAmount must be an integer between 0 and ${PREMIUM_VALIDATION_LIMITS.maxSingleXpRewardAmount}.`,
    };
  }
  if (status !== 'pending' && status !== 'committed' && status !== 'reversed') {
    return { valid: false, error: 'Invalid XP reward status.' };
  }
  if (!createdAt || Number.isNaN(Date.parse(createdAt))) {
    return { valid: false, error: 'Invalid createdAt timestamp.' };
  }

  return {
    valid: true,
    normalized: {
      id,
      idempotencyKey,
      sourceType: sourceType as XPRewardRecord['sourceType'],
      sourceEntityId,
      sessionDayId,
      xpAmount,
      status,
      label: typeof payload.label === 'string' ? payload.label.slice(0, 160) : '',
      reversible: Boolean(payload.reversible),
      createdAt,
      updatedAt: typeof payload.updatedAt === 'string' ? payload.updatedAt : createdAt,
      committedAt: typeof payload.committedAt === 'string' ? payload.committedAt : undefined,
      reversedAt: typeof payload.reversedAt === 'string' ? payload.reversedAt : undefined,
      closingRunId: typeof payload.closingRunId === 'string' ? payload.closingRunId : undefined,
    },
  };
}

/**
 * Helper to determine if a sync mutation represents a day_session record stored under xp_ledger_entry
 * or a standard XPRewardRecord.
 */
export function isDaySessionSyncEntityId(entityId: string): boolean {
  return entityId.startsWith('day_session:');
}

export type SyncPushMutation = SyncMutationEnvelope<Record<string, unknown>>;
