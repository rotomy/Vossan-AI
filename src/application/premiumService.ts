import type { TermsAcceptanceProof } from '../domain/legalConsent';
import type {
  AccountDeletionResponse,
  AuthenticatedAccount,
  AuthenticatedSessionInfo,
  CloudAccountExportPayload,
  CommunityCommentRecord,
  CommunityFeedResponse,
  CommunityPostCategory,
  CommunityPostDetailResponse,
  CommunityPostRecord,
  CommunityReportReason,
  DevicePlatform,
  DeviceRevokeResponse,
  LeaderboardPageResponse,
  LeaderboardPeriod,
  LocalSyncConflictEntry,
  PublicCommunityProfile,
  RegisteredDeviceInfo,
  ServerEntitlementSnapshot,
} from '../domain/premiumContracts';
import type {
  DurableDeviceIdentityRecord,
  DurableSyncCursorRecord,
  SyncCrossTabLease,
  SyncEntityVersionRecord,
  SyncOutboxEntry,
  SyncUserFacingStatus,
  XpIntegrityConflictEntry,
} from '../domain/syncEngineContracts';
import type {
  MeridianRepository,
  PremiumBackendPort,
  PremiumLocalState,
  PremiumPreferencesStorePort,
  PremiumServicePort,
  SyncRunOutcome,
  SyncStoragePort,
} from './ports';
import { MultiDeviceSyncEngine } from './syncEngine';

export type { SyncRunOutcome } from './ports';

/**
 * Fallback in-memory `SyncStoragePort` used ONLY when a caller (such as a legacy unit test)
 * instantiates `PremiumService` without injecting `DexieSyncStateStore`.
 * Production runtime ALWAYS injects `DexieSyncStateStore` from `src/bootstrap/container.ts`.
 */
