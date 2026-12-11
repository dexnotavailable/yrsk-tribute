/*
  /staff/projection — Individual-level, self-calibrating Monte Carlo concert
  launch & show-day simulator tab (lazy-loaded; admin + marketing only).
*/
import './projection.css';

import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  api,
  isApiError,
  type ProjectionInputs,
  type ProjectionSnapshotRow,
} from '../../api';
import { useStaffLang } from '../i18n';
import { farmScale } from './calib/posterior';
import {
  DATE_LABEL,
  fmtInt,
  fmtM,
  fmtPct,
  pickBi,
  PRESET_META,
  SCENARIO_META,
} from './i18n';
import { buildCalendar, dayIndex, resolveBeatDay, shortDate } from './model/calendar';
import {
  defaultLevers,
  defaultSetups,
  populationFor,
  runDecisionLab,
  runMonteCarlo,
  runSeedFor,
  runTornado,
  type LeverResult,
  type RunSpec,
  type SetupResult,
} from './model/optimize';
import { defaultDraftConfig, POOL_DEFAULTS, resolveParams } from './model/priors';
import { macroFor, runWorld } from './model/step';
import {
  F_BOUGHT,
  F_WAITLIST,
  SHOW_DATES,
  type DraftConfig,
  type McSummary,
  type PinnedSurvey,
  type PriorPreset,
  type Scenario,
  type ShowDateId,
  type VenueId,
} from './model/types';
import { buildFunnelLayout, buildShowDayLayout, type HitResult } from './render/layout';
import type { LegendMode } from './render/tileCanvas';
import { AgentInspector } from './ui/AgentInspector';
import { BandsChart } from './ui/BandsChart';
import { CalibrationPanel } from './ui/CalibrationPanel';
import { DecisionTools } from './ui/DecisionTools';
import { DraftEditor } from './ui/DraftEditor';
import { MerchAndPnl } from './ui/MerchAndPnl';
import { SnapshotLog } from './ui/SnapshotLog';
import { TileViewport, type TileViewportHandle } from './ui/TileViewport';
import { createWorkerPool, type WorkerPool } from './worker/pool';

type SubTab = 'merch' | 'decision' | 'draft' | 'calibration' | 'snapshots';

const MC_RUNS = 120;
const LAB_RUNS = 60;
const POOL_CHOICES: readonly (number | null)[] = [null, 10000, 25000, 46000, 50000];

function mergeDraft(raw: unknown): DraftConfig {
  const base = defaultDraftConfig();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base;
  const r = raw as Partial<DraftConfig>;
  return {
    ...base,
    ...r,
    version: 1,
    prices: { ...base.prices, ...(r.prices ?? {}) },
    venues: {
      hub: { ...base.venues.hub, ...(r.venues?.hub ?? {}) },
      dai_nam: { ...base.venues.dai_nam, ...(r.venues?.dai_nam ?? {}) },
    },
    merch: {
      charm: { ...base.merch.charm, ...(r.merch?.charm ?? {}) },
      tshirt: { ...base.merch.tshirt, ...(r.merch?.tshirt ?? {}) },
      wristband: { ...base.merch.wristband, ...(r.merch?.wristband ?? {}) },
      postcard: { ...base.merch.postcard, ...(r.merch?.postcard ?? {}) },
      tote: { ...base.merch.tote, ...(r.merch?.tote ?? {}) },
    },
    toggles: { ...base.toggles, ...(r.toggles ?? {}) },
    beats: Array.isArray(r.beats) && r.beats.length > 0 ? r.beats : base.beats,
    knobOverrides: r.knobOverrides && typeof r.knobOverrides === 'object' ? r.knobOverrides : {},
  };
}

export type ProjectionTabProps = {
  role: 'admin' | 'marketing';
};

