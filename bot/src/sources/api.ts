// The real numbers, from the server (docs/api.md):
//   GET /health  no login; its "now" is the server clock, which preview mode can set to a pretend date
//   GET /stats   needs the bot's key, read from Windows Credential Manager by reference
import { readSecretRef } from '../secrets.ts';
import type { DataSource, Snapshot, Stats } from './types.ts';

export class ApiSource implements DataSource {
  readonly label: string;
  private readonly baseUrl: string;
  private readonly keyRef: string;

  constructor(baseUrl: string, keyRef: string) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.keyRef = keyRef;
    this.label = `api:${this.baseUrl}`;
  }

  private async get<T>(path: string, key?: string): Promise<T> {
    const res = await fetch(`${this.baseUrl}${path}`, {
      headers: key ? { Authorization: `Bearer ${key}` } : {},
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) {
      let code = '';
      try {
        code = ((await res.json()) as { error?: { code?: string } }).error?.code ?? '';
      } catch {
        // not JSON
      }
      throw new Error(`${path} answered ${res.status}${code ? ` ${code}` : ''}`);
    }
    return (await res.json()) as T;
  }

  async snapshot(): Promise<Snapshot> {
    const health = await this.get<{ now: string; preview: boolean }>('/health');
    const stats = await this.get<Stats>('/stats', await readSecretRef(this.keyRef));
    return { now: new Date(health.now), stats, kind: stats.preview ?? health.preview ? 'preview' : 'real' };
  }
}
