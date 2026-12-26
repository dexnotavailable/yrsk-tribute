/*
  /staff/projection — Individual-level, self-calibrating Monte Carlo concert
  launch & show-day simulator tab (lazy-loaded; admin + marketing only).

  The page answers, in this order: how many tickets, is the cash there on the
  day each bill is due, and (once sales open) where reality sits against the
  simulated worlds. Every number on screen comes from one finished batch of
  worlds; the tile view replays the world closest to that batch's median.
*/
import './projection.css';

import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  api,
  isApiError,
  isStandIn,
  type ProjectionInputs,
  type ProjectionReceipts,
  type ProjectionSnapshotRow,
} from '../../api';
import { useStaffLang } from '../i18n';
import { nowcast as runNowcast } from './calib/nowcast';
import { matchedHistory } from './calib/receipts';
import { farmScale } from './calib/posterior';
import {
  DATE_LABEL,
  fmtInt,
  fmtM,
  fmtPct,
  pickBi,
  PRESET_META,
  RANGE_LABEL,
  SCENARIO_META,
  slotLabel,
  SPREAD_NOTE,
  vietnamToday,
} from './i18n';
import type { Population } from './model/agents';
import { buildCalendar, dayIndex, resolveBeatDay, shortDate, type Calendar } from './model/calendar';
import {
  defaultLevers,
  defaultSetups,
  applyScales,
  paramsForRun,
  populationFor,
  runDecisionLab,
  runGuessRanking,
  runMonteCarlo,
  runSeedFor,
  runTornado,
  type GuessSwing,
  type LeverResult,
  type RunSpec,
  type SetupResult,
} from './model/optimize';
import { ANNOUNCEMENT, defaultDraftConfig, KNOBS, mergeDraft, POOL_DEFAULTS, REF_LAUNCH, resolveParams } from './model/priors';
import { macroFor, runWorld, type WorldState } from './model/step';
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
  type Spread,
  type VenueId,
  type WorldSummary,
} from './model/types';
import { buildFunnelLayout, buildShowDayLayout, type HitResult } from './render/layout';
import type { LegendMode } from './render/tileCanvas';
import { AgentInspector } from './ui/AgentInspector';
import { BandsChart } from './ui/BandsChart';
import { CalibrationPanel } from './ui/CalibrationPanel';
import { cashEntered } from './ui/cashInputs';
import { CashRunway } from './ui/CashRunway';
import { CouponMix } from './ui/CouponMix';
import { DecisionTools } from './ui/DecisionTools';
import { DraftEditor } from './ui/DraftEditor';
import { MerchAndPnl } from './ui/MerchAndPnl';
import { RealityCheck } from './ui/RealityCheck';
import { SnapshotLog } from './ui/SnapshotLog';
import { TileViewport, type TileViewportHandle } from './ui/TileViewport';
import { createWorkerPool, type WorkerPool } from './worker/pool';

type SubTab = 'merch' | 'decision' | 'reality' | 'draft' | 'calibration' | 'snapshots';

const MC_RUNS = 200;
const LAB_RUNS = 60;
const GUESS_RUNS = 40;
const POOL_CHOICES: readonly (number | null)[] = [null, 10000, 25000, 46000, 50000];

type BaseSpec = Omit<RunSpec, 'runIndices'>;
/** The screen sets guesses through the draft (cfg.knobOverrides) only. */
const NO_OVERRIDES: BaseSpec['overrides'] = {};
type Visual = { pop: Population; summary: WorldSummary; state: WorldState; cal: Calendar };
/** One finished batch: the setup it ran on, every world, and the replay of its median world. */
type Batch = { spec: BaseSpec; summary: McSummary; results: WorldSummary[]; visual: Visual };

/**
 * Replays the world closest to the batch median so the tiles can show it.
 * Only ever called for a batch that has just finished: the friend strengths
 * come from that batch, so the tuning pilots never run on the page thread.
 */
function replayMedoid(spec: BaseSpec, summary: McSummary): Visual {
  const run = summary.medoidRun;
  const pop = populationFor({ ...spec, runIndices: [run] }, { coupling: summary.coupling });
  const p = paramsForRun(spec, run);
  const res = runWorld(pop, spec.cfg, p, runSeedFor(spec.masterSeed, run), macroFor(spec.masterSeed, run, p, spec.cfg.toggles.rainShock), true);
  if (!res.state) throw new Error('The replay returned no world to draw.');
  return { pop, summary: res.summary, state: res.state, cal: res.calendar };
}

