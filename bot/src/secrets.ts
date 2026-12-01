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
import { fileURLToPath } from 'node:url';

const WINCRED = /^wincred:\/\/([A-Za-z0-9._-]+)$/;
const ENV = /^env:\/\/([A-Za-z_][A-Za-z0-9_]*)$/;
const READER = fileURLToPath(new URL('../tools/read-wincred.ps1', import.meta.url));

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
      { windowsHide: true, encoding: 'utf8', timeout: 30_000 },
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
