-- Admin-only Wave 2 survey reset control for /staff/accounts so Dex/admins can reset a test
-- account's survey & reward and re-take it cleanly while keeping 1-per-account enforcement for
-- regular fans. Also updates private.recompute_survey_discount so revoked test referrals accurately
-- step the referrer's discount back down.
-- Additive migration; idempotent and pg-safeupdate compliant. See docs/api.md.

/** Recompute a referrer's live Wave 2 discount (10% base + 5% per referred friend, capped at 25%). */
create or replace function private.recompute_survey_discount(p_referrer_uid uuid) returns int
language plpgsql volatile set search_path = '' as $$
declare
  v_count int;
  v_pct int;
begin
  select count(*)::int into v_count
  from public.survey_referrals
  where referrer_user_id = p_referrer_uid;

  v_pct := least(25, 10 + 5 * v_count);

  update public.coupons
  set discount_pct = v_pct
  where user_id = p_referrer_uid
    and source = 'wave2_survey'
    and status = 'active';

  return v_pct;
end $$;

revoke all on function private.recompute_survey_discount(uuid) from public, anon, authenticated;

/** Reset an account's survey response, coupon, and referral credit so it can re-take the survey (admin only). */
create or replace function public.staff_reset_survey(
  p_user_id uuid,
  p_reason text default null,
  p_revoke_coupon boolean default true,
  p_clear_earned_referrals boolean default false,
  p_survey_version text default 'wave2'
) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_role(array['admin']);
  v_now timestamptz := now();
  v_version text := coalesce(nullif(lower(btrim(coalesce(p_survey_version, ''))), ''), 'wave2');
  v_source text;
  v_reason text := nullif(left(btrim(coalesce(p_reason, '')), 500), '');
  v_old_referrer uuid;
  v_resp_deleted int := 0;
  v_cpn_deleted int := 0;
  v_cpn_revoked int := 0;
  v_coupon_cleared boolean := false;
  v_in_ref_deleted int := 0;
  v_out_ref_deleted int := 0;
begin
  if p_user_id is null then
    perform private.fail(400, 'bad_request', 'userId is required', '{"field": "userId"}');
  end if;
  if not exists (select 1 from auth.users where id = p_user_id) then
    perform private.fail(404, 'not_found', 'No such account');
  end if;
  if v_version !~ '^[a-z0-9_-]{1,32}$' then
    perform private.fail(400, 'bad_request', 'Invalid surveyVersion', '{"field": "surveyVersion"}');
  end if;
  v_source := v_version || '_survey';

  select referrer_user_id into v_old_referrer
  from public.survey_referrals
  where referred_user_id = p_user_id;

  delete from public.survey_responses
  where user_id = p_user_id and survey_version = v_version;
  get diagnostics v_resp_deleted = row_count;

  if coalesce(p_revoke_coupon, true) then
    delete from public.coupons
    where user_id = p_user_id and source = v_source and uses_count = 0;
    get diagnostics v_cpn_deleted = row_count;

    update public.coupons
    set status = 'revoked'
    where user_id = p_user_id
      and source = v_source
      and uses_count > 0
      and status <> 'revoked';
    get diagnostics v_cpn_revoked = row_count;

    v_coupon_cleared := (v_cpn_deleted + v_cpn_revoked) > 0;
  end if;

  delete from public.survey_referrals
  where referred_user_id = p_user_id;
  get diagnostics v_in_ref_deleted = row_count;

  if v_old_referrer is not null then
    perform private.recompute_survey_discount(v_old_referrer);
  end if;

  if coalesce(p_clear_earned_referrals, false) then
    delete from public.survey_referrals
    where referrer_user_id = p_user_id;
    get diagnostics v_out_ref_deleted = row_count;

    perform private.recompute_survey_discount(p_user_id);
  end if;

  insert into public.staff_log (at, user_id, action, subject, details) values (
    v_now, v_uid, 'reset_survey', p_user_id::text,
    jsonb_build_object(
      'surveyVersion', v_version,
      'responsesDeleted', v_resp_deleted,
      'couponCleared', v_coupon_cleared,
      'incomingReferralCleared', (v_in_ref_deleted > 0),
      'earnedReferralsCleared', v_out_ref_deleted,
      'reason', v_reason
    )
  );

  return jsonb_build_object(
    'ok', true,
    'responsesDeleted', v_resp_deleted,
    'couponCleared', v_coupon_cleared,
    'incomingReferralCleared', (v_in_ref_deleted > 0),
    'earnedReferralsCleared', v_out_ref_deleted,
    'account', private.account_summary_json(p_user_id)
  );
end $$;

revoke all on function public.staff_reset_survey(uuid, text, boolean, boolean, text) from public, anon, authenticated;
grant execute on function public.staff_reset_survey(uuid, text, boolean, boolean, text) to authenticated, service_role;