function createFallbackSyncStorage(): SyncStoragePort {
  const outbox = new Map<string, SyncOutboxEntry>();
  const versions = new Map<string, SyncEntityVersionRecord>();
  const conflicts = new Map<string, LocalSyncConflictEntry>();
  const xpConflicts = new Map<string, XpIntegrityConflictEntry>();
  let cursor: DurableSyncCursorRecord | null = null;
  let device: DurableDeviceIdentityRecord | null = null;
  let lock: SyncCrossTabLease | null = null;
  let lastFencingToken = 0;

  const isHeld = (ownerId: string, fencingToken: number, nowMs: number) =>
    Boolean(lock && lock.ownerId === ownerId && lock.fencingToken === fencingToken && lock.expiresAtMs > nowMs);

  return {
    getAllOutboxEntries: async () => Array.from(outbox.values()).sort((a, b) => a.createdAtMs - b.createdAtMs),
    putOutboxEntries: async (entries) => {
      for (const e of entries) outbox.set(e.mutationId, { ...e });
    },
    deleteOutboxEntries: async (ids) => {
      for (const id of ids) outbox.delete(id);
    },
    clearOutbox: async () => {
      outbox.clear();
    },
    getAllEntityVersions: async () => Array.from(versions.values()),
    putEntityVersions: async (records) => {
      for (const r of records) versions.set(r.entityKey, { ...r });
    },
    deleteEntityVersions: async (keys) => {
      for (const k of keys) versions.delete(k);
    },
    clearEntityVersions: async () => {
      versions.clear();
    },
    getConflicts: async () => Array.from(conflicts.values()),
    putConflict: async (entry) => {
      conflicts.set(entry.id, { ...entry });
    },
    deleteConflict: async (id) => {
      conflicts.delete(id);
    },
    clearConflicts: async () => {
      conflicts.clear();
    },
    getXpConflicts: async () => Array.from(xpConflicts.values()),
    putXpConflicts: async (entries) => {
      for (const e of entries) xpConflicts.set(e.id, { ...e });
    },
    acknowledgeXpConflict: async (id) => {
      const ex = xpConflicts.get(id);
      if (ex) xpConflicts.set(id, { ...ex, acknowledged: true });
    },
    clearXpConflicts: async () => {
      xpConflicts.clear();
    },
    getCursorState: async () => (cursor ? { ...cursor } : null),
    saveCursorState: async (c) => {
      cursor = { ...c };
    },
    getDeviceIdentity: async () => (device ? { ...device } : null),
    saveDeviceIdentity: async (d) => {
      device = { ...d };
    },
    acquireCrossTabLock: async (ownerId, ttlMs, nowMs = Date.now()) => {
      if (lock && lock.ownerId !== ownerId && lock.expiresAtMs > nowMs) {
        return { acquired: false, fencingToken: lock.fencingToken };
      }
      lastFencingToken = Math.max(lastFencingToken, lock?.fencingToken ?? 0) + 1;
      lock = {
        id: 'sync_processing_lock',
        ownerId,
        fencingToken: lastFencingToken,
        acquiredAtMs: nowMs,
        expiresAtMs: nowMs + ttlMs,
      };
      return { acquired: true, fencingToken: lastFencingToken };
    },
    renewCrossTabLock: async (ownerId, fencingToken, ttlMs, nowMs = Date.now()) => {
      if (!isHeld(ownerId, fencingToken, nowMs) || !lock) return false;
      lock = { ...lock, expiresAtMs: nowMs + ttlMs };
      return true;
    },
    isCrossTabLockHeld: async (ownerId, fencingToken, nowMs = Date.now()) => isHeld(ownerId, fencingToken, nowMs),
    releaseCrossTabLock: async (ownerId, fencingToken) => {
      if (lock && lock.ownerId === ownerId && (fencingToken === undefined || lock.fencingToken === fencingToken)) {
        lock = null;
      }
    },
    saveCursorStateIfLockHeld: async (c, ownerId, fencingToken, nowMs = Date.now()) => {
      if (!isHeld(ownerId, fencingToken, nowMs)) return false;
      cursor = { ...c };
      return true;
    },
    commitOutboxAndVersionsIfLockHeld: async (params, ownerId, fencingToken, nowMs = Date.now()) => {
      if (!isHeld(ownerId, fencingToken, nowMs)) return false;
      if (params.putVersions) for (const r of params.putVersions) versions.set(r.entityKey, { ...r });
      if (params.deleteVersionKeys) for (const k of params.deleteVersionKeys) versions.delete(k);
      if (params.deleteOutboxIds) for (const id of params.deleteOutboxIds) outbox.delete(id);
      if (params.putOutbox) for (const e of params.putOutbox) outbox.set(e.mutationId, { ...e });
      return true;
    },
    commitRecoveryTransitionIfLockHeld: async (params, ownerId, fencingToken, nowMs = Date.now()) => {
      if (!isHeld(ownerId, fencingToken, nowMs)) return false;
      if (params.clearEntityVersions) versions.clear();
      if (params.putVersions) for (const r of params.putVersions) versions.set(r.entityKey, { ...r });
      if (params.deleteVersionKeys) for (const k of params.deleteVersionKeys) versions.delete(k);
      if (params.deleteOutboxIds) for (const id of params.deleteOutboxIds) outbox.delete(id);
      if (params.putOutbox) for (const e of params.putOutbox) outbox.set(e.mutationId, { ...e });
      if (params.putConflicts) for (const c of params.putConflicts) conflicts.set(c.id, { ...c });
      cursor = structuredClone(params.cursor);
      return true;
    },
    clearAllSyncData: async () => {
      outbox.clear();
      versions.clear();
      conflicts.clear();
      xpConflicts.clear();
      cursor = null;
      lock = null;
    },
  };
}

/**
 * Premium Mode Application Service (L1 Application).
 *
 * Delegates all Multi-Device Synchronization operations to `MultiDeviceSyncEngine`
 * backed by durable IndexedDB (`SyncStoragePort`), while preserving Free Mode zero-cloud
 * guarantees and existing account, entitlement, device, leaderboard, and community flows.
 */
export class PremiumService implements PremiumServicePort {
  private readonly backend: PremiumBackendPort;
  private readonly store: PremiumPreferencesStorePort;
  private readonly syncEngine: MultiDeviceSyncEngine;
  private readonly crossDeviceE2eeKeySharingReady: boolean;
  private readonly isSensitiveSyncReadyFn?: () => boolean;

  constructor(deps: {
    repository: MeridianRepository;
    backend: PremiumBackendPort;
    store: PremiumPreferencesStorePort;
    syncStorage?: SyncStoragePort;
    now?: () => number;
    /** Defaults to false until all E2EE enrollment & authorization prerequisites are verified */
    crossDeviceE2eeKeySharingReady?: boolean;
    /** Dynamic prerequisite gate wired to E2eeClientService in Window 4 */
    isSensitiveSyncReady?: () => boolean;
  }) {
    this.backend = deps.backend;
    this.store = deps.store;
    this.crossDeviceE2eeKeySharingReady = deps.crossDeviceE2eeKeySharingReady === true;
    this.isSensitiveSyncReadyFn = deps.isSensitiveSyncReady;
    this.syncEngine = new MultiDeviceSyncEngine({
      repository: deps.repository,
      backend: deps.backend,
      preferencesStore: deps.store,
      syncStorage: deps.syncStorage ?? createFallbackSyncStorage(),
      now: deps.now,
      crossDeviceE2eeKeySharingReady: this.crossDeviceE2eeKeySharingReady,
      isSensitiveSyncReady: this.isSensitiveSyncReadyFn,
    });
  }

