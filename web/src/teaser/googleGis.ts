/*
  Google Identity Services (GIS) loader + Web Crypto SHA-256 nonce generator.
  Used by OAuthButtons so Google's sign-in popup displays
  "to continue to kodomare.com" via supabase.auth.signInWithIdToken().

  Only activates on registered GCP JavaScript origins (kodomare.com,
  www.kodomare.com, dev.kodomare.com, http://localhost:5173) when running
  against live Supabase. Fails quietly to null on timeout / ad-block so
  OAuthButtons falls back cleanly to standard Supabase redirect OAuth.
*/

export type GisCredentialResponse = {
  credential?: string;
  select_by?: string;
};

export type GisIdConfiguration = {
  client_id: string;
  callback: (response: GisCredentialResponse) => void;
  nonce?: string;
  ux_mode?: 'popup' | 'redirect';
  auto_select?: boolean;
  cancel_on_tap_outside?: boolean;
};

export type GisButtonConfiguration = {
  type?: 'standard' | 'icon';
  theme?: 'outline' | 'filled_blue' | 'filled_black';
  size?: 'large' | 'medium' | 'small';
  text?: 'signin_with' | 'signup_with' | 'continue_with' | 'signin';
  shape?: 'rectangular' | 'pill' | 'circle' | 'square';
  logo_alignment?: 'left' | 'center';
  width?: number;
  locale?: string;
};

export type GoogleAccountsId = {
  initialize: (config: GisIdConfiguration) => void;
  renderButton: (parent: HTMLElement, options: GisButtonConfiguration) => void;
};

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: GoogleAccountsId;
      };
    };
  }
}

const GIS_SCRIPT_URL = 'https://accounts.google.com/gsi/client';
const GIS_SCRIPT_ID = 'google-gis-client';

/** Exact Authorized JavaScript Origins registered on GCP for the public Web Client ID. */
const GIS_ALLOWED_ORIGINS = new Set([
  'https://kodomare.com',
  'https://www.kodomare.com',
  'https://dev.kodomare.com',
  'http://localhost:5173',
]);

export function canUseGoogleGis(clientId: string, isStandIn: boolean): boolean {
  if (isStandIn || !clientId.trim()) return false;
  if (typeof window === 'undefined') return false;
  if (!GIS_ALLOWED_ORIGINS.has(window.location.origin)) return false;
  if (typeof crypto === 'undefined' || typeof crypto.getRandomValues !== 'function' || !crypto.subtle) {
    return false;
  }
  return true;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Creates a fresh cryptographic nonce pair:
 * - `hashedNonce` (SHA-256 hex) is passed to `google.accounts.id.initialize({ nonce })`
 * - `rawNonce` (32 random bytes hex) is passed to `supabase.auth.signInWithIdToken({ nonce })`
 */
export async function createNoncePair(): Promise<{ rawNonce: string; hashedNonce: string }> {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  const rawNonce = bytesToHex(bytes);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(rawNonce));
  const hashedNonce = bytesToHex(new Uint8Array(digest));
  return { rawNonce, hashedNonce };
}

let loadPromise: Promise<GoogleAccountsId | null> | null = null;

/** Loads `https://accounts.google.com/gsi/client` once. Resolves `null` if blocked or timed out. */
export function loadGoogleGis(timeoutMs = 3000): Promise<GoogleAccountsId | null> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.resolve(null);
  }
  const existing = window.google?.accounts?.id;
  if (existing) return Promise.resolve(existing);

  if (loadPromise) return loadPromise;

  loadPromise = new Promise<GoogleAccountsId | null>((resolve) => {
    let settled = false;
    const finish = (gis: GoogleAccountsId | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      if (!gis) loadPromise = null; // allow retry on next mount if transient
      resolve(gis);
    };

    const timer = window.setTimeout(() => {
      finish(window.google?.accounts?.id ?? null);
    }, timeoutMs);

    const onReady = () => finish(window.google?.accounts?.id ?? null);
    const onFail = () => finish(null);

    const existingScript = document.getElementById(GIS_SCRIPT_ID) as HTMLScriptElement | null;
    if (existingScript) {
      existingScript.addEventListener('load', onReady, { once: true });
      existingScript.addEventListener('error', onFail, { once: true });
      return;
    }

    const script = document.createElement('script');
    script.id = GIS_SCRIPT_ID;
    script.src = GIS_SCRIPT_URL;
    script.async = true;
    script.defer = true;
    script.addEventListener('load', onReady, { once: true });
    script.addEventListener('error', onFail, { once: true });
    document.head.appendChild(script);
  });

  return loadPromise;
}
