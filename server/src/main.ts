// Starts the server: npm start (from the server/ folder).
import { createApp } from './app.ts';
import { loadSettings, serverPath } from './settings.ts';
import { consoleLogger as log } from './core.ts';

const settings = loadSettings();
const app = createApp({ settings });
await app.init();
const port = await app.listen();
app.startJobs();

log.info(`Server on http://${settings.HOST}:${port}`);
log.info(`Database: ${settings.DATABASE_PATH === ':memory:' ? 'in memory' : serverPath(settings.DATABASE_PATH)}`);
log.info(`Hall: ${app.layout.name}${app.layout.standIn ? ' [STAND-IN]' : ''}`);
if (settings.PREVIEW_MODE) {
  log.info(`PREVIEW MODE: test payments on, everything made is tagged as preview data.`);
  if (settings.PREVIEW_CLOCK) log.info(`Pretend clock: ${app.core.clock.now().toISOString()} (PREVIEW_CLOCK)`);
}
log.info(`SePay payment list: ${settings.SEPAY_POLLING ? 'pulling' : 'off (SEPAY_POLLING=false)'}`);

const stop = async () => {
  log.info('Stopping');
  await app.close();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
