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
    and too dark to read while the leaving pieces still cover it, brightening to full as they
    clear (a little past half-way).
  - Back, the same in reverse: the current screen visibly shrinks away (to ~0.7) toward the
    focal point and is nearly dark by a third of the move; a beat later the previous screen's
    pieces come back in from just beyond the edges (a question's prompt from under the clip
    line, its answers from below) and settle. A whole screen's pieces travel as two blocks (one
    from above, one from below), and a whole screen's upward leavers go as one block too, so their
    spacing is kept and no line slides over another on the way.

  Everything is a transform or opacity, played with the Web Animations API on the compositor, so
  a busy main thread (the next screen mounting) does not stall it. Every start reads where a piece
  is right now and starts from there, so a second tap or a Back press mid-flight retargets cleanly.

  Pieces: elements matched by `data-depth-select` (a selector on any element in the screen) or
  marked `data-depth-piece` (optionally `data-depth="0..1"`); otherwise found by walking down
  from the screen through big containers. `data-depth-whole` stops that walk: the element flies
  as one piece however tall it is (the discount ticket, which must not come apart at its cut
  line). `data-depth-swing="left"` marks the one piece that whips off the left edge instead
  (the logo). `data-depth-carry="name"` marks a piece that exists on both screens (the ticket):
  when both have it, the leaving one is hidden as the new screen arrives and the arriving one
  flies from the leaving one's rectangle to its own, moving and scaling, so it is seen once.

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
  /**
   * Opacity of the arriving screen over its arrival (offset, opacity): too dark to read while
   * the leaving pieces still cover it, brightening as they clear.
   */
  ramp: [number, number][];
  /**
   * Back: how long the returning pieces wait, as a fraction of their flight, so the receding
   * screen is already small and dark when they come over it.
   */
  returnDelay: number;
};

const PARAMS: Record<Strength, Params> = {
  screen: {
    past: dur.camera * 0.95,
    arrive: dur.camera,
    far: 0.84,
    recede: 0.7,
    downScale0: 1.15,
    downScaleK: 0.95,
    upScale0: 1.15,
    upScaleK: 0.95,
    spreadK: 1.4,
    clearK: 1.12,
    ramp: [
      [0, 0.1],
      [0.28, 0.16],
      [0.56, 1],
    ],
    returnDelay: 0.12,
  },
  step: {
    past: dur.cameraStep,
    arrive: dur.cameraStep * 1.05,
    far: 0.84,
    recede: 0.78,
    downScale0: 1.12,
    downScaleK: 0.4,
    upScale0: 1.04,
    upScaleK: 0.14,
    spreadK: 1.2,
    clearK: 1.1,
    ramp: [
      [0, 0],
      [0.32, 0.05],
      [0.46, 0.3],
      [0.64, 1],
    ],
    returnDelay: 0.14,
  },
};

const bez = (e: readonly number[]) => `cubic-bezier(${e.join(', ')})`;
const EASE_CAMERA = bez(ease.camera);
const EASE_PAST = bez(ease.cameraPast);
const EASE_PAST_UP = bez([0.3, 0.3, 0.5, 1]);
const EASE_RETURN = bez(ease.cameraReturn);
const EASE_RECEDE = bez(ease.cameraRecede);
const EASE_CARRY = bez([0.45, 0, 0.2, 1]);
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

/**
 * Screens whose pieces do not cover everything they draw (a container the walk opened up has a
 * border, a fill or text of its own): those fade as a whole. Every other screen fades piece by
 * piece, which needs no screen-sized offscreen surface while it flies.
 */
const BOX_FADE = new WeakMap<HTMLElement, boolean>();

const TRANSPARENT = /^(transparent|rgba\(0, 0, 0, 0\))$/;
function paintsItself(el: HTMLElement): boolean {
  const cs = getComputedStyle(el);
  if (!TRANSPARENT.test(cs.backgroundColor) || cs.backgroundImage !== 'none' || cs.boxShadow !== 'none') return true;
  for (const side of ['Top', 'Right', 'Bottom', 'Left'] as const) {
    if (parseFloat(cs[`border${side}Width`]) > 0 && cs[`border${side}Style`] !== 'none' && !TRANSPARENT.test(cs[`border${side}Color`])) return true;
  }
  for (const pseudo of ['::before', '::after']) {
    const c = getComputedStyle(el, pseudo).content;
    if (c && c !== 'none' && c !== 'normal') return true;
  }
  for (const n of Array.from(el.childNodes)) if (n.nodeType === 3 && n.textContent?.trim()) return true;
  return false;
}

