import type { Settings } from '../settings.ts';
import { ApiSource } from './api.ts';
import { FixtureSource } from './fixture.ts';
import type { DataSource } from './types.ts';

export function makeSource(s: Settings): DataSource {
  return s.dataSource === 'api' ? new ApiSource(s.apiUrl, s.apiKeyRef) : new FixtureSource(s.fixture);
}
