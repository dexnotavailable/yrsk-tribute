// Made-up numbers from bot/fixtures/<name>.json, for judging the look before real sales exist.
// Each file is a pretend Supabase rpc('stats') answer plus the pretend "now" it describes.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { DataSource, Snapshot, Stats } from './types.ts';

export interface FixtureFile extends Stats { _read_me?: string; case: string; now: string }

export function fixturePath(name: string): string {
  if (!/^[a-z0-9-]+$/.test(name)) throw new Error(`Bad fixture name "${name}"`);
  return fileURLToPath(new URL(`../../fixtures/${name}.json`, import.meta.url));
}

export class FixtureSource implements DataSource {
  readonly label: string;
  private readonly name: string;

  constructor(name: string) {
    this.name = name;
    this.label = `fixture:${name}`;
  }

  async snapshot(): Promise<Snapshot> {
    // Read fresh each time, so editing the file changes the next post.
    const file = JSON.parse(readFileSync(fixturePath(this.name), 'utf8')) as FixtureFile;
    return { now: new Date(file.now), stats: file, kind: 'fixture' };
  }
}
