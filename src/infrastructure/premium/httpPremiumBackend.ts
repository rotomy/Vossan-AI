import type { PremiumBackendPort } from '../../application/ports';
import type {
  DeviceWrappedKeyEnvelope,
  E2eeAccountStateResponse,
  E2eeDeviceRecord,
  E2eePublicKeyJwk,
  RecoveryKeyBlob,
} from '../../domain/e2eeContracts';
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
  PublicCommunityProfile,
  RegisteredDeviceInfo,
  ServerEntitlementSnapshot,
  SyncPushResponse,
} from '../../domain/premiumContracts';
import type { TermsAcceptanceProof } from '../../domain/legalConsent';
import type { SyncPullResponse, SyncPushBatchRequest } from '../../domain/syncContracts';
import {
  clearCsrfToken,
  getCsrfTokenGeneration,
  rememberCsrfTokenFromResponse,
  withCsrfToken,
} from '../security/csrfTokenStore';

/**
 * HTTP Adapter for Meridian Premium Backend APIs (L2 Infrastructure).
 *
 * Strictly invoked ONLY when the user has enabled Premium Mode and explicitly
 * interacts with Premium account, sync, leaderboard, or community actions.
 * Never called in Free Mode.
 */

export class PremiumApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly requiresCleanResync?: boolean;
  readonly retryable?: boolean;
  readonly retryAfterMs?: number;
  readonly errors?: readonly string[];

  constructor(
    status: number,
    code: string,
    message: string,
    options?:
      | boolean
      | {
          requiresCleanResync?: boolean;
          retryable?: boolean;
          retryAfterMs?: number;
          errors?: readonly string[];
        },
  ) {
    super(message);
    this.name = 'PremiumApiError';
    this.status = status;
    this.code = code;
    if (typeof options === 'boolean') {
      this.requiresCleanResync = options;
    } else if (options) {
      this.requiresCleanResync = options.requiresCleanResync;
      this.retryable = options.retryable;
      this.retryAfterMs = options.retryAfterMs;
      this.errors = options.errors;
    }
  }
}

function parseRetryAfterHeaderMs(headerValue: string | null): number | undefined {
  if (!headerValue) return undefined;
  const trimmed = headerValue.trim();
  const seconds = Number(trimmed);
  if (Number.isFinite(seconds) && seconds > 0) {
    return Math.round(seconds * 1_000);
  }
  const dateMs = Date.parse(trimmed);
  if (!Number.isNaN(dateMs)) {
    const delta = dateMs - Date.now();
    return delta > 0 ? delta : 1_000;
  }
  return undefined;
}

export class HttpPremiumBackendAdapter implements PremiumBackendPort {
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;

  constructor(options?: { baseUrl?: string; fetchImpl?: typeof fetch }) {
    this.baseUrl = (options?.baseUrl ?? '').replace(/\/$/, '');
    this.fetchImpl = options?.fetchImpl ?? ((input, init) => globalThis.fetch(input, init));
  }

