import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import type {
  AdAvailabilityPort,
  AppServices,
  E2eeClientServicePort,
  E2eeClientStatusSnapshot,
  MeridianRepository,
  PremiumBackendPort,
  PremiumLocalState,
  PremiumPreferencesStorePort,
} from '../../application/ports';
import { PremiumService } from '../../application/premiumService';
import { classifyAdOutcome, type AdPlacementId, type AdProviderAdapter } from '../../domain/adContracts';
import { evaluateSensitiveSyncReadiness } from '../../domain/e2eeContracts';
import type { LocalSyncConflictEntry } from '../../domain/premiumContracts';
import type { SyncMutationEnvelope } from '../../domain/syncContracts';
import { AppProvider } from '../context/AppContext';
import { PremiumProvider } from '../context/PremiumContext';
import { AdSenseSlot } from './AdSenseSlot';
import { ProfilePremiumSection } from './ProfilePremiumSection';

function createStubStore(premiumModeEnabled: boolean): PremiumPreferencesStorePort {
  let state: PremiumLocalState = {
    premiumModeEnabled,
    adConsentGranted: true,
    multiDeviceSyncEnabled: false,
    syncReflections: false,
    syncCoachHistory: false,
    deviceId: 'dev_ui_test_1',
    deviceLabel: 'Test Browser',
    syncEpoch: 1,
    lastServerSeq: 0,
    lastSyncedAtIso: null,
    updatedAtIso: '2026-11-29T12:00:00.000Z',
  };
  let outbox: SyncMutationEnvelope[] = [];
  let conflicts: LocalSyncConflictEntry[] = [];
  let entityState: Record<string, { version: number; hash: string }> = {};

  return {
    loadState: () => state,
    saveState: (patch) => {
      state = { ...state, ...patch };
      return state;
    },
    subscribe: () => () => {},
    loadOutbox: () => outbox,
    saveOutbox: (items) => {
      outbox = items;
    },
    loadConflicts: () => conflicts,
    saveConflicts: (items) => {
      conflicts = items;
    },
    loadEntitySyncState: () => entityState,
    saveEntitySyncState: (map) => {
      entityState = map;
    },
    encryptSensitivePayload: async () => ({
      version: 1,
      algorithm: 'AES-256-GCM',
      keyId: 'test-key',
      keyVersion: 1,
      ivBase64: 'MTIzNDU2Nzg5MDEy',
      ciphertextBase64: 'YWJjZGVmZ2hpamtsbW5vcHFyc3R1dnd4eXo=',
      aad: 'v1:test',
    }),
    decryptSensitivePayload: async () => null,
    clearCloudSyncMetadata: () => {
      outbox = [];
      conflicts = [];
      entityState = {};
    },
  };
}

function createStubE2eeService(snapshot?: Partial<E2eeClientStatusSnapshot>): E2eeClientServicePort {
  const status: E2eeClientStatusSnapshot = {
    loading: false,
    compatibility: {
      supported: true,
      webCryptoAvailable: true,
      algorithms: { ecdhP256: true, hkdfSha256: true, pbkdf2Sha256: true, aes256Gcm: true, sha256: true },
      limitations: [],
    },
    serverState: null,
    localDeviceFingerprint: null,
    localDeviceSas: null,
    deviceKeypairPersisted: false,
    unlockedKeyVersions: [],
    readiness: evaluateSensitiveSyncReadiness({
      webCryptoSupported: true,
      deviceKeypairPersisted: false,
      accountInitialized: false,
      hasRecoveryBlob: false,
      deviceStatus: 'unregistered',
      currentKeyVersion: 0,
      hasCurrentKeyVersionUnlocked: false,
      rotationRequired: false,
    }),
    ...snapshot,
  };
  return {
    getStatus: () => status,
    subscribe: () => () => {},
    isSensitiveSyncReady: () => status.readiness.ready,
    refreshState: async () => status,
    prepareInitialEnrollment: async () => ({
      recoveryKey: 'VOSN-AAAA',
      deviceFingerprint: 'a'.repeat(64),
      deviceSas: 'AAAA · AAAA · AAAA · AAAA · AAAA · AAAA',
    }),
    completeInitialEnrollment: async () => status,
    requestDeviceEnrollment: async () => ({
      device: {
        deviceId: 'dev_ui_test_1',
        publicKeyJwk: { kty: 'EC', crv: 'P-256', x: 'a'.repeat(43), y: 'b'.repeat(43) },
        publicKeyFingerprint: 'a'.repeat(64),
        enrollmentStatus: 'pending_approval',
        authorizedByDeviceId: null,
        authorizedAtIso: null,
        revokedAtIso: null,
        createdAtIso: '2026-11-30T12:00:00.000Z',
      },
      deviceSas: 'AAAA · AAAA · AAAA · AAAA · AAAA · AAAA',
      status,
    }),
    approvePendingDevice: async () => status,
    recoverWithRecoveryKey: async () => status,
    prepareKeyRotationRecoveryKey: () => 'VOSN-BBBB',
    rotateAccountKeys: async () => status,
    clearInMemoryState: async () => {},
  };
}

