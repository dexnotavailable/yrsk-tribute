/*
  Camera travel through layers (motion rounds 5-6, Dex 5 Dec 2026): "instead of fading, stuff
  moves past the screen as you basically zoom into the next layer".

  A screen change never fades one screen out and the next one in. Both are on screen together:
  - Forward, the camera pushes in. Every piece of the old screen grows and travels away from the
    focal point until it has crossed an edge: pieces above the focal point leave over the top
    (or under a clip line, for questions), pieces below it under the bottom of the screen. Near
    pieces (big ones, or `data-depth` close to 1) grow and travel more than far ones, so it reads
    as depth rather than one flat sheet scaling. They stay fully opaque until they have crossed.
    Meanwhile the new screen arrives from depth: on screen from the first frame, small (~0.84)
    and dim while it is far away, growing and brightening to full by about half-way.
  - Back, the same in reverse: the current screen visibly shrinks away (to ~0.78) toward the
    focal point as it darkens, and the previous screen's pieces come back in from just beyond the
    edges and settle.

  Everything is a transform or opacity, played with the Web Animations API on the compositor, so
  a busy main thread (the next screen mounting) does not stall it. Every start reads where a piece
  is right now and starts from there, so a second tap or a Back press mid-flight retargets cleanly.

  Pieces: elements matched by `data-depth-select` (a selector on any element in the screen) or
  marked `data-depth-piece` (optionally `data-depth="0..1"`); otherwise found by walking down
  from the screen through big containers. `data-depth-whole` stops that walk: the element flies
  as one piece however tall it is (the discount ticket, which must not come apart at its cut
  line). `data-depth-swing="left"` marks the one piece that whips off the left edge instead
  (the logo).

  The screen container itself is never transformed, only faded: a phone's pinned button bar
  (position: fixed) inside it has to keep the viewport as its containing block.
*/
import { dur, ease } from './springs';

export type Strength = 'screen' | 'step';
export type Direction = 1 | -1;
export type Point = { x: number; y: number };

type Params = {
  /** Duration of pieces leaving, seconds. */
  past: number;
  /** Duration of pieces arriving, seconds. */
  arrive: number;
  /** Scale a screen arrives from (forward). */
  far: number;
  /** Scale a screen recedes to (back). */
  recede: number;
  /** Growth of a piece flying past, below the focal point: scale = downScale0 + depth * downScaleK. */
  downScale0: number;
  downScaleK: number;
  /** The same for pieces leaving upward (they pass the camera above; they grow less). */
  upScale0: number;
  upScaleK: number;
  /** Sideways spread for the growth (1 = what a real camera would do). */
  spreadK: number;
  /** Over-travel past the edge so pieces have crossed by about four fifths of the flight. */
  clearK: number;
  /** Opacity of the arriving screen when it is far away; full by `brightAt` of the arrival. */
  dim: number;
  brightAt: number;
};

const PARAMS: Record<Strength, Params> = {
  screen: {
    past: dur.camera * 0.95,
    arrive: dur.camera,
    far: 0.84,
    recede: 0.78,
    downScale0: 1.15,
    downScaleK: 0.95,
    upScale0: 1.15,
    upScaleK: 0.95,
    spreadK: 1.4,
    clearK: 1.12,
    dim: 0.3,
    brightAt: 0.5,
  },
  step: {
    past: dur.cameraStep,
    arrive: dur.cameraStep * 1.05,
    far: 0.84,
    recede: 0.82,
    downScale0: 1.12,
    downScaleK: 0.4,
    upScale0: 1.04,
    upScaleK: 0.14,
    spreadK: 1.2,
    clearK: 1.1,
    dim: 0,
    brightAt: 0.55,
  },
};

const bez = (e: readonly number[]) => `cubic-bezier(${e.join(', ')})`;
const EASE_CAMERA = bez(ease.camera);
const EASE_PAST = bez(ease.cameraPast);
const EASE_PAST_UP = bez([0.3, 0.3, 0.5, 1]);
const EASE_RETURN = bez(ease.cameraReturn);
const EASE_RECEDE = bez(ease.cameraRecede);
const EASE_OUT = bez(ease.out);
const MS = 1000;

