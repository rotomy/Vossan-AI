import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, RefreshCw, ShieldAlert, Sparkles } from 'lucide-react';
import type { AdPlacementId, AdSlotState } from '../../domain/adContracts';
import { useApp } from '../context/AppContext';
import { usePremium } from '../context/PremiumContext';
import { ChamferPanel } from '../design-system/hud';
import { Button } from '../design-system/primitives';

/**
 * Reusable Google AdSense Slot & Free Premium Preview Ad Placeholder (L3 Presentation).
 *
 * Guarantees:
 * - Free Mode: Renders NOTHING (zero scripts, zero DOM elements, zero requests).
 * - Paid Entitlement (future): Renders NOTHING (ad-free).
 * - Free Premium Preview Mode:
 *   - When real Google AdSense publisher & slot IDs are configured and consented, mounts the live
 *     responsive `<ins className="adsbygoogle">` slot.
 *   - When AdSense credentials are not yet configured, renders a clean, clearly labeled user-facing
 *     Ad Placeholder integrated with Meridian's design system (zero developer jargon, zero fake ads).
 *   - Cleanly handles consent_unavailable, network_error, script_error, no_fill, and ad_blocked.
 */
export const AdSenseSlot: React.FC<{
  placementId: AdPlacementId;
  className?: string;
}> = ({ placementId, className = '' }) => {
  const { services } = useApp();
  const { experience, localState, adClassification } = usePremium();
  const insRef = useRef<HTMLModElement | null>(null);
  const pushedSlotRef = useRef<string | null>(null);
  const [slotState, setSlotState] = useState<AdSlotState>('disabled');
  const [regionAdsAllowed, setRegionAdsAllowed] = useState<boolean>(false);

  useEffect(() => {
    let active = true;
    if (!services.ads.enabled || !experience.shouldShowAds) {
      setRegionAdsAllowed(false);
      return;
    }
    fetch('/api/region-status', { credentials: 'same-origin' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { adsAllowed?: boolean } | null) => {
        if (active) setRegionAdsAllowed(data?.adsAllowed === true);
      })
      .catch(() => {
        if (active) setRegionAdsAllowed(false);
      });
    return () => {
      active = false;
    };
  }, [services.ads.enabled, experience.shouldShowAds]);

  const meta = services.ads.getPlacement(placementId);
  const config = services.adAvailability.getConfig(localState.adConsentGranted);
  const slotId = config.slots[placementId];
  const classificationStatus = adClassification?.status ?? null;
  const canRenderAd =
    services.ads.enabled === true &&
    experience.shouldShowAds &&
    regionAdsAllowed &&
    localState.adConsentGranted &&
    Boolean(config.publisherId && slotId) &&
    classificationStatus !== 'ad_blocked' &&
    classificationStatus !== 'network_error' &&
    classificationStatus !== 'script_error';

  useEffect(() => {
    if (!services.ads.enabled) {
      pushedSlotRef.current = null;
      setSlotState('disabled');
      return;
    }
    if (!experience.shouldShowAds) {
      pushedSlotRef.current = null;
      setSlotState('disabled');
      return;
    }
    if (!localState.adConsentGranted) {
      pushedSlotRef.current = null;
      setSlotState('consent_unavailable');
      return;
    }
    if (!config.publisherId || !slotId) {
      pushedSlotRef.current = null;
      setSlotState('config_missing');
      return;
    }
    if (classificationStatus === 'ad_blocked') {
      pushedSlotRef.current = null;
      setSlotState('ad_blocked');
      return;
    }
    if (classificationStatus === 'network_error') {
      pushedSlotRef.current = null;
      setSlotState('network_error');
      return;
    }
    if (classificationStatus === 'script_error') {
      pushedSlotRef.current = null;
      setSlotState('script_error');
      return;
    }

    setSlotState((current) => (current === 'loaded' || current === 'no_fill' ? current : 'loading'));
  }, [
    services.ads.enabled,
    experience.shouldShowAds,
    localState.adConsentGranted,
    config.publisherId,
    slotId,
    classificationStatus,
  ]);

  useEffect(() => {
    if (!canRenderAd) return;
    if (slotState !== 'loading' && slotState !== 'loaded') return;
    const el = insRef.current;
    if (!el) return;

    const slotKey = `${config.publisherId ?? ''}:${slotId ?? ''}:${placementId}`;
    if (pushedSlotRef.current !== slotKey) {
      try {
        const adsWindow = window as unknown as {
          adsbygoogle?: unknown[] & { requestNonPersonalizedAds?: number };
        };
        const adsQueue = (adsWindow.adsbygoogle = adsWindow.adsbygoogle || []);
        // Default to non-personalized ads (13+ audience posture; avoids behavioral profiling).
        adsQueue.requestNonPersonalizedAds = 1;
        adsQueue.push({});
        pushedSlotRef.current = slotKey;
      } catch {
        pushedSlotRef.current = null;
        setSlotState('script_error');
        return;
      }
    }

    const checkStatus = () => {
      const status = el.getAttribute('data-ad-status');
      if (status === 'filled') setSlotState('loaded');
      else if (status === 'unfilled') setSlotState('no_fill');
    };
    checkStatus();
    const observer = new MutationObserver(checkStatus);
    observer.observe(el, { attributes: true, attributeFilter: ['data-ad-status'] });
    return () => observer.disconnect();
  }, [canRenderAd, slotState, config.publisherId, slotId, placementId]);

  // Strictly render nothing in Free Mode or paid entitlement mode
  if (!services.ads.enabled || !experience.shouldShowAds) {
    return null;
  }

  return (
    <aside
      aria-label={`Sponsored placement: ${meta.label}`}
      data-testid={`adsense-slot-${placementId}`}
      data-ad-slot-state={slotState}
      className={`mt-6 pt-4 border-t border-[var(--border-subtle)] ${className}`}
    >
      <div className="flex items-center justify-between mb-1.5">
        <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-[var(--ink-muted)]">
          Sponsored · Supports Free Premium Preview
        </span>
        <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-[var(--ink-muted)]">
          {meta.label}
        </span>
      </div>

      {/* Clean user-facing Ad Placeholder during Free Preview when AdSense IDs are not yet attached */}
      {slotState === 'config_missing' && (
        <div
          style={{ minHeight: `${meta.reservedHeightPx}px` }}
          data-testid={`ad-placeholder-${placementId}`}
          className="chamfer-sm border border-[var(--border-subtle)] bg-[var(--surface-elevated)]/70 px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 chamfer-xs bg-[var(--accent-soft)] border border-[var(--accent-primary)]/30 flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4 text-[var(--accent-primary)]" />
            </div>
            <div>
              <p className="text-xs font-semibold text-[var(--ink-primary)]">
                Reserved Ad Space · Free Premium Preview
              </p>
              <p className="text-xs text-[var(--ink-secondary)] mt-0.5">
                Light, non-intrusive ads keep Vossan AI Premium features free during the preview period.
              </p>
            </div>
          </div>
          <span className="font-mono text-[10px] uppercase tracking-[0.12em] px-2.5 py-1 chamfer-xs border border-[var(--border-subtle)] text-[var(--ink-muted)] self-start sm:self-center shrink-0">
            Ad Placement
          </span>
        </div>
      )}

      {slotState === 'consent_unavailable' && (
        <div className="chamfer-sm border border-[var(--border-subtle)] bg-[var(--surface-canvas)] px-4 py-3 text-xs text-[var(--ink-secondary)]">
          Sponsored placements are currently paused.
        </div>
      )}

      {(slotState === 'network_error' || slotState === 'script_error') && (
        <div className="chamfer-sm border border-[var(--border-subtle)] bg-[var(--surface-canvas)] px-4 py-3 text-xs text-[var(--ink-secondary)]">
          {slotState === 'network_error'
            ? 'Sponsored placement is unavailable while offline.'
            : 'Sponsored placement could not load right now.'}
        </div>
      )}

      {slotState === 'no_fill' && (
        <div className="chamfer-sm border border-[var(--border-subtle)] bg-[var(--surface-canvas)] px-4 py-2.5 text-xs text-[var(--ink-muted)]">
          No sponsored placement is available right now.
        </div>
      )}

      {slotState === 'ad_blocked' && (
        <div className="chamfer-sm border border-[var(--state-warning)]/60 bg-[var(--surface-canvas)] px-4 py-3 flex items-center gap-2.5 text-xs text-[var(--ink-secondary)]">
          <AlertTriangle className="w-4 h-4 text-[var(--state-warning)] shrink-0" />
          <span>An ad blocker is preventing ads from loading. Allow ads on Vossan AI to support Free Premium Mode.</span>
        </div>
      )}

      {canRenderAd && (slotState === 'loading' || slotState === 'loaded') && (
        <div style={{ minHeight: `${meta.reservedHeightPx}px` }} className="w-full overflow-hidden chamfer-sm">
          <ins
            ref={insRef}
            className="adsbygoogle block w-full"
            style={{ display: 'block', minHeight: `${meta.reservedHeightPx}px` }}
            data-ad-client={config.publisherId}
            data-ad-slot={slotId}
            data-ad-format="auto"
            data-full-width-responsive="true"
            {...(config.testMode ? { 'data-adtest': 'on' } : {})}
          />
        </div>
      )}
    </aside>
  );
};