  isSensitiveSyncReady(): boolean {
    if (this.isSensitiveSyncReadyFn) {
      return this.isSensitiveSyncReadyFn();
    }
    return this.crossDeviceE2eeKeySharingReady;
  }

  getLocalState(): PremiumLocalState {
    return this.store.loadState();
  }

  subscribeLocalState(listener: (state: PremiumLocalState) => void): () => void {
    return this.store.subscribe(listener);
  }

  setPremiumModeEnabled(enabled: boolean): PremiumLocalState {
    return this.store.saveState({
      premiumModeEnabled: enabled,
      updatedAtIso: new Date().toISOString(),
    });
  }

  setAdConsentGranted(granted: boolean): PremiumLocalState {
    return this.store.saveState({
      adConsentState: granted ? 'granted' : 'denied',
      adConsentGranted: granted,
      adConsentDecidedAtIso: new Date().toISOString(),
      updatedAtIso: new Date().toISOString(),
    });
  }

  updateSyncConsents(patch: {
    multiDeviceSyncEnabled?: boolean;
    syncReflections?: boolean;
    syncCoachHistory?: boolean;
  }): PremiumLocalState {
    const sensitiveReady = this.isSensitiveSyncReady();
    const sanitizedPatch = sensitiveReady
      ? patch
      : {
          ...patch,
          ...(patch.syncReflections !== undefined ? { syncReflections: false } : {}),
          ...(patch.syncCoachHistory !== undefined ? { syncCoachHistory: false } : {}),
        };
    return this.store.saveState({
      ...sanitizedPatch,
      updatedAtIso: new Date().toISOString(),
    });
  }

  async hydrateSyncState(): Promise<void> {
    const state = this.store.loadState();
    // Free Local-First users NEVER touch durable sync tables on startup
    if (!state.premiumModeEnabled) return;
    await this.syncEngine.hydrate();
  }

  getOutboxCount(): number {
    return this.syncEngine.getCachedOutboxCount();
  }

  getUnresolvedConflicts(): LocalSyncConflictEntry[] {
    return this.syncEngine.getCachedConflicts();
  }

  getXpConflicts(): XpIntegrityConflictEntry[] {
    return this.syncEngine.getCachedXpConflicts();
  }

  async acknowledgeXpConflict(conflictId: string): Promise<XpIntegrityConflictEntry[]> {
    return this.syncEngine.acknowledgeXpConflict(conflictId);
  }

  getSyncUiStatus(params?: { authenticated?: boolean; isOnline?: boolean }): SyncUserFacingStatus {
    return this.syncEngine.getUserFacingStatus(params);
  }

  subscribeSyncUiStatus(listener: (status: SyncUserFacingStatus) => void): () => void {
    return this.syncEngine.subscribeStatus(listener);
  }

  async activateDeviceForSync(account: AuthenticatedAccount): Promise<RegisteredDeviceInfo> {
    return this.syncEngine.activateDeviceForSync(account);
  }

  /* ------------------------- Account & Devices ------------------------- */

  async checkSession(): Promise<{
    authenticated: boolean;
    user: AuthenticatedAccount | null;
    deviceId?: string | null;
    previewModeFreeForAll: boolean;
  }> {
    const state = this.store.loadState();
    if (!state.premiumModeEnabled) {
      return { authenticated: false, user: null, previewModeFreeForAll: true };
    }
    return this.backend.getSession();
  }

  async registerAccount(params: {
    email: string;
    password: string;
    displayName: string;
    handle?: string;
    platform?: DevicePlatform;
    termsAcceptance: TermsAcceptanceProof;
    birthYear?: number;
    birthMonth?: number;
  }): Promise<{ user: AuthenticatedAccount; deviceId: string; previewModeFreeForAll: boolean }> {
    const state = this.store.loadState();
    const res = await this.backend.register({
      email: params.email,
      password: params.password,
      displayName: params.displayName,
      handle: params.handle,
      deviceId: state.deviceId,
      deviceLabel: state.deviceLabel,
      platform: params.platform ?? state.devicePlatform ?? 'web',
      // Terms acceptance is mandatory for registration. It is always transmitted so the
      // server-side mandatory check cannot be bypassed by omitting the field.
      termsAcceptance: params.termsAcceptance,
      birthYear: params.birthYear,
      birthMonth: params.birthMonth,
    });
    this.store.saveState({
      deviceId: res.deviceId,
      syncEpoch: res.user.syncEpoch,
      updatedAtIso: new Date().toISOString(),
    });
    return res;
  }

