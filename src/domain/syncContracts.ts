/**
 * Future Premium Multi-Device Sync & Cloud Vault Domain Contracts (L0 Domain).
 *
 * Architectural invariants:
 * - Pure TypeScript: ZERO React, Dexie, D1, Cloudflare, or network dependencies.
 * - Free tier (`free_local_only`) NEVER initiates background synchronization, creates
 *   sync outboxes, or calls Worker sync endpoints.
 * - Premium tier (`premium_sync`) uses independent capabilities (Cloud API Key Vault
 *   and Multi-Device Sync are separate opt-in switches), selective sync with explicit
 *   opt-in for sensitive reflections and AI Coach history, client-side authenticated
 *   encryption envelopes, sync epochs, tombstone expiration, D1/DO partial-failure
 *   recovery contracts, stable snapshot pagination, and complete account deletion isolation.
 */

export type ProductSyncTier = 'free_local_only' | 'premium_sync';

export type CoreSyncEntityType =
  | 'goal'
  | 'milestone'
  | 'habit'
  | 'habit_log'
  | 'task'
  | 'calendar_event'
  | 'preferences'
  | 'focus_settings'
  | 'xp_ledger_entry';

export type SensitiveOptInEntityType =
  | 'reflection'
  | 'coach_conversation';

export type HealthOptInEntityType =
  | 'workout'
  | 'nutrition_log'
  | 'wellbeing_log';

export const HEALTH_SYNC_ENTITY_TYPES: ReadonlySet<string> = new Set<HealthOptInEntityType>([
  'workout',
  'nutrition_log',
  'wellbeing_log',
]);

export function isHealthSyncEntityType(entityType: string): entityType is HealthOptInEntityType {
  return HEALTH_SYNC_ENTITY_TYPES.has(entityType);
}

export type SyncEntityType = CoreSyncEntityType | SensitiveOptInEntityType | HealthOptInEntityType;

export interface SyncPrivacyOptIn {
  readonly syncReflections: boolean;
  readonly syncCoachHistory: boolean;
}

export interface SyncDeviceIdentity {
  readonly deviceId: string;
  readonly label?: string;
  readonly platform: 'web' | 'pwa_desktop' | 'pwa_mobile';
  readonly registeredAtIso: string;
  readonly revokedAtIso?: string;
}

export interface SyncCursor {
  readonly serverSeq: number;
  readonly syncEpoch?: number;
  readonly updatedAtIso: string;
}

export type SyncMutationOperation = 'upsert' | 'delete';

/**
 * Client-side authenticated encryption envelope contract (AES-256-GCM).
 * Plaintext reflections, Coach conversations, and Cloud Vault API keys are forbidden in D1.
 * Note: Actual Web Crypto E2EE implementation is a future milestone; this contract
 * defines the deterministic protocol boundary and validation rules.
 */
export type SyncEncryptionAlgorithm = 'AES-256-GCM';
export type SyncKeyDerivationAlgorithm = 'HKDF-SHA256' | 'PBKDF2-SHA256';

export interface EncryptedSyncEnvelope {
  readonly version: 1;
  readonly algorithm: SyncEncryptionAlgorithm;
  readonly keyId: string;
  readonly keyVersion: number;
  /** Standard base64-encoded 96-bit (12-byte) unique GCM IV */
  readonly ivBase64: string;
  /** Standard base64-encoded ciphertext + 128-bit GCM authentication tag */
  readonly ciphertextBase64: string;
  /** Bound Additional Authenticated Data, e.g. `v1:<accountIdHash>:<entityType>:<entityId>:<syncEpoch>` */
  readonly aad: string;
}

export interface CloudVaultKeyEnvelope {
  readonly version: 1;
  readonly provider: 'gemini' | 'custom';
  readonly algorithm: SyncEncryptionAlgorithm;
  readonly keyId: string;
  readonly keyVersion: number;
  readonly ivBase64: string;
  readonly ciphertextBase64: string;
  readonly aad: string;
  readonly uploadedAtIso: string;
  readonly revokedAtIso?: string;
}