/**
 * Ad-Blocker Guidance Gate for Ad-Dependent Premium Features (Leaderboard, Community).
 * Never wraps Profile, Settings, Data Management, Export, Deletion, or Privacy controls.
 */
export const AdBlockPremiumGate: React.FC<{
  featureName: string;
  children: React.ReactNode;
}> = ({ featureName, children }) => {
  const { experience, adClassification, adChecking, recheckAds } = usePremium();

  if (!experience.adDependentFeaturesRestricted) {
    return <>{children}</>;
  }

  return (
    <ChamferPanel
      chamfer="lg"
      brackets
      className="p-6 border border-[var(--state-warning)]/60 space-y-4"
      data-testid="adblock-premium-gate"
    >
      <div className="flex items-start gap-3">
        <ShieldAlert className="w-6 h-6 text-[var(--state-warning)] shrink-0 mt-0.5" />
        <div className="space-y-1.5">
          <h2 className="font-display text-base font-semibold text-[var(--ink-primary)]">
            {featureName} requires ads to be enabled during Free Premium Mode
          </h2>
          <p className="text-sm text-[var(--ink-secondary)] leading-relaxed">
            {adClassification?.message ??
              'An ad blocker is preventing ads from loading on Vossan AI.'}
          </p>
        </div>
      </div>

      <div className="chamfer-sm border border-[var(--border-subtle)] bg-[var(--surface-canvas)] p-4 space-y-2 text-xs text-[var(--ink-secondary)]">
        <p className="font-mono uppercase tracking-[0.12em] text-[var(--ink-primary)]">
          How to allow ads on Vossan AI
        </p>
        <ol className="list-decimal pl-5 space-y-1.5 leading-relaxed">
          <li>Open your browser&apos;s ad blocker or content-blocking extension menu.</li>
          <li>Choose <strong>Pause on this site</strong> or add Vossan AI to your allowlist.</li>
          <li>Click <strong>Recheck Ad Availability</strong> below to continue using {featureName}.</li>
        </ol>
        <p className="text-[var(--ink-muted)] pt-1">
          Your local data, Profile settings, Data Management export, account deletion, and privacy controls remain accessible at all times.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={() => void recheckAds()} disabled={adChecking}>
          <RefreshCw className={`w-4 h-4 ${adChecking ? 'animate-spin' : ''}`} />
          {adChecking ? 'Checking...' : 'Recheck Ad Availability'}
        </Button>
      </div>
    </ChamferPanel>
  );
};
