// Secrets come by reference: "wincred://name" from Windows Credential Manager on Dex's PC, or
// "env://NAME" from an environment variable on a host without Credential Manager.
// The value travels from PowerShell to this process through a pipe, never as a command argument,
// and is never logged.
import { execFile, spawn } from 'node:child_process';
import { serverPath } from './settings.ts';

export type SecretReader = (ref: string) => Promise<string | null>;

function nameFromRef(ref: string): string {
  const m = /^wincred:\/\/([A-Za-z0-9._-]+)$/.exec(ref);
  if (!m) throw new Error(`Not a wincred:// reference: ${ref}`);
  return m[1];
}

/** Reads a secret by reference: wincred://name (Credential Manager) or env://NAME (an environment variable). */
export const readSecret: SecretReader = async (ref) => {
  const env = /^env:\/\/([A-Za-z_][A-Za-z0-9_]*)$/.exec(ref);
  if (env) return process.env[env[1]] || null;
  return readWincred(ref);
};

/** Reads a Credential Manager secret. Answers null when no credential has that name. */
export const readWincred: SecretReader = (ref) => {
  const name = nameFromRef(ref);
  if (process.platform !== 'win32') return Promise.reject(new Error('Credential Manager exists only on Windows'));
  return new Promise((resolve, reject) => {
    execFile('powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', serverPath('tools/read-wincred.ps1'), '-Target', name],
      { windowsHide: true, encoding: 'utf8', timeout: 30_000 },
      (err, stdout) => {
        if (err) {
          if ((err as { code?: number }).code === 2) resolve(null);
          else reject(new Error(`Could not read ${ref} from Credential Manager (exit ${(err as { code?: number }).code})`));
          return;
        }
        resolve(stdout.length > 0 ? stdout : null);
      });
  });
};

/** Stores a secret, piping the value in on standard input. */
export function writeWincred(ref: string, value: string): Promise<string> {
  const name = nameFromRef(ref);
  return new Promise((resolve, reject) => {
    const child = spawn('powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', serverPath('tools/write-wincred.ps1'), '-Target', name],
      { windowsHide: true });
    let out = '';
    child.stdout.on('data', (c) => (out += c));
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve(out.trim()) : reject(new Error(out.trim() || `exit ${code}`))));
    child.stdin.end(value);
  });
}