export interface SyncMutationEnvelope<TPayload = Record<string, unknown>> {
  /** Idempotency key unique per mutation so retries never duplicate records */
  readonly mutationId: string;
  readonly deviceId: string;
  /** Sync generation epoch known by the client when this mutation was created */
  readonly syncEpoch?: number;
  readonly entityType: SyncEntityType;
  readonly entityId: string;
  readonly op: SyncMutationOperation;
  /** Optimistic concurrency base version known by the client (0 for new records) */
  readonly baseVersion: number;
  readonly clientUpdatedAtMs: number;
  /** Present for `upsert` (plaintext allowed only for non-sensitive entities when E2EE is not enforced) */
  readonly payload?: TPayload;
  /** Client-side encrypted payload (mandatory for reflections, coach conversations, and E2EE sync) */
  readonly encryptedPayload?: EncryptedSyncEnvelope;
  /** True when `op === 'delete'` so deletions propagate cleanly to offline devices */
  readonly tombstone?: boolean;
}

export interface ServerSyncRecord<TPayload = Record<string, unknown>> {
  readonly entityType: SyncEntityType;
  readonly entityId: string;
  readonly version: number;
  readonly serverSeq: number;
  readonly syncEpoch?: number;
  readonly updatedAtMs: number;
  readonly deletedAtMs?: number;
  readonly payload?: TPayload;
  readonly encryptedPayload?: EncryptedSyncEnvelope;
}

export type SyncConflictResolutionPolicy =
  | 'server_wins'
  | 'client_wins'
  | 'last_write_wins'
  | 'manual_merge_required'
  | 'append_only_idempotent';

export interface SyncConflictRecord {
  readonly mutationId: string;
  readonly entityType: SyncEntityType;
  readonly entityId: string;
  readonly clientBaseVersion: number;
  readonly serverVersion: number;
  readonly resolution: SyncConflictResolutionPolicy;
  readonly winner: 'server' | 'client' | 'manual';
  readonly reason?: 'version_mismatch' | 'tombstone_prevents_resurrection' | 'append_only_immutable';
}

export interface SyncPushBatchRequest {
  readonly deviceId: string;
  readonly syncEpoch?: number;
  readonly cursor: SyncCursor;
  readonly mutations: readonly SyncMutationEnvelope[];
}

export interface SyncPullRequest {
  readonly deviceId: string;
  readonly syncEpoch: number;
  readonly afterServerSeq: number;
  /** Frozen high-watermark sequence for stable multi-page pulls */
  readonly snapshotHighWatermarkSeq?: number;
  readonly pageSize?: number;
}

export interface SyncPullResponse<TPayload = Record<string, unknown>> {
  readonly cursor: SyncCursor;
  readonly syncEpoch?: number;
  readonly snapshotHighWatermarkSeq?: number;
  readonly changes: readonly ServerSyncRecord<TPayload>[];
  readonly hasMore: boolean;
}

export const SYNC_PROTOCOL_LIMITS = {
  maxMutationsPerBatch: 100,
  maxPullPageSize: 200,
  tombstoneRetentionDays: 90,
  tombstoneRetentionMs: 90 * 24 * 60 * 60 * 1000,
  maxAllowedClientClockSkewMs: 5 * 60 * 1000,
} as const;

/**
 * Deterministic per-entity default conflict resolution policies.
 * Meaningful user-authored prose preserves manual merge; XP ledger entries are append-only.
 */
export const ENTITY_CONFLICT_POLICIES: Readonly<Record<SyncEntityType, SyncConflictResolutionPolicy>> = {
  goal: 'manual_merge_required',
  reflection: 'manual_merge_required',
  coach_conversation: 'manual_merge_required',
  xp_ledger_entry: 'append_only_idempotent',
  milestone: 'server_wins',
  habit: 'server_wins',
  habit_log: 'server_wins',
  task: 'server_wins',
  calendar_event: 'server_wins',
  preferences: 'server_wins',
  focus_settings: 'server_wins',
  workout: 'server_wins',
  nutrition_log: 'server_wins',
  wellbeing_log: 'server_wins',
};