function scrollToEl(el: Element | null): void {
  if (!el) return;
  const calm = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  el.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'start' });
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
  const [spread, setSpread] = useState<Spread>('point');
  const [preset, setPreset] = useState<PriorPreset>('blended');
  const [seed, setSeed] = useState<number>(20270411);
  const [legendMode, setLegendMode] = useState<LegendMode>('segment_intent');
  const [subTab, setSubTab] = useState<SubTab>('merch');

  const [inputs, setInputs] = useState<ProjectionInputs | null>(null);
  const [preview, setPreview] = useState<boolean | null>(null);
  const [receipts, setReceipts] = useState<ProjectionReceipts | null>(null);
  const [usingFallback, setUsingFallback] = useState(false);
  const [cfgMeta, setCfgMeta] = useState<{ updatedAt: string; updatedByLabel: string | null } | null>(null);
  const [snapshots, setSnapshots] = useState<ProjectionSnapshotRow[]>([]);
  const [dirty, setDirty] = useState(false);
  const [savingCfg, setSavingCfg] = useState(false);
  const [savingSnap, setSavingSnap] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'emerald' | 'crimson' | 'sky'; text: string } | null>(null);

  const [batch, setBatch] = useState<Batch | null>(null);
  const [mcBusy, setMcBusy] = useState(true);
  const [mcError, setMcError] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);

  const [levers, setLevers] = useState<LeverResult[]>([]);
  const [setups, setSetups] = useState<SetupResult[]>([]);
  const [labSpec, setLabSpec] = useState<BaseSpec | null>(null);
  const [labBusy, setLabBusy] = useState(false);
  const [labProgress, setLabProgress] = useState<string | null>(null);
  const labAutoRef = useRef(false);

  const [guesses, setGuesses] = useState<GuessSwing[]>([]);
  const [guessSpec, setGuessSpec] = useState<BaseSpec | null>(null);
  const [guessBusy, setGuessBusy] = useState(false);
  const [guessProgress, setGuessProgress] = useState<string | null>(null);

  const [selectedAgent, setSelectedAgent] = useState<number>(-1);
  const [lastHit, setLastHit] = useState<HitResult>(null);
  const [day, setDay] = useState<number>(92);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<number>(4);
  const [cashOpenSignal, setCashOpenSignal] = useState(0);
  const [todayIso] = useState(() => vietnamToday());

  const poolRef = useRef<WorkerPool | null>(null);
  const mcGenRef = useRef(0);
  const labGenRef = useRef(0);
  const guessGenRef = useRef(0);
  const funnelViewRef = useRef<TileViewportHandle | null>(null);
  const importRef = useRef<HTMLInputElement | null>(null);
  const subTabsRef = useRef<HTMLDivElement | null>(null);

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
    const [inpRes, cfgRes, snapRes, clock] = await Promise.allSettled([
      api.staffProjectionInputs('wave2', '2026-12-09T13:00:00Z'),
      api.staffGetProjectionConfig('default'),
      api.staffListProjectionSnapshots(30),
      api.serverTime(),
    ]);
    const mode = isStandIn ? true : clock.status === 'fulfilled' ? clock.value.preview : null;
    setPreview(mode);
    setReceipts(null);
    if (isAdmin && mode === false) {
      void api.staffProjectionReceipts().then(result => setReceipts(result.preview === false ? result : null), () => setReceipts(null));
    }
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
  }, [isAdmin]);

  useEffect(() => {
    void loadBackend();
  }, [loadBackend]);

  const pinned: readonly PinnedSurvey[] = useMemo(() => inputs?.pinnedSurveys ?? [], [inputs]);

  // "All guesses varied" draws every guess around the likely value, so it runs on the likely scenario.
  const effScenario: Scenario = spread === 'range' ? 'likely' : scenario;

  // Live referral-credit correction. It is a multiplier on the referral guess, not a fixed value,
  // so the guess still varies in "all guesses varied" and still shows in the guess ranking.
  const teamSetReferral = cfg.knobOverrides.kReferral !== undefined;
  const scales = useMemo<BaseSpec['scales']>(() => {
    if (!inputs || teamSetReferral) return undefined;
    const scale = farmScale(inputs.referrals.cleanDistinctIpCredits, inputs.referrals.totalCredits);
    return Math.abs(scale - 1) < 0.005 ? undefined : { kReferral: Number(scale.toFixed(4)) };
  }, [inputs, teamSetReferral]);

  const params = useMemo(
    () => applyScales(resolveParams(effScenario, preset, cfg.knobOverrides), scales, cfg.knobOverrides),
    [effScenario, preset, cfg.knobOverrides, scales],
  );

  // The calendar of the draft as it is being edited (banners, timeline). The tiles use the finished batch's own.
  const cal = useMemo(
    () => buildCalendar(cfg, { tetReach: params.tetReach, tetWallet: params.tetWallet, examDampener: params.examDampener }),
    [cfg, params.tetReach, params.tetWallet, params.examDampener],
  );

  // Clamp timeline day when launch or show date changes.
  useEffect(() => {
    setDay((prev) => (prev > cal.showDay ? cal.showDay : prev < 0 ? 0 : prev));
  }, [cal.showDay]);

  const baseSpec = useMemo<BaseSpec>(
    () => ({
      pinned,
      cfg,
      popCfg: cfg,
      scenario: effScenario,
      preset,
      overrides: NO_OVERRIDES,
      scales,
      masterSeed: seed,
      spread,
    }),
    [pinned, cfg, effScenario, preset, scales, seed, spread],
  );

  // Run the worlds off the page thread whenever the setup settles. The replay
  // for the tile view is built here, from this batch, and nowhere else.
  useEffect(() => {
    const gen = ++mcGenRef.current;
    const spec = baseSpec;
    setMcBusy(true);
    const timer = window.setTimeout(() => {
      const pool = poolRef.current;
      if (!pool) return;
      void runMonteCarlo(pool.exec, spec, MC_RUNS).then(
        ({ summary, results }) => {
          if (gen !== mcGenRef.current) return;
          try {
            setBatch({ spec, summary, results, visual: replayMedoid(spec, summary) });
            setMcError(null);
          } catch (err) {
            setMcError(err instanceof Error ? err.message : 'Replay failed');
          }
          setMcBusy(false);
        },
        (err: unknown) => {
          if (gen !== mcGenRef.current) return;
          setMcError(err instanceof Error ? err.message : 'Simulation failed');
          setMcBusy(false);
        },
      );
    }, 90);
    return () => window.clearTimeout(timer);
  }, [baseSpec, retryTick]);

  const visual = batch?.visual ?? null;
  const mc = batch?.summary ?? null;
  /** The draft the numbers on screen were computed from (the live draft may be a keystroke ahead). */
  const viewCfg = batch?.spec.cfg ?? cfg;
  const viewShowDay = visual?.cal.showDay ?? cal.showDay;
  const safeDay = Math.max(0, Math.min(viewShowDay, day));

  const funnelLayout = useMemo(
    () => (visual ? buildFunnelLayout(visual.pop, visual.state, safeDay, visual.summary.sellableCap) : null),
    [visual, safeDay],
  );

  const showDayLayout = useMemo(
    () => (visual && batch ? buildShowDayLayout(visual.pop, visual.state, batch.spec.cfg, visual.summary.rain) : null),
    [visual, batch],
  );

  // Playback loop stepping sales days forward smoothly.
  useEffect(() => {
    if (!playing) return;
    const ms = Math.max(90, Math.round(1000 / speed));
    const id = window.setInterval(() => {
      setDay((d) => {
        if (d >= viewShowDay) {
          setPlaying(false);
          return viewShowDay;
        }
        return d + 1;
      });
    }, ms);
    return () => window.clearInterval(id);
  }, [playing, speed, viewShowDay]);

  const flash = useCallback((tone: 'emerald' | 'crimson' | 'sky', text: string) => {
    setNotice({ tone, text });
    window.setTimeout(() => setNotice((cur) => (cur?.text === text ? null : cur)), 5000);
  }, []);

  const runAnalysis = useCallback(async () => {
    const pool = poolRef.current;
    if (!pool) return;
    const gen = ++labGenRef.current;
    const spec = baseSpec;
    setLabBusy(true);
    setLabProgress(vi ? 'Đòn bẩy 0…' : 'Levers 0…');
    try {
      const list = defaultLevers(spec.cfg);
      const torn = await runTornado(pool.exec, spec, list, LAB_RUNS, (done, total) => {
        if (gen === labGenRef.current) setLabProgress(`${vi ? 'Đòn bẩy' : 'Levers'} ${done}/${total}`);
      });
      if (gen !== labGenRef.current) return;
      setLevers(torn.levers);
      const grid = await runDecisionLab(pool.exec, spec, defaultSetups(spec.cfg), LAB_RUNS, (done, total) => {
        if (gen === labGenRef.current) setLabProgress(`${vi ? 'Cấu hình' : 'Setups'} ${done}/${total}`);
      });
      if (gen !== labGenRef.current) return;
      setSetups(grid);
      setLabSpec(spec);
    } catch (err) {
      if (gen === labGenRef.current) flash('crimson', err instanceof Error ? err.message : 'Analysis failed');
    } finally {
      if (gen === labGenRef.current) {
        setLabBusy(false);
        setLabProgress(null);
      }
    }
  }, [baseSpec, flash, vi]);

  const runGuesses = useCallback(async () => {
    const pool = poolRef.current;
    if (!pool) return;
    const gen = ++guessGenRef.current;
    const spec = baseSpec;
    setGuessBusy(true);
    setGuessProgress('0');
    try {
      const out = await runGuessRanking(pool.exec, spec, GUESS_RUNS, (done, total) => {
        if (gen === guessGenRef.current) setGuessProgress(`${done}/${total}`);
      });
      if (gen !== guessGenRef.current) return;
      setGuesses(out);
      setGuessSpec(spec);
    } catch (err) {
      if (gen === guessGenRef.current) flash('crimson', err instanceof Error ? err.message : 'Guess ranking failed');
    } finally {
      if (gen === guessGenRef.current) {
        setGuessBusy(false);
        setGuessProgress(null);
      }
    }
  }, [baseSpec, flash]);

  // Fill the decision lab the first time staff open that sub-tab.
  useEffect(() => {
    if (subTab !== 'decision' || labAutoRef.current || labBusy || levers.length > 0) return;
    labAutoRef.current = true;
    void runAnalysis();
  }, [subTab, labBusy, levers.length, runAnalysis]);

  const asOf = inputs ? Date.parse(inputs.generatedAt) : NaN;
  const liveInputs = preview === false && Number.isFinite(asOf);
  const verified = isAdmin && liveInputs ? receipts : null;
  const asOfDate = liveInputs ? vietnamToday(asOf) : todayIso;
  const today = dayIndex(asOfDate, viewCfg.launchDate);
  const judgedDay = today - 1;
  const { salesOpen, actual } = useMemo(
    () => matchedHistory(verified, viewCfg.launchDate, asOfDate, viewShowDay),
    [verified, viewCfg.launchDate, asOfDate, viewShowDay],
  );
  const nowcast = useMemo(
    () => (batch && actual.length ? runNowcast(batch.results, actual, judgedDay, batch.spec.cfg.cash.floatVnd ?? 0) : null),
    [batch, actual, judgedDay],
  );
  const liveNow = nowcast && nowcast.status === 'ok' && salesOpen ? nowcast : null;

  const updateCfg = useCallback((updater: (draft: DraftConfig) => DraftConfig) => {
    setCfg((prev) => updater(prev));
    setDirty(true);
  }, []);

  const openSubTab = (id: SubTab) => {
    setSubTab(id);
    window.setTimeout(() => scrollToEl(subTabsRef.current), 0);
  };

  const openCashEditor = () => {
    setCashOpenSignal((n) => n + 1);
    window.setTimeout(() => scrollToEl(document.getElementById('prj-cash-runway')), 0);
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
    if (!batch) return;
    const s = batch.summary;
    const c = batch.spec.cfg;
    const round = (arr: readonly number[]) => arr.map((x) => Math.round(x));
    setSavingSnap(true);
    try {
      const row = await api.staffSaveProjectionSnapshot({
        label,
        scenario: batch.spec.scenario,
        priorPreset: batch.spec.preset,
        seed: batch.spec.masterSeed,
        payload: {
          savedAt: preview === true ? new Date().toISOString() : undefined,
          launchDate: c.launchDate,
          showDate: c.showDate,
          venue: c.venue,
          spread: s.spread,
          p10: round(s.curve.p10),
          p50: round(s.curve.p50),
          p90: round(s.curve.p90),
          cashP10: round(s.cashCurve.p10),
          cashP50: round(s.cashCurve.p50),
          cashP90: round(s.cashCurve.p90),
          paidP50: Math.round(s.paidTickets.p50),
          contribP50: Math.round(s.contributionVnd.p50),
          netP50: s.netProfitVnd ? Math.round(s.netProfitVnd.p50) : null,
          lowestBalanceP10: cashEntered(c).anyCost ? Math.round(s.runway.lowestBalance.p10) : null,
          shortOdds: cashEntered(c).anyCost ? Number(s.runway.shortOdds.toFixed(3)) : null,
          priceSource: c.priceSource,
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
    if (!visual || !funnelLayout || target < 0 || target >= visual.pop.n) return;
    setSelectedAgent(target);
    // Someone this world leaves out has no tile to fly to; they are still shown in the inspector.
    if ((funnelLayout.agentSize[target] ?? 0) > 0) {
      funnelViewRef.current?.focusAgent(funnelLayout.agentX[target]!, funnelLayout.agentY[target]!, 3.8);
    }
  };

  const handlePickSample = (kind: 'buyer' | 'pinned_buyer' | 'waitlist') => {
    if (!visual) return;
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
  const med = visual?.summary ?? null;
  const viewCash = cashEntered(viewCfg);
  const week1 = mc ? Math.min(6, Math.max(0, mc.salesDays - 1)) : 6;
  const droppedNames = cal.droppedBeats.map((d) => {
    const beat = cfg.beats.find((b) => b.id === d.id);
    return `${beat ? pickBi(lang, beat.label) : d.id} (${shortDate(d.day, cfg.launchDate)})`;
  });
  const coupling = mc?.coupling ?? null;

  return (
    <div className="prj-wrap">
      {/* Top Scenario & Controls Bar */}
      <div className="prj-topbar">
        <div className="prj-group">
          <span className="prj-group-label">{vi ? 'KỊCH BẢN' : 'SCENARIO'}</span>
          <div className="prj-seg" role="group" aria-label={vi ? 'Kịch bản' : 'Scenario'}>
            {(['worst', 'likely', 'hyper'] as const).map((sc) => {
              const on = spread === 'point' && scenario === sc;
              return (
                <button
                  key={sc}
                  type="button"
                  aria-pressed={on}
                  className={`prj-seg__btn prj-seg__btn--${sc} ${on ? 'prj-seg__btn--active' : ''}`}
                  onClick={() => {
                    setScenario(sc);
                    setSpread('point');
                  }}
                >
                  {pickBi(lang, SCENARIO_META[sc].label)} ({SCENARIO_META[sc].poolHint})
                </button>
              );
            })}
            <button
              type="button"
              aria-pressed={spread === 'range'}
              className={`prj-seg__btn prj-seg__btn--range ${spread === 'range' ? 'prj-seg__btn--active' : ''}`}
              onClick={() => setSpread('range')}
            >
              {pickBi(lang, RANGE_LABEL)}
            </button>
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
                aria-pressed={preset === pr}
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
                {sz === null
                  ? `${vi ? 'Nguồn gốc' : 'Pool'} (${spread === 'range' ? `${POOL_DEFAULTS.worst / 1000}k–${POOL_DEFAULTS.hyper / 1000}k` : `${POOL_DEFAULTS[effScenario] / 1000}k`})`
                  : `${sz / 1000}k`}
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
            title={vi ? 'Đưa giá, ngày và giả định về mặc định. Quỹ và hóa đơn được giữ nguyên.' : 'Back to the default prices, dates and guesses. The float and the bills are kept.'}
            onClick={() => {
              setCfg((prev) => ({ ...defaultDraftConfig(), cash: prev.cash }));
              setDirty(true);
            }}
          >
            {vi ? 'Mặc định' : 'Reset'}
          </button>
          <button
            type="button"
            className="prj-btn-xs"
            title={vi ? 'Tệp chứa cả quỹ và hóa đơn riêng của đội. Đừng đưa lên nơi công khai.' : 'The file includes the team’s private float and bills. Keep it out of public places.'}
            onClick={handleExportJson}
          >
            {vi ? 'Xuất JSON' : 'Export JSON'}
          </button>
          <button type="button" className="prj-btn-xs" onClick={() => importRef.current?.click()}>
            {vi ? 'Nạp JSON' : 'Import JSON'}
          </button>
          <input ref={importRef} type="file" accept="application/json" hidden onChange={handleImportJson} />
        </div>

        <p className="prj-note prj-topbar__note">{pickBi(lang, SPREAD_NOTE[spread === 'range' ? 'range' : scenario])}</p>
      </div>

      {notice && <div className={`prj-banner prj-banner--${notice.tone}`} role="status">{notice.text}</div>}

      <div className="prj-banner prj-banner--sky">
        <span>
          <strong>{vi ? 'Mô phỏng · VND' : 'Simulation · VND'}</strong>{' · '}
          {vi ? 'Ý định khảo sát không phải vé đã bán.' : 'Survey intent is not a paid sale.'}{' '}
          {salesOpen
            ? vi ? 'Đối chiếu vé hợp lệ có chuyển khoản đã khớp, chỉ tính ngày đã kết thúc.' : 'Scoring uses valid tickets backed by matched transfers, through the last complete day.'
            : preview === true
              ? vi ? 'Đã loại đơn thử nghiệm.' : 'Preview orders excluded.'
              : !isAdmin
                ? vi ? 'Chỉ quản trị viên được đối chiếu thanh toán.' : 'Matched payment history is admin-only.'
                : !verified
                  ? vi ? 'Chưa có dữ liệu đối soát. Chỉ hiển thị mô phỏng.' : 'Receipt feed unavailable. Simulation only.'
                  : vi ? 'Chưa xác minh được doanh số thật theo lịch này.' : 'No verified sales for this schedule.'}
        </span>
        <span>
          {vi ? 'Công bố không kèm giá' : 'Announcement without prices'} {shortDate(0, ANNOUNCEMENT)}
          {' · '}{vi ? 'Mục tiêu mở bán' : 'Sales target'} {shortDate(0, REF_LAUNCH)}
          {cfg.launchDate !== REF_LAUNCH && <strong> · {vi ? 'Nháp' : 'Draft'} {shortDate(0, cfg.launchDate)}</strong>}
        </span>
      </div>

      {venue.capacityTag === 'ASSUMPTION' && (
        <div className="prj-banner">
          <span>
            <strong>{venue.label}:</strong> {venue.capacityNote}
          </span>
          <span className="prj-group">
            <span className="prj-tag prj-tag--ASSUMPTION">{cfg.priceSource.toUpperCase()}</span>
            {cfgMeta && (
              <span className="prj-tag prj-tag--muted">
                {vi ? 'Nháp bởi' : 'Draft by'} {cfgMeta.updatedByLabel ?? 'admin'}, {cfgMeta.updatedAt.slice(0, 10)}
              </span>
            )}
          </span>
        </div>
      )}

      {droppedNames.length > 0 && (
        <div className="prj-banner">
          <span>
            {vi
              ? `${droppedNames.length} bài đăng không bán được vé nào trong cấu hình này vì rơi ngoài thời gian bán (${shortDate(0, cfg.launchDate)} đến ${shortDate(cal.showDay - 1, cfg.launchDate)}): ${droppedNames.join(', ')}. Dời ngày trong tab "Giá vé" hoặc tắt chúng đi.`
              : `${droppedNames.length} ${droppedNames.length === 1 ? 'post sells' : 'posts sell'} nothing in this setup because ${droppedNames.length === 1 ? 'it falls' : 'they fall'} outside the sales window (${shortDate(0, cfg.launchDate)} to ${shortDate(cal.showDay - 1, cfg.launchDate)}): ${droppedNames.join(', ')}. Move the dates in the "Draft prices" tab, or switch them off.`}
          </span>
        </div>
      )}

      {coupling?.capped && (
        <div className="prj-banner">
          <span>
            {vi
              ? `Bạn đi cùng đã chạm trần: mọi người bạn của người mua đều đã mua theo, mà số vé mỗi nhóm vẫn chỉ đạt ${coupling.achievedRatio.toFixed(2)} so với mục tiêu ${coupling.targetRatio.toFixed(2)}. Đám đông này không thể đạt mục tiêu đó, nên cỡ nhóm thấp hơn giả định.`
              : `Friends are capped: every friend of a buyer already joins, and tickets per group still lands at ${coupling.achievedRatio.toFixed(2)} against a target of ${coupling.targetRatio.toFixed(2)}. This crowd cannot reach the target, so groups are smaller than the guess says.`}
          </span>
        </div>
      )}

      {liveNow && (
        <div className={`prj-banner ${liveNow.verdict === 'inside' ? 'prj-banner--emerald' : liveNow.verdict === 'above' ? 'prj-banner--sky' : 'prj-banner--crimson'}`}>
          <span>
            {vi
              ? `Đối chiếu thực tế, hết ngày bán ${liveNow.day + 1}: đã bán ${fmtInt(liveNow.actualTickets)} vé, ${liveNow.verdict === 'inside' ? 'nằm trong' : liveNow.verdict === 'above' ? 'cao hơn' : 'thấp hơn'} dải mô hình (${fmtInt(liveNow.modelTickets.p10)} đến ${fmtInt(liveNow.modelTickets.p90)}). Đọc lại cho ngày diễn: ${fmtInt(liveNow.finalTickets.p50)} vé (P10 ${fmtInt(liveNow.finalTickets.p10)}, P90 ${fmtInt(liveNow.finalTickets.p90)}).`
              : `Reality check, end of sales day ${liveNow.day + 1}: ${fmtInt(liveNow.actualTickets)} sold, ${liveNow.verdict === 'inside' ? 'inside' : liveNow.verdict} the model’s range (${fmtInt(liveNow.modelTickets.p10)} to ${fmtInt(liveNow.modelTickets.p90)}). Re-read for show day: ${fmtInt(liveNow.finalTickets.p50)} tickets (P10 ${fmtInt(liveNow.finalTickets.p10)}, P90 ${fmtInt(liveNow.finalTickets.p90)}).`}
          </span>
          <button type="button" className="prj-btn-xs" onClick={() => openSubTab('reality')}>
            {vi ? 'Mở đối chiếu' : 'Open the reality check'}
          </button>
        </div>
      )}

      {!batch && (
        <section className="prj-panel" aria-live="polite">
          {mcError ? (
            <>
              <div className="prj-panel__title">{vi ? 'KHÔNG CHẠY ĐƯỢC MÔ PHỎNG' : 'THE SIMULATION DID NOT RUN'}</div>
              <p className="prj-note">{mcError}</p>
              <div>
                <button type="button" className="prj-btn-xs prj-btn-xs--primary" onClick={() => setRetryTick((n) => n + 1)}>
                  {vi ? 'Chạy lại' : 'Run again'}
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="prj-panel__title">{vi ? `ĐANG CHẠY ${MC_RUNS} THẾ GIỚI…` : `RUNNING ${MC_RUNS} WORLDS…`}</div>
              <p className="prj-note">
                {vi
                  ? 'Lần chạy đầu mất vài giây: mô hình dựng đám đông rồi chỉnh lực rủ bạn trước khi chạy. Các con số hiện ra khi lô đầu tiên xong.'
                  : 'The first run takes a few seconds: the model builds the crowd and tunes how friends join before it runs. The numbers appear when the first batch lands.'}
              </p>
            </>
          )}
        </section>
      )}

      {batch && mc && med && visual && funnelLayout && showDayLayout && (
        <>
          {mcError && (
            <div className="prj-banner prj-banner--crimson" role="alert">
              <span>
                {vi ? 'Lần chạy mới nhất bị lỗi, các số dưới đây là của cấu hình trước: ' : 'The latest run failed, so the numbers below are from the previous setup: '}
                {mcError}
              </span>
              <button type="button" className="prj-btn-xs" onClick={() => setRetryTick((n) => n + 1)}>
                {vi ? 'Chạy lại' : 'Run again'}
              </button>
            </div>
          )}

          {/* KPI HUD Strip */}
          <div className="prj-kpi-grid">
            <div className="prj-kpi prj-kpi--emerald">
              <div className="prj-kpi__label">
                <span>{vi ? 'Vé mô phỏng (P50)' : 'Simulated sales (P50)'}</span>
                <span className="prj-tag prj-tag--ASSUMPTION">{mcBusy ? '…' : `${mc.runs}W`}</span>
              </div>
              <div className="prj-kpi__value">{fmtInt(mc.paidTickets.p50)}</div>
              <div className="prj-kpi__sub">
                P10 {fmtInt(mc.paidTickets.p10)}, P90 {fmtInt(mc.paidTickets.p90)} / {med.sellableCap}
              </div>
              <div className="prj-kpi__sub">{vi ? `Cháy vé trong ${fmtPct(mc.soldOutShare)} thế giới` : `Sold out in ${fmtPct(mc.soldOutShare)} of worlds`}</div>
            </div>

            <div className="prj-kpi">
              <div className="prj-kpi__label">
                <span>{vi ? 'Tiền vé mô phỏng tuần 1, sau giảm giá' : 'Week 1 simulated receipts after discounts'}</span>
              </div>
              <div className="prj-kpi__value">{fmtM(mc.cashCurve.p50[week1] ?? 0)}</div>
              <div className="prj-kpi__sub">
                P10 {fmtM(mc.cashCurve.p10[week1] ?? 0)}, P90 {fmtM(mc.cashCurve.p90[week1] ?? 0)}
              </div>
              <div className="prj-kpi__sub">
                {vi ? 'đến' : 'by'} {shortDate(week1, viewCfg.launchDate)}, {fmtInt(mc.curve.p50[week1] ?? 0)} {vi ? 'vé' : 'tickets'}
              </div>
            </div>

            <div className={`prj-kpi ${viewCash.anyCost && mc.runway.lowestBalance.p10 < 0 ? 'prj-kpi--crimson' : 'prj-kpi--amber'}`}>
              <div className="prj-kpi__label">
                <span>{vi ? 'Thấp nhất trước khi thu (P50)' : 'Low before receipts (P50)'}</span>
              </div>
              {viewCash.anyCost ? (
                <>
                  <div className="prj-kpi__value" style={{ color: mc.runway.lowestBalance.p50 < 0 ? 'var(--px-crimson)' : undefined }}>{fmtM(mc.runway.lowestBalance.p50)}</div>
                  <div className="prj-kpi__sub">
                    P10 {fmtM(mc.runway.lowestBalance.p10)}, P90 {fmtM(mc.runway.lowestBalance.p90)}
                  </div>
                  <div className="prj-kpi__sub">
                    {vi ? 'thường rơi vào' : 'most often'} {slotLabel(mc.runway.lowestDay, Math.max(1, mc.salesDays - 1), viewCfg.launchDate, vi)}
                    {mc.runway.floatEntered ? '' : vi ? ', quỹ tính là 0' : ', float counted as 0'}
                  </div>
                </>
              ) : (
                <>
                  <div className="prj-kpi__value prj-kpi__value--empty">{vi ? 'Chưa nhập chi phí' : 'Costs missing'}</div>
                  <div>
                    <button type="button" className="prj-btn-xs" onClick={openCashEditor}>
                      {vi ? 'Nhập ngay' : 'Enter them'}
                    </button>
                  </div>
                </>
              )}
            </div>

            <div className={`prj-kpi ${viewCash.anyCost && mc.runway.shortOdds >= 0.1 ? 'prj-kpi--crimson' : 'prj-kpi--lavender'}`}>
              <div className="prj-kpi__label">
                <span>{vi ? 'Khả năng âm quỹ' : 'Chance of running short'}</span>
              </div>
              {viewCash.anyCost ? (
                <>
                  <div className="prj-kpi__value" style={{ color: mc.runway.shortOdds >= 0.1 ? 'var(--px-crimson)' : undefined }}>{fmtPct(mc.runway.shortOdds)}</div>
                  <div className="prj-kpi__sub">{vi ? 'số dư xuống dưới 0 ít nhất một ngày' : 'balance below zero on at least one day'}</div>
                </>
              ) : (
                <>
                  <div className="prj-kpi__value prj-kpi__value--empty">—</div>
                  <div className="prj-kpi__sub">{vi ? 'cần quỹ và hóa đơn' : 'needs the float and the bills'}</div>
                </>
              )}
            </div>

            <div className="prj-kpi">
              <div className="prj-kpi__label">
                <span>{mc.netProfitVnd ? (vi ? 'Sau chi phí đã nhập (P50)' : 'After entered costs (P50)') : vi ? 'Số dư trước hóa đơn (P50)' : 'Contribution before bills (P50)'}</span>
              </div>
              {mc.netProfitVnd ? (
                <>
                  <div className="prj-kpi__value" style={{ color: mc.netProfitVnd.p50 >= 0 ? 'var(--px-emerald)' : 'var(--px-crimson)' }}>{fmtM(mc.netProfitVnd.p50)}</div>
                  <div className="prj-kpi__sub">
                    P10 {fmtM(mc.netProfitVnd.p10)}, P90 {fmtM(mc.netProfitVnd.p90)}
                  </div>
                  <div className="prj-kpi__sub">
                    {viewCash.scoped && mc.breakEvenOdds !== null
                      ? vi ? `Đủ trả chi phí đã nhập trong ${fmtPct(mc.breakEvenOdds)} kịch bản` : `Entered costs covered in ${fmtPct(mc.breakEvenOdds)} of runs`
                      : vi ? 'Thiếu chi phí riêng cho địa điểm' : 'Venue costs missing'}
                  </div>
                </>
              ) : (
                <>
                  <div className="prj-kpi__value">{fmtM(mc.contributionVnd.p50)}</div>
                  <div className="prj-kpi__sub">
                    P10 {fmtM(mc.contributionVnd.p10)}, P90 {fmtM(mc.contributionVnd.p90)}
                  </div>
                  <div className="prj-kpi__sub">{vi ? 'chưa trừ hóa đơn nào' : 'no bill taken off yet'}</div>
                </>
              )}
            </div>
          </div>

          <CashRunway
            lang={lang}
            cfg={cfg}
            mc={mc}
            mcCfg={batch.spec.cfg}
            busy={mcBusy}
            nowcast={liveNow?.actualCashVnd != null ? liveNow : null}
            today={today}
            openSignal={cashOpenSignal}
            onUpdateCfg={updateCfg}
          />

          {/* Timeline Transport & Campaign Beat Toggles */}
          <div className="prj-timeline">
            <div className="prj-timeline__row">
              <div className="prj-group">
                <button
                  type="button"
                  className="prj-btn-xs prj-btn-xs--primary"
                  onClick={() => {
                    if (safeDay >= viewShowDay) setDay(0);
                    setPlaying((p) => !p);
                  }}
                >
                  {playing ? (vi ? '❚❚ Dừng' : '❚❚ Pause') : safeDay >= viewShowDay ? (vi ? '▶ Chạy lại' : '▶ Replay') : vi ? '▶ Chạy' : '▶ Play'}
                </button>
                <button type="button" className="prj-btn-xs" onClick={() => { setPlaying(false); setDay(0); }}>
                  D+0
                </button>
                <button type="button" className="prj-btn-xs" onClick={() => { setPlaying(false); setDay((d) => Math.max(0, d - 1)); }}>
                  −1d
                </button>
                <button type="button" className="prj-btn-xs" onClick={() => { setPlaying(false); setDay((d) => Math.min(viewShowDay, d + 1)); }}>
                  +1d
                </button>
                <button type="button" className="prj-btn-xs" onClick={() => { setPlaying(false); setDay(viewShowDay); }}>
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
                  max={viewShowDay}
                  value={safeDay}
                  onChange={(e) => {
                    setPlaying(false);
                    setDay(Number(e.target.value));
                  }}
                />
                <div className="prj-range-ticks">
                  <span>{shortDate(0, viewCfg.launchDate)} (D+0)</span>
                  <span style={{ color: 'var(--px-text)', fontWeight: 700 }}>
                    {shortDate(safeDay, viewCfg.launchDate)}, {safeDay >= viewShowDay ? (vi ? 'NGÀY DIỄN' : 'SHOW DAY') : `D+${safeDay}`}, {funnelLayout.counts[5]} {vi ? 'vé' : 'bought'}
                  </span>
                  <span>{shortDate(viewShowDay, viewCfg.launchDate)} ★</span>
                </div>
              </div>
            </div>

            <div className="prj-chips">
              <span className="prj-group-label" style={{ alignSelf: 'center' }}>{vi ? 'BÀI ĐĂNG:' : 'BEATS:'}</span>
              {cfg.beats.map((b, idx) => {
                const bd = resolveBeatDay(b, cfg);
                const isNow = b.enabled && Math.abs(bd - safeDay) <= 1;
                const dropped = b.enabled && cal.droppedBeats.some((d) => d.id === b.id);
                return (
                  <button
                    key={b.id}
                    type="button"
                    aria-pressed={b.enabled}
                    className={`prj-chip ${b.enabled ? 'prj-chip--on' : ''} ${isNow ? 'prj-chip--now' : ''} ${dropped ? 'prj-chip--dropped' : ''}`}
                    title={dropped ? (vi ? 'Ngoài thời gian bán: không bán được vé nào' : 'Outside the sales window: sells nothing') : `${b.source} · mult ${b.mult}×`}
                    onClick={() =>
                      updateCfg((p) => ({
                        ...p,
                        beats: p.beats.map((x, k) => (k === idx ? { ...x, enabled: !x.enabled } : x)),
                      }))
                    }
                  >
                    <span className="prj-chip__date">{shortDate(bd, cfg.launchDate)}</span>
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
                  aria-pressed={cfg.toggles[key]}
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
              title={vi ? `01 // DÒNG KHÁN GIẢ (${fmtInt(med.crowdSize)} NGƯỜI)` : `01 // AUDIENCE FUNNEL (${fmtInt(med.crowdSize)} PEOPLE)`}
              subtitle={`${shortDate(safeDay, viewCfg.launchDate)} · ${vi ? `thế giới #${mc.medoidRun + 1}, gần mức giữa nhất` : `world #${mc.medoidRun + 1}, closest to the median`}`}
              pop={visual.pop}
              world={visual.state}
              funnel={funnelLayout}
              legendMode={legendMode}
              onLegendMode={setLegendMode}
              showDate={viewCfg.showDate}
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
              cfg={viewCfg}
              currentDay={safeDay}
              onJumpAgent={handleJumpAgent}
              onPickSample={handlePickSample}
            />
          </div>

          {/* Cumulative P10 / P50 / P90 Fan Chart */}
          <BandsChart
            lang={lang}
            mc={mc}
            medoid={med}
            cal={visual.cal}
            cfg={viewCfg}
            currentDay={safeDay}
            onSelectDay={(d) => {
              setPlaying(false);
              setDay(d);
            }}
            actual={actual}
            nowcast={liveNow}
          />

          {/* SECTION 2: Show Day Pool — Check-in, Tiers, Pre-order vs Venue Booth Merch */}
          <TileViewport
            variant="showday"
            title={vi ? `02 // NGÀY DIỄN, HẠNG VÉ & QUẦY MERCH` : `02 // SHOW DAY, TIERS & MERCH SHELVES`}
            subtitle={`${med.paidTickets} ${vi ? 'vé' : 'paid'} + ${viewCfg.venues[viewCfg.venue].comps} comp → ${med.checkedIn} ${vi ? 'check-in' : 'in'} · ${fmtM(med.merchRevenueVnd)} merch${med.rain ? (vi ? ' · mưa' : ' · rain') : ''}`}
            pop={visual.pop}
            world={visual.state}
            showday={showDayLayout}
            legendMode={legendMode}
            showDate={viewCfg.showDate}
            lang={lang}
            selectedAgent={selectedAgent}
            onSelectAgent={(a, hit) => {
              setSelectedAgent(a);
              setLastHit(hit);
            }}
          />

          {/* Deep-Dive Sub-Tabs */}
          <div ref={subTabsRef} className="prj-subtabs" role="tablist" aria-label={vi ? 'Công cụ phân tích sâu' : 'Simulator detail panels'}>
            {(
              [
                ['merch', { en: 'Merch & P&L', vi: 'Merch & Lãi lỗ' }],
                ['decision', { en: 'Decisions & guesses', vi: 'Quyết định & giả định' }],
                ['reality', { en: 'Reality check', vi: 'Đối chiếu thực tế' }],
                ['draft', { en: 'Draft prices', vi: 'Giá vé' }],
                ['calibration', { en: `Calibration & ${KNOBS.length} guesses`, vi: `Hiệu chỉnh & ${KNOBS.length} giả định` }],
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

          {subTab === 'merch' && <MerchAndPnl lang={lang} cfg={cfg} ranCfg={batch.spec.cfg} mc={mc} medoid={med} onUpdateCfg={updateCfg} />}
          {subTab === 'decision' && (
            <DecisionTools
              lang={lang}
              cfg={cfg}
              levers={levers}
              setups={setups}
              busy={labBusy}
              progress={labProgress}
              stale={labSpec !== null && labSpec !== baseSpec}
              labRuns={LAB_RUNS}
              leverCount={defaultLevers(cfg).length}
              labCfg={labSpec?.cfg ?? cfg}
              guessCfg={guessSpec?.cfg ?? cfg}
              onRun={() => void runAnalysis()}
              guesses={guesses}
              guessBusy={guessBusy}
              guessProgress={guessProgress}
              guessStale={guessSpec !== null && guessSpec !== baseSpec}
              guessRuns={GUESS_RUNS}
              onRunGuesses={() => void runGuesses()}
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
          {subTab === 'reality' && (
            <RealityCheck
              lang={lang}
              cfg={viewCfg}
              mc={mc}
              inputs={inputs}
              nowcast={nowcast}
              actual={actual}
              salesOpen={salesOpen}
              today={today}
              costsEntered={viewCash.anyCost}
            />
          )}
          {subTab === 'draft' && (
            <>
              <DraftEditor lang={lang} cfg={cfg} isAdmin={isAdmin} onUpdateCfg={updateCfg} />
              <CouponMix lang={lang} cfg={cfg} coupons={inputs?.coupons} />
            </>
          )}
          {subTab === 'calibration' && (
            <CalibrationPanel
              lang={lang}
              inputs={inputs}
              usingFallback={usingFallback}
              cfg={cfg}
              scenario={effScenario}
              preset={preset}
              params={params}
              mc={mc}
              salesOpen={salesOpen}
              lastFinished={actual.at(-1)}
              onOpenReality={() => openSubTab('reality')}
              onUpdateCfg={updateCfg}
            />
          )}
          {subTab === 'snapshots' && (
            <SnapshotLog
              lang={lang}
              snapshots={snapshots}
              receipts={verified}
              asOfDate={asOfDate}
              isAdmin={isAdmin}
              saving={savingSnap}
              onSave={handleSaveSnapshot}
              onDelete={handleDeleteSnapshot}
            />
          )}
        </>
      )}
    </div>
  );
}

export default ProjectionTab;
