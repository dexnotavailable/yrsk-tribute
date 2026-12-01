// SePay calls this the moment money lands. Deploy with JWT checking off: SePay sends no JWT, and
// the HMAC signature is the check instead. Secret: SEPAY_WEBHOOK_KEY. See _shared/handlers.ts.
import { webhookHandler } from '../_shared/handlers.ts';
import { denoDeps } from '../_shared/rest.ts';

Deno.serve(webhookHandler(denoDeps));