export function getDefaultConflictPolicy(entityType: SyncEntityType): SyncConflictResolutionPolicy {
  return ENTITY_CONFLICT_POLICIES[entityType];
}

export function isSyncEnabledForTier(tier: ProductSyncTier): boolean {
  return tier === 'premium_sync';
}

export function isEntityAllowedForSync(
  entityType: SyncEntityType,
  optIn: SyncPrivacyOptIn,
): boolean {
  if (entityType === 'reflection') return optIn.syncReflections;
  if (entityType === 'coach_conversation') return optIn.syncCoachHistory;
  return true;
}

export function isPlaintextPayloadForbidden(entityType: SyncEntityType): boolean {
  return entityType === 'reflection' || entityType === 'coach_conversation';
}

export function filterSyncableMutations<T>(
  mutations: readonly SyncMutationEnvelope<T>[],
  tier: ProductSyncTier,
  optIn: SyncPrivacyOptIn,
): SyncMutationEnvelope<T>[] {
  if (!isSyncEnabledForTier(tier)) return [];
  return mutations.filter((m) => isEntityAllowedForSync(m.entityType, optIn));
}

function estimateBase64ByteLength(b64: string): number {
  const cleaned = b64.trim();
  if (!cleaned || cleaned.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(cleaned)) {
    return -1;
  }
  const padding = cleaned.endsWith('==') ? 2 : cleaned.endsWith('=') ? 1 : 0;
  return (cleaned.length * 3) / 4 - padding;
}

/**
 * Pure protocol validator for client-side AES-256-GCM encrypted sync envelopes.
 * Validates structural invariants (version, algorithm, 12-byte IV, ciphertext >= 16-byte GCM tag, AAD).
 */
export function validateEncryptedSyncEnvelope(
  envelope: EncryptedSyncEnvelope | undefined,
  expectedAad?: string,
): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!envelope) {
    return { valid: false, errors: ['Missing encryptedPayload envelope.'] };
  }
  if (envelope.version !== 1) {
    errors.push(`Unsupported encryption envelope version: ${String(envelope.version)}.`);
  }
  if (envelope.algorithm !== 'AES-256-GCM') {
    errors.push(`Unsupported encryption algorithm: ${String(envelope.algorithm)}.`);
  }
  if (!envelope.keyId || envelope.keyId.trim().length < 4) {
    errors.push('keyId must be a non-empty identifier (>= 4 chars).');
  }
  if (!Number.isInteger(envelope.keyVersion) || envelope.keyVersion < 1) {
    errors.push('keyVersion must be a positive integer.');
  }
  const ivBytes = estimateBase64ByteLength(envelope.ivBase64);
  if (ivBytes !== 12) {
    errors.push(`ivBase64 must decode to exactly 12 bytes (96-bit GCM nonce); got ${ivBytes}.`);
  }
  const ctBytes = estimateBase64ByteLength(envelope.ciphertextBase64);
  if (ctBytes < 17) {
    errors.push('ciphertextBase64 must decode to valid ciphertext plus 16-byte GCM authentication tag.');
  }
  if (!envelope.aad || envelope.aad.trim().length === 0) {
    errors.push('aad must be non-empty.');
  } else if (expectedAad !== undefined && envelope.aad !== expectedAad) {
    errors.push('aad does not match expected entity/account/epoch binding.');
  }
  return { valid: errors.length === 0, errors };
}