/* ---- Bookkeeping: which animations are ours, per element and per screen ---- */

const RUNNING = new WeakMap<Element, Animation[]>();
const SCREEN_PIECES = new WeakMap<HTMLElement, HTMLElement[]>();
const SCREEN_TOKEN = new WeakMap<HTMLElement, number>();

type Snapshot = { transform: string; opacity: number };

/** Where an element is right now (mid-flight or at rest), then stop our animations on it. */
function takeOver(el: Element): Snapshot | null {
  const running = RUNNING.get(el);
  if (!running || running.length === 0) return null;
  const cs = getComputedStyle(el);
  const snap = { transform: cs.transform, opacity: Number(cs.opacity) };
  running.forEach((a) => a.cancel());
  RUNNING.delete(el);
  return snap;
}

function play(el: Element, keyframes: Keyframe[], options: KeyframeAnimationOptions): Animation {
  const a = el.animate(keyframes, { fill: 'both', ...options });
  const list = RUNNING.get(el);
  if (list) list.push(a);
  else RUNNING.set(el, [a]);
  return a;
}

function bumpToken(screen: HTMLElement): number {
  const n = (SCREEN_TOKEN.get(screen) ?? 0) + 1;
  SCREEN_TOKEN.set(screen, n);
  return n;
}

/** Resolves when every animation has finished; never if one of them was taken over meanwhile. */
function whenAllFinished(screen: HTMLElement, token: number, anims: Animation[], then: () => void): void {
  void Promise.allSettled(anims.map((a) => a.finished)).then((results) => {
    if (SCREEN_TOKEN.get(screen) !== token) return;
    if (results.some((r) => r.status === 'rejected')) return;
    then();
  });
}

const fromOf = (snap: Snapshot | null, fallback: string) =>
  snap?.transform && snap.transform !== 'none' ? snap.transform : fallback;

/* ---- Finding the pieces ---- */

const EXPANDABLE = new Set(['DIV', 'SECTION', 'MAIN', 'FORM', 'HEADER', 'FOOTER', 'UL', 'OL', 'ARTICLE', 'NAV', 'FIELDSET']);
const MAX_PIECES = 28;

function collectPieces(screen: HTMLElement, fine: boolean): HTMLElement[] {
  // A screen can name its pieces with a selector (data-depth-select on any element in it).
  const host = screen.querySelector<HTMLElement>('[data-depth-select]');
  const explicit = host?.dataset.depthSelect
    ? Array.from(host.querySelectorAll<HTMLElement>(host.dataset.depthSelect))
    : Array.from(screen.querySelectorAll<HTMLElement>('[data-depth-piece]'));
  if (explicit.length > 0) return explicit.filter((el) => el.getClientRects().length > 0);

  const vh = window.innerHeight;
  // Questions are split finer (every answer is its own piece), so the split at the tapped
  // answer is exact.
  const bigH = fine ? 72 : vh * 0.22;
  const out: HTMLElement[] = [];
  const walk = (el: Element, level: number) => {
    for (const child of Array.from(el.children)) {
      if (!(child instanceof HTMLElement)) continue;
      if (child.hasAttribute('data-depth-still')) continue;
      const r = child.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) {
        if (getComputedStyle(child).display === 'contents') walk(child, level);
        continue;
      }
      const kids = child.children.length;
      const big = r.height > bigH || (kids >= 3 && r.height > 150) || (kids === 1 && r.height > 80);
      const whole = child.hasAttribute('data-depth-whole');
      if (!whole && EXPANDABLE.has(child.tagName) && kids > 0 && big && level < 8 && out.length < MAX_PIECES) {
        walk(child, level + 1);
      } else {
        out.push(child);
      }
    }
  };
  walk(screen, 0);
  return out;
}

