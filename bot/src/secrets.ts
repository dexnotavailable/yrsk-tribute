// Reads secrets by reference, the same two forms the server takes:
//   wincred://name  Windows Credential Manager on Dex's PC
//   env://NAME      an environment variable, for a host without Credential Manager
// The value is returned to the caller only; it is never logged, printed or passed on a command line.
//
// READ-ONLY. Credential Manager is read by bot/tools/read-wincred.ps1, which calls CredRead and
// nothing else; the value comes back through a pipe. Do not swap in a keyring library: on 1 Dec 2026
// @napi-rs/keyring's getPassword() was found to overwrite the entry with an empty value while
// reading, which is what blanked the bot token that day.
import { execFile } from 'node:child_process';
import { accessSync, constants, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const WINCRED = /^wincred:\/\/([A-Za-z0-9._-]+)$/;
const ENV = /^env:\/\/([A-Za-z_][A-Za-z0-9_]*)$/;
const WINDOWS_TEMP = /[/\\]windows[/\\]temp([/\\]|$)/i;
const READER = fileURLToPath(new URL('../tools/read-wincred.ps1', import.meta.url));

function isUsableTempDir(dir: string | undefined): dir is string {
  if (!dir || !dir.trim() || WINDOWS_TEMP.test(dir)) return false;
  try {
    accessSync(dir, constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

function pickWritableTempDir(baseEnv: NodeJS.ProcessEnv): string | null {
  const existingTemp = envLookup(baseEnv, 'TEMP');
  const existingTmp = envLookup(baseEnv, 'TMP');
  if (isUsableTempDir(existingTemp) && isUsableTempDir(existingTmp)) return existingTemp;

  const localAppData = envLookup(baseEnv, 'LOCALAPPDATA');
  const userProfile = envLookup(baseEnv, 'USERPROFILE');
  const candidates = [
    existingTemp,
    existingTmp,
    localAppData ? join(localAppData, 'Temp') : undefined,
    userProfile ? join(userProfile, 'AppData', 'Local', 'Temp') : undefined,
    'D:\\Dex\\Temp',
    tmpdir(),
  ];

  for (const dir of candidates) {
    if (isUsableTempDir(dir)) return dir;
  }
  for (const dir of ['D:\\Dex\\Temp', localAppData ? join(localAppData, 'Temp') : undefined]) {
    if (!dir || WINDOWS_TEMP.test(dir)) continue;
    try {
      mkdirSync(dir, { recursive: true });
      if (isUsableTempDir(dir)) return dir;
    } catch {
      // try next fallback
    }
  }
  return null;
}

function envLookup(env: NodeJS.ProcessEnv, key: string): string | undefined {
  const lower = key.toLowerCase();
  for (const [k, v] of Object.entries(env)) {
    if (k.toLowerCase() === lower && v !== undefined) return v;
  }
  return undefined;
}

/**
 * Ensures PowerShell's `Add-Type` compiler (`csc.exe`) receives a writable TEMP/TMP directory.
 * Some shells (including Antigravity) inherit `TEMP=C:\WINDOWS\TEMP`, which fails non-elevated compiles.
 */
export function powershellEnv(baseEnv: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...baseEnv };
  const curTemp = envLookup(baseEnv, 'TEMP');
  const curTmp = envLookup(baseEnv, 'TMP');
  if (isUsableTempDir(curTemp) && isUsableTempDir(curTmp)) return env;

  const chosen = pickWritableTempDir(baseEnv);
  if (!chosen) return env;

  for (const k of Object.keys(env)) {
    const low = k.toLowerCase();
    if (low === 'temp' || low === 'tmp') delete env[k];
  }
  env.TEMP = chosen;
  env.TMP = chosen;
  return env;
}

export async function readSecretRef(ref: string): Promise<string> {
  const env = ENV.exec(ref.trim());
  if (env) {
    const value = process.env[env[1]!]?.trim();
    if (!value) throw new Error(`${ref}: that environment variable is not set.`);
    return value;
  }
  const match = WINCRED.exec(ref.trim());
  if (!match) throw new Error(`Unsupported secret reference "${ref}". Expected wincred://name or env://NAME.`);
  if (process.platform !== 'win32') throw new Error('wincred:// references only work on Windows. Use env://NAME elsewhere.');
  const value = await readWincred(match[1]!);
  if (value === null) throw new Error(`${ref} is not stored in Windows Credential Manager on this PC.`);
  if (value.trim() === '') throw new Error(`${ref} exists but is empty. Store the value again (see deploy/secrets/README.md).`);
  return value.trim();
}

function readWincred(target: string): Promise<string | null> {
  return new Promise((resolve, reject) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', READER, '-Target', target],
      { env: powershellEnv(), windowsHide: true, encoding: 'utf8', timeout: 30_000 },
      (err, stdout) => {
        if (err) {
          const code = (err as { code?: number }).code;
          if (code === 2) resolve(null);
          else reject(new Error(`Could not read wincred://${target} (exit ${code}).`));
          return;
        }
        resolve(stdout);
      },
    );
  });
}

/** A safe description of a secret: length and shape only. */
export function describeSecret(value: string): string {
  return `${value.length} characters, ${value.split('.').length} dot-separated parts`;
}