function createTestServices(
  premiumModeEnabled: boolean,
  options?: { e2eeSnapshot?: Partial<E2eeClientStatusSnapshot> },
): AppServices {
  const store = createStubStore(premiumModeEnabled);
  const backend = {} as unknown as PremiumBackendPort;
  const repository = {} as unknown as MeridianRepository;
  const e2eeService = createStubE2eeService(options?.e2eeSnapshot);
  const premiumService = new PremiumService({
    repository,
    backend,
    store,
    isSensitiveSyncReady: () => e2eeService.isSensitiveSyncReady(),
  });

  const ads: AdProviderAdapter = {
    enabled: true,
    getPlacement: (id: AdPlacementId) => ({
      id,
      label: 'Dashboard Footer Slot',
      reservedHeightPx: 90,
      description: 'Test placement',
      premiumOnly: true,
    }),
  };

  const adAvailability: AdAvailabilityPort = {
    getConfig: (consentGranted) => ({
      publisherId: null,
      slots: {},
      consentGranted,
    }),
    probeAvailability: async ({ consentGranted }) =>
      classifyAdOutcome({
        isOnline: true,
        configValid: false,
        consentGranted,
        scriptLoadFailed: false,
        networkProbeSucceeded: true,
        adResourceBlocked: false,
        baitElementHidden: false,
        slotUnfilled: false,
      }),
  };

  return {
    repository,
    xpService: {} as AppServices['xpService'],
    xpSync: { tabId: 'tab-test-1', isSupported: false, subscribe: () => () => {}, publish: () => null, dispose: () => {} },
    aiService: {} as AppServices['aiService'],
    calibrationService: {} as AppServices['calibrationService'],
    personalContextEngine: {} as AppServices['personalContextEngine'],
    coachActionService: {} as AppServices['coachActionService'],
    capabilities: {} as AppServices['capabilities'],
    platform: {} as AppServices['platform'],
    social: {} as AppServices['social'],
    sync: {} as AppServices['sync'],
    ads,
    adAvailability,
    premiumService,
    e2eeService,
  };
}

describe('Meridian UI Rendering — Profile Plan Section, E2EE Panel & AdSense Free-Mode Isolation', () => {
  it('1. Renders ProfilePremiumSection on Free Plan with unavailable upgrade notice, API key separation, and zero ads', () => {
    const services = createTestServices(false);
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <AppProvider services={services}>
          <PremiumProvider>
            <ProfilePremiumSection />
            <AdSenseSlot placementId="dashboard_footer" />
          </PremiumProvider>
        </AppProvider>
      </MemoryRouter>,
    );

    assert.match(html, /Current Plan: Free/);
    assert.match(html, /Paid Premium \(\$0\.99\/mo\) · Coming Soon/);
    assert.match(html, /data-testid="upgrade-to-premium-unavailable"/);
    assert.match(html, /AI provider API keys and model usage charges are completely separate/i);
    assert.match(html, /data-testid="premium-purchase-declaration"/);
    assert.match(html, /href="\/pricing"/);
    assert.doesNotMatch(html, /VITE_ADSENSE_PUBLISHER_ID/);
    assert.doesNotMatch(html, /preview_free/);
    assert.doesNotMatch(html, /adsense-slot-dashboard_footer/);
    assert.doesNotMatch(html, /Automatic Multi-Device Sync/);
    assert.doesNotMatch(html, /Durable Object|MERIDIAN_DB|D1/);
  });

  it('2. Renders ProfilePremiumSection in Cloud Preview with Switch to Free, E2EE Panel (gated off by default), and ad consent when adapter enabled', () => {
    const services = createTestServices(true);
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <AppProvider services={services}>
          <PremiumProvider>
            <ProfilePremiumSection />
            <AdSenseSlot placementId="dashboard_footer" />
          </PremiumProvider>
        </AppProvider>
      </MemoryRouter>,
    );

    assert.match(html, /Current Plan: Premium \(Preview\)/);
    assert.match(html, /Switch to Free/);
    assert.match(html, /Automatic Multi-Device Sync/);
    assert.match(html, /End-to-End Encrypted Private Sync/);
    assert.match(html, /Sync Reflections \(Private · Encrypted\)/);
    assert.match(html, /Sync AI Coach History \(Private · Encrypted\)/);
    assert.match(html, /data-testid="toggle-reflection-sync" disabled=""/);
    assert.match(html, /data-testid="toggle-coach-sync" disabled=""/);
    assert.match(html, /adsense-slot-dashboard_footer/);
    assert.match(html, /toggle-ad-consent/);
    assert.match(html, /Allow sponsored ads \(optional\)/);
    assert.doesNotMatch(html, /VITE_ADSENSE_PUBLISHER_ID/);
    assert.doesNotMatch(html, /Durable Object|MERIDIAN_DB|D1/);
  });
});