/** The pieces a screen is flying with right now (reused mid-flight), or fresh ones. */
function piecesOf(screen: HTMLElement, fine: boolean): HTMLElement[] {
  const known = SCREEN_PIECES.get(screen);
  if (known && known.every((el) => el.isConnected && screen.contains(el))) return known;
  const fresh = collectPieces(screen, fine);
  SCREEN_PIECES.set(screen, fresh);
  return fresh;
}

/* ---- Geometry ---- */

type Geo = { cx: number; cy: number; w: number; h: number; right: number };

function geoOf(el: Element): Geo {
  const r = el.getBoundingClientRect();
  return { cx: r.left + r.width / 2, cy: r.top + r.height / 2, w: r.width, h: r.height, right: r.right };
}

function depthOf(el: HTMLElement, g: Geo): number {
  const set = el.dataset.depth;
  const d = set !== undefined ? Number(set) : 0.25 + g.h / 300;
  return Math.min(1, Math.max(0.15, Number.isFinite(d) ? d : 0.5));
}

/**
 * Where a piece ends up when the camera has flown past it: grown, and fully across the line it
 * leaves by (`topLine` above, the bottom of the screen below). `split` is the height that decides
 * which way: the tapped control and everything below it go down.
 * `returning`: the start of a piece coming back in, just beyond that line.
 */
function pastOf(
  g: Geo,
  depth: number,
  focal: Point,
  split: number,
  topLine: number,
  p: Params,
  returning = false,
): { tx: number; ty: number; s: number } {
  const vh = window.innerHeight;
  const down = g.cy >= split - 2;
  const s = down ? p.downScale0 + depth * p.downScaleK : p.upScale0 + depth * p.upScaleK;
  const tx = (g.cx - focal.x) * (s - 1) * p.spreadK;
  const margin = returning ? 8 : 24;
  const k = returning ? 1 : p.clearK;
  const ty = down ? (vh - g.cy + (g.h * s) / 2 + margin) * k : (topLine - g.cy - (g.h * s) / 2 - margin) * k;
  return { tx, ty, s };
}

/** Where a piece sits when its whole screen is deep in the distance. */
function farOf(g: Geo, focal: Point, s: number): string {
  return `translate(${(g.cx - focal.x) * (s - 1)}px, ${(g.cy - focal.y) * (s - 1)}px) scale(${s})`;
}

const pastTransform = (t: { tx: number; ty: number; s: number }) => `translate(${t.tx}px, ${t.ty}px) scale(${t.s})`;
const REST = 'translate(0px, 0px) scale(1)';

/* ---- The logo whip ---- */

const STRETCH = 1.36;
const SKEW = 9;

/**
 * Whips an element off the left edge, anchored on its trailing (right) side: it starts at once,
 * gathers speed, and the stretch builds with the speed (~0.5 s).
 */
export function swingOut(el: Element, opts: { delay?: number; from?: Snapshot | null } = {}): Animation {
  const g = geoOf(el);
  const d = g.right + 24;
  // The origin is set on the element, not in the keyframes: a keyframed transform-origin would
  // keep the whole animation off the compositor.
  (el as HTMLElement).style.transformOrigin = '100% 50%';
  const at = (f: number, sx: number, sk: number) => `translateX(${-f * d}px) scaleX(${sx}) skewX(${sk}deg)`;
  return play(
    el,
    [
      { transform: fromOf(opts.from ?? null, at(0, 1, 0)) },
      { offset: 0.1, transform: at(0.025, 1.02, SKEW * 0.08) },
      { offset: 0.2, transform: at(0.06, 1.05, SKEW * 0.17) },
      { offset: 0.45, transform: at(0.19, 1.13, SKEW * 0.42) },
      { offset: 0.75, transform: at(0.5, 1.26, SKEW * 0.72) },
      { transform: at(1, STRETCH, SKEW) },
    ],
    { duration: dur.swingOut * MS, delay: (opts.delay ?? 0) * MS, easing: 'linear' },
  );
}

