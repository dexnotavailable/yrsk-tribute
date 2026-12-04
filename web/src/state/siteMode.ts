/*
  Controls whether `/` renders the live Dark Teaser ('teaser') or the full v3.1
  concert site ('full').

  - Production kodomare.com builds set `VITE_SITE_MODE=teaser` in Cloudflare.
  - Local dev and dev.kodomare.com default to `'full'`.
  - Any tab can preview either via `?mode=teaser` or `?mode=full` (`?mode=reset` clears).
*/
import { useSyncExternalStore } from 'react';

export type SiteMode = 'teaser' | 'full';

const MODE_KEY = 'yrsk.siteMode';

const isSiteMode = (v: unknown): v is SiteMode => v === 'teaser' || v === 'full';

function envDefault(): SiteMode {
  const raw = (import.meta.env.VITE_SITE_MODE as string | undefined)?.trim().toLowerCase();
  return raw === 'teaser' ? 'teaser' : 'full';
}

function resolveSiteMode(): SiteMode {
  try {
    if (typeof window !== 'undefined') {
      const param = new URLSearchParams(window.location.search).get('mode');
      if (param === 'reset') {
        sessionStorage.removeItem(MODE_KEY);
      } else if (isSiteMode(param)) {
        sessionStorage.setItem(MODE_KEY, param);
        return param;
      }
      const saved = sessionStorage.getItem(MODE_KEY);
      if (isSiteMode(saved)) return saved;
    }
  } catch {
    // storage refused: fall back to env
  }
  return envDefault();
}

let current: SiteMode = resolveSiteMode();
const listeners = new Set<() => void>();

export function getSiteMode(): SiteMode {
  return current;
}

export function setSiteModeOverride(next: SiteMode | null): void {
  try {
    if (next) sessionStorage.setItem(MODE_KEY, next);
    else sessionStorage.removeItem(MODE_KEY);
  } catch {
    // ignore
  }
  const resolved = next ?? envDefault();
  if (resolved !== current) {
    current = resolved;
    listeners.forEach((fn) => fn());
  }
}

export function useSiteMode(): SiteMode {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    getSiteMode,
    getSiteMode,
  );
}
