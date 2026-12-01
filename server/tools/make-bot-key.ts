// Makes the key the Discord bot uses for GET /stats and stores it straight into Credential Manager
// at BOT_API_KEY_REF (wincred://yrsk-tribute-bot-api-key). The key is never shown. Running it again
// replaces the key; restart the server and the bot afterwards.
// Run: npm run make-bot-key
import { randomBytes } from 'node:crypto';
import { loadSettings } from '../src/settings.ts';
import { writeWincred } from '../src/secrets.ts';

const ref = loadSettings().BOT_API_KEY_REF;
if (!ref) {
  console.log('BOT_API_KEY_REF is not set in server/settings.json.');
  process.exit(1);
}
const key = 'k_' + randomBytes(32).toString('base64url');
console.log(await writeWincred(ref, key));
console.log('Restart the server so it picks up the new key.');