export function validateSyncBatch(
  batch: SyncPushBatchRequest,
  options?: { expectedSyncEpoch?: number; requireEncryptionForSensitive?: boolean },
): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!batch.deviceId || batch.deviceId.trim().length < 4 || batch.deviceId.length > 64) {
    errors.push('deviceId must be between 4 and 64 characters.');
  }
  if (!Number.isInteger(batch.cursor.serverSeq) || batch.cursor.serverSeq < 0) {
    errors.push('cursor.serverSeq must be a non-negative integer.');
  }
  if (
    options?.expectedSyncEpoch !== undefined &&
    batch.syncEpoch !== undefined &&
    batch.syncEpoch !== options.expectedSyncEpoch
  ) {
    errors.push(
      `STALE_SYNC_EPOCH: batch syncEpoch (${batch.syncEpoch}) does not match server syncEpoch (${options.expectedSyncEpoch}).`,
    );
  }
  if (batch.mutations.length > SYNC_PROTOCOL_LIMITS.maxMutationsPerBatch) {
    errors.push(`Batch exceeds max ${SYNC_PROTOCOL_LIMITS.maxMutationsPerBatch} mutations.`);
  }
  const seenMutationIds = new Set<string>();
  for (const m of batch.mutations) {
    if (!m.mutationId || seenMutationIds.has(m.mutationId)) {
      errors.push(`Duplicate or empty mutationId "${m.mutationId}".`);
    }
    seenMutationIds.add(m.mutationId);
    if (!Number.isInteger(m.baseVersion) || m.baseVersion < 0) {
      errors.push(`Invalid baseVersion on mutation "${m.mutationId}".`);
    }
    if (
      options?.expectedSyncEpoch !== undefined &&
      m.syncEpoch !== undefined &&
      m.syncEpoch !== options.expectedSyncEpoch
    ) {
      errors.push(`STALE_SYNC_EPOCH: mutation "${m.mutationId}" belongs to stale epoch ${m.syncEpoch}.`);
    }
    if (m.op === 'delete' && !m.tombstone) {
      errors.push(`Delete mutation "${m.mutationId}" must set tombstone: true.`);
    }
    if (
      options?.requireEncryptionForSensitive !== false &&
      m.op === 'upsert' &&
      isPlaintextPayloadForbidden(m.entityType)
    ) {
      if (m.payload !== undefined) {
        errors.push(`Plaintext payload is forbidden for sensitive entity "${m.entityType}" ("${m.mutationId}").`);
      }
      const envCheck = validateEncryptedSyncEnvelope(m.encryptedPayload);
      if (!envCheck.valid) {
        errors.push(`Mutation "${m.mutationId}" invalid encryptedPayload: ${envCheck.errors[0]}`);
      }
    }
  }
  return { valid: errors.length === 0, errors };
}

/* -------------------------------------------------------------------------- */
/* Sync Epoch, Tombstone Expiration & Account Deletion Isolation              */
/* -------------------------------------------------------------------------- */

export type AccountLifecycleStatus = 'active' | 'deletion_pending' | 'deleted';

export interface AccountSyncState {
  readonly accountIdHash: string;
  readonly status: AccountLifecycleStatus;
  readonly currentSyncEpoch: number;
  readonly revokedDeviceIds: readonly string[];
  readonly deletedAtIso?: string;
}

export interface AccountDeletionReceipt {
  readonly accountIdHash: string;
  readonly status: 'deleted';
  readonly deletedAtIso: string;
  /** True only after this request revoked sessions/devices and invalidated the sync epoch. */
  readonly revocationCompletedAtIso: string;
  /** Timestamp when the authenticated user requested deletion. */
  readonly userDataDeletionRequestedAtIso: string;
  /** Timestamp when the synchronous D1 hard-delete batch completed; null if not completed. */
  readonly physicalD1DeletionCompletedAtIso: string | null;
  /** Explicit deletion state; never implies backup purge completion. */
  readonly deletionState: 'completed_pending_backup';
  /** True while Cloudflare point-in-time recovery backups may still contain residual data. */
  readonly backupOrDelayedCleanupPending: boolean;
  /** Local IndexedDB workspace data is intentionally preserved on this device. */
  readonly localWorkspacePreserved: boolean;
  readonly revokedSessionCount: number;
  readonly revokedDeviceCount: number;
  readonly invalidatedSyncEpoch: number;
  readonly deletedCloudSyncRecords: number;
  readonly deletedCloudApiKeys: number;
  readonly deletedIdempotencyRecords: number;
  readonly backupPurgeScheduledByIso: string;
}