export function ProjectionTab({ role }: ProjectionTabProps) {
  const lang = useStaffLang();
  const vi = lang === 'vi';
  const isAdmin = role === 'admin';

  const [cfg, setCfg] = useState<DraftConfig>(() => defaultDraftConfig());
  const [scenario, setScenario] = useState<Scenario>('likely');
  const [preset, setPreset] = useState<PriorPreset>('blended');
  const [seed, setSeed] = useState<number>(20270411);
  const [legendMode, setLegendMode] = useState<LegendMode>('segment_intent');
  const [subTab, setSubTab] = useState<SubTab>('merch');

  const [inputs, setInputs] = useState<ProjectionInputs | null>(null);
  const [usingFallback, setUsingFallback] = useState(false);
  const [cfgMeta, setCfgMeta] = useState<{ updatedAt: string; updatedByLabel: string | null } | null>(null);
  const [snapshots, setSnapshots] = useState<ProjectionSnapshotRow[]>([]);
  const [dirty, setDirty] = useState(false);
  const [savingCfg, setSavingCfg] = useState(false);
  const [savingSnap, setSavingSnap] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'emerald' | 'crimson' | 'sky'; text: string } | null>(null);

  const [mc, setMc] = useState<McSummary | null>(null);
  const [mcBusy, setMcBusy] = useState(false);
  const [levers, setLevers] = useState<LeverResult[]>([]);
  const [setups, setSetups] = useState<SetupResult[]>([]);
  const [labBusy, setLabBusy] = useState(false);
  const [labProgress, setLabProgress] = useState<string | null>(null);
  const labRanForRef = useRef<string>('');

  const [selectedAgent, setSelectedAgent] = useState<number>(-1);
  const [lastHit, setLastHit] = useState<HitResult>(null);
  const [day, setDay] = useState<number>(92);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<number>(4);

  const poolRef = useRef<WorkerPool | null>(null);
  const mcGenRef = useRef(0);
  const labGenRef = useRef(0);
  const funnelViewRef = useRef<TileViewportHandle | null>(null);
  const importRef = useRef<HTMLInputElement | null>(null);

  // Create Web Worker pool once for the lifetime of this tab.
  useEffect(() => {
    const pool = createWorkerPool(4);
    poolRef.current = pool;
    return () => {
      pool.dispose();
      poolRef.current = null;
    };
  }, []);

  // Load saved private config, live anonymized survey inputs, and team snapshots.
  const loadBackend = useCallback(async () => {
    const [inpRes, cfgRes, snapRes] = await Promise.allSettled([
      api.staffProjectionInputs('wave2', '2026-12-09T13:00:00Z'),
      api.staffGetProjectionConfig('default'),
      api.staffListProjectionSnapshots(30),
    ]);
    if (inpRes.status === 'fulfilled') {
      setInputs(inpRes.value);
      setUsingFallback(false);
    } else {
      setUsingFallback(true);
    }
    if (cfgRes.status === 'fulfilled' && cfgRes.value) {
      setCfg(mergeDraft(cfgRes.value.config));
      setCfgMeta({ updatedAt: cfgRes.value.updatedAt, updatedByLabel: cfgRes.value.updatedByLabel });
      setDirty(false);
    }
    if (snapRes.status === 'fulfilled') {
      setSnapshots(snapRes.value);
    }
  }, []);

  useEffect(() => {
    void loadBackend();
  }, [loadBackend]);

  const pinned: readonly PinnedSurvey[] = useMemo(() => inputs?.pinnedSurveys ?? [], [inputs]);

  // Apply live distinct-IP referral scaling automatically when kReferral is not manually overridden.
  const effectiveOverrides = useMemo(() => {
    if (!inputs || cfg.knobOverrides.kReferral !== undefined) return cfg.knobOverrides;
    const scale = farmScale(inputs.referrals.cleanDistinctIpCredits, inputs.referrals.totalCredits);
    if (Math.abs(scale - 1) < 0.005) return cfg.knobOverrides;
    const baseK = resolveParams(scenario, preset).kReferral;
    return { ...cfg.knobOverrides, kReferral: Number((baseK * scale).toFixed(4)) };
  }, [inputs, cfg.knobOverrides, scenario, preset]);

  const params = useMemo(() => resolveParams(scenario, preset, effectiveOverrides), [scenario, preset, effectiveOverrides]);

  const cal = useMemo(
    () => buildCalendar(cfg, { tetReach: params.tetReach, tetWallet: params.tetWallet, examDampener: params.examDampener }),
    [cfg, params.tetReach, params.tetWallet, params.examDampener],
  );

  // Clamp timeline day when launch or show date changes.
  useEffect(() => {
    setDay((prev) => (prev > cal.showDay ? cal.showDay : prev < 0 ? 0 : prev));
  }, [cal.showDay]);

  const baseSpec = useMemo<Omit<RunSpec, 'runIndices'>>(
    () => ({
      pinned,
      cfg,
      popCfg: cfg,
      scenario,
      preset,
      overrides: effectiveOverrides,
      masterSeed: seed,
    }),
    [pinned, cfg, scenario, preset, effectiveOverrides, seed],
  );

  // Run 120 Monte Carlo worlds asynchronously off the UI thread whenever inputs settle.
  useEffect(() => {
    const gen = ++mcGenRef.current;
    setMcBusy(true);
    const timer = window.setTimeout(() => {
      const pool = poolRef.current;
      if (!pool) return;
      void runMonteCarlo(pool.exec, baseSpec, MC_RUNS).then(
        ({ summary }) => {
          if (gen !== mcGenRef.current) return;
          setMc(summary);
          setMcBusy(false);
        },
        () => {
          if (gen !== mcGenRef.current) return;
          setMcBusy(false);
        },
      );
    }, 90);
    return () => window.clearTimeout(timer);
  }, [baseSpec]);

  const medoidRunIndex = mc?.medoidRun ?? 0;

  // Replay the median-representative world synchronously (single world of 25k takes ~8 ms).
  const visual = useMemo(() => {
    const pop = populationFor({ ...baseSpec, runIndices: [medoidRunIndex] });
    const macro = macroFor(seed, medoidRunIndex, params, cfg.toggles.rainShock);
    const res = runWorld(pop, cfg, params, runSeedFor(seed, medoidRunIndex), macro, true);
    return { pop, summary: res.summary, state: res.state!, cal: res.calendar };
  }, [baseSpec, medoidRunIndex, seed, params, cfg]);

  const safeDay = Math.max(0, Math.min(visual.cal.showDay, day));

  const funnelLayout = useMemo(
    () => buildFunnelLayout(visual.pop, visual.state, safeDay, visual.summary.sellableCap),
    [visual, safeDay],
  );

  const showDayLayout = useMemo(
    () => buildShowDayLayout(visual.pop, visual.state, cfg, visual.summary.rain),
    [visual, cfg],
  );

  // Playback loop stepping sales days forward smoothly.
  useEffect(() => {
    if (!playing) return;
    const ms = Math.max(90, Math.round(1000 / speed));
    const id = window.setInterval(() => {
      setDay((d) => {
        if (d >= visual.cal.showDay) {
          setPlaying(false);
          return visual.cal.showDay;
        }
        return d + 1;
      });
    }, ms);
    return () => window.clearInterval(id);
  }, [playing, speed, visual.cal.showDay]);

  const runAnalysis = useCallback(async () => {
    const pool = poolRef.current;
    if (!pool) return;
    const gen = ++labGenRef.current;
    setLabBusy(true);
    setLabProgress(vi ? 'Chạy Tornado…' : 'Running Tornado…');
    try {
      const torn = await runTornado(pool.exec, baseSpec, defaultLevers(cfg), LAB_RUNS);
      if (gen !== labGenRef.current) return;
      setLevers(torn.levers);
      const opts = defaultSetups(cfg);
      const grid = await runDecisionLab(pool.exec, baseSpec, opts, LAB_RUNS, (done, total) => {
        if (gen === labGenRef.current) setLabProgress(`${done}/${total}`);
      });
      if (gen !== labGenRef.current) return;
      setSetups(grid);
      labRanForRef.current = JSON.stringify([scenario, preset, seed, cfg.venue, cfg.showDate, cfg.prices]);
    } finally {
      if (gen === labGenRef.current) {
        setLabBusy(false);
        setLabProgress(null);
      }
    }
  }, [baseSpec, cfg, preset, scenario, seed, vi]);

  // Auto-populate Decision Lab the first time staff open that sub-tab.
  useEffect(() => {
    if (subTab !== 'decision' || labBusy) return;
    const sig = JSON.stringify([scenario, preset, seed, cfg.venue, cfg.showDate, cfg.prices]);
    if (labRanForRef.current !== sig && levers.length === 0) {
      void runAnalysis();
    }
  }, [subTab, labBusy, levers.length, runAnalysis, scenario, preset, seed, cfg.venue, cfg.showDate, cfg.prices]);

  const actualByDay = useMemo(() => {
    if (!inputs || inputs.orders.byDay.length === 0) return [];
    let acc = 0;
    return inputs.orders.byDay.map((row) => {
      acc += row.paidTickets;
      return { day: dayIndex(row.day, cfg.launchDate), cumTickets: acc };
    });
  }, [inputs, cfg.launchDate]);

  const updateCfg = useCallback((updater: (draft: DraftConfig) => DraftConfig) => {
    setCfg((prev) => updater(prev));
    setDirty(true);
  }, []);

  const flash = (tone: 'emerald' | 'crimson' | 'sky', text: string) => {
    setNotice({ tone, text });
    window.setTimeout(() => setNotice((cur) => (cur?.text === text ? null : cur)), 5000);
  };

  const handleSaveConfig = async () => {
    if (!isAdmin) return;
    setSavingCfg(true);
    try {
      const saved = await api.staffSaveProjectionConfig('default', cfg as unknown as Record<string, unknown>);
      setCfgMeta({ updatedAt: saved.updatedAt, updatedByLabel: saved.updatedByLabel });
      setDirty(false);
      flash('emerald', vi ? `Đã lưu bản nháp đội (${saved.updatedByLabel ?? 'admin'}).` : `Saved shared team draft (${saved.updatedByLabel ?? 'admin'}).`);
    } catch (err) {
      flash('crimson', err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSavingCfg(false);
    }
  };

  const handleSaveSnapshot = async (label: string) => {
    if (!mc) return;
    setSavingSnap(true);
    try {
      const row = await api.staffSaveProjectionSnapshot({
        label,
        scenario,
        priorPreset: preset,
        seed,
        payload: {
          launchDate: cfg.launchDate,
          showDate: cfg.showDate,
          venue: cfg.venue,
          p10: mc.curve.p10.map((x) => Math.round(x)),
          p50: mc.curve.p50.map((x) => Math.round(x)),
          p90: mc.curve.p90.map((x) => Math.round(x)),
          paidP50: Math.round(mc.paidTickets.p50),
          contribP50: Math.round(mc.contributionVnd.p50),
          netP50: mc.netProfitVnd ? Math.round(mc.netProfitVnd.p50) : null,
          priceSource: cfg.priceSource,
        },
      });
      setSnapshots((prev) => [row, ...prev]);
      flash('emerald', vi ? `Đã lưu mốc "${row.label}".` : `Saved snapshot "${row.label}".`);
    } catch (err) {
      if (isApiError(err, 'rate_limited')) {
        flash('crimson', vi ? 'Đã đạt giới hạn 10 mốc/giờ. Thử lại sau nhé.' : 'Snapshot limit reached (max 10 per hour).');
      } else {
        flash('crimson', err instanceof Error ? err.message : 'Snapshot save failed');
      }
    } finally {
      setSavingSnap(false);
    }
  };

  const handleDeleteSnapshot = async (id: number) => {
    if (!isAdmin) return;
    try {
      await api.staffDeleteProjectionSnapshot(id);
      setSnapshots((prev) => prev.filter((s) => s.id !== id));
      flash('sky', vi ? 'Đã xóa mốc dự báo.' : 'Snapshot deleted.');
    } catch (err) {
      flash('crimson', err instanceof Error ? err.message : 'Delete failed');
    }
  };

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(cfg, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kodomare-projection-draft-${cfg.venue}-${cfg.showDate}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportJson = (ev: ChangeEvent<HTMLInputElement>) => {
    const file = ev.target.files?.[0];
    ev.target.value = '';
    if (!file) return;
    void file.text().then(
      (txt) => {
        try {
          setCfg(mergeDraft(JSON.parse(txt)));
          setDirty(true);
          flash('sky', vi ? 'Đã nạp tệp nháp JSON (chưa lưu lên server).' : 'Imported draft JSON locally (not saved to server yet).');
        } catch {
          flash('crimson', vi ? 'Tệp JSON không hợp lệ.' : 'Invalid JSON file.');
        }
      },
      () => flash('crimson', vi ? 'Không đọc được tệp.' : 'Could not read file.'),
    );
  };

  const handleJumpAgent = (target: number) => {
    if (target < 0 || target >= visual.pop.n) return;
    setSelectedAgent(target);
    funnelViewRef.current?.focusAgent(funnelLayout.agentX[target]!, funnelLayout.agentY[target]!, 3.8);
  };

  const handlePickSample = (kind: 'buyer' | 'pinned_buyer' | 'waitlist') => {
    const st = visual.state;
    const pop = visual.pop;
    const candidates: number[] = [];
    for (let i = 0; i < pop.n; i++) {
      if (kind === 'waitlist' && st.flags[i]! & F_WAITLIST) candidates.push(i);
      else if (kind === 'pinned_buyer' && st.flags[i]! & F_BOUGHT && pop.pinnedOrd[i]! >= 0) candidates.push(i);
      else if (kind === 'buyer' && st.flags[i]! & F_BOUGHT) candidates.push(i);
    }
    if (candidates.length === 0) {
      flash('sky', vi ? 'Không có ô nào thuộc nhóm đó trong kịch bản này.' : 'No tiles match that filter in this run.');
      return;
    }
    const pick = candidates[(Math.abs(selectedAgent) + 7) % candidates.length]!;
    handleJumpAgent(pick);
  };

  const venue = cfg.venues[cfg.venue];
  const summary = mc;
  const med = visual.summary;

  return (
    <div className="prj-wrap">
      {/* Top Scenario & Controls Bar */}
      <div className="prj-topbar">
        <div className="prj-group">
          <span className="prj-group-label">{vi ? 'KỊCH BẢN' : 'SCENARIO'}</span>
          <div className="prj-seg" role="group" aria-label="Scenario">
            {(['worst', 'likely', 'hyper'] as const).map((sc) => (
              <button
                key={sc}
                type="button"
                className={`prj-seg__btn prj-seg__btn--${sc} ${scenario === sc ? 'prj-seg__btn--active' : ''}`}
                onClick={() => setScenario(sc)}
              >
                {pickBi(lang, SCENARIO_META[sc].label)} ({SCENARIO_META[sc].poolHint})
              </button>
            ))}
          </div>
        </div>

        <div className="prj-group">
          <span className="prj-group-label">{vi ? 'BỘ GIẢ ĐỊNH' : 'PRIORS'}</span>
          <div className="prj-seg" role="group" aria-label="Prior preset">
            {(['blended', 'opus_conservative', 'gemini_active'] as const).map((pr) => (
              <button
                key={pr}
                type="button"
                title={pickBi(lang, PRESET_META[pr].note)}
                className={`prj-seg__btn prj-seg__btn--amber ${preset === pr ? 'prj-seg__btn--active' : ''}`}
                onClick={() => setPreset(pr)}
              >
                {pickBi(lang, PRESET_META[pr].short)}
              </button>
            ))}
          </div>
        </div>

        <div className="prj-group">
          <select
            aria-label={vi ? 'Địa điểm' : 'Venue'}
            className="prj-select"
            value={cfg.venue}
            onChange={(e) => updateCfg((p) => ({ ...p, venue: e.target.value as VenueId }))}
          >
            <option value="hub">Hub Cổng Nối ({cfg.venues.hub.capacity}?)</option>
            <option value="dai_nam">Rạp Đại Nam ({cfg.venues.dai_nam.capacity})</option>
          </select>

          <select
            aria-label={vi ? 'Ngày diễn' : 'Show date'}
            className="prj-select"
            value={cfg.showDate}
            onChange={(e) => updateCfg((p) => ({ ...p, showDate: e.target.value as ShowDateId }))}
          >
            {SHOW_DATES.map((d) => (
              <option key={d} value={d}>
                {pickBi(lang, DATE_LABEL[d]!)}
              </option>
            ))}
          </select>

          <select
            aria-label={vi ? 'Khung giờ' : 'Time slot'}
            className="prj-select"
            value={cfg.slot}
            onChange={(e) => updateCfg((p) => ({ ...p, slot: e.target.value as 'afternoon' | 'evening' }))}
          >
            <option value="evening">{vi ? 'Buổi tối' : 'Evening'}</option>
            <option value="afternoon">{vi ? 'Buổi chiều' : 'Afternoon'}</option>
          </select>

          <select
            aria-label={vi ? 'Quy mô tập nguồn' : 'Pool size'}
            className="prj-select"
            value={cfg.poolSize === null ? 'auto' : String(cfg.poolSize)}
            onChange={(e) => updateCfg((p) => ({ ...p, poolSize: e.target.value === 'auto' ? null : Number(e.target.value) }))}
          >
            {POOL_CHOICES.map((sz) => (
              <option key={String(sz)} value={sz === null ? 'auto' : String(sz)}>
                {sz === null ? `${vi ? 'Nguồn gốc' : 'Pool'} (${POOL_DEFAULTS[scenario] / 1000}k)` : `${sz / 1000}k`}
              </option>
            ))}
          </select>
        </div>

        <div className="prj-group">
          {isAdmin && (
            <button type="button" className="prj-btn-xs prj-btn-xs--emerald" disabled={savingCfg || !dirty} onClick={() => void handleSaveConfig()}>
              {savingCfg ? (vi ? 'Đang lưu…' : 'Saving…') : vi ? 'Lưu nháp đội' : 'Save draft'}
            </button>
          )}
          <button
            type="button"
            className="prj-btn-xs"
            onClick={() => {
              setCfg(defaultDraftConfig());
              setDirty(true);
            }}
          >
            {vi ? 'Mặc định' : 'Reset'}
          </button>
          <button type="button" className="prj-btn-xs" onClick={handleExportJson}>
            JSON ↓
          </button>
          <button type="button" className="prj-btn-xs" onClick={() => importRef.current?.click()}>
            JSON ↑
          </button>
          <input ref={importRef} type="file" accept="application/json" hidden onChange={handleImportJson} />
        </div>
      </div>

      {notice && <div className={`prj-banner prj-banner--${notice.tone}`}>{notice.text}</div>}

      {venue.capacityTag === 'ASSUMPTION' && (
        <div className="prj-banner">
          <span>
            <strong>{venue.label}:</strong> {venue.capacityNote}
          </span>
          <span className="prj-group">
            <span className="prj-tag prj-tag--ASSUMPTION">{cfg.priceSource.toUpperCase()}</span>
            {cfgMeta && (
              <span className="prj-tag prj-tag--muted">
                {vi ? 'Nháp bởi' : 'Draft by'} {cfgMeta.updatedByLabel ?? 'admin'} · {cfgMeta.updatedAt.slice(0, 10)}
              </span>
            )}
          </span>
        </div>
      )}

      {/* KPI HUD Strip */}
      <div className="prj-kpi-grid">
        <div className="prj-kpi prj-kpi--emerald">
          <div className="prj-kpi__label">
            <span>{vi ? 'Vé bán (P50)' : 'Paid tickets (P50)'}</span>
            <span className="prj-tag prj-tag--ASSUMPTION">{mcBusy ? '…' : `${MC_RUNS}W`}</span>
          </div>
          <div className="prj-kpi__value">{fmtInt(summary?.paidTickets.p50 ?? med.paidTickets)}</div>
          <div className="prj-kpi__sub">
            P10 {fmtInt(summary?.paidTickets.p10 ?? med.paidTickets)} · P90 {fmtInt(summary?.paidTickets.p90 ?? med.paidTickets)} / {med.sellableCap} cap
          </div>
        </div>

        <div className="prj-kpi">
          <div className="prj-kpi__label">
            <span>{vi ? 'Số dư trước định phí' : 'Contribution (pre-fixed)'}</span>
            <span className="prj-tag prj-tag--muted">{cfg.priceSource}</span>
          </div>
          <div className="prj-kpi__value">{fmtM(summary?.contributionVnd.p50 ?? med.contributionBeforeFixedVnd)}</div>
          <div className="prj-kpi__sub">
            P10 {fmtM(summary?.contributionVnd.p10 ?? med.contributionBeforeFixedVnd)} · P90 {fmtM(summary?.contributionVnd.p90 ?? med.contributionBeforeFixedVnd)}
          </div>
        </div>

        <div className="prj-kpi prj-kpi--amber">
          <div className="prj-kpi__label">
            <span>{vi ? 'Lãi ròng (P50)' : 'Net profit (P50)'}</span>
            <button type="button" className="prj-btn-xs" style={{ padding: '0 4px', fontSize: 9 }} onClick={() => setSubTab('draft')}>
              {vi ? 'Sửa' : 'Edit'}
            </button>
          </div>
          {summary?.netProfitVnd ? (
            <>
              <div className="prj-kpi__value" style={{ color: summary.netProfitVnd.p50 >= 0 ? 'var(--px-emerald)' : 'var(--px-crimson)' }}>
                {fmtM(summary.netProfitVnd.p50)}
              </div>
              <div className="prj-kpi__sub">
                P10 {fmtM(summary.netProfitVnd.p10)} · P90 {fmtM(summary.netProfitVnd.p90)}
              </div>
            </>
          ) : (
            <>
              <div className="prj-kpi__value prj-kpi__value--empty">— ({vi ? 'nhập giá & ngân sách nháp' : 'enter draft prices & budget'})</div>
              <div className="prj-kpi__sub">{vi ? 'Chưa có định phí cho địa điểm này' : 'No fixed budget set for venue'}</div>
            </>
          )}
        </div>

        <div className="prj-kpi prj-kpi--lavender">
          <div className="prj-kpi__label">
            <span>{vi ? 'Khả năng hòa vốn' : 'Break-even odds'}</span>
          </div>
          {summary && summary.breakEvenOdds !== null ? (
            <>
              <div className="prj-kpi__value">{fmtPct(summary.breakEvenOdds)}</div>
              <div className="prj-kpi__sub">
                {vi ? `Cháy vé: ${fmtPct(summary.soldOutShare)}` : `Sell-out: ${fmtPct(summary.soldOutShare)}`}
              </div>
            </>
          ) : (
            <>
              <div className="prj-kpi__value prj-kpi__value--empty">— ({vi ? 'nhập ngân sách nháp' : 'enter draft budget'})</div>
              <div className="prj-kpi__sub">{vi ? `Cháy vé: ${fmtPct(summary?.soldOutShare ?? 0)}` : `Sell-out: ${fmtPct(summary?.soldOutShare ?? 0)}`}</div>
            </>
          )}
        </div>

        <div className="prj-kpi">
          <div className="prj-kpi__label">
            <span>{vi ? 'Có mặt / Hàng chờ' : 'Checked-in / Waitlist'}</span>
            {med.rain && <span className="prj-tag prj-tag--crimson">{vi ? 'MƯA' : 'RAIN'}</span>}
          </div>
          <div className="prj-kpi__value">
            {med.checkedIn}
            <span style={{ fontSize: 13, color: 'var(--px-text-muted)' }}> / +{Math.round(summary?.waitlist.p50 ?? med.waitlist)}</span>
          </div>
          <div className="prj-kpi__sub">
            {vi ? `${med.noShows} vắng · ${visual.summary.partyRatio.toFixed(2)} vé/nhóm` : `${med.noShows} no-show · ${visual.summary.partyRatio.toFixed(2)} tix/group`}
          </div>
        </div>
      </div>

      {/* Timeline Transport & Campaign Beat Toggles */}
      <div className="prj-timeline">
        <div className="prj-timeline__row">
          <div className="prj-group">
            <button
              type="button"
              className="prj-btn-xs prj-btn-xs--primary"
              onClick={() => {
                if (safeDay >= visual.cal.showDay) setDay(0);
                setPlaying((p) => !p);
              }}
            >
              {playing ? (vi ? '❚❚ Dừng' : '❚❚ Pause') : safeDay >= visual.cal.showDay ? (vi ? '▶ Chạy lại' : '▶ Replay') : vi ? '▶ Chạy' : '▶ Play'}
            </button>
            <button type="button" className="prj-btn-xs" onClick={() => { setPlaying(false); setDay(0); }}>
              D+0
            </button>
            <button type="button" className="prj-btn-xs" onClick={() => { setPlaying(false); setDay((d) => Math.max(0, d - 1)); }}>
              ‹ −1d
            </button>
            <button type="button" className="prj-btn-xs" onClick={() => { setPlaying(false); setDay((d) => Math.min(visual.cal.showDay, d + 1)); }}>
              +1d ›
            </button>
            <button type="button" className="prj-btn-xs" onClick={() => { setPlaying(false); setDay(visual.cal.showDay); }}>
              SHOW
            </button>
            <select aria-label="Playback speed" className="prj-select" style={{ minHeight: 24, padding: '1px 6px', fontSize: 11 }} value={speed} onChange={(e) => setSpeed(Number(e.target.value))}>
              <option value={2}>2 d/s</option>
              <option value={4}>4 d/s</option>
              <option value={10}>10 d/s</option>
              <option value={20}>20 d/s</option>
            </select>
            <button type="button" className="prj-btn-xs" onClick={() => setSeed((s) => (s + 7919) & 0x7fffffff)}>
              {vi ? 'Đổi seed' : 'Reseed'}
            </button>
          </div>

          <div className="prj-range-wrap">
            <input
              type="range"
              className="prj-range"
              aria-label={vi ? 'Thanh ngày chiến dịch' : 'Campaign sales day'}
              min={0}
              max={visual.cal.showDay}
              value={safeDay}
              onChange={(e) => {
                setPlaying(false);
                setDay(Number(e.target.value));
              }}
            />
            <div className="prj-range-ticks">
              <span>{shortDate(0, cfg.launchDate)} (D+0)</span>
              <span style={{ color: 'var(--px-text)', fontWeight: 700 }}>
                {shortDate(safeDay, cfg.launchDate)} · {safeDay >= visual.cal.showDay ? (vi ? 'NGÀY DIỄN' : 'SHOW DAY') : `D+${safeDay}`} · {funnelLayout.counts[5]} {vi ? 'vé' : 'bought'}
              </span>
              <span>{shortDate(visual.cal.showDay, cfg.launchDate)} ★</span>
            </div>
          </div>
        </div>

        <div className="prj-chips">
          <span className="prj-group-label" style={{ alignSelf: 'center' }}>{vi ? 'BÀI ĐĂNG:' : 'BEATS:'}</span>
          {cfg.beats.map((b, idx) => {
            const bd = resolveBeatDay(b, cfg);
            const isNow = b.enabled && Math.abs(bd - safeDay) <= 1;
            return (
              <button
                key={b.id}
                type="button"
                className={`prj-chip ${b.enabled ? 'prj-chip--on' : ''} ${isNow ? 'prj-chip--now' : ''}`}
                title={`${b.source} · mult ${b.mult}×`}
                onClick={() =>
                  updateCfg((p) => ({
                    ...p,
                    beats: p.beats.map((x, k) => (k === idx ? { ...x, enabled: !x.enabled } : x)),
                  }))
                }
              >
                <span className="prj-chip__date">{bd >= 0 ? shortDate(bd, cfg.launchDate) : b.date.slice(5)}</span>
                <span>{pickBi(lang, b.label)}</span>
              </button>
            );
          })}
        </div>

        <div className="prj-chips">
          <span className="prj-group-label" style={{ alignSelf: 'center' }}>{vi ? 'RỦI RO LỊCH:' : 'CONTEXT:'}</span>
          {(
            [
              ['janExams', { en: 'Jan exams', vi: 'Thi kỳ 1 (T1)' }],
              ['tetDip', { en: 'Tết dip', vi: 'Tụt reach Tết' }],
              ['thanhMinhRisk', { en: 'Thanh Minh (03–04/04)', vi: 'Thanh Minh (03–04/04)' }],
              ['aprilExamRisk', { en: 'April midterms', vi: 'Thi giữa kỳ T4' }],
              ['rainShock', { en: 'Rain shock (15%)', vi: 'Mưa rào (15%)' }],
            ] as const
          ).map(([key, lbl]) => (
            <button
              key={key}
              type="button"
              className={`prj-chip prj-chip--env ${cfg.toggles[key] ? 'prj-chip--on' : ''}`}
              onClick={() => updateCfg((p) => ({ ...p, toggles: { ...p.toggles, [key]: !p.toggles[key] } }))}
            >
              {pickBi(lang, lbl)}
            </button>
          ))}
        </div>
      </div>

      {/* SECTION 1: Zoomable Individual Funnel Pool + Persona Inspector */}
      <div className="prj-stage-grid">
        <TileViewport
          ref={funnelViewRef}
          variant="funnel"
          title={vi ? `01 // DÒNG KHÁN GIẢ (${fmtInt(visual.pop.n)} Ô)` : `01 // AUDIENCE FUNNEL (${fmtInt(visual.pop.n)} TILES)`}
          subtitle={`${shortDate(safeDay, cfg.launchDate)} · ${vi ? `thế giới #${medoidRunIndex + 1}` : `medoid #${medoidRunIndex + 1}`}`}
          pop={visual.pop}
          world={visual.state}
          funnel={funnelLayout}
          legendMode={legendMode}
          onLegendMode={setLegendMode}
          showDate={cfg.showDate}
          lang={lang}
          selectedAgent={selectedAgent}
          onSelectAgent={(a, hit) => {
            setSelectedAgent(a);
            setLastHit(hit);
          }}
        />
        <AgentInspector
          lang={lang}
          agent={selectedAgent}
          lastHit={lastHit}
          pop={visual.pop}
          world={visual.state}
          cal={visual.cal}
          cfg={cfg}
          currentDay={safeDay}
          onJumpAgent={handleJumpAgent}
          onPickSample={handlePickSample}
        />
      </div>

      {/* Cumulative P10 / P50 / P90 Fan Chart */}
      {summary && (
        <BandsChart
          lang={lang}
          mc={summary}
          medoid={med}
          cal={visual.cal}
          cfg={cfg}
          currentDay={safeDay}
          onSelectDay={(d) => {
            setPlaying(false);
            setDay(d);
          }}
          actualByDay={actualByDay}
        />
      )}

      {/* SECTION 2: Show Day Pool — Check-in, Tiers, Pre-order vs Venue Booth Merch */}
      <TileViewport
        variant="showday"
        title={vi ? `02 // NGÀY DIỄN, HẠNG VÉ & QUẦY MERCH` : `02 // SHOW DAY, TIERS & MERCH SHELVES`}
        subtitle={`${med.paidTickets} ${vi ? 'vé' : 'paid'} + ${venue.comps} comp → ${med.checkedIn} ${vi ? 'check-in' : 'in'} · ${fmtM(med.merchRevenueVnd)} merch`}
        pop={visual.pop}
        world={visual.state}
        showday={showDayLayout}
        legendMode={legendMode}
        showDate={cfg.showDate}
        lang={lang}
        selectedAgent={selectedAgent}
        onSelectAgent={(a, hit) => {
          setSelectedAgent(a);
          setLastHit(hit);
        }}
      />

      {/* Deep-Dive Sub-Tabs */}
      <div className="prj-subtabs" role="tablist" aria-label={vi ? 'Công cụ phân tích sâu' : 'Simulator detail panels'}>
        {(
          [
            ['merch', { en: 'Merch & P&L', vi: 'Merch & Lãi lỗ' }],
            ['decision', { en: 'Decision Lab & Tornado', vi: 'Tornado & Chọn cấu hình' }],
            ['draft', { en: 'Draft Prices & Budget', vi: 'Giá vé & Ngân sách nháp' }],
            ['calibration', { en: 'Calibration & 60 Knobs', vi: 'Hiệu chỉnh & 60 tham số' }],
            ['snapshots', { en: `Snapshots (${snapshots.length})`, vi: `Mốc lưu (${snapshots.length})` }],
          ] as const
        ).map(([id, lbl]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={subTab === id}
            className={`px-btn ${subTab === id ? 'px-btn--sky' : ''}`}
            style={{ fontSize: 12, padding: '7px 12px' }}
            onClick={() => setSubTab(id)}
          >
            {pickBi(lang, lbl)}
          </button>
        ))}
      </div>

      {subTab === 'merch' && summary && <MerchAndPnl lang={lang} cfg={cfg} mc={summary} medoid={med} onUpdateCfg={updateCfg} />}
      {subTab === 'decision' && (
        <DecisionTools
          lang={lang}
          cfg={cfg}
          levers={levers}
          setups={setups}
          busy={labBusy}
          progress={labProgress}
          onRun={() => void runAnalysis()}
          onApplySetup={(nextVenue, nextDate, shift) => {
            updateCfg((p) => ({
              ...p,
              venue: nextVenue,
              showDate: nextDate,
              prices:
                shift === 0
                  ? p.prices
                  : {
                      ...p.prices,
                      standardK: Math.max(50, p.prices.standardK + shift),
                      lateK: Math.max(50, p.prices.lateK + shift),
                      doorK: Math.max(50, p.prices.doorK + shift),
                    },
            }));
            flash('sky', vi ? 'Đã nạp cấu hình vào mô phỏng.' : 'Loaded setup into active simulation.');
          }}
        />
      )}
      {subTab === 'draft' && <DraftEditor lang={lang} cfg={cfg} isAdmin={isAdmin} onUpdateCfg={updateCfg} />}
      {subTab === 'calibration' && summary && (
        <CalibrationPanel
          lang={lang}
          inputs={inputs}
          usingFallback={usingFallback}
          cfg={cfg}
          scenario={scenario}
          preset={preset}
          params={params}
          mc={summary}
          onUpdateCfg={updateCfg}
        />
      )}
      {subTab === 'snapshots' && (
        <SnapshotLog
          lang={lang}
          snapshots={snapshots}
          actualByDay={actualByDay}
          isAdmin={isAdmin}
          saving={savingSnap}
          onSave={handleSaveSnapshot}
          onDelete={handleDeleteSnapshot}
        />
      )}
    </div>
  );
}

export default ProjectionTab;