function collectPieces(screen: HTMLElement, fine: boolean): HTMLElement[] {
  // A screen can name its pieces with a selector (data-depth-select on any element in it).
  const host = screen.querySelector<HTMLElement>('[data-depth-select]');
  const explicit = host?.dataset.depthSelect
    ? Array.from(host.querySelectorAll<HTMLElement>(host.dataset.depthSelect))
    : Array.from(screen.querySelectorAll<HTMLElement>('[data-depth-piece]'));
  BOX_FADE.set(screen, false);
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
      // A container with a border or fill of its own flies whole unless it is really big (opened
      // up, its own paint would be left behind, and the screen would have to fade as a whole).
      const paints = !whole && big && paintsItself(child);
      if (!whole && EXPANDABLE.has(child.tagName) && kids > 0 && big && level < 8 && out.length < MAX_PIECES && (!paints || r.height > vh * 0.5)) {
        if (paints) BOX_FADE.set(screen, true);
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

/*
  A screen flying piece by piece hides its own box (visibility) and shows only its pieces: its
  box then draws nothing, so the browser does not give it a screen-sized layer of its own when it
  has to be stacked over the other screen's moving pieces. Only for screens whose pieces cover
  everything they draw (BOX_FADE false).
*/
const SHOWN = new WeakMap<HTMLElement, HTMLElement[]>();
function piecesOnly(screen: HTMLElement, pieces: HTMLElement[]): void {
  if (BOX_FADE.get(screen) !== false) return;
  boxBack(screen);
  screen.style.visibility = 'hidden';
  for (const el of pieces) el.style.visibility = 'visible';
  SHOWN.set(screen, pieces);
}
function boxBack(screen: HTMLElement): void {
  const shown = SHOWN.get(screen);
  if (!shown) return;
  SHOWN.delete(screen);
  screen.style.visibility = '';
  for (const el of shown) el.style.visibility = '';
}

/* ---- Getting ready on intent ---- */

// Pieces promoted to their own layers because a move is likely (the pointer is on a control):
// the first frame of the move then does not wait on painting them. Released if nothing moved.
const PRIMED = new WeakMap<HTMLElement, { els: HTMLElement[]; timer: number }>();
const PRIME_HOLD_MS = 1600;

/** The pointer is on a control of this screen at rest: get its pieces ready to fly. */
export function prime(screen: HTMLElement, fine: boolean): void {
  if (screen.dataset.depthArriving !== undefined || screen.dataset.depthPinned === '1') return;
  const had = PRIMED.get(screen);
  if (had) {
    window.clearTimeout(had.timer);
    had.timer = window.setTimeout(() => release(screen), PRIME_HOLD_MS);
    return;
  }
  const els = collectPieces(screen, fine);
  for (const el of els) el.style.willChange = 'transform';
  PRIMED.set(screen, { els, timer: window.setTimeout(() => release(screen), PRIME_HOLD_MS) });
}

/** Drops the layers `prime` asked for. */
export function release(screen: HTMLElement): void {
  const had = PRIMED.get(screen);
  if (!had) return;
  window.clearTimeout(had.timer);
  PRIMED.delete(screen);
  for (const el of had.els) el.style.willChange = '';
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
 * How much a piece may grow as it flies past. A layer animated toward a scale is rastered at
 * that scale for the whole flight, so a big piece grown 2x costs four times its texture (and
 * nine times that again on a 3x phone screen). Big pieces (the title, the ticket) grow less;
 * past the edge nobody sees the difference.
 */
function growthCap(g: Geo): number {
  const big = g.h > 180 || g.w > window.innerWidth * 0.75;
  return big ? 1.3 : 1.55;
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
  const s = Math.min(down ? p.downScale0 + depth * p.downScaleK : p.upScale0 + depth * p.upScaleK, growthCap(g));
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

/** The swinging logo is drawn above the pieces flying past it, so its stretch is seen. */
function liftAbove(el: HTMLElement): void {
  if (getComputedStyle(el).position === 'static') el.style.position = 'relative';
  el.style.zIndex = '3';
}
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
  liftAbove(el as HTMLElement);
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
  liftAbove(el as HTMLElement);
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
  /** Arriving: where carried pieces (data-depth-carry) sat on the leaving screen, by name. */
  carry?: Map<string, DOMRect>;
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
  delete screen.dataset.depthArriving;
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
  piecesOnly(screen, pieces);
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
    const swingAt = pieces.findIndex((el) => el.dataset.depthSwing === 'left');
    const swingGeo = swingAt >= 0 ? (geos[swingAt] as Geo) : null;
    const swingTop = swingGeo ? swingGeo.cy - swingGeo.h / 2 : null;
    // A whole screen with a swinging logo under its column (the homepage): everything above the
    // logo leaves upward, so nothing crosses the logo's row while it whips away (a bone button
    // drawn under the white logo read as a smear; drawn over it, it hid the stretch).
    const fwdSplit = o.strength === 'screen' && swingTop !== null ? Math.max(split, swingTop - 1) : split;
    // A whole screen's upward pieces leave as one block: one scale, spacing kept, so no line
    // slides over another on its way out (each one aiming just past the line bunched them up).
    const block = new Map<HTMLElement, { tx: number; ty: number; s: number }>();
    if (o.strength === 'screen') {
      const ups = pieces
        .map((el, i) => ({ el, g: geos[i] as Geo }))
        .filter(({ el, g }) => !el.dataset.depthSwing && g.cy < fwdSplit - 2);
      if (ups.length > 1) {
        const edge = Math.max(...ups.map(({ g }) => g.cy + g.h / 2));
        const s = p.upScale0;
        for (const { el, g } of ups) {
          block.set(el, {
            s,
            tx: (g.cx - o.focal.x) * (s - 1) * p.spreadK,
            ty: (g.cy - edge) * (s - 1) + (topLine - edge - 24) * p.clearK,
          });
        }
      }
    }
    pieces.forEach((el, i) => {
      const g = geos[i] as Geo;
      const snap = snapOf(el);
      if (el.dataset.depthSwing === 'left') {
        anims.push(swingOut(el, { from: snap }));
        return;
      }
      const to = block.get(el) ?? pastOf(g, depthOf(el, g), o.focal, fwdSplit, topLine, p);
      // Pieces going up have only a short way to the line: they leave at once, so the old
      // question is gone before the new one is bright enough to read.
      const up = g.cy < fwdSplit - 2;
      // Pieces that have to cross the swinging logo on their way down (the tapped control and
      // what sits between it and the logo) leave quickly too: they are past its row before the
      // logo's stretch builds, so the stretch is seen.
      const crossing = swingTop !== null && g.cy >= split - g.h / 2 && g.cy < swingTop;
      const quick = up || crossing;
      anims.push(
        play(el, [{ transform: fromOf(snap, REST) }, { transform: pastTransform(to) }], {
          // The upward block has the farthest to go and the arriving screen is brightening
          // behind it: it is gone before that screen is readable.
          duration: (block.has(el) ? p.past * 0.55 : quick ? p.past * (o.strength === 'step' ? 0.7 : 0.8) : p.past) * MS,
          easing: quick ? EASE_PAST_UP : EASE_PAST,
        }),
      );
      if (snap && snap.opacity < 1) {
        anims.push(play(el, [{ opacity: snap.opacity }, { opacity: 1 }], { duration: 160, easing: EASE_OUT }));
      }
    });
  } else {
    // Back: the screen visibly shrinks away toward the focal point and goes dark fast: small and
    // nearly black by a third of the move, before the returning pieces settle over it, so the two
    // screens are never both readable.
    pieces.forEach((el, i) => {
      const g = geos[i] as Geo;
      anims.push(
        play(
          el,
          [{ transform: fromOf(snapOf(el), REST) }, { transform: farOf(g, o.focal, p.recede) }],
          { duration: p.past * 0.6 * MS, easing: EASE_RECEDE },
        ),
      );
    });
    const op0 = prep.box?.opacity ?? 1;
    // A whole screen is longer in time: it goes dark on a faster curve, so it is gone (under a
    // twentieth) before the returning column, or a carried ticket, has come over its lines.
    const fade: [number, number][] =
      o.strength === 'screen'
        ? [
            [0.08, 0.42],
            [0.2, 0.06],
            [0.3, 0],
          ]
        : [
            [0.1, 0.5],
            [0.3, 0.07],
            [0.45, 0],
          ];
    const fadeOf = (from: number): Keyframe[] => [
      { opacity: from },
      ...fade.map(([offset, k]) => ({ offset, opacity: from * k })),
      { opacity: 0 },
    ];
    if (BOX_FADE.get(screen) !== false) {
      anims.push(play(screen, fadeOf(op0), { duration: p.past * MS, easing: 'linear' }));
    } else {
      // Piece by piece: no screen-sized offscreen surface while it flies.
      pieces.forEach((el) => {
        anims.push(play(el, fadeOf(op0 * (snapOf(el)?.opacity ?? 1)), { duration: p.past * MS, easing: 'linear' }));
      });
    }
  }
  whenAllFinished(screen, token, anims, done);
}

/** A screen arriving (or one that was leaving, coming back). */
export function arrive(screen: HTMLElement, o: FlightOptions & { swingDelay?: number }): void {
  HIDDEN.get(screen)?.forEach((el) => {
    el.style.visibility = '';
  });
  HIDDEN.delete(screen);
  release(screen);
  boxBack(screen);
  // Takes no pointer while it moves (DepthStage passes a tap on to the control under it), so a
  // resting cursor does not flip hover states on controls sliding under it.
  screen.dataset.depthArriving = '';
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
    piecesOnly(screen, pieces);
    const split = o.split ?? o.focal.y;
    const topLine = o.topLine ?? 0;

    if (o.direction > 0) {
      // Forward: on screen from the first frame, far away (small and dim); it grows around the
      // focal point and is at full brightness by about half-way.
      const rampFrom = (from: number | null): Keyframe[] => [
        ...(from !== null
          ? [{ offset: 0, opacity: from }, { offset: 0.4, opacity: 1 }]
          : p.ramp.map(([offset, opacity]) => ({ offset, opacity }))),
        { offset: 1, opacity: 1 },
      ];
      // Piece by piece where the pieces cover everything (no screen-sized offscreen surface);
      // otherwise the screen as a whole.
      const perPiece = BOX_FADE.get(screen) === false;
      if (!perPiece || (taken.box && taken.box.opacity < 1)) {
        anims.push(play(screen, rampFrom(perPiece ? (taken.box?.opacity ?? 1) : (taken.box?.opacity ?? null)), { duration: p.arrive * MS, easing: 'linear' }));
      }
      pieces.forEach((el, i) => {
        const g = geos[i] as Geo;
        const snap = taken.pieces.get(el) ?? null;
        if (carryFrom(el, g, o.carry, snap, anims)) return;
        if (perPiece) {
          anims.push(play(el, rampFrom(snap ? snap.opacity : null), { duration: p.arrive * MS, easing: 'linear' }));
        }
        const depth = depthOf(el, g);
        // Near pieces start a touch deeper, so even the arrival has a little parallax.
        const s = p.far - (depth - 0.5) * 0.04;
        anims.push(
          play(el, [{ transform: fromOf(snap, farOf(g, o.focal, s)) }, { transform: REST }], {
            duration: p.arrive * MS,
            easing: EASE_CAMERA,
          }),
        );
        if (!perPiece && snap && snap.opacity < 1) {
          anims.push(play(el, [{ opacity: snap.opacity }, { opacity: 1 }], { duration: 220, easing: EASE_OUT }));
        }
      });
    } else {
      // Back: the pieces come in from just beyond the edges (or the clip line) and settle.
      if (taken.box && taken.box.opacity < 1) {
        anims.push(play(screen, [{ opacity: taken.box.opacity }, { opacity: 1 }], { duration: 200, easing: EASE_OUT }));
      }
      // A question coming back: its prompt comes down from under the clip line, its answers up
      // from below the bottom edge (the reverse of going forward).
      let backSplit = split;
      if (o.strength === 'step') {
        const tops: number[] = [];
        pieces.forEach((el, i) => {
          const g = geos[i] as Geo;
          if (el.matches(CONTROL) || el.querySelector(CONTROL)) tops.push(g.cy - g.h / 2);
        });
        if (tops.length > 0) backSplit = Math.min(...tops) + 1;
      }
      const outs = pieces.map((el, i) => {
        const g = geos[i] as Geo;
        return { down: g.cy >= backSplit - 2, ...pastOf(g, depthOf(el, g), o.focal, backSplit, topLine, p, true) };
      });
      if (o.strength === 'screen') {
        // A whole screen comes back as two columns, one from above and one from below, each in
        // one block: every piece starts as far out as the farthest one needs, so their spacing
        // is kept and no returning line slides over another on its way in. (Each one starting
        // just beyond the edge bunched them up there and the lower ones crossed the upper.)
        // The column is grown as one about its inner edge (one scale for all), so pieces of
        // different depths do not grow into each other either.
        const vh = window.innerHeight;
        const s = p.upScale0;
        const movers = pieces.map((el, i) => ({ el, g: geos[i] as Geo, t: outs[i] as (typeof outs)[number] }))
          .filter(({ el }) => !el.dataset.depthSwing && !el.dataset.depthCarry);
        const ups = movers.filter((m) => !m.t.down);
        const downs = movers.filter((m) => m.t.down);
        const upEdge = Math.max(...ups.map((m) => m.g.cy + m.g.h / 2));
        const downEdge = Math.min(...downs.map((m) => m.g.cy - m.g.h / 2));
        for (const { g, t } of ups) {
          t.s = s;
          t.tx = (g.cx - o.focal.x) * (s - 1);
          t.ty = (g.cy - upEdge) * (s - 1) + (topLine - upEdge - 8);
        }
        for (const { g, t } of downs) {
          t.s = s;
          t.tx = (g.cx - o.focal.x) * (s - 1);
          t.ty = (g.cy - downEdge) * (s - 1) + (vh - downEdge + 8);
        }
      }
      pieces.forEach((el, i) => {
        const g = geos[i] as Geo;
        const snap = taken.pieces.get(el) ?? null;
        if (carryFrom(el, g, o.carry, snap, anims)) return;
        if (el.dataset.depthSwing === 'left') {
          anims.push(...swingIn(el, { delay: snap ? 0 : (o.swingDelay ?? dur.swingHandoff), from: snap }));
          if (snap && snap.opacity < 1) {
            anims.push(play(el, [{ opacity: snap.opacity }, { opacity: 1 }], { duration: 200, easing: EASE_OUT }));
          }
          return;
        }
        const out = outs[i] as { tx: number; ty: number; s: number };
        anims.push(
          play(el, [{ transform: fromOf(snap, pastTransform(out)) }, { transform: REST }], {
            duration: p.arrive * MS,
            delay: snap ? 0 : p.arrive * p.returnDelay * MS,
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
    delete screen.dataset.depthArriving;
    boxBack(screen);
    anims.forEach((a) => a.cancel());
    const known = SCREEN_PIECES.get(screen);
    if (known) known.forEach((el) => RUNNING.delete(el));
    RUNNING.delete(screen);
    SCREEN_PIECES.delete(screen);
  });
}

/* ---- Carried pieces: the same thing on both screens (the discount ticket) ---- */

const CONTROL = 'button, [role="radio"], [role="checkbox"], input, textarea, select';
// Leaving copies of carried pieces, hidden (visibility, so they hold no layer) per leaving screen.
const HIDDEN = new WeakMap<HTMLElement, HTMLElement[]>();

const carriedIn = (screen: HTMLElement) =>
  Array.from(screen.querySelectorAll<HTMLElement>('[data-depth-carry]')).filter((el) => el.getClientRects().length > 0);

/**
 * Takes the carried pieces off the leaving screens: measures where each one is on screen right
 * now (mid-flight or at rest) and hides it, so only the arriving copy is ever seen. Only names
 * the arriving screen also has are taken; a piece with no partner flies as usual.
 */
export function takeCarried(leaving: HTMLElement[], arriving: HTMLElement): Map<string, DOMRect> {
  const out = new Map<string, DOMRect>();
  const wanted = new Set(carriedIn(arriving).map((el) => el.dataset.depthCarry as string));
  if (wanted.size === 0) return out;
  for (const screen of leaving) {
    for (const el of carriedIn(screen)) {
      const name = el.dataset.depthCarry as string;
      if (!wanted.has(name) || out.has(name)) continue;
      out.set(name, el.getBoundingClientRect());
      el.style.visibility = 'hidden';
      const list = HIDDEN.get(screen);
      if (list) list.push(el);
      else HIDDEN.set(screen, [el]);
    }
  }
  return out;
}

/** A carried piece flies from where it sat on the leaving screen to its place here, scaling to fit. */
function carryFrom(
  el: HTMLElement,
  g: Geo,
  carry: Map<string, DOMRect> | undefined,
  snap: Snapshot | null,
  anims: Animation[],
): boolean {
  const name = el.dataset.depthCarry;
  const from = name ? carry?.get(name) : undefined;
  if (!from || g.w === 0) return false;
  const s = from.width / g.w;
  const dx = from.left + from.width / 2 - g.cx;
  const dy = from.top + from.height / 2 - g.cy;
  el.style.transformOrigin = '50% 50%';
  anims.push(
    play(el, [{ transform: `translate(${dx}px, ${dy}px) scale(${s})` }, { transform: REST }], {
      duration: dur.camera * MS,
      easing: EASE_CARRY,
    }),
  );
  if (snap && snap.opacity < 1) anims.push(play(el, [{ opacity: 1 }, { opacity: 1 }], { duration: 1 }));
  return true;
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