export interface DeviceSyncEligibilityDecision {
  readonly allowed: boolean;
  readonly code?: 'ACCOUNT_DELETED' | 'DEVICE_REVOKED' | 'STALE_SYNC_EPOCH' | 'TOMBSTONE_WINDOW_EXPIRED';
  readonly requiresCleanResync: boolean;
  readonly mustDiscardOutbox: boolean;
  readonly mustWipeSyncedLocalData: boolean;
}

/**
 * Evaluates whether a device is eligible to push/pull incremental sync mutations,
 * enforcing account deletion isolation, device revocation, sync epoch matching,
 * and tombstone retention thresholds so offline devices can never resurrect deleted
 * entities or recreate deleted accounts.
 */
export function evaluateDeviceSyncEligibility(params: {
  account: AccountSyncState;
  deviceId: string;
  deviceSyncEpoch: number;
  deviceLastSyncAtMs: number;
  nowMs: number;
  tombstoneRetentionMs?: number;
}): DeviceSyncEligibilityDecision {
  const retentionMs = params.tombstoneRetentionMs ?? SYNC_PROTOCOL_LIMITS.tombstoneRetentionMs;

  if (params.account.status === 'deleted' || params.account.status === 'deletion_pending') {
    return {
      allowed: false,
      code: 'ACCOUNT_DELETED',
      requiresCleanResync: false,
      mustDiscardOutbox: true,
      mustWipeSyncedLocalData: true,
    };
  }

  if (params.account.revokedDeviceIds.includes(params.deviceId)) {
    return {
      allowed: false,
      code: 'DEVICE_REVOKED',
      requiresCleanResync: false,
      mustDiscardOutbox: true,
      mustWipeSyncedLocalData: true,
    };
  }

  if (params.deviceSyncEpoch !== params.account.currentSyncEpoch) {
    return {
      allowed: false,
      code: 'STALE_SYNC_EPOCH',
      requiresCleanResync: true,
      mustDiscardOutbox: true,
      mustWipeSyncedLocalData: false,
    };
  }

  if (params.deviceLastSyncAtMs > 0 && params.nowMs - params.deviceLastSyncAtMs > retentionMs) {
    return {
      allowed: false,
      code: 'TOMBSTONE_WINDOW_EXPIRED',
      requiresCleanResync: true,
      mustDiscardOutbox: true,
      mustWipeSyncedLocalData: false,
    };
  }

  return {
    allowed: true,
    requiresCleanResync: false,
    mustDiscardOutbox: false,
    mustWipeSyncedLocalData: false,
  };
}

/**
 * Filters out stale outbox mutations from prior epochs or beyond tombstone retention.
 */
export function filterValidOutboxMutations<T>(
  outbox: readonly SyncMutationEnvelope<T>[],
  currentSyncEpoch: number,
  nowMs: number,
  tombstoneRetentionMs: number = SYNC_PROTOCOL_LIMITS.tombstoneRetentionMs,
): { accepted: SyncMutationEnvelope<T>[]; rejected: Array<{ mutationId: string; reason: 'stale_epoch' | 'expired_outbox' }> } {
  const accepted: SyncMutationEnvelope<T>[] = [];
  const rejected: Array<{ mutationId: string; reason: 'stale_epoch' | 'expired_outbox' }> = [];

  for (const m of outbox) {
    if (m.syncEpoch !== undefined && m.syncEpoch !== currentSyncEpoch) {
      rejected.push({ mutationId: m.mutationId, reason: 'stale_epoch' });
      continue;
    }
    if (nowMs - m.clientUpdatedAtMs > tombstoneRetentionMs) {
      rejected.push({ mutationId: m.mutationId, reason: 'expired_outbox' });
      continue;
    }
    accepted.push(m);
  }
  return { accepted, rejected };
}