/**
 * Brings an element in from beyond the left edge, anchored on its trailing (left) side: it
 * arrives fast and stretched, overshoots its place a little, squashes against its front edge and
 * settles to its true shape (~0.65 s).
 */
export function swingIn(el: Element, opts: { delay?: number; from?: Snapshot | null } = {}): Animation[] {
  const g = geoOf(el);
  // Fully beyond the edge even stretched (the stretch grows rightward from the left anchor).
  const d = g.right + (STRETCH - 1) * g.w + 32;
  (el as HTMLElement).style.transformOrigin = '0% 50%';
  const w = g.w;
  const run = play(
    el,
    [
      {
        transform: fromOf(opts.from ?? null, `translateX(${-d}px) scaleX(${STRETCH}) scaleY(0.96) skewX(${-SKEW}deg)`),
        easing: bez(ease.swingIn),
      },
      // Past its place, still a little stretched.
      { offset: 0.42, transform: `translateX(${0.05 * w}px) scaleX(1.1) scaleY(0.98) skewX(${-SKEW * 0.25}deg)`, easing: 'ease-in-out' },
      // The front edge stops; the tail catches up: a squash, held a moment.
      { offset: 0.6, transform: `translateX(${0.11 * w}px) scaleX(0.89) scaleY(1.05) skewX(0deg)`, easing: 'ease-in-out' },
      { offset: 0.8, transform: `translateX(${-0.015 * w}px) scaleX(1.03) scaleY(0.99) skewX(0deg)`, easing: 'ease-in-out' },
      { transform: 'translateX(0px) scaleX(1) scaleY(1) skewX(0deg)' },
    ],
    { duration: dur.swingIn * MS, delay: (opts.delay ?? 0) * MS, easing: 'linear' },
  );
  return [run];
}

/* ---- Screens ---- */

export type FlightOptions = {
  direction: Direction;
  focal: Point;
  /** The height that splits up from down (the tapped control); defaults to the focal point. */
  split?: number;
  /** The line pieces leave above by (a clip line); defaults to the top of the screen. */
  topLine?: number;
  strength: Strength;
  reduced: boolean;
};

/** Takes the leaving screen out of the flow, right where it is on screen, so nothing below it jumps. */
export function pinLeaving(screen: HTMLElement, scrollCompensation: number): void {
  if (screen.dataset.depthPinned === '1') return;
  const top = screen.offsetTop - scrollCompensation;
  const left = screen.offsetLeft;
  const width = screen.offsetWidth;
  const height = screen.offsetHeight;
  screen.dataset.depthPinned = '1';
  Object.assign(screen.style, {
    position: 'absolute',
    top: `${top}px`,
    left: `${left}px`,
    width: `${width}px`,
    height: `${height}px`,
    margin: '0',
  });
}

function unpin(screen: HTMLElement): void {
  if (screen.dataset.depthPinned !== '1') return;
  delete screen.dataset.depthPinned;
  Object.assign(screen.style, { position: '', top: '', left: '', width: '', height: '', margin: '' });
}

/** Snapshots and stops every animation on the screen and its pieces, so layout can be measured clean. */
function takeOverScreen(screen: HTMLElement): { box: Snapshot | null; pieces: Map<HTMLElement, Snapshot | null> } {
  const box = takeOver(screen);
  const pieces = new Map<HTMLElement, Snapshot | null>();
  const known = SCREEN_PIECES.get(screen);
  if (known) for (const el of known) pieces.set(el, takeOver(el));
  return { box, pieces };
}

export type Prepared = { screen: HTMLElement; box: Snapshot | null; pieces: Map<HTMLElement, Snapshot | null> };

/** Step 1 of leaving, before any scroll reset: freeze where everything is, pin the screen. */
export function prepareLeave(screen: HTMLElement, scrollCompensation: number): Prepared {
  const taken = takeOverScreen(screen);
  pinLeaving(screen, scrollCompensation);
  return { screen, ...taken };
}