  async loginAccount(params: {
    email: string;
    password: string;
    platform?: DevicePlatform;
  }): Promise<{ user: AuthenticatedAccount; deviceId: string; previewModeFreeForAll: boolean }> {
    const state = this.store.loadState();
    const res = await this.backend.login({
      email: params.email,
      password: params.password,
      deviceId: state.deviceId,
      deviceLabel: state.deviceLabel,
      platform: params.platform ?? state.devicePlatform ?? 'web',
    });
    this.store.saveState({
      deviceId: res.deviceId,
      syncEpoch: res.user.syncEpoch,
      updatedAtIso: new Date().toISOString(),
    });
    return res;
  }

  async logoutAccount(): Promise<void> {
    await this.backend.logout();
    await this.syncEngine.clearSyncStateForSignOutOrDeletion();
  }

  async syncPublicProfileMetadata(patch: {
    displayName?: string;
    publicBio?: string;
    equippedBadgeId?: string | null;
  }): Promise<AuthenticatedAccount> {
    return this.backend.updateAccountProfile(patch);
  }

  async getEntitlements(): Promise<{
    entitlement: ServerEntitlementSnapshot | null;
    paymentIntegrationStatus: string;
    note: string;
  }> {
    return this.backend.getEntitlements();
  }

  async listSessions(): Promise<AuthenticatedSessionInfo[]> {
    if (!this.backend.listSessions) return [];
    return this.backend.listSessions();
  }

  async revokeAllOtherSessions(): Promise<{ revokedOtherSessions: number }> {
    if (!this.backend.revokeAllOtherSessions) {
      throw new Error('Session management is not available right now.');
    }
    return this.backend.revokeAllOtherSessions();
  }

  async requestEmailVerification(email: string): Promise<{ requested: boolean; expiresAtIso: string }> {
    if (!this.backend.requestEmailVerification) {
      throw new Error('Email verification is not available right now.');
    }
    return this.backend.requestEmailVerification(email);
  }

  async confirmEmailVerification(token: string): Promise<{ verified: boolean }> {
    if (!this.backend.confirmEmailVerification) {
      throw new Error('Email verification is not available right now.');
    }
    return this.backend.confirmEmailVerification(token);
  }

  async requestPasswordRecovery(email: string): Promise<{ requested: boolean; expiresAtIso: string }> {
    if (!this.backend.requestPasswordRecovery) {
      throw new Error('Password recovery is not available right now.');
    }
    return this.backend.requestPasswordRecovery(email);
  }

  async confirmPasswordRecovery(params: { token: string; newPassword: string }): Promise<{ passwordReset: boolean }> {
    if (!this.backend.confirmPasswordRecovery) {
      throw new Error('Password recovery is not available right now.');
    }
    return this.backend.confirmPasswordRecovery(params);
  }

  async listDevices(): Promise<RegisteredDeviceInfo[]> {
    return this.backend.listDevices();
  }

  async revokeDevice(deviceId: string): Promise<DeviceRevokeResponse | void> {
    const res = await this.backend.revokeDevice(deviceId);
    const localState = this.store.loadState();
    if (localState.deviceId === deviceId) {
      await this.syncEngine.clearSyncStateForSignOutOrDeletion({ deviceRevoked: true });
    }
    return res;
  }

  async exportCloudAccount(): Promise<CloudAccountExportPayload> {
    return this.backend.exportCloudAccount();
  }

  async deleteCloudAccount(): Promise<AccountDeletionResponse> {
    const receipt = await this.backend.deleteCloudAccount();
    await this.syncEngine.clearSyncStateForSignOutOrDeletion({ accountDeleted: true });
    return receipt;
  }

  async getBillingConfig() {
    if (!this.backend.getBillingConfig) return null;
    const res = await this.backend.getBillingConfig();
    return res.billing;
  }

  async createBillingCheckout(params?: {
    returnUrl?: string;
    premiumAgeDeclaration?: import('../domain/eligibility').PremiumAgeOfMajorityDeclaration;
  }) {
    if (!this.backend.createBillingCheckout) {
      throw new Error('Paid billing checkout is not available right now.');
    }
    return this.backend.createBillingCheckout(params);
  }

