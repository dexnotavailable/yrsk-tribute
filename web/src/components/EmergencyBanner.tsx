import { useEffect, useState } from 'react';
import { api, type SiteBanner } from '../api';
import { useLang } from '../i18n';
import { Icon } from './icons/Icon';
import './EmergencyBanner.css';

const BANNER_CHANGED_EVENT = 'yrsk:banner-changed';
const BANNER_CHANNEL = 'yrsk:banner';
const BANNER_STORAGE_KEY = 'yrsk.banner.ping';
const BANNER_POLL_MS = 60_000;

function isSiteBanner(value: unknown): value is SiteBanner {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Record<string, unknown>;
  if (typeof candidate.enabled !== 'boolean') return false;
  if (candidate.level !== 'warning' && candidate.level !== 'critical') return false;
  if (candidate.updatedAt !== null && typeof candidate.updatedAt !== 'string') return false;
  if (!candidate.message || typeof candidate.message !== 'object') return false;
  const msg = candidate.message as Record<string, unknown>;
  return typeof msg.vi === 'string' && typeof msg.en === 'string';
}

export function EmergencyBanner() {
  const lang = useLang();
  const [banner, setBanner] = useState<SiteBanner | null>(null);

  useEffect(() => {
    let alive = true;
    let seq = 0;

    const load = () => {
      const reqId = ++seq;
      api
        .siteBanner()
        .then((next) => {
          if (alive && reqId === seq) setBanner(next);
        })
        .catch(() => {
          // Silently ignore network/API errors so public pages never crash.
        });
    };

    const applyPayload = (payload: unknown) => {
      if (isSiteBanner(payload)) {
        seq += 1;
        setBanner(payload);
        return;
      }
      load();
    };

    const onBannerChanged = (event: Event) => {
      applyPayload(event instanceof CustomEvent ? event.detail : null);
    };

    const onFocus = () => {
      load();
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        load();
      }
    };

    const onStorage = (event: StorageEvent) => {
      if (event.key !== BANNER_STORAGE_KEY) return;
      if (event.newValue) {
        try {
          const parsed: unknown = JSON.parse(event.newValue);
          if (parsed && typeof parsed === 'object' && 'banner' in parsed) {
            applyPayload((parsed as { banner: unknown }).banner);
            return;
          }
        } catch {
          // fall through to live fetch
        }
      }
      load();
    };

    let channel: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        channel = new BroadcastChannel(BANNER_CHANNEL);
        channel.onmessage = (event: MessageEvent) => {
          applyPayload(event.data);
        };
      } catch {
        channel = null;
      }
    }

    const pollTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        load();
      }
    }, BANNER_POLL_MS);

    load();
    window.addEventListener(BANNER_CHANGED_EVENT, onBannerChanged);
    window.addEventListener('focus', onFocus);
    window.addEventListener('storage', onStorage);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      alive = false;
      window.clearInterval(pollTimer);
      window.removeEventListener(BANNER_CHANGED_EVENT, onBannerChanged);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('storage', onStorage);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      channel?.close();
    };
  }, []);

  if (!banner || !banner.enabled) return null;

  const vi = banner.message.vi.trim();
  const en = banner.message.en.trim();
  const text = lang === 'en' ? en || vi : vi || en;
  if (!text) return null;

  const isCritical = banner.level === 'critical';

  return (
    <div
      className={`emergency-banner ${isCritical ? 'emergency-banner--critical' : 'emergency-banner--warning'}`}
      role={isCritical ? 'alert' : 'status'}
      aria-live="polite"
    >
      <div className="emergency-banner__inner">
        <Icon name={isCritical ? 'alert' : 'warning'} className="emergency-banner__icon" />
        <span className="emergency-banner__text">{text}</span>
      </div>
    </div>
  );
}