/** Step 2 of leaving: fly. Calls `done` once everything has left (not if it was retargeted). */
export function leave(prep: Prepared, o: FlightOptions, done: () => void): void {
  const { screen } = prep;
  const token = bumpToken(screen);
  const anims: Animation[] = [];

  if (o.reduced) {
    anims.push(
      play(screen, [{ opacity: prep.box?.opacity ?? 1 }, { opacity: 0 }], { duration: dur.exit * MS, easing: EASE_OUT }),
    );
    whenAllFinished(screen, token, anims, done);
    return;
  }

  const p = PARAMS[o.strength];
  const pieces = piecesOf(screen, o.strength === 'step');
  const geos = pieces.map((el) => geoOf(el));
  const snapOf = (el: HTMLElement) => prep.pieces.get(el) ?? null;
  const split = o.split ?? o.focal.y;
  const topLine = o.topLine ?? 0;

  if (o.direction > 0) {
    // Forward: the camera flies past. Everything stays fully opaque until it has crossed its
    // line; the box fades back up if it was itself still arriving.
    if (prep.box && prep.box.opacity < 1) {
      anims.push(play(screen, [{ opacity: prep.box.opacity }, { opacity: 1 }], { duration: 160, easing: EASE_OUT }));
    }
    pieces.forEach((el, i) => {
      const g = geos[i] as Geo;
      const snap = snapOf(el);
      if (el.dataset.depthSwing === 'left') {
        anims.push(swingOut(el, { from: snap }));
        return;
      }
      const to = pastOf(g, depthOf(el, g), o.focal, split, topLine, p);
      // Pieces going up have only a short way to the line: they leave at once, so the old
      // question is gone before the new one is bright enough to read.
      const up = g.cy < split - 2;
      anims.push(
        play(el, [{ transform: fromOf(snap, REST) }, { transform: pastTransform(to) }], {
          duration: (up ? p.past * (o.strength === 'step' ? 0.7 : 0.8) : p.past) * MS,
          easing: up ? EASE_PAST_UP : EASE_PAST,
        }),
      );
      if (snap && snap.opacity < 1) {
        anims.push(play(el, [{ opacity: snap.opacity }, { opacity: 1 }], { duration: 160, easing: EASE_OUT }));
      }
    });
  } else {
    // Back: the screen visibly shrinks away toward the focal point, darkening as it goes, behind
    // the returning pieces.
    pieces.forEach((el, i) => {
      const g = geos[i] as Geo;
      anims.push(
        play(
          el,
          [{ transform: fromOf(snapOf(el), REST) }, { transform: farOf(g, o.focal, p.recede) }],
          { duration: p.past * MS, easing: EASE_RECEDE },
        ),
      );
    });
    const op0 = prep.box?.opacity ?? 1;
    anims.push(
      play(
        screen,
        [{ opacity: op0 }, { offset: 0.15, opacity: op0 * 0.92 }, { offset: 0.55, opacity: op0 * 0.38 }, { opacity: 0 }],
        { duration: p.past * MS, easing: 'linear' },
      ),
    );
  }
  whenAllFinished(screen, token, anims, done);
}