  private async requestJson<T>(path: string, init?: RequestInit): Promise<T> {
    const isStateChanging = (init?.method ?? 'GET').toUpperCase() !== 'GET';
    const generationBefore = getCsrfTokenGeneration();
    let res = await this.fetchImpl(`${this.baseUrl}${path}`, {
      ...init,
      credentials: 'include',
      headers: withCsrfToken({
        'X-Meridian-Requested-With': 'meridian-web',
        ...(init?.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(init?.headers ?? {}),
      }),
    });
    rememberCsrfTokenFromResponse(res);

    if (
      isStateChanging &&
      res.status === 403 &&
      getCsrfTokenGeneration() !== generationBefore
    ) {
      res = await this.fetchImpl(`${this.baseUrl}${path}`, {
        ...init,
        credentials: 'include',
        headers: withCsrfToken({
          'X-Meridian-Requested-With': 'meridian-web',
          ...(init?.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
          ...(init?.headers ?? {}),
        }),
      });
      rememberCsrfTokenFromResponse(res);
    }

    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      const retryAfterFromHeader = parseRetryAfterHeaderMs(res.headers.get('Retry-After'));
      const retryAfterFromBody =
        typeof data.retryAfterMs === 'number' && Number.isFinite(data.retryAfterMs) && data.retryAfterMs > 0
          ? data.retryAfterMs
          : undefined;
      throw new PremiumApiError(
        res.status,
        typeof data.code === 'string' ? data.code : 'REQUEST_FAILED',
        typeof data.message === 'string' ? data.message : `Request failed (${res.status})`,
        {
          requiresCleanResync: Boolean(data.requiresCleanResync),
          retryable: Boolean(data.retryable),
          retryAfterMs: retryAfterFromBody ?? retryAfterFromHeader,
          errors: Array.isArray(data.errors) ? data.errors.map(String) : undefined,
        },
      );
    }
    return data as T;
  }

  async getSession() {
    return this.requestJson<{
      authenticated: boolean;
      user: AuthenticatedAccount | null;
      deviceId?: string | null;
      previewModeFreeForAll: boolean;
    }>('/api/auth/me', { method: 'GET' });
  }

  async register(params: {
    email: string;
    password: string;
    displayName: string;
    handle?: string;
    deviceId: string;
    deviceLabel: string;
    platform: DevicePlatform;
    termsAcceptance: TermsAcceptanceProof;
    birthYear?: number;
    birthMonth?: number;
  }) {
    const payload = {
      email: params.email,
      password: params.password,
      displayName: params.displayName,
      handle: params.handle,
      deviceId: params.deviceId,
      deviceLabel: params.deviceLabel,
      platform: params.platform,
      // Always transmitted: registration requires Terms acceptance and the server rejects
      // any request that omits it.
      termsAcceptance: params.termsAcceptance,
      birthYear: params.birthYear,
      birthMonth: params.birthMonth,
    };
    return this.requestJson<{
      user: AuthenticatedAccount;
      deviceId: string;
      previewModeFreeForAll: boolean;
    }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async login(params: {
    email: string;
    password: string;
    deviceId: string;
    deviceLabel: string;
    platform: DevicePlatform;
  }) {
    return this.requestJson<{
      user: AuthenticatedAccount;
      deviceId: string;
      previewModeFreeForAll: boolean;
    }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  }

  async logout(): Promise<void> {
    await this.requestJson('/api/auth/logout', { method: 'POST', body: JSON.stringify({}) });
    clearCsrfToken();
  }

  async updateAccountProfile(patch: {
    displayName?: string;
    publicBio?: string;
    equippedBadgeId?: string | null;
  }): Promise<AuthenticatedAccount> {
    const res = await this.requestJson<{ user: AuthenticatedAccount }>('/api/auth/profile', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    return res.user;
  }

  async getEntitlements() {
    return this.requestJson<{
      entitlement: ServerEntitlementSnapshot | null;
      paymentIntegrationStatus: string;
      note: string;
    }>('/api/entitlements', { method: 'GET' });
  }

  async listSessions(): Promise<AuthenticatedSessionInfo[]> {
    const res = await this.requestJson<{ sessions: AuthenticatedSessionInfo[] }>('/api/auth/sessions', {
      method: 'GET',
    });
    return res.sessions;
  }

  async revokeAllOtherSessions(): Promise<{ revokedOtherSessions: number }> {
    return this.requestJson<{ revokedOtherSessions: number }>('/api/auth/sessions/revoke-all', {
      method: 'POST',
      body: JSON.stringify({}),
    });
  }

  async requestEmailVerification(email: string): Promise<{ requested: boolean; expiresAtIso: string }> {
    return this.requestJson<{ requested: boolean; expiresAtIso: string }>('/api/auth/verify-email/request', {
      method: 'POST',
      body: JSON.stringify({ email }),
    });
  }

  async confirmEmailVerification(token: string): Promise<{ verified: boolean }> {
    return this.requestJson<{ verified: boolean }>('/api/auth/verify-email/confirm', {
      method: 'POST',
      body: JSON.stringify({ token }),
    });
  }

  async requestPasswordRecovery(email: string): Promise<{ requested: boolean; expiresAtIso: string }> {
    return this.requestJson<{ requested: boolean; expiresAtIso: string }>('/api/auth/recovery/request', {
      method: 'POST',
      body: JSON.stringify({ email }),
    });
  }

  async confirmPasswordRecovery(params: { token: string; newPassword: string }): Promise<{ passwordReset: boolean }> {
    return this.requestJson<{ passwordReset: boolean }>('/api/auth/recovery/confirm', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  }

  async listDevices(): Promise<RegisteredDeviceInfo[]> {
    const res = await this.requestJson<{ devices: RegisteredDeviceInfo[] }>('/api/auth/devices', { method: 'GET' });
    return res.devices;
  }

  async registerDevice(params: {
    deviceId: string;
    label: string;
    platform: DevicePlatform;
  }): Promise<RegisteredDeviceInfo> {
    const res = await this.requestJson<{ device: RegisteredDeviceInfo }>('/api/auth/devices', {
      method: 'POST',
      body: JSON.stringify(params),
    });
    return res.device;
  }

  async revokeDevice(deviceId: string): Promise<DeviceRevokeResponse> {
    return this.requestJson<DeviceRevokeResponse>(`/api/auth/devices/${encodeURIComponent(deviceId)}/revoke`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
  }

  async bootstrapE2ee(params: {
    deviceId: string;
    publicKeyJwk: E2eePublicKeyJwk;
    publicKeyFingerprint: string;
    selfWrappedKey: DeviceWrappedKeyEnvelope;
    recoveryBlob: RecoveryKeyBlob;
    recoveryVerifierHash: string;
  }) {
    return this.requestJson<{
      initialized: boolean;
      keyVersion: number;
      keyId: string;
      stateVersion: number;
      idempotentReplay: boolean;
    }>('/api/e2ee/bootstrap', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  }

  async getE2eeState(deviceId?: string): Promise<E2eeAccountStateResponse> {
    const qs = deviceId ? `?${new URLSearchParams({ deviceId }).toString()}` : '';
    return this.requestJson<E2eeAccountStateResponse>(`/api/e2ee/state${qs}`, { method: 'GET' });
  }

  async requestE2eeDeviceEnrollment(params: {
    deviceId: string;
    publicKeyJwk: E2eePublicKeyJwk;
    publicKeyFingerprint: string;
  }): Promise<{ device: E2eeDeviceRecord; idempotentReplay: boolean }> {
    return this.requestJson<{ device: E2eeDeviceRecord; idempotentReplay: boolean }>('/api/e2ee/devices/enroll/request', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  }

  async approveE2eeDeviceEnrollment(params: {
    approverDeviceId: string;
    targetDeviceId: string;
    wrappedKey: DeviceWrappedKeyEnvelope;
    expectedStateVersion?: number;
  }): Promise<{ device: E2eeDeviceRecord; stateVersion: number; idempotentReplay: boolean }> {
    return this.requestJson<{ device: E2eeDeviceRecord; stateVersion: number; idempotentReplay: boolean }>(
      '/api/e2ee/devices/enroll/approve',
      {
        method: 'POST',
        body: JSON.stringify(params),
      },
    );
  }

  async getE2eeRecoveryBlob(deviceId?: string): Promise<{
    recoveryBlob: RecoveryKeyBlob;
    currentKeyVersion: number;
    stateVersion: number;
  }> {
    const qs = deviceId ? `?${new URLSearchParams({ deviceId }).toString()}` : '';
    return this.requestJson<{
      recoveryBlob: RecoveryKeyBlob;
      currentKeyVersion: number;
      stateVersion: number;
    }>(`/api/e2ee/recovery-blob${qs}`, { method: 'GET' });
  }

  async recoverE2eeDevice(params: {
    deviceId: string;
    publicKeyJwk: E2eePublicKeyJwk;
    publicKeyFingerprint: string;
    selfWrappedKey: DeviceWrappedKeyEnvelope;
    recoveryVerifier: string;
  }): Promise<{
    device: E2eeDeviceRecord;
    keyVersion: number;
    stateVersion: number;
    idempotentReplay: boolean;
  }> {
    return this.requestJson<{
      device: E2eeDeviceRecord;
      keyVersion: number;
      stateVersion: number;
      idempotentReplay: boolean;
    }>('/api/e2ee/devices/recover', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  }

  async rotateE2eeKeys(params: {
    actorDeviceId: string;
    expectedKeyVersion: number;
    expectedStateVersion: number;
    newKeyId: string;
    wrappedKeys: readonly DeviceWrappedKeyEnvelope[];
    recoveryBlob: RecoveryKeyBlob;
    recoveryVerifierHash: string;
    rotationIdempotencyKey?: string;
  }): Promise<{
    keyVersion: number;
    keyId: string;
    stateVersion: number;
    rotationRequired: boolean;
    idempotentReplay: boolean;
  }> {
    return this.requestJson<{
      keyVersion: number;
      keyId: string;
      stateVersion: number;
      rotationRequired: boolean;
      idempotentReplay: boolean;
    }>('/api/e2ee/keys/rotate', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  }

  async exportCloudAccount(): Promise<CloudAccountExportPayload> {
    return this.requestJson<CloudAccountExportPayload>('/api/account/export', { method: 'GET' });
  }

  async deleteCloudAccount(): Promise<AccountDeletionResponse> {
    return this.requestJson<AccountDeletionResponse>('/api/account', {
      method: 'DELETE',
      body: JSON.stringify({ confirm: true }),
    });
  }

  async getBillingConfig() {
    return this.requestJson<{ billing: import('../../domain/premiumContracts').BillingPublicConfig }>(
      '/api/billing/config',
      { method: 'GET' },
    );
  }

  async createBillingCheckout(params?: {
    returnUrl?: string;
    premiumAgeDeclaration?: import('../../domain/eligibility').PremiumAgeOfMajorityDeclaration;
  }) {
    return this.requestJson<{ checkoutUrl: string; sessionId: string; provider: string }>(
      '/api/billing/checkout',
      {
        method: 'POST',
        body: JSON.stringify({
          ...(params?.returnUrl ? { returnUrl: params.returnUrl } : {}),
          ...(params?.premiumAgeDeclaration ? { premiumAgeDeclaration: params.premiumAgeDeclaration } : {}),
        }),
      },
    );
  }

  async createBillingPortal(params?: { returnUrl?: string }) {
    return this.requestJson<{ portalUrl: string; provider: string }>(
      '/api/billing/portal',
      {
        method: 'POST',
        body: JSON.stringify(params ?? {}),
      },
    );
  }

  async listCloudBackups(limit?: number) {
    const qs = limit !== undefined ? `?limit=${encodeURIComponent(String(limit))}` : '';
    return this.requestJson<{ backups: import('../../domain/premiumContracts').CloudBackupMetadata[] }>(
      `/api/backups${qs}`,
      { method: 'GET' },
    );
  }

  async createCloudBackup(params: {
    deviceId: string;
    backupType: 'initial' | 'incremental';
    parentBackupId?: string | null;
    schemaVersion?: number;
    encrypted?: boolean;
    payload: Record<string, unknown>;
  }) {
    return this.requestJson<{ backup: import('../../domain/premiumContracts').CloudBackupMetadata }>(
      '/api/backups',
      {
        method: 'POST',
        body: JSON.stringify(params),
      },
    );
  }

  async getCloudBackup(backupId: string, options?: { preview?: boolean }) {
    const qs = options?.preview ? '?preview=true' : '';
    return this.requestJson<{
      backup:
        | import('../../domain/premiumContracts').CloudBackupRestorePayload
        | (import('../../domain/premiumContracts').CloudBackupMetadata & { integrityVerified: boolean });
    }>(`/api/backups/${encodeURIComponent(backupId)}${qs}`, { method: 'GET' });
  }

  async deleteCloudBackup(backupId: string) {
    return this.requestJson<{ deleted: boolean; backupId: string }>(
      `/api/backups/${encodeURIComponent(backupId)}`,
      { method: 'DELETE' },
    );
  }

  async pushSyncBatch(batch: SyncPushBatchRequest): Promise<SyncPushResponse> {
    return this.requestJson<SyncPushResponse>('/api/sync/push', {
      method: 'POST',
      body: JSON.stringify(batch),
    });
  }

  async pullSyncPage(params: {
    deviceId: string;
    syncEpoch: number;
    afterServerSeq: number;
    snapshotHighWatermarkSeq?: number;
    pageSize?: number;
  }): Promise<SyncPullResponse> {
    const qs = new URLSearchParams({
      deviceId: params.deviceId,
      syncEpoch: String(params.syncEpoch),
      afterServerSeq: String(params.afterServerSeq),
    });
    if (params.snapshotHighWatermarkSeq !== undefined) {
      qs.set('snapshotHighWatermarkSeq', String(params.snapshotHighWatermarkSeq));
    }
    if (params.pageSize !== undefined) {
      qs.set('pageSize', String(params.pageSize));
    }
    return this.requestJson<SyncPullResponse>(`/api/sync/pull?${qs.toString()}`, { method: 'GET' });
  }

  async getSyncStatus() {
    return this.requestJson<{
      syncEpoch: number;
      maxServerSeq: number;
      totalSyncedRecords: number;
      xpLedgerCount: number;
      sensitiveRecordCount: number;
      devices: RegisteredDeviceInfo[];
    }>('/api/sync/status', { method: 'GET' });
  }

  async getLeaderboard(params: {
    period: LeaderboardPeriod;
    page?: number;
    pageSize?: number;
  }): Promise<LeaderboardPageResponse> {
    const qs = new URLSearchParams({
      period: params.period,
      page: String(params.page ?? 1),
      pageSize: String(params.pageSize ?? 20),
    });
    return this.requestJson<LeaderboardPageResponse>(`/api/leaderboard?${qs.toString()}`, { method: 'GET' });
  }

  async listCommunityPosts(params: {
    page?: number;
    pageSize?: number;
    category?: string;
  }): Promise<CommunityFeedResponse> {
    const qs = new URLSearchParams({
      page: String(params.page ?? 1),
      pageSize: String(params.pageSize ?? 15),
    });
    if (params.category) qs.set('category', params.category);
    return this.requestJson<CommunityFeedResponse>(`/api/community/posts?${qs.toString()}`, { method: 'GET' });
  }

  async getCommunityPostDetail(postId: string, commentsPage = 1): Promise<CommunityPostDetailResponse> {
    const qs = new URLSearchParams({ commentsPage: String(commentsPage) });
    return this.requestJson<CommunityPostDetailResponse>(
      `/api/community/posts/${encodeURIComponent(postId)}?${qs.toString()}`,
      { method: 'GET' },
    );
  }

  async createCommunityPost(params: {
    category: CommunityPostCategory;
    title: string;
    body: string;
  }): Promise<CommunityPostRecord> {
    const res = await this.requestJson<{ post: CommunityPostRecord }>('/api/community/posts', {
      method: 'POST',
      body: JSON.stringify(params),
    });
    return res.post;
  }

  async updateCommunityPost(
    postId: string,
    patch: { title?: string; body?: string; category?: CommunityPostCategory },
  ): Promise<CommunityPostRecord> {
    const res = await this.requestJson<{ post: CommunityPostRecord }>(
      `/api/community/posts/${encodeURIComponent(postId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(patch),
      },
    );
    return res.post;
  }

  async deleteCommunityPost(postId: string): Promise<void> {
    await this.requestJson(`/api/community/posts/${encodeURIComponent(postId)}`, { method: 'DELETE' });
  }

  async createCommunityComment(postId: string, body: string): Promise<CommunityCommentRecord> {
    const res = await this.requestJson<{ comment: CommunityCommentRecord }>(
      `/api/community/posts/${encodeURIComponent(postId)}/comments`,
      {
        method: 'POST',
        body: JSON.stringify({ body }),
      },
    );
    return res.comment;
  }

  async updateCommunityComment(commentId: string, body: string): Promise<CommunityCommentRecord> {
    const res = await this.requestJson<{ comment: CommunityCommentRecord }>(
      `/api/community/comments/${encodeURIComponent(commentId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ body }),
      },
    );
    return res.comment;
  }

  async deleteCommunityComment(commentId: string): Promise<void> {
    await this.requestJson(`/api/community/comments/${encodeURIComponent(commentId)}`, { method: 'DELETE' });
  }

  async reportCommunityContent(params: {
    targetType: 'post' | 'comment';
    targetId: string;
    reason: CommunityReportReason;
    details?: string;
  }) {
    return this.requestJson<{ reportId: string; targetAutoHidden: boolean; alreadyReported: boolean }>(
      '/api/community/reports',
      {
        method: 'POST',
        body: JSON.stringify(params),
      },
    );
  }

  async getPublicCommunityProfile(handle: string): Promise<PublicCommunityProfile> {
    const res = await this.requestJson<{ profile: PublicCommunityProfile }>(
      `/api/community/profiles/${encodeURIComponent(handle)}`,
      { method: 'GET' },
    );
    return res.profile;
  }
}
