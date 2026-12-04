/*
  Personal referral link (/r/:code) storage, URL formatting, and clipboard helpers.
  Completely separate from staff marketing link attribution (/p/:code / yrsk.link.v1).
*/

export const REFERRER_STORAGE_KEY = 'yrsk_referrer_code';
export const REWARD_UPDATED_EVENT = 'yrsk:reward-updated';
export const REFERRAL_CODE_RE = /^[a-z0-9]{4,16}$/i;

export function normalizeReferralCode(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!REFERRAL_CODE_RE.test(trimmed)) return null;
  return trimmed.toLowerCase();
}

export function saveReferrerCode(raw: string): boolean {
  const clean = normalizeReferralCode(raw);
  if (!clean) return false;
  try {
    localStorage.setItem(REFERRER_STORAGE_KEY, clean);
    return true;
  } catch {
    return false;
  }
}

export function getReferrerCode(): string | null {
  try {
    return normalizeReferralCode(localStorage.getItem(REFERRER_STORAGE_KEY));
  } catch {
    return null;
  }
}

export function clearReferrerCode(): void {
  try {
    localStorage.removeItem(REFERRER_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

export function notifyRewardUpdated(): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent(REWARD_UPDATED_EVENT));
  } catch {
    // ignore
  }
}

export function buildReferralUrl(code: string): string {
  const clean = normalizeReferralCode(code) ?? code.trim().toLowerCase();
  if (typeof window !== 'undefined' && window.location?.origin) {
    return `${window.location.origin}/r/${clean}`;
  }
  return `https://kodomare.com/r/${clean}`;
}

export function formatReferralDisplay(code: string): string {
  const clean = normalizeReferralCode(code) ?? code.trim().toLowerCase();
  if (typeof window !== 'undefined' && window.location?.host) {
    const host = window.location.host.replace(/^www\./i, '');
    if (host.endsWith('kodomare.com')) return `${host}/r/${clean}`;
  }
  return `kodomare.com/r/${clean}`;
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to execCommand fallback
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.top = '-9999px';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

export function canNativeShare(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.share === 'function';
}
