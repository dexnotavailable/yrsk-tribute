// Gives an existing account a role: buyer, door or admin. The person registers on the site first.
// Run: npm run set-role -- someone@example.com door
import { loadSettings, serverPath } from '../src/settings.ts';
import { openDb } from '../src/db.ts';
import { setRole } from '../src/accounts.ts';
import { realClock, consoleLogger } from '../src/core.ts';
import type { Role } from '../src/http.ts';

const [email, role] = process.argv.slice(2);
if (!email || !['buyer', 'door', 'admin'].includes(role)) {
  console.log('Usage: npm run set-role -- someone@example.com buyer|door|admin');
  process.exit(1);
}
const settings = loadSettings();
const db = openDb(serverPath(settings.DATABASE_PATH));
try {
  const user = setRole({ db, settings, clock: realClock(settings), log: consoleLogger }, email, role as Role);
  console.log(`${user.email} is now ${user.role}.`);
} catch (err) {
  console.log((err as Error).message);
  process.exitCode = 1;
} finally {
  db.close();
}