  async createBillingPortal(returnUrl?: string) {
    if (!this.backend.createBillingPortal) {
      throw new Error('Billing management portal is not available right now.');
    }
    return this.backend.createBillingPortal({ returnUrl });
  }

  async listCloudBackups(limit?: number) {
    if (!this.backend.listCloudBackups) return [];
    const res = await this.backend.listCloudBackups(limit);
    return res.backups;
  }

  async createCloudBackup(params: {
    backupType: 'initial' | 'incremental';
    parentBackupId?: string | null;
    schemaVersion?: number;
    encrypted?: boolean;
    payload: Record<string, unknown>;
  }) {
    if (!this.backend.createCloudBackup) {
      throw new Error('Cloud backup is not available right now.');
    }
    const localState = this.store.loadState();
    const res = await this.backend.createCloudBackup({
      deviceId: localState.deviceId,
      ...params,
    });
    return res.backup;
  }

  async getCloudBackup(backupId: string, options?: { preview?: boolean }) {
    if (!this.backend.getCloudBackup) {
      throw new Error('Cloud backup restore is not available right now.');
    }
    const res = await this.backend.getCloudBackup(backupId, options);
    return res.backup;
  }

  async deleteCloudBackup(backupId: string) {
    if (!this.backend.deleteCloudBackup) {
      throw new Error('Cloud backup deletion is not available right now.');
    }
    return this.backend.deleteCloudBackup(backupId);
  }

  /* ------------------------- Multi-Device Sync Engine ------------------------- */

  async runSyncNow(
    account: AuthenticatedAccount,
    options?: { manualResume?: boolean; pageSize?: number },
  ): Promise<SyncRunOutcome> {
    return this.syncEngine.runSyncNow(account, options);
  }

  async resumeRetryExhaustedSync(account: AuthenticatedAccount): Promise<SyncRunOutcome> {
    return this.syncEngine.resumeRetryExhaustedSync(account);
  }

  async resolveManualConflict(
    account: AuthenticatedAccount,
    conflictId: string,
    choice: 'keep_local' | 'keep_server',
    customMergedPayload?: Record<string, unknown>,
  ): Promise<LocalSyncConflictEntry[]> {
    return this.syncEngine.resolveManualConflict(account, conflictId, choice, customMergedPayload);
  }

  /* ------------------------- Leaderboard & Community ------------------------- */

  async getLeaderboard(params: {
    period: LeaderboardPeriod;
    page?: number;
    pageSize?: number;
  }): Promise<LeaderboardPageResponse> {
    return this.backend.getLeaderboard(params);
  }

  async listCommunityPosts(params: {
    page?: number;
    pageSize?: number;
    category?: string;
  }): Promise<CommunityFeedResponse> {
    return this.backend.listCommunityPosts(params);
  }

  async getCommunityPostDetail(postId: string, commentsPage?: number): Promise<CommunityPostDetailResponse> {
    return this.backend.getCommunityPostDetail(postId, commentsPage);
  }

  async createCommunityPost(params: {
    category: CommunityPostCategory;
    title: string;
    body: string;
  }): Promise<CommunityPostRecord> {
    return this.backend.createCommunityPost(params);
  }

  async updateCommunityPost(
    postId: string,
    patch: { title?: string; body?: string; category?: CommunityPostCategory },
  ): Promise<CommunityPostRecord> {
    return this.backend.updateCommunityPost(postId, patch);
  }

  async deleteCommunityPost(postId: string): Promise<void> {
    return this.backend.deleteCommunityPost(postId);
  }

  async createCommunityComment(postId: string, body: string): Promise<CommunityCommentRecord> {
    return this.backend.createCommunityComment(postId, body);
  }

  async updateCommunityComment(commentId: string, body: string): Promise<CommunityCommentRecord> {
    return this.backend.updateCommunityComment(commentId, body);
  }

  async deleteCommunityComment(commentId: string): Promise<void> {
    return this.backend.deleteCommunityComment(commentId);
  }

  async reportCommunityContent(params: {
    targetType: 'post' | 'comment';
    targetId: string;
    reason: CommunityReportReason;
    details?: string;
  }): Promise<{ reportId: string; targetAutoHidden: boolean; alreadyReported: boolean }> {
    return this.backend.reportCommunityContent(params);
  }

  async getPublicCommunityProfile(handle: string): Promise<PublicCommunityProfile> {
    return this.backend.getPublicCommunityProfile(handle);
  }
}
