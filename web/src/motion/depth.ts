/*
  Camera travel through layers (motion round 5, Dex 5 Dec 2026): "instead of fading, stuff moves
  past the screen as you basically zoom into the next layer".

  A screen change never fades one screen out and the next one in. Both are on screen together:
  - Forward, the camera pushes in. Every piece of the old screen grows and travels away from the
    focal point until it is past the edge of the viewport: pieces above the focal point leave over
    the top, pieces below under the bottom. Near pieces (big ones, or `data-depth` close to 1) grow
    and travel more than far ones, so it reads as depth rather than one flat sheet scaling.
    Meanwhile the new screen arrives from depth: from ~0.84 of its size, around the focal point,
    fully opaque within the first third.
  - Back, the same in reverse: the current screen recedes into depth and the previous screen's
    pieces come back in from beyond the edges and settle.
  Movement removes things, not opacity. A piece still on screen near the very end of its flight
  (the tapped button, which sits on the focal point) loses its opacity only in the last stretch.

  Everything is a transform or opacity, played with the Web Animations API on the compositor.
  Every start reads where a piece is right now and starts from there, so a second tap or a Back
  press mid-flight retargets cleanly instead of jumping or stacking a second screen.

  Pieces: an element marked `data-depth-piece` (optionally `data-depth="0..1"`) is a piece; if a
  screen has none, pieces are found by walking down from the screen through big containers.
  `data-depth-swing="left"` marks the one piece that whips off the left edge instead (the logo).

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
  /** Scale of a screen deep in the distance (arriving forward, receding back). */
  far: number;
  /** Growth of a piece flying past: scale = pastScale0 + depth * pastScaleK. */
  pastScale0: number;
  pastScaleK: number;
  /** How far a piece travels for its growth (1 = what a real camera would do). */
  travelK: number;
  /** A fixed extra push along the travel direction, px per unit of depth. */
  push: number;
  /** Pieces must end fully past the viewport edge (whole screens) or may stop short and fade (questions). */
  clear: boolean;
  /** Over-travel past the edge so pieces have left by about three quarters of the flight. */
  clearK: number;
  /** Fraction of the arrival over which the arriving screen becomes fully opaque. */
  arriveFade: number;
  /** Where in a past flight opacity starts to drop (a side effect near the end only). */
  pastFadeFrom: number;
};

const PARAMS: Record<Strength, Params> = {
  screen: {
    past: dur.camera * 0.92,
    arrive: dur.camera,
    far: 0.84,
    pastScale0: 1.15,
    pastScaleK: 0.95,
    travelK: 1.4,
    push: 0,
    clear: true,
    clearK: 1.14,
    arriveFade: 0.3,
    pastFadeFrom: 0.78,
  },
  step: {
    past: dur.cameraStep * 0.85,
    arrive: dur.cameraStep,
    far: 0.9,
    pastScale0: 1.08,
    pastScaleK: 0.4,
    travelK: 2.6,
    push: 110,
    clear: false,
    clearK: 1,
    arriveFade: 0.4,
    pastFadeFrom: 0.08,
  },
};

const bez = (e: readonly number[]) => `cubic-bezier(${e.join(', ')})`;
const EASE_CAMERA = bez(ease.camera);
const EASE_PAST = bez(ease.cameraPast);
const EASE_RETURN = bez(ease.cameraReturn);
const EASE_OUT = bez(ease.out);
const ORIGIN = '50% 50%';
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

/* ---- Finding the pieces ---- */

const EXPANDABLE = new Set(['DIV', 'SECTION', 'MAIN', 'FORM', 'HEADER', 'FOOTER', 'UL', 'OL', 'ARTICLE', 'NAV', 'FIELDSET']);
const MAX_PIECES = 28;

