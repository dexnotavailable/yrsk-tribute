// Reads secrets by reference, the same two forms the server takes:
//   wincred://name  Windows Credential Manager on Dex's PC
//   env://NAME      an environment variable, for a host without Credential Manager
// The value is returned to the caller only; it is never logged, printed or passed on a command line.
import { Entry } from '@napi-rs/keyring';

const WINCRED = /^wincred:\/\/([A-Za-z0-9._-]+)$/;
const ENV = /^env:\/\/([A-Za-z_][A-Za-z0-9_]*)$/;

export function readSecretRef(ref: string): string {
  const env = ENV.exec(ref.trim());
  if (env) {
    const value = process.env[env[1]!]?.trim();
    if (!value) throw new Error(`${ref}: that environment variable is not set.`);
    return value;
  }
  const match = WINCRED.exec(ref.trim());
  if (!match) throw new Error(`Unsupported secret reference "${ref}". Expected wincred://name or env://NAME.`);
  if (process.platform !== 'win32') throw new Error('wincred:// references only work on Windows.');
  const target = match[1]!;
  let value: string | null = null;
  try {
    value = Entry.withTarget(target, 'yrsk-tribute-bot', 'bot').getPassword();
  } catch (err) {
    throw new Error(`Could not read ${ref} from Windows Credential Manager (${(err as Error).name}).`);
  }
  if (value === null) throw new Error(`${ref} is not stored in Windows Credential Manager on this PC.`);
  if (value.trim() === '') throw new Error(`${ref} exists but is empty. Store the value again (see deploy/secrets/README.md).`);
  return value.trim();
}

/** A safe description of a secret: length and shape only. */
export function describeSecret(value: string): string {
  const parts = value.split('.');
  return `${value.length} characters, ${parts.length} dot-separated parts`;
}
