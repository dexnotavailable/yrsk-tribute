/*
  The real back: the Supabase project, as docs/api.md describes, plus the
  Wave 2 survey, link attribution, OAuth, and /staff RPCs.

  Every call is a database function through `supabase.rpc(...)`. Logging in is
  Supabase's own; it keeps the session in the browser and sends it with every
  call. A refused call becomes an ApiError with the contract's code
  (`error.message`), status (`error.code` "PT409" -> 409) and details
  (`error.hint`, JSON text).
*/
import type { AuthError, RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';
import { createAuthFlag, type ApiClient, type SeatChange } from './client';
import { ApiError } from './errors';
import { ShapeError, shapes } from './shapes';
import type {
  AccountSummary,
  AdminTicket,
  ApiErrorCode,
  AuthProviders,
  SeatState,
  StaffLink,
  StaffSurveySummary,
  SurveyQualityCounts,
  SurveyQualityFlag,
  User,
} from './types';

const ALL_QUALITY_FLAGS: readonly SurveyQualityFlag[] = [
  'duplicate_device',
  'ip_burst',
  'too_fast',
  'all_options_mash',
  'straight_line',
  'budget_mismatch',
  'gibberish_text',
];

function normalizeQualityCounts(raw?: SurveyQualityCounts): SurveyQualityCounts | undefined {
  if (!raw) return undefined;
  const byFlag = {} as Record<SurveyQualityFlag, number>;
  for (const flag of ALL_QUALITY_FLAGS) {
    byFlag[flag] = typeof raw.byFlag?.[flag] === 'number' ? raw.byFlag[flag] : 0;
  }
  return {
    total: raw.total,
    clean: raw.clean,
    flagged: raw.flagged,
    byFlag,
  };
}

/** "Errors": every code the contract's table has. Anything else is reported as 'bad_response'. */
const CONTRACT_CODES: ReadonlySet<string> = new Set<ApiErrorCode>([
  'bad_request', 'login_needed', 'not_allowed', 'not_found', 'rate_limited', 'seat_taken', 'seat_blocked',
  'tier_not_on_sale', 'tier_sold_out', 'too_many_seats', 'order_not_held', 'checked_in', 'not_queued',
  'code_taken', 'already_claimed', 'cannot_demote_self', 'already_cancelled', 'survey_closed',
  'coupon_expired', 'coupon_unavailable',
]);

function normalizeLink(raw: StaffLink): StaffLink {
  const cb = raw.claimedBy as unknown;
  const claimedBy =
    typeof cb === 'string'
      ? cb
      : cb && typeof cb === 'object' && 'name' in cb && typeof (cb as { name?: unknown }).name === 'string'
        ? (cb as { name: string }).name
        : null;
  return { ...raw, claimedBy };
}

function normalizeAccount(raw: AccountSummary): AccountSummary {
  return { ...raw, email: raw.email ?? '' };
}

function normalizeAdminTicket(raw: AdminTicket): AdminTicket {
  if (raw.checkedInAt && raw.status === 'valid') {
    return { ...raw, status: 'checked_in' };
  }
  return raw;
}

const SEAT_STATES: ReadonlySet<string> = new Set<SeatState>(['free', 'held', 'sold', 'blocked', 'mine']);

/** "The seat map, live": ask `hall()` this often while the live connection is down. */
const SEAT_FALLBACK_MS = 15_000;

type PostgrestLikeError = { message?: unknown; details?: unknown; hint?: unknown; code?: unknown };

function parseHint(hint: unknown): Record<string, unknown> {
  if (typeof hint !== 'string' || hint.trim() === '') return {};
  try {
    const parsed: unknown = JSON.parse(hint);
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  } catch {
    return { hint };
  }
}

/** A refused rpc call, as the contract's "Errors" section describes it. */
function fromPostgrest(fn: string, error: PostgrestLikeError, httpStatus: number, loggedIn: boolean): ApiError {
  const message = typeof error.message === 'string' ? error.message : '';
  const pgCode = typeof error.code === 'string' ? error.code : '';
  const devText = typeof error.details === 'string' && error.details ? error.details : message;
  if (httpStatus === 0) return new ApiError(0, 'network', `No answer for ${fn}: ${message}`);

  const fromCode = /^PT(\d{3})$/.exec(pgCode);
  const status = fromCode ? Number(fromCode[1]) : httpStatus;
  if (CONTRACT_CODES.has(message)) {
    return new ApiError(status, message as ApiErrorCode, `${fn}: ${devText}`, parseHint(error.hint));
  }
  // "42501 means this role may not call it at all": logged out -> login_needed; logged in -> not_allowed.
  if (pgCode === '42501') {
    return loggedIn
      ? new ApiError(403, 'not_allowed', `${fn}: ${message}`)
      : new ApiError(401, 'login_needed', `${fn}: ${message}`);
  }
  return new ApiError(status || 502, 'bad_response', `Unexpected error from ${fn} (HTTP ${httpStatus}, ${pgCode}): ${message}`, {
    serverCode: pgCode,
    serverMessage: message,
  });
}

/** Supabase's own login errors, mapped to the site's codes. */
function fromAuth(error: AuthError | Error, during: 'register' | 'login' | 'oauth'): ApiError {
  const code = 'code' in error && typeof error.code === 'string' ? error.code : '';
  const status = 'status' in error && typeof error.status === 'number' ? error.status : 0;
  const name = error.name;
  const message = `Supabase auth (${during}): ${error.message}`;
  if (name === 'AuthRetryableFetchError' || status === 0) return new ApiError(0, 'network', message);
  switch (code) {
    case 'invalid_credentials':
      return new ApiError(400, 'wrong_login', message);
    case 'user_already_exists':
    case 'email_exists':
      return new ApiError(422, 'email_taken', message);
    case 'email_not_confirmed':
      return new ApiError(400, 'confirm_email', message);
    case 'over_request_rate_limit':
    case 'over_email_send_rate_limit':
    case 'over_sms_send_rate_limit':
      return new ApiError(429, 'too_many_attempts', message);
    case 'weak_password':
      return new ApiError(422, 'bad_request', message, { field: 'password' });
    case 'email_address_invalid':
    case 'email_address_not_authorized':
      return new ApiError(400, 'bad_request', message, { field: 'email' });
    case 'validation_failed':
      return new ApiError(400, 'bad_request', message, { field: /password/i.test(error.message) ? 'password' : 'email' });
  }
  if (name === 'AuthWeakPasswordError') return new ApiError(422, 'bad_request', message, { field: 'password' });
  if (status === 429) return new ApiError(429, 'too_many_attempts', message);
  return new ApiError(status || 502, 'bad_response', message, { serverCode: code });
}

/** Supabase's own storage key for the session, so the first `isLoggedIn()` can answer before the library has loaded. */
function hasSavedSession(url: string): boolean {
  try {
    const ref = new URL(url).hostname.split('.')[0] ?? '';
    return typeof localStorage !== 'undefined' && localStorage.getItem(`sb-${ref}-auth-token`) !== null;
  } catch {
    return false;
  }
}

export function createSupabaseClient(url: string, publishableKey: string): ApiClient {
  const auth = createAuthFlag(hasSavedSession(url));
  let cachedProviders: Promise<AuthProviders> | null = null;

  const ready: Promise<SupabaseClient> = import('@supabase/supabase-js').then(({ createClient }) => {
    const sb = createClient(url, publishableKey);
    sb.auth.onAuthStateChange((_event, session) => {
      // Never call back into supabase from inside this callback (it holds a lock): tell listeners on the next turn.
      setTimeout(() => auth.set(session !== null), 0);
    });
    return sb;
  });

  async function client(): Promise<SupabaseClient> {
    try {
      return await ready;
    } catch (err) {
      throw new ApiError(0, 'network', `Could not load supabase-js: ${(err as Error)?.message ?? String(err)}`);
    }
  }

  async function rpc<T>(fn: string, check: (value: unknown, at: string) => T, args?: Record<string, unknown>): Promise<T> {
    const sb = await client();
    let answer: { data: unknown; error: PostgrestLikeError | null; status: number };
    try {
      answer = await sb.rpc(fn, args);
    } catch (err) {
      throw new ApiError(0, 'network', `No answer for ${fn}: ${(err as Error)?.message ?? String(err)}`);
    }
    if (answer.error) {
      const error = fromPostgrest(fn, answer.error, answer.status, auth.get());
      if (error.code === 'login_needed' && auth.get()) void sb.auth.signOut({ scope: 'local' });
      throw error;
    }
    try {
      return check(answer.data, fn);
    } catch (err) {
      if (err instanceof ShapeError) throw new ApiError(answer.status || 200, 'bad_response', `Answer from ${fn} has the wrong shape: ${err.message}`);
      throw err;
    }
  }

  const me = async (): Promise<User> => (await rpc('me', shapes.user)).user;

  async function signedIn(during: 'register' | 'login', hasSession: boolean): Promise<User> {
    if (!hasSession) throw new ApiError(400, 'confirm_email', `Supabase auth (${during}): no session until the email is confirmed`);
    auth.set(true);
    return me();
  }

  return {
    serverTime: () => rpc('server_time', shapes.serverTime),
    tiers: async () => (await rpc('list_tiers', shapes.tiers)).tiers,
    hall: () => rpc('hall', shapes.hall),
    progress: () => rpc('progress', shapes.progress),

    watchSeats(onChange: SeatChange): () => void {
      let stopped = false;
      let channel: RealtimeChannel | null = null;
      let timer: ReturnType<typeof setInterval> | null = null;

      const askHall = async () => {
        try {
          const hall = await rpc('hall', shapes.hall);
          if (!stopped) hall.seats.forEach((seat) => onChange(seat.id, seat.state, seat.holdExpiresAt));
        } catch {
          // A missed look is not a failure: the next one is 15 seconds away.
        }
      };
      const startFallback = () => {
        if (timer === null && !stopped) timer = setInterval(() => void askHall(), SEAT_FALLBACK_MS);
      };
      const stopFallback = () => {
        if (timer !== null) clearInterval(timer);
        timer = null;
      };

      startFallback();
      void client().then(
        (sb) => {
          if (stopped) return;
          channel = sb
            .channel(`seats-${Math.random().toString(36).slice(2)}`)
            .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'seats' }, (payload) => {
              const row = payload.new as Record<string, unknown>;
              const id = row.id;
              const state = row.state;
              const expires = row.hold_expires_at;
              if (typeof id !== 'string' || typeof state !== 'string' || !SEAT_STATES.has(state)) return;
              onChange(id, state as SeatState, typeof expires === 'string' ? expires : null);
            })
            .subscribe((status) => {
              if (stopped) return;
              if (status === 'SUBSCRIBED') {
                stopFallback();
                void askHall();
              } else {
                startFallback();
              }
            });
        },
        () => undefined,
      );

      return () => {
        stopped = true;
        stopFallback();
        const ch = channel;
        channel = null;
        if (ch) void ready.then((sb) => sb.removeChannel(ch));
      };
    },

    getEnabledAuthProviders() {
      if (!cachedProviders) {
        const cleanBase = url.replace(/\/+$/, '');
        cachedProviders = fetch(`${cleanBase}/auth/v1/settings`, {
          headers: { apikey: publishableKey },
        })
          .then(async (res) => {
            if (!res.ok) return { google: false, discord: false, facebook: false, email: true };
            const data = (await res.json()) as { external?: Record<string, unknown> };
            const ext = data.external ?? {};
            return {
              google: Boolean(ext.google),
              discord: Boolean(ext.discord),
              facebook: Boolean(ext.facebook),
              email: ext.email === undefined ? true : Boolean(ext.email),
            };
          })
          .catch(() => ({ google: false, discord: false, facebook: false, email: true }));
      }
      return cachedProviders;
    },

    async signInWithOAuth(provider, redirectPath) {
      const sb = await client();
      const target =
        typeof window !== 'undefined'
          ? new URL(redirectPath ?? `${window.location.pathname}${window.location.search}`, window.location.origin).toString()
          : undefined;
      const { error } = await sb.auth.signInWithOAuth({
        provider,
        options: target ? { redirectTo: target } : undefined,
      });
      if (error) throw fromAuth(error, 'oauth');
    },

    async signInWithGoogleIdToken(idToken, rawNonce) {
      const sb = await client();
      const { data, error } = await sb.auth.signInWithIdToken({
        provider: 'google',
        token: idToken,
        nonce: rawNonce,
      });
      if (error) throw fromAuth(error, 'oauth');
      return signedIn('login', data.session !== null);
    },

    async register(input) {
      const sb = await client();
      const { data, error } = await sb.auth.signUp({ email: input.email.trim(), password: input.password });
      if (error) throw fromAuth(error, 'register');
      if (!data.session && data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
        throw new ApiError(422, 'email_taken', 'Supabase auth (register): that email already has an account');
      }
      return signedIn('register', data.session !== null);
    },

    async login(input) {
      const sb = await client();
      const { data, error } = await sb.auth.signInWithPassword({ email: input.email.trim(), password: input.password });
      if (error) throw fromAuth(error, 'login');
      return signedIn('login', data.session !== null);
    },

    async logout() {
      try {
        const sb = await client();
        const { error } = await sb.auth.signOut({ scope: 'local' });
        if (error) await sb.auth.signOut({ scope: 'local' });
      } finally {
        auth.set(false);
      }
    },

    isLoggedIn: auth.get,
    subscribeAuth: auth.subscribe,
    me,
    updateMe: async (patch) =>
      (await rpc('update_me', shapes.user, { p_name: patch.name ?? null, p_phone: patch.phone ?? null })).user,

    createOrder: async (input) =>
      (
        await rpc('place_order', shapes.order, {
          p_buyer: input.buyer,
          p_items: input.items,
          p_source: input.source ?? null,
          p_use_coupon: input.useCoupon ?? true,
          p_coupon_code: input.couponCode ?? null,
        })
      ).order,
    getOrder: async (code) => (await rpc('get_order', shapes.order, { p_code: code })).order,
    cancelOrder: async (code) => (await rpc('cancel_order', shapes.order, { p_code: code })).order,
    testPay: async (code) => (await rpc('test_pay', shapes.order, { p_code: code })).order,
    requestPaymentCheck: () => rpc('request_payment_check', shapes.paymentCheck),
    myOrders: async () => (await rpc('my_orders', shapes.orders)).orders,
    myTickets: async () => (await rpc('my_tickets', shapes.tickets)).tickets,
    renameTicket: async (id, holderName) =>
      (await rpc('rename_ticket', shapes.ticket, { p_ticket_id: id, p_holder_name: holderName })).ticket,

    // --- Survey, Coupons & Opaque Link Attribution ---
    recordLinkEvent: (code, visitorId, eventType) =>
      rpc('record_link_event', shapes.recordLinkEvent, {
        p_code: code,
        p_visitor_id: visitorId,
        p_event_type: eventType,
      }),

    recordReferralEvent: (code, visitorId, eventType) =>
      rpc('record_referral_event', shapes.recordReferralEvent, {
        p_code: code,
        p_visitor_id: visitorId,
        p_event_type: eventType,
      }),

    submitSurvey: async (input) => {
      const res = await rpc('submit_survey', shapes.submitSurvey, {
        p_answers: input.answers,
        p_visitor_id: input.visitorId,
        p_link_code: input.linkCode ?? null,
        p_survey_version: input.surveyVersion ?? 'wave2',
        p_referrer_code: input.referrerCode ?? null,
        p_telemetry: input.telemetry ?? null,
      });
      return { ...res, responseId: String(res.responseId), reward: res.reward ?? null };
    },

    claimSurveyCoupon: async (responseId, visitorId) => {
      const res = await rpc('claim_survey_coupon', shapes.claimCoupon, {
        p_response_id: /^\d+$/.test(responseId) ? Number(responseId) : responseId,
        p_visitor_id: visitorId,
      });
      return {
        ...res,
        responseId: res.responseId !== undefined ? String(res.responseId) : responseId,
        reward: res.reward ?? null,
      };
    },

    mySurveyReward: () => rpc('my_survey_reward', shapes.surveyReward),

    myCoupons: async () => (await rpc('my_coupons', shapes.coupons)).coupons,

    // --- Staff Backend ---
    staffListLinks: async (includeArchived = false) =>
      (await rpc('staff_list_links', shapes.staffLinks, { p_include_archived: includeArchived })).links.map(normalizeLink),

    staffCreateLink: async (input) =>
      normalizeLink(
        (
          await rpc('staff_create_link', shapes.staffLink, {
            p_custom_code: input?.customCode ?? null,
            p_label: input?.label ?? null,
            p_target_path: input?.targetPath ?? null,
          })
        ).link,
      ),

    staffClaimLink: async (code) =>
      normalizeLink((await rpc('staff_claim_link', shapes.staffLink, { p_code: code })).link),

    staffUpdateLink: async (code, patch) =>
      normalizeLink(
        (
          await rpc('staff_update_link', shapes.staffLink, {
            p_code: code,
            p_post_url: patch.postUrl ?? null,
            p_label: patch.label ?? null,
            p_platform: patch.platform ?? null,
            p_archived: patch.archived ?? null,
          })
        ).link,
      ),

    staffReferralStats: (limit = 100) =>
      rpc('staff_referral_stats', shapes.staffReferralStats, { p_limit: limit }),

    staffSurveySummary: async (surveyVersion = 'wave2', quality = 'clean') => {
      const raw = await rpc('staff_survey_summary', shapes.staffSurveySummary, {
        p_survey_version: surveyVersion ?? 'wave2',
        p_quality: quality ?? 'clean',
      });
      const normalized: StaffSurveySummary = {
        ...raw,
        qualityFilter: raw.qualityFilter ?? quality,
        qualityCounts: normalizeQualityCounts(raw.qualityCounts),
        byDay: raw.byDay.map((d) => ({
          date: d.date,
          auth: d.auth,
          anon: d.anon,
          total: typeof d.total === 'number' ? d.total : d.auth + d.anon,
        })),
        recent: raw.recent.map((item) => {
          const rec = item as unknown as Record<string, unknown>;
          return {
            ...item,
            id: String(rec.id ?? item.id),
            authenticated: Boolean(rec.signedUp ?? rec.authenticated ?? rec.isAuthenticated ?? false),
            linkCode: (rec.linkCode as string | null | undefined) ?? null,
            referrerCode: (rec.referrerCode as string | null | undefined) ?? null,
            referrerEmail: (rec.referrerEmail as string | null | undefined) ?? null,
            referralCreditStatus: (item.referralCreditStatus ?? null),
            referralSameIp: Boolean(rec.referralSameIp ?? false),
            couponCode: (rec.couponCode as string | null | undefined) ?? null,
            qualityFlags: Array.isArray(item.qualityFlags) ? item.qualityFlags : undefined,
          };
        }),
      };
      return normalized;
    },

    staffSetSurveyQuality: async (responseId, override) => {
      const res = await rpc('staff_set_survey_quality', shapes.staffSetSurveyQuality, {
        p_response_id: /^\d+$/.test(responseId) ? Number(responseId) : responseId,
        p_override: override,
      });
      return { ...res, id: String(res.id) };
    },

    stats: () => rpc('stats', shapes.staffStats),
    fundStatus: (limit = 10) => rpc('fund_status', shapes.fundStatus, { p_limit: limit }),

    staffOrders: async (status = null, q = null) =>
      (await rpc('staff_orders', shapes.orders, { p_status: status, p_q: q })).orders,

    staffPayments: async (status = 'queued') =>
      (await rpc('staff_payments', shapes.staffPayments, { p_status: status })).payments,

    resolvePayment: (input) =>
      rpc('resolve_payment', shapes.resolvePayment, {
        p_payment_id: input.paymentId,
        p_action: input.action,
        p_order_code: input.orderCode ?? null,
        p_note: input.note ?? null,
      }),

    staffBankTransactions: async (category = null, onlyUnreviewed = false) =>
      (
        await rpc('staff_bank_transactions', shapes.staffBankTransactions, {
          p_category: category,
          p_only_unreviewed: onlyUnreviewed,
        })
      ).transactions,

    classifyBankTx: async (input) =>
      (
        await rpc('classify_bank_tx', shapes.staffBankTx, {
          p_tx_id: input.txId,
          p_category: input.category,
          p_note: input.note ?? null,
          p_display_note: input.displayNote ?? null,
        })
      ).transaction,

    checkIn: (input) =>
      rpc('check_in', shapes.checkInResult, {
        p_code: input.code ?? null,
        p_ticket_id: input.ticketId ?? null,
      }),

    searchTickets: async (q) => (await rpc('search_tickets', shapes.searchTickets, { p_q: q })).tickets,

    // --- Emergency Site Banner ---
    siteBanner: () => rpc('site_banner', shapes.siteBanner),

    staffSetBanner: (input) =>
      rpc('staff_set_banner', shapes.siteBanner, {
        p_enabled: input.enabled,
        p_level: input.level ?? 'warning',
        p_message_vi: input.messageVi ?? null,
        p_message_en: input.messageEn ?? null,
      }),

    // --- Admin Account Ledger, Ticket & Coupon Ops ---
    staffListAccounts: async (q = null, role = null, limit = 200) => {
      const res = await rpc('staff_list_accounts', shapes.accountList, {
        p_q: q,
        p_role: role,
        p_limit: limit,
      });
      return { ...res, accounts: res.accounts.map(normalizeAccount) };
    },

    staffAccountDetail: async (userId) => {
      const res = await rpc('staff_account_detail', shapes.accountDetail, { p_user_id: userId });
      return {
        ...res,
        account: normalizeAccount(res.account),
        tickets: res.tickets.map(normalizeAdminTicket),
      };
    },

    staffUpdateAccount: async (input) => {
      const res = await rpc('staff_update_account', shapes.staffUpdateAccount, {
        p_user_id: input.userId,
        p_name: input.name ?? null,
        p_phone: input.phone ?? null,
        p_role: input.role ?? null,
      });
      return { account: normalizeAccount(res.account) };
    },

    staffGrantTicket: async (input) => {
      const res = await rpc('staff_grant_ticket', shapes.staffGrantTicket, {
        p_user_id: input.userId,
        p_tier_id: input.tierId,
        p_seat_id: input.seatId,
        p_holder_name: input.holderName ?? null,
        p_price_vnd: input.priceVnd ?? null,
        p_reason: input.reason ?? 'manual',
      });
      return { order: res.order, ticket: normalizeAdminTicket(res.ticket) };
    },

    staffUpdateTicket: async (input) => {
      const res = await rpc('staff_update_ticket', shapes.staffUpdateTicket, {
        p_ticket_id: input.ticketId,
        p_holder_name: input.holderName ?? null,
        p_seat_id: input.seatId ?? null,
        p_tier_id: input.tierId ?? null,
      });
      return { ticket: normalizeAdminTicket(res.ticket) };
    },

    staffRevokeTicket: async (ticketId, reason) => {
      const res = await rpc('staff_revoke_ticket', shapes.staffRevokeTicket, {
        p_ticket_id: ticketId,
        p_reason: reason,
      });
      return { ticket: normalizeAdminTicket(res.ticket), order: res.order };
    },

    staffManageCoupon: (input) =>
      rpc('staff_manage_coupon', shapes.staffManageCoupon, {
        p_action: input.action,
        p_user_id: input.userId ?? null,
        p_coupon_code: input.couponCode ?? null,
        p_discount_pct: input.discountPct ?? null,
        p_discount_vnd: input.discountVnd ?? null,
        p_max_uses: input.maxUses ?? null,
        p_reason: input.reason ?? null,
      }),

    staffResetSurvey: async (input) => {
      const res = await rpc('staff_reset_survey', shapes.staffResetSurvey, {
        p_user_id: input.userId,
        p_reason: input.reason ?? null,
        p_revoke_coupon: input.revokeCoupon ?? true,
        p_clear_earned_referrals: input.clearEarnedReferrals ?? false,
        p_survey_version: input.surveyVersion ?? 'wave2',
      });
      return { ...res, account: normalizeAccount(res.account) };
    },

    staffGetProjectionConfig: (key = 'default') =>
      rpc('staff_get_projection_config', shapes.projectionConfig, { p_key: key }),

    staffSaveProjectionConfig: (key, config) =>
      rpc('staff_save_projection_config', shapes.projectionConfigRow, {
        p_key: key,
        p_config: config,
      }),

    staffListProjectionSnapshots: (limit = 30) =>
      rpc('staff_list_projection_snapshots', shapes.projectionSnapshots, { p_limit: limit }),

    staffSaveProjectionSnapshot: (input) =>
      rpc('staff_save_projection_snapshot', shapes.projectionSnapshot, {
        p_label: input.label,
        p_scenario: input.scenario,
        p_prior_preset: input.priorPreset,
        p_seed: input.seed,
        p_payload: input.payload,
      }),

    staffDeleteProjectionSnapshot: (id) =>
      rpc('staff_delete_projection_snapshot', shapes.deleteProjectionSnapshot, { p_id: id }),

    staffProjectionReceipts: () => rpc('staff_projection_receipts', shapes.projectionReceipts),

    staffProjectionInputs: async (version = 'wave2', since = '2026-12-09T13:00:00Z') => {
      const res = await rpc('staff_projection_inputs', shapes.projectionInputs, {
        p_version: version,
        p_since: since,
      });
      return {
        ...res,
        pinnedSurveys: res.pinnedSurveys.map((r) => ({ ...r, platform: r.platform ?? 'direct' })),
      };
    },
  };
}