/* -------------------------------------------------------------------------- */
/* D1 / UserSyncCoordinatorDO Partial-Failure Recovery Protocol               */
/* -------------------------------------------------------------------------- */

export type SyncCommitPhase = 'allocated' | 'd1_committed' | 'confirmed' | 'rolled_back_gap';

export interface SyncReservationRecord {
  readonly mutationId: string;
  readonly deviceId: string;
  readonly syncEpoch: number;
  readonly allocatedSeq: number;
  readonly phase: SyncCommitPhase;
  readonly reservedAtMs: number;
}

export interface PartialFailureRecoveryDecision {
  readonly action: 'confirm_existing_d1_commit' | 'mark_harmless_gap_and_allow_retry' | 'already_confirmed';
  readonly nextPhase: SyncCommitPhase;
  readonly clientShouldRetrySameMutationId: boolean;
}

/**
 * Reconciles a sequence reservation in UserSyncCoordinatorDO against D1's durable commit set
 * after a DO crash, D1 write timeout, or network partition.
 *
 * Invariant: Sequence gaps are harmless; missing committed records are never acceptable.
 */
export function evaluatePartialFailureRecovery(
  reservation: SyncReservationRecord,
  d1CommittedMutationIds: ReadonlySet<string>,
): PartialFailureRecoveryDecision {
  if (reservation.phase === 'confirmed') {
    return {
      action: 'already_confirmed',
      nextPhase: 'confirmed',
      clientShouldRetrySameMutationId: false,
    };
  }
  if (d1CommittedMutationIds.has(reservation.mutationId)) {
    // D1 committed durably even if DO crashed before confirming -> idempotent confirmation
    return {
      action: 'confirm_existing_d1_commit',
      nextPhase: 'confirmed',
      clientShouldRetrySameMutationId: false,
    };
  }
  // D1 never committed this allocated sequence -> record as harmless gap and let client retry
  return {
    action: 'mark_harmless_gap_and_allow_retry',
    nextPhase: 'rolled_back_gap',
    clientShouldRetrySameMutationId: true,
  };
}

/**
 * Computes the highest serverSeq safe for pull cursors to observe.
 * A client MUST NEVER advance its pull cursor past an uncommitted in-flight sequence,
 * preventing permanent skipping of concurrent writes that commit slightly later.
 */
export function computeSafePullHighWatermark(
  maxCommittedSeq: number,
  inFlightUncommittedSeqs: readonly number[],
): number {
  if (inFlightUncommittedSeqs.length === 0) return Math.max(0, maxCommittedSeq);
  const minInFlight = Math.min(...inFlightUncommittedSeqs);
  return Math.max(0, Math.min(maxCommittedSeq, minInFlight - 1));
}

/* -------------------------------------------------------------------------- */
/* Stable Snapshot / High-Watermark Pagination                                */
/* -------------------------------------------------------------------------- */

/**
 * Deterministically paginates committed server records against a frozen high-watermark
 * so concurrent writes arriving mid-pagination never cause skipped or duplicated rows.
 */
