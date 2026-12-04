/*
  Simple 4-digit PIN gate for dev.kodomare.com preview builds.

  - Activates ONLY when VITE_PREVIEW_PIN or VITE_PREVIEW_PIN_HASH is set at build time.
  - Local dev has neither set, so it renders children immediately with zero friction.
  - NEVER hardcode any PIN or hash in source!
*/
import { useEffect, useRef, useState, type ClipboardEvent, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { KodomareLogo } from '../poster/KodomareLogo';
import './PinGate.css';

const UNLOCK_KEY = 'yrsk.preview.pin.ok.v1';

const ENV_PIN = ((import.meta.env.VITE_PREVIEW_PIN as string | undefined) ?? '').trim();
const ENV_PIN_HASH = ((import.meta.env.VITE_PREVIEW_PIN_HASH as string | undefined) ?? '').trim().toLowerCase();
const GATE_ACTIVE = ENV_PIN.length > 0 || ENV_PIN_HASH.length > 0;
const PIN_LENGTH = ENV_PIN.length > 0 ? ENV_PIN.length : 4;

async function sha256Hex(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

async function verifyPin(candidate: string): Promise<boolean> {
  if (ENV_PIN.length > 0) return candidate === ENV_PIN;
  if (ENV_PIN_HASH.length > 0 && typeof crypto !== 'undefined' && crypto.subtle) {
    const hash = await sha256Hex(candidate);
    return hash === ENV_PIN_HASH;
  }
  return false;
}

function isUnlocked(): boolean {
  if (!GATE_ACTIVE) return true;
  try {
    return sessionStorage.getItem(UNLOCK_KEY) === '1';
  } catch {
    return false;
  }
}

export function PinGate({ children }: { children: ReactNode }) {
  const [unlocked, setUnlocked] = useState<boolean>(isUnlocked);
  const [digits, setDigits] = useState<string[]>(() => Array.from({ length: PIN_LENGTH }, () => ''));
  const [error, setError] = useState(false);
  const [checking, setChecking] = useState(false);
  const inputs = useRef<(HTMLInputElement | null)[]>([]);

  useEffect(() => {
    if (!unlocked) {
      document.getElementById('boot')?.remove();
      inputs.current[0]?.focus();
    }
  }, [unlocked]);

  if (unlocked) return <>{children}</>;

  const attempt = async (nextDigits: string[]) => {
    const joined = nextDigits.join('');
    if (joined.length < PIN_LENGTH || checking) return;
    setChecking(true);
    const ok = await verifyPin(joined);
    setChecking(false);
    if (ok) {
      try {
        sessionStorage.setItem(UNLOCK_KEY, '1');
      } catch {
        // ignore
      }
      setUnlocked(true);
      return;
    }
    setError(true);
    setDigits(Array.from({ length: PIN_LENGTH }, () => ''));
    window.setTimeout(() => inputs.current[0]?.focus(), 30);
  };

  const setDigit = (index: number, raw: string) => {
    const char = raw.replace(/\D/g, '').slice(-1);
    setError(false);
    const next = digits.slice();
    next[index] = char;
    setDigits(next);
    if (char && index < PIN_LENGTH - 1) {
      inputs.current[index + 1]?.focus();
    }
    if (char && next.every((d) => d.length === 1)) {
      void attempt(next);
    }
  };

  const onKeyDown = (index: number, event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Backspace' && !digits[index] && index > 0) {
      event.preventDefault();
      const next = digits.slice();
      next[index - 1] = '';
      setDigits(next);
      inputs.current[index - 1]?.focus();
    }
  };

  const onPaste = (event: ClipboardEvent<HTMLInputElement>) => {
    const pasted = event.clipboardData.getData('text').replace(/\D/g, '').slice(0, PIN_LENGTH);
    if (!pasted) return;
    event.preventDefault();
    const next = Array.from({ length: PIN_LENGTH }, (_, i) => pasted[i] ?? '');
    setError(false);
    setDigits(next);
    if (pasted.length === PIN_LENGTH) {
      void attempt(next);
    } else {
      inputs.current[Math.min(pasted.length, PIN_LENGTH - 1)]?.focus();
    }
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    void attempt(digits);
  };

  return (
    <main className="pin-gate on-dark" aria-label="Preview access">
      <form className="pin-gate__card" onSubmit={onSubmit} noValidate>
        <KodomareLogo className="pin-gate__logo" onDark />
        <p className="pin-gate__eyebrow">PREVIEW BUILD</p>
        <h1 className="pin-gate__title">Enter preview PIN</h1>
        <div className="pin-gate__boxes" data-error={error || undefined}>
          {digits.map((digit, i) => (
            <input
              key={i}
              ref={(el) => {
                inputs.current[i] = el;
              }}
              type="password"
              inputMode="numeric"
              pattern="[0-9]*"
              maxLength={1}
              autoComplete="one-time-code"
              aria-label={`PIN digit ${i + 1}`}
              className="pin-gate__digit"
              value={digit}
              disabled={checking}
              onChange={(e) => setDigit(i, e.target.value)}
              onKeyDown={(e) => onKeyDown(i, e)}
              onPaste={onPaste}
            />
          ))}
        </div>
        {error ? (
          <p className="pin-gate__error" role="alert">
            Incorrect PIN. Try again.
          </p>
        ) : (
          <p className="pin-gate__hint">Internal team preview only.</p>
        )}
      </form>
    </main>
  );
}
