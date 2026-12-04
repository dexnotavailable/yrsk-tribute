import { useCallback, useEffect, useState } from 'react';
import {
  api,
  isApiError,
  type FundStatus,
  type Progress,
  type Role,
  type StaffLink,
  type StaffStats,
  type StaffSurveySummary,
} from '../api';

export type HqTabProps = {
  role: Role;
  onNavigate: (path: string) => void;
};

type FeedState<T> = {
  data: T | null;
  error: string | null;
  loading: boolean;
};

function formatVnd(amount: number): string {
  return `${Math.round(amount).toLocaleString('en-US')}đ`;
}

function formatPct(num: number, den: number): string {
  if (den <= 0) return '0.0%';
  return `${((num / den) * 100).toFixed(1)}%`;
}

function formatTimeShort(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-GB', {
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

function errLabel(err: unknown): string {
  if (isApiError(err)) return `${err.code}`;
  return err instanceof Error ? err.message : 'unavailable';
}

export function HqTab({ role, onNavigate }: HqTabProps) {
  const canMarketing = role === 'marketing' || role === 'admin';
  const isAdmin = role === 'admin';
  const canDoor = role === 'door' || role === 'admin';

  const [links, setLinks] = useState<FeedState<StaffLink[]>>({
    data: null,
    error: null,
    loading: canMarketing,
  });
  const [survey, setSurvey] = useState<FeedState<StaffSurveySummary>>({
    data: null,
    error: null,
    loading: canMarketing,
  });
  const [stats, setStats] = useState<FeedState<StaffStats>>({
    data: null,
    error: null,
    loading: isAdmin,
  });
  const [fund, setFund] = useState<FeedState<FundStatus>>({
    data: null,
    error: null,
    loading: isAdmin,
  });
  const [doorProgress, setDoorProgress] = useState<FeedState<Progress>>({
    data: null,
    error: null,
    loading: role === 'door',
  });
  const [lastSynced, setLastSynced] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const loadAll = useCallback(async () => {
    setRefreshing(true);

    const tasks: Promise<void>[] = [];

    if (canMarketing) {
      setLinks((prev) => ({ ...prev, loading: true, error: null }));
      tasks.push(
        api
          .staffListLinks(false)
          .then((data) => setLinks({ data, error: null, loading: false }))
          .catch((err: unknown) => setLinks((prev) => ({ data: prev.data, error: errLabel(err), loading: false }))),
      );

      setSurvey((prev) => ({ ...prev, loading: true, error: null }));
      tasks.push(
        api
          .staffSurveySummary()
          .then((data) => setSurvey({ data, error: null, loading: false }))
          .catch((err: unknown) => setSurvey((prev) => ({ data: prev.data, error: errLabel(err), loading: false }))),
      );
    }

    if (isAdmin) {
      setStats((prev) => ({ ...prev, loading: true, error: null }));
      tasks.push(
        api
          .stats()
          .then((data) => setStats({ data, error: null, loading: false }))
          .catch((err: unknown) => setStats((prev) => ({ data: prev.data, error: errLabel(err), loading: false }))),
      );

      setFund((prev) => ({ ...prev, loading: true, error: null }));
      tasks.push(
        api
          .fundStatus(6)
          .then((data) => setFund({ data, error: null, loading: false }))
          .catch((err: unknown) => setFund((prev) => ({ data: prev.data, error: errLabel(err), loading: false }))),
      );
    }

    if (role === 'door') {
      setDoorProgress((prev) => ({ ...prev, loading: true, error: null }));
      tasks.push(
        api
          .progress()
          .then((data) => setDoorProgress({ data, error: null, loading: false }))
          .catch((err: unknown) => setDoorProgress((prev) => ({ data: prev.data, error: errLabel(err), loading: false }))),
      );
    }

    await Promise.allSettled(tasks);
    setLastSynced(
      new Date().toLocaleTimeString('en-GB', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
      }),
    );
    setRefreshing(false);
  }, [canMarketing, isAdmin, role]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  // Derived marketing metrics
  const linkRows = links.data ?? [];
  const totalVisits = linkRows.reduce((sum, l) => sum + l.metrics.visits, 0);
  const totalSignups = linkRows.reduce((sum, l) => sum + l.metrics.signups, 0);
  const totalStarts = linkRows.reduce((sum, l) => sum + l.metrics.surveyStarts, 0);
  const claimedLinksCount = linkRows.filter((l) => l.claimedBy !== null).length;
  const readyLinksCount = linkRows.filter((l) => l.claimedBy === null && !l.archived).length;

  const surveyTotal = survey.data?.totalResponses ?? 0;
  const surveyAuth = survey.data?.signedUpResponses ?? 0;
  const surveyAnon = survey.data?.anonymousResponses ?? 0;
  const couponsIssued = survey.data?.couponsIssued ?? 0;

  const signupConvDisplay =
    totalVisits > 0
      ? formatPct(totalSignups, totalVisits)
      : formatPct(surveyAuth, surveyTotal);

  // Derived finance & ticketing metrics
  const fundPct =
    fund.data && fund.data.targetVnd > 0
      ? Math.max(0, Math.min(100, (fund.data.balanceVnd / fund.data.targetVnd) * 100))
      : 0;

  const queuedCount = stats.data?.queuedPayments ?? 0;

  const topLinks = [...linkRows]
    .filter((l) => l.claimedBy !== null || l.metrics.visits > 0)
    .sort((a, b) => b.metrics.visits - a.metrics.visits)
    .slice(0, 5);

  const feedFailures = [
    links.error ? `LINKS: ${links.error}` : null,
    survey.error ? `SURVEY: ${survey.error}` : null,
    stats.error ? `STATS: ${stats.error}` : null,
    fund.error ? `FUND: ${fund.error}` : null,
    doorProgress.error ? `HALL: ${doorProgress.error}` : null,
  ].filter((v): v is string => v !== null);

  return (
    <>
      {/* Command Bar */}
      <div className="px-panel px-panel--tight px-panel--accent-sky">
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
            flexWrap: 'wrap',
          }}
        >
          <div>
            <div className="px-section-title">
              <span className="px-led px-led--emerald" />
              MISSION CONTROL // HQ
            </div>
            <div className="px-section-sub">
              Kodomare Yorushika Tribute · Hanoi · 11 Apr 2027
              {lastSynced ? ` · Synced ${lastSynced}` : ''}
            </div>
          </div>

          <div className="px-toolbar">
            {canMarketing && (
              <button type="button" className="px-btn px-btn--amber" onClick={() => onNavigate('/staff/links')}>
                GRAB NEXT LINK{readyLinksCount > 0 ? ` (${readyLinksCount})` : ''}
              </button>
            )}
            {canMarketing && (
              <button type="button" className="px-btn px-btn--lavender" onClick={() => onNavigate('/staff/survey')}>
                EXPORT SURVEY
              </button>
            )}
            {canDoor && (
              <button type="button" className="px-btn px-btn--emerald" onClick={() => onNavigate('/staff/door')}>
                DOOR CHECK-IN
              </button>
            )}
            {isAdmin && (
              <button
                type="button"
                className={queuedCount > 0 ? 'px-btn px-btn--crimson' : 'px-btn px-btn--sky'}
                onClick={() => onNavigate('/staff/payments')}
              >
                REVIEW PAYMENTS{queuedCount > 0 ? ` (${queuedCount})` : ''}
              </button>
            )}
            <button
              type="button"
              className="px-btn px-btn--ghost"
              disabled={refreshing}
              onClick={() => void loadAll()}
            >
              {refreshing ? 'SYNCING…' : 'REFRESH'}
            </button>
          </div>
        </div>
      </div>

      {/* Partial Feed Degradation Notice (never crashes HQ) */}
      {feedFailures.length > 0 && (
        <div className="px-alert px-alert--amber" role="status">
          <span>
            <strong className="px-pixel">PARTIAL TELEMETRY:</strong> {feedFailures.join(' · ')}
          </span>
          <button type="button" className="px-btn px-btn--sm px-btn--ghost" onClick={() => void loadAll()}>
            RETRY
          </button>
        </div>
      )}

      {/* Door-Only Focused Readiness View */}
      {role === 'door' && (
        <div className="px-panel px-panel--accent-emerald">
          <div className="px-section-head">
            <div>
              <div className="px-section-title">DOOR CHECK-IN CONSOLE READY</div>
              <div className="px-section-sub">
                Your account has Door volunteer clearance. Jump straight to scanner or dead-phone lookup.
              </div>
            </div>
            <span className="px-badge px-badge--emerald">ROLE: DOOR</span>
          </div>

          <div className="px-kpi-grid" style={{ marginBottom: '16px' }}>
            <div className="px-kpi px-kpi--emerald">
              <div className="px-kpi__label">
                <span>TICKETS SOLD</span>
                {doorProgress.error && <span className="px-badge px-badge--crimson">ERR</span>}
              </div>
              <div className="px-kpi__val px-emerald">
                {doorProgress.data ? `${doorProgress.data.ticketsSold} / ${doorProgress.data.seatsTotal}` : '—'}
              </div>
              <div className="px-kpi__sub">
                <span>
                  {doorProgress.data
                    ? `${formatPct(doorProgress.data.ticketsSold, doorProgress.data.seatsTotal)} hall filled`
                    : 'Loading hall progress…'}
                </span>
              </div>
            </div>

            <div className="px-kpi px-kpi--amber">
              <div className="px-kpi__label">
                <span>VIP PACK REMINDER</span>
              </div>
              <div className="px-kpi__val px-amber px-pixel" style={{ fontSize: '15px' }}>
                WATCH AMBER BANNER
              </div>
              <div className="px-kpi__sub">
                <span>VIP scans flash gold — hand over the VIP merch pack at the gate.</span>
              </div>
            </div>
          </div>

          <button
            type="button"
            className="px-btn px-btn--emerald px-btn--lg"
            onClick={() => onNavigate('/staff/door')}
          >
            OPEN DOOR SCANNER & LOOKUP →
          </button>
        </div>
      )}

      {/* KPI Stat Tiles (Marketing & Admin) */}
      {canMarketing && (
        <div className="px-kpi-grid">
          <div className="px-kpi px-kpi--sky">
            <div className="px-kpi__label">
              <span>UNIQUE LINK VISITS</span>
              {links.error ? (
                <span className="px-badge px-badge--crimson">OFFLINE</span>
              ) : (
                <span className="px-badge px-badge--sky px-badge--num">{claimedLinksCount} LIVE</span>
              )}
            </div>
            <div className="px-kpi__val px-sky">
              {links.loading && !links.data ? '…' : totalVisits.toLocaleString('en-US')}
            </div>
            <div className="px-kpi__sub">
              <span>{totalStarts.toLocaleString('en-US')} survey starts</span>
              <span>{readyLinksCount} ready</span>
            </div>
          </div>

          <div className="px-kpi px-kpi--lavender">
            <div className="px-kpi__label">
              <span>SURVEY COMPLETED</span>
              {survey.error && <span className="px-badge px-badge--crimson">OFFLINE</span>}
            </div>
            <div className="px-kpi__val px-lavender">
              {survey.loading && !survey.data ? '…' : surveyTotal.toLocaleString('en-US')}
            </div>
            <div className="px-kpi__sub">
              <span className="px-sky">{surveyAuth} AUTH</span>
              <span>·</span>
              <span>{surveyAnon} ANON</span>
            </div>
          </div>

          <div className="px-kpi px-kpi--emerald">
            <div className="px-kpi__label">
              <span>SIGN-UP CONV %</span>
              <span className="px-badge px-badge--emerald">
                {totalVisits > 0 ? 'SIGNUP/VISIT' : 'AUTH SHARE'}
              </span>
            </div>
            <div className="px-kpi__val px-emerald">
              {(links.loading && !links.data) || (survey.loading && !survey.data) ? '…' : signupConvDisplay}
            </div>
            <div className="px-kpi__sub">
              <span>
                {totalVisits > 0
                  ? `${totalSignups} sign-ups / ${totalVisits} visits`
                  : `${surveyAuth} auth / ${surveyTotal} total`}
              </span>
              <span>Survey auth: {formatPct(surveyAuth, surveyTotal)}</span>
            </div>
          </div>

          <div className="px-kpi px-kpi--lavender">
            <div className="px-kpi__label">
              <span>COUPONS ISSUED</span>
              <span className="px-badge px-badge--lavender px-badge--num">20K VND</span>
            </div>
            <div className="px-kpi__val">
              {survey.loading && !survey.data ? '…' : couponsIssued.toLocaleString('en-US')}
            </div>
            <div className="px-kpi__sub">
              <span>Claim rate: {formatPct(couponsIssued, surveyTotal)}</span>
              <span>{survey.data?.version ?? 'wave2'}</span>
            </div>
          </div>

          {isAdmin && (
            <>
              <div className="px-kpi px-kpi--emerald">
                <div className="px-kpi__label">
                  <span>EVENT FUND BALANCE</span>
                  {fund.error ? (
                    <span className="px-badge px-badge--crimson">OFFLINE</span>
                  ) : (
                    <span className="px-badge px-badge--emerald px-badge--num">{fundPct.toFixed(0)}%</span>
                  )}
                </div>
                <div className="px-kpi__val px-kpi__val--vnd px-emerald">
                  {fund.loading && !fund.data ? '…' : fund.data ? formatVnd(fund.data.balanceVnd) : '—'}
                </div>
                <div className="px-meter" aria-label="Fund progress toward target">
                  <div className="px-meter__fill px-meter__fill--emerald" style={{ width: `${fundPct}%` }} />
                </div>
                <div className="px-kpi__sub">
                  <span>Target: {fund.data ? formatVnd(fund.data.targetVnd) : '—'}</span>
                  <span>{fund.data ? `${fund.data.txCount} tx` : ''}</span>
                </div>
              </div>

              <div className="px-kpi px-kpi--sky">
                <div className="px-kpi__label">
                  <span>TICKETS SOLD & REV</span>
                  {stats.error && <span className="px-badge px-badge--crimson">OFFLINE</span>}
                </div>
                <div className="px-kpi__val">
                  {stats.loading && !stats.data
                    ? '…'
                    : stats.data
                      ? `${stats.data.ticketsSold} / ${stats.data.seatsTotal}`
                      : '—'}
                </div>
                <div className="px-kpi__sub">
                  <span className="px-emerald" style={{ fontWeight: 700 }}>
                    {stats.data ? formatVnd(stats.data.moneyInVnd) : '—'}
                  </span>
                  <span>{stats.data ? `${stats.data.ticketsHeld} held` : ''}</span>
                </div>
              </div>

              <button
                type="button"
                className={`px-kpi px-kpi--clickable ${
                  queuedCount > 0 ? 'px-kpi--crimson' : 'px-kpi--emerald'
                }`}
                onClick={() => onNavigate('/staff/payments')}
              >
                <div className="px-kpi__label">
                  <span>UNMATCHED QUEUE</span>
                  {stats.error ? (
                    <span className="px-badge px-badge--crimson">OFFLINE</span>
                  ) : queuedCount > 0 ? (
                    <span className="px-badge px-badge--crimson">
                      <span className="px-led px-led--crimson" />
                      REVIEW
                    </span>
                  ) : (
                    <span className="px-badge px-badge--emerald">CLEAR</span>
                  )}
                </div>
                <div className={`px-kpi__val ${queuedCount > 0 ? 'px-crimson' : 'px-emerald'}`}>
                  {stats.loading && !stats.data ? '…' : queuedCount}
                </div>
                <div className="px-kpi__hint">
                  <span className="px-code">YTxxxxxx</span> tickets match auto — only unmatched transfers (fund, typos) wait here.
                </div>
                <div className="px-kpi__sub">
                  <span>{queuedCount > 0 ? 'Attach or dismiss' : 'All clear'}</span>
                  <span className="px-amber px-pixel">OPEN →</span>
                </div>
              </button>
            </>
          )}
        </div>
      )}

      {/* Lower Telemetry Grid */}
      {canMarketing && (
        <div className={isAdmin ? 'px-grid-2' : undefined}>
          {/* Top Links Snapshot */}
          <div className="px-panel">
            <div className="px-section-head">
              <div>
                <div className="px-section-title">TOP ATTRIBUTION LINKS</div>
                <div className="px-section-sub">Ranked by unique visits across active posts</div>
              </div>
              <button type="button" className="px-btn px-btn--sm px-btn--ghost" onClick={() => onNavigate('/staff/links')}>
                MANAGE ALL →
              </button>
            </div>

            {topLinks.length === 0 ? (
              <div className="px-empty">No link traffic recorded yet. Claim a link in LINKS to start tracking.</div>
            ) : (
              <div className="px-table-wrap">
                <table className="px-table">
                  <thead>
                    <tr>
                      <th>Link</th>
                      <th>Label</th>
                      <th className="px-num">Visits</th>
                      <th className="px-num">Done</th>
                      <th className="px-num">Conv</th>
                    </tr>
                  </thead>
                  <tbody>
                    {topLinks.map((l) => (
                      <tr key={l.code}>
                        <td>
                          <span className="px-link-code">/p/{l.code}</span>
                          {l.platform && (
                            <span
                              className="px-badge px-badge--muted"
                              style={{ marginLeft: '6px', fontSize: '9px' }}
                            >
                              {l.platform}
                            </span>
                          )}
                        </td>
                        <td className="px-dim">{l.label ?? '—'}</td>
                        <td className="px-num">{l.metrics.visits.toLocaleString('en-US')}</td>
                        <td className="px-num">
                          {l.metrics.surveyCompletedAuth + l.metrics.surveyCompletedAnon}
                        </td>
                        <td className="px-num px-emerald">{l.metrics.conversionPct.toFixed(1)}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Admin: Recent Fund Ledger & Tier Split */}
          {isAdmin && (
            <div className="px-panel">
              <div className="px-section-head">
                <div>
                  <div className="px-section-title">BTC FUND & TIER PULSE</div>
                  <div className="px-section-sub">
                    {fund.data ? `${fund.data.accountLabel} · Synced ${formatTimeShort(fund.data.lastSyncedAt)}` : 'Bank ledger snapshot'}
                  </div>
                </div>
                <button
                  type="button"
                  className="px-btn px-btn--sm px-btn--ghost"
                  onClick={() => onNavigate('/staff/payments')}
                >
                  SAO KE →
                </button>
              </div>

              {fund.data && (
                <div
                  style={{
                    display: 'flex',
                    gap: '14px',
                    flexWrap: 'wrap',
                    marginBottom: '12px',
                    fontSize: '12px',
                  }}
                >
                  <span className="px-emerald" style={{ fontWeight: 700 }}>IN: +{formatVnd(fund.data.totalInVnd)}</span>
                  <span className="px-crimson" style={{ fontWeight: 700 }}>OUT: -{formatVnd(fund.data.totalOutVnd)}</span>
                  <span className="px-dim">
                    TIERS:{' '}
                    {stats.data?.byTier.map((t) => `${t.id.toUpperCase()} ${t.sold}`).join(' · ') || '—'}
                  </span>
                </div>
              )}

              {fund.data && fund.data.recent.length > 0 ? (
                <div className="px-table-wrap">
                  <table className="px-table">
                    <thead>
                      <tr>
                        <th>Dir</th>
                        <th>Note</th>
                        <th>Cat</th>
                        <th className="px-num">Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {fund.data.recent.slice(0, 5).map((tx) => (
                        <tr key={`${tx.id}-${tx.bankTime}`}>
                          <td>
                            <span
                              className={`px-badge ${
                                tx.direction === 'in' ? 'px-badge--emerald' : 'px-badge--crimson'
                              }`}
                            >
                              {tx.direction === 'in' ? '+IN' : '-OUT'}
                            </span>
                          </td>
                          <td className="px-dim" style={{ maxWidth: '220px' }}>
                            <div className="px-truncate" title={tx.note}>
                              {tx.note}
                            </div>
                          </td>
                          <td>
                            <span className="px-badge px-badge--muted">{tx.category}</span>
                          </td>
                          <td
                            className={`px-num ${tx.direction === 'in' ? 'px-emerald' : 'px-crimson'}`}
                            style={{ fontWeight: 700 }}
                          >
                            {tx.direction === 'in' ? '+' : '-'}
                            {formatVnd(tx.amountVnd)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="px-empty">No recent bank ledger entries loaded.</div>
              )}
            </div>
          )}
        </div>
      )}
    </>
  );
}