export function paginateSyncRecordsStable<TPayload = Record<string, unknown>>(
  allCommittedRecords: readonly ServerSyncRecord<TPayload>[],
  request: SyncPullRequest,
  safeHighWatermarkSeq: number,
  nowIso: string,
): SyncPullResponse<TPayload> {
  const pageSize = Math.max(1, Math.min(request.pageSize ?? SYNC_PROTOCOL_LIMITS.maxPullPageSize, SYNC_PROTOCOL_LIMITS.maxPullPageSize));
  const frozenWatermark =
    request.snapshotHighWatermarkSeq !== undefined
      ? Math.min(request.snapshotHighWatermarkSeq, safeHighWatermarkSeq)
      : safeHighWatermarkSeq;

  const eligible = allCommittedRecords
    .filter(
      (r) =>
        (r.syncEpoch === undefined || r.syncEpoch === request.syncEpoch) &&
        r.serverSeq > request.afterServerSeq &&
        r.serverSeq <= frozenWatermark,
    )
    .sort((a, b) => a.serverSeq - b.serverSeq);

  const page = eligible.slice(0, pageSize);
  const hasMore = eligible.length > pageSize;
  const nextSeq = page.length > 0 ? page[page.length - 1].serverSeq : request.afterServerSeq;

  return {
    syncEpoch: request.syncEpoch,
    snapshotHighWatermarkSeq: frozenWatermark,
    cursor: {
      serverSeq: nextSeq,
      syncEpoch: request.syncEpoch,
      updatedAtIso: nowIso,
    },
    changes: page,
    hasMore,
  };
}

/* -------------------------------------------------------------------------- */
/* Deterministic Conflict Detection & Resolution                              */
/* -------------------------------------------------------------------------- */

/**
 * Detects optimistic-concurrency version conflicts and resolves them deterministically.
 * - Tombstones on the server prevent stale upserts from resurrecting deleted entities.
 * - Append-only XP ledger entries are immutable once written (deduplicated by entityId/idempotencyKey).
 * - Does not rely solely on unverified client wall-clock time; `baseVersion` validation is primary.
 */
export function evaluateSyncConflict(
  incoming: SyncMutationEnvelope,
  currentServer: ServerSyncRecord | undefined,
  policy: SyncConflictResolutionPolicy = 'last_write_wins',
): { conflict: boolean; record?: SyncConflictRecord; applyIncoming: boolean } {
  if (!currentServer) {
    return { conflict: false, applyIncoming: true };
  }

  // Append-only records (e.g. XP Ledger) are immutable once committed
  if (policy === 'append_only_idempotent' || incoming.entityType === 'xp_ledger_entry') {
    return {
      conflict: true,
      applyIncoming: false,
      record: {
        mutationId: incoming.mutationId,
        entityType: incoming.entityType,
        entityId: incoming.entityId,
        clientBaseVersion: incoming.baseVersion,
        serverVersion: currentServer.version,
        resolution: 'append_only_idempotent',
        winner: 'server',
        reason: 'append_only_immutable',
      },
    };
  }

  if (incoming.baseVersion === currentServer.version) {
    return { conflict: false, applyIncoming: true };
  }

  // Anti-resurrection rule: a stale upsert must never resurrect a deleted (tombstoned) record
  if (currentServer.deletedAtMs !== undefined && incoming.op === 'upsert' && incoming.baseVersion < currentServer.version) {
    return {
      conflict: true,
      applyIncoming: false,
      record: {
        mutationId: incoming.mutationId,
        entityType: incoming.entityType,
        entityId: incoming.entityId,
        clientBaseVersion: incoming.baseVersion,
        serverVersion: currentServer.version,
        resolution: 'server_wins',
        winner: 'server',
        reason: 'tombstone_prevents_resurrection',
      },
    };
  }

  let winner: 'server' | 'client' | 'manual' = 'server';
  if (policy === 'client_wins') {
    winner = 'client';
  } else if (policy === 'manual_merge_required') {
    winner = 'manual';
  } else if (policy === 'last_write_wins') {
    winner = incoming.clientUpdatedAtMs > currentServer.updatedAtMs ? 'client' : 'server';
  }

  return {
    conflict: true,
    applyIncoming: winner === 'client',
    record: {
      mutationId: incoming.mutationId,
      entityType: incoming.entityType,
      entityId: incoming.entityId,
      clientBaseVersion: incoming.baseVersion,
      serverVersion: currentServer.version,
      resolution: policy,
      winner,
      reason: 'version_mismatch',
    },
  };
}
