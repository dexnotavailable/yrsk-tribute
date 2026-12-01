// The catch-up pull of SePay's payment list. Deploy with JWT checking off: only the database calls it,
// with a shared secret it keeps itself (x-pull-secret). Throttled and idempotent.
// Secret: SEPAY_API_TOKEN. See _shared/handlers.ts.
import { pullHandler } from '../_shared/handlers.ts';
import { denoDeps } from '../_shared/rest.ts';

Deno.serve(pullHandler(denoDeps));