/** A screen arriving (or one that was leaving, coming back). */
export function arrive(screen: HTMLElement, o: FlightOptions & { swingDelay?: number }): void {
  const taken = takeOverScreen(screen);
  unpin(screen);
  const token = bumpToken(screen);
  const anims: Animation[] = [];

  if (o.reduced) {
    const op0 = taken.box?.opacity ?? 0;
    anims.push(
      play(screen, [{ opacity: op0 }, { opacity: 1 }], {
        duration: dur.fade * MS,
        delay: taken.box ? 0 : dur.exit * MS,
        easing: EASE_OUT,
      }),
    );
  } else {
    const p = PARAMS[o.strength];
    // Fresh measurements, now that nothing on this screen is transformed.
    SCREEN_PIECES.delete(screen);
    const known = Array.from(taken.pieces.keys());
    const pieces =
      known.length > 0 && known.every((el) => el.isConnected && screen.contains(el)) ? known : piecesOf(screen, o.strength === 'step');
    SCREEN_PIECES.set(screen, pieces);
    const geos = pieces.map((el) => geoOf(el));
    const split = o.split ?? o.focal.y;
    const topLine = o.topLine ?? 0;

    if (o.direction > 0) {
      // Forward: on screen from the first frame, far away (small and dim); it grows around the
      // focal point and is at full brightness by about half-way.
      const op0 = taken.box ? taken.box.opacity : p.dim;
      anims.push(
        play(screen, [{ opacity: op0 }, { offset: p.brightAt, opacity: 1 }, { opacity: 1 }], {
          duration: p.arrive * MS,
          easing: 'linear',
        }),
      );
      pieces.forEach((el, i) => {
        const g = geos[i] as Geo;
        const snap = taken.pieces.get(el) ?? null;
        const depth = depthOf(el, g);
        // Near pieces start a touch deeper, so even the arrival has a little parallax.
        const s = p.far - (depth - 0.5) * 0.04;
        anims.push(
          play(el, [{ transform: fromOf(snap, farOf(g, o.focal, s)) }, { transform: REST }], {
            duration: p.arrive * MS,
            easing: EASE_CAMERA,
          }),
        );
        if (snap && snap.opacity < 1) {
          anims.push(play(el, [{ opacity: snap.opacity }, { opacity: 1 }], { duration: 220, easing: EASE_OUT }));
        }
      });
    } else {
      // Back: the pieces come in from just beyond the edges (or the clip line) and settle.
      if (taken.box && taken.box.opacity < 1) {
        anims.push(play(screen, [{ opacity: taken.box.opacity }, { opacity: 1 }], { duration: 200, easing: EASE_OUT }));
      }
      pieces.forEach((el, i) => {
        const g = geos[i] as Geo;
        const snap = taken.pieces.get(el) ?? null;
        if (el.dataset.depthSwing === 'left') {
          anims.push(...swingIn(el, { delay: snap ? 0 : (o.swingDelay ?? dur.swingHandoff), from: snap }));
          if (snap && snap.opacity < 1) {
            anims.push(play(el, [{ opacity: snap.opacity }, { opacity: 1 }], { duration: 200, easing: EASE_OUT }));
          }
          return;
        }
        const out = pastOf(g, depthOf(el, g), o.focal, split, topLine, p, true);
        anims.push(
          play(el, [{ transform: fromOf(snap, pastTransform(out)) }, { transform: REST }], {
            duration: p.arrive * MS,
            easing: EASE_RETURN,
          }),
        );
        if (snap && snap.opacity < 1) {
          anims.push(play(el, [{ opacity: snap.opacity }, { opacity: 1 }], { duration: 200, easing: EASE_OUT }));
        }
      });
    }
  }

  // At rest: drop every effect, so the page is exactly as if nothing had moved.
  whenAllFinished(screen, token, anims, () => {
    anims.forEach((a) => a.cancel());
    const known = SCREEN_PIECES.get(screen);
    if (known) known.forEach((el) => RUNNING.delete(el));
    RUNNING.delete(screen);
    SCREEN_PIECES.delete(screen);
  });
}

/** The focal point for a change: the control just tapped (clamped toward the middle), or the centre. */
export function focalFrom(tap: { x: number; y: number; at: number } | null, direction: Direction, centre = false): Point {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const mid = { x: vw / 2, y: vh / 2 };
  if (centre || !tap || direction < 0 || performance.now() - tap.at > 1500) return mid;
  return {
    x: Math.min(vw * 0.65, Math.max(vw * 0.35, tap.x)),
    y: Math.min(vh * 0.78, Math.max(vh * 0.22, tap.y)),
  };
}

/** The tapped control's height, unclamped: what splits up from down (questions). */
export function splitFrom(tap: { x: number; y: number; at: number } | null, direction: Direction): number | undefined {
  if (!tap || direction < 0 || performance.now() - tap.at > 1500) return undefined;
  return tap.y;
}
