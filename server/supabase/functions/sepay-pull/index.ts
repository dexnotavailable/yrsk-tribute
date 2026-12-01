// The catch-up pull of SePay's payment list. Deploy with JWT checking off so the schedule and the pay
// page can both ask for a pull; it is throttled and idempotent. Secret: SEPAY_API_TOKEN.
// See _shared/handlers.ts.
import { pullHandler } from '../_shared/handlers.ts';
import { denoDeps } from '../_shared/rest.ts';

Deno.serve(pullHandler(denoDeps));