function collectPieces(screen: HTMLElement): HTMLElement[] {
  // A screen can name its pieces with a selector (data-depth-select on any element in it).
  const host = screen.querySelector<HTMLElement>('[data-depth-select]');
  const explicit = host?.dataset.depthSelect
    ? Array.from(host.querySelectorAll<HTMLElement>(host.dataset.depthSelect))
    : Array.from(screen.querySelectorAll<HTMLElement>('[data-depth-piece]'));
  if (explicit.length > 0) return explicit.filter((el) => el.getClientRects().length > 0);

  const vh = window.innerHeight;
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
      const big = r.height > vh * 0.22 || (kids >= 3 && r.height > 150) || (kids === 1 && r.height > 80);
      if (EXPANDABLE.has(child.tagName) && kids > 0 && big && level < 8 && out.length < MAX_PIECES) {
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
function piecesOf(screen: HTMLElement): HTMLElement[] {
  const known = SCREEN_PIECES.get(screen);
  if (known && known.every((el) => el.isConnected && screen.contains(el))) return known;
  const fresh = collectPieces(screen);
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

/** Where a piece ends up when the camera has flown past it. */
function pastOf(g: Geo, depth: number, focal: Point, p: Params, returning = false): { tx: number; ty: number; s: number } {
  const vh = window.innerHeight;
  const s = p.pastScale0 + depth * p.pastScaleK;
  const vx = g.cx - focal.x;
  let vy = g.cy - focal.y;
  // A piece on the focal point itself (the tapped button) still has to go somewhere: toward
  // whichever edge it is nearer.
  if (Math.abs(vy) < 16) vy = (g.cy >= vh / 2 ? 1 : -1) * 16;
  const up = vy < 0 ? -1 : 1;
  let tx = vx * (s - 1) * p.travelK;
  let ty = vy * (s - 1) * p.travelK + up * p.push * depth;
  if (p.clear) {
    // Coming back in, pieces start just beyond the edge, so they are on screen from the first frames.
    const margin = returning ? 8 : 24;
    const k = returning ? 1 : p.clearK;
    const needed = up < 0 ? -(g.cy + (g.h * s) / 2 + margin) : vh - g.cy + (g.h * s) / 2 + margin;
    ty = returning ? needed : up < 0 ? Math.min(ty, needed * k) : Math.max(ty, needed * k);
  }
  return { tx, ty, s };
}

/** Where a piece sits when its whole screen is deep in the distance. */
function farOf(g: Geo, focal: Point, s: number): string {
  return `translate(${(g.cx - focal.x) * (s - 1)}px, ${(g.cy - focal.y) * (s - 1)}px) scale(${s})`;
}

const pastTransform = (t: { tx: number; ty: number; s: number }) => `translate(${t.tx}px, ${t.ty}px) scale(${t.s})`;

/* ---- The logo whip ---- */

const STRETCH = 1.32;
const SKEW = 9;

/** Whips an element off the left edge, stretched along its run, anchored on its trailing (right) side. */
export function swingOut(el: Element, opts: { delay?: number; from?: Snapshot | null } = {}): Animation {
  const g = geoOf(el);
  const d = g.right + 24;
  const from = opts.from?.transform && opts.from.transform !== 'none' ? opts.from.transform : 'translateX(0px) scaleX(1) skewX(0deg)';
  return play(
    el,
    [
      { transform: from, transformOrigin: '100% 50%' },
      { offset: 0.4, transform: `translateX(${-0.16 * d}px) scaleX(1.14) skewX(${SKEW * 0.5}deg)`, transformOrigin: '100% 50%' },
      { transform: `translateX(${-d}px) scaleX(${STRETCH}) skewX(${SKEW}deg)`, transformOrigin: '100% 50%' },
    ],
    { duration: dur.swingOut * MS, delay: (opts.delay ?? 0) * MS, easing: bez(ease.swingOut) },
  );
}

/**
 * Brings an element in from beyond the left edge carrying the stretch, anchored on its trailing
 * (left) side; at arrival it squashes a little against its front edge and settles to its true shape.
 */
export function swingIn(el: Element, opts: { delay?: number; from?: Snapshot | null } = {}): Animation[] {
  const g = geoOf(el);
  // Fully beyond the edge even stretched (the stretch grows rightward from the left anchor).
  const d = g.right + (STRETCH - 1) * g.w + 32;
  const o = '0% 50%';
  const squash = 0.9;
  const start = opts.from?.transform && opts.from.transform !== 'none'
    ? opts.from.transform
    : `translateX(${-d}px) scaleX(${STRETCH}) scaleY(0.97) skewX(${-SKEW}deg)`;
  // The run brakes hard (fast in, soft stop); the keyframes carry the shape.
  const run = play(
    el,
    [
      { transform: start, transformOrigin: o },
      { offset: 0.5, transform: `translateX(${(1 - squash) * g.w}px) scaleX(${squash}) scaleY(1.04) skewX(0deg)`, transformOrigin: o },
      { offset: 0.78, transform: `translateX(${-0.02 * g.w}px) scaleX(1.02) scaleY(0.995) skewX(0deg)`, transformOrigin: o },
      { transform: 'translateX(0px) scaleX(1) scaleY(1) skewX(0deg)', transformOrigin: o },
    ],
    { duration: dur.swingIn * MS, delay: (opts.delay ?? 0) * MS, easing: bez(ease.swingIn) },
  );
  return [run];
}

/* ---- Screens ---- */

export type FlightOptions = {
  direction: Direction;
  focal: Point;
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
  const pieces = piecesOf(screen);
  const geos = pieces.map((el) => geoOf(el));
  const snapOf = (el: HTMLElement) => prep.pieces.get(el) ?? null;

  if (o.direction > 0) {
    // Forward: the camera flies past. The box stays fully visible (fades back up if it was arriving).
    if (prep.box && prep.box.opacity < 1) {
      anims.push(play(screen, [{ opacity: prep.box.opacity }, { opacity: 1 }], { duration: 200, easing: EASE_OUT }));
    }
    pieces.forEach((el, i) => {
      const g = geos[i] as Geo;
      const snap = snapOf(el);
      if (el.dataset.depthSwing === 'left') {
        anims.push(swingOut(el, { from: snap }));
        return;
      }
      const to = pastOf(g, depthOf(el, g), o.focal, p);
      const from = snap?.transform && snap.transform !== 'none' ? snap.transform : 'translate(0px, 0px) scale(1)';
      anims.push(
        play(el, [{ transform: from, transformOrigin: ORIGIN }, { transform: pastTransform(to), transformOrigin: ORIGIN }], {
          duration: p.past * MS,
          easing: EASE_PAST,
        }),
      );
      const op0 = snap?.opacity ?? 1;
      anims.push(
        play(
          el,
          p.clear
            ? [{ opacity: op0 }, { offset: p.pastFadeFrom, opacity: op0 }, { opacity: 0 }]
            : [{ opacity: op0 }, { offset: p.pastFadeFrom, opacity: op0 }, { offset: 0.55, opacity: 0 }, { opacity: 0 }],
          { duration: p.past * MS, easing: 'linear' },
        ),
      );
    });
  } else {
    // Back: the screen recedes into depth, darkening as it goes.
    const s = p.far;
    pieces.forEach((el, i) => {
      const g = geos[i] as Geo;
      const snap = snapOf(el);
      const from = snap?.transform && snap.transform !== 'none' ? snap.transform : 'translate(0px, 0px) scale(1)';
      anims.push(
        play(el, [{ transform: from, transformOrigin: ORIGIN }, { transform: farOf(g, o.focal, s), transformOrigin: ORIGIN }], {
          duration: p.past * MS,
          easing: EASE_CAMERA,
        }),
      );
    });
    // It visibly shrinks away first; the darkening follows (it is going into the distance).
    const op0 = prep.box?.opacity ?? 1;
    anims.push(
      play(screen, [{ opacity: op0 }, { offset: 0.2, opacity: op0 * 0.9 }, { offset: 0.65, opacity: 0 }, { opacity: 0 }], {
        duration: p.past * MS,
        easing: 'linear',
      }),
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
    const pieces = known.length > 0 && known.every((el) => el.isConnected && screen.contains(el)) ? known : piecesOf(screen);
    SCREEN_PIECES.set(screen, pieces);
    const geos = pieces.map((el) => geoOf(el));
    const rest = 'translate(0px, 0px) scale(1)';

    if (o.direction > 0) {
      // Forward: grows from depth around the focal point; fully opaque within the first third.
      const op0 = taken.box?.opacity ?? 0;
      anims.push(
        play(screen, [{ opacity: op0 }, { opacity: 1 }], { duration: p.arrive * p.arriveFade * MS, easing: EASE_OUT }),
      );
      pieces.forEach((el, i) => {
        const g = geos[i] as Geo;
        const snap = taken.pieces.get(el) ?? null;
        const depth = depthOf(el, g);
        // Near pieces start a touch deeper, so even the arrival has a little parallax.
        const s = p.far - (depth - 0.5) * 0.04;
        const from = snap?.transform && snap.transform !== 'none' ? snap.transform : farOf(g, o.focal, s);
        anims.push(
          play(el, [{ transform: from, transformOrigin: ORIGIN }, { transform: rest, transformOrigin: ORIGIN }], {
            duration: p.arrive * MS,
            easing: EASE_CAMERA,
          }),
        );
        if (snap && snap.opacity < 1) {
          anims.push(play(el, [{ opacity: snap.opacity }, { opacity: 1 }], { duration: 220, easing: EASE_OUT }));
        }
      });
    } else {
      // Back: the pieces come in from beyond the edges and settle.
      if (taken.box && taken.box.opacity < 1) {
        anims.push(play(screen, [{ opacity: taken.box.opacity }, { opacity: 1 }], { duration: 240, easing: EASE_OUT }));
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
        const out = pastOf(g, depthOf(el, g), o.focal, p, true);
        const from = snap?.transform && snap.transform !== 'none' ? snap.transform : pastTransform(out);
        anims.push(
          play(el, [{ transform: from, transformOrigin: ORIGIN }, { transform: rest, transformOrigin: ORIGIN }], {
            duration: p.arrive * MS,
            easing: EASE_RETURN,
          }),
        );
        const op0 = snap ? snap.opacity : p.clear ? 1 : 0;
        if (op0 < 1) {
          anims.push(
            play(el, [{ opacity: op0 }, { opacity: 1 }], { duration: p.arrive * (p.clear ? 0.3 : 0.5) * MS, easing: EASE_OUT }),
          );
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
export function focalFrom(tap: { x: number; y: number; at: number } | null, direction: Direction): Point {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const centre = { x: vw / 2, y: vh / 2 };
  if (!tap || direction < 0 || performance.now() - tap.at > 1500) return centre;
  return {
    x: Math.min(vw * 0.65, Math.max(vw * 0.35, tap.x)),
    y: Math.min(vh * 0.78, Math.max(vh * 0.22, tap.y)),
  };
}
