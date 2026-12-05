/*
  The show's title artwork by the team's artist, drawn in as if by hand.

  At rest this is her artwork and nothing else: the 1600 px web copy used as a mask over the ink colour
  (bone white by default, set --title-lockup-ink to change it). While drawing, one small WebGL canvas
  shows the same pixels and uncovers each one when the pen reaches it. When each pixel is reached comes
  from a precomputed time map (web/scripts/trace-title.py): strokes in a hand's order, each with its own
  pen velocity (speeding up out of the start, slowing in curves, easing into the end) and short pen lifts.
  The canvas is removed as soon as the drawing ends, so nothing keeps running.

  Props
    play      start drawing when true (assets load as soon as the component mounts)
    instant   show the finished artwork at once (returning visitors). Less-motion visitors get this too.
    speed     playback multiplier, 1 = about 3.4 s
    onDone    called once when the finished artwork is showing (also right away when instant)
    time      freeze the drawing at this many ms (frame capture, tests); ignores play
    label     accessible name, default "Yorushika Tribute"
    settleMs  how finish() lands mid-drawing: 0 (default) cuts to the finished artwork; > 0 freezes the
              pen and fades the unfinished ink in over this many ms (ease-out), so a skip is a settle
    ref       { finish(), replay() }: finish() jumps to the finished artwork (wire it to a tap or key)
*/
import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from 'react';
import { TITLE_LOCKUP } from '../assets/titleLockup';
import './TitleLockup.css';

export type TitleLockupHandle = {
  /** Jump to the finished artwork now. */
  finish: () => void;
  /** Draw it again from the start (no effect when instant or less motion). */
  replay: () => void;
};

export type TitleLockupProps = {
  play?: boolean;
  instant?: boolean;
  speed?: number;
  onDone?: () => void;
  settleMs?: number;
  time?: number;
  label?: string;
  className?: string;
  ref?: Ref<TitleLockupHandle>;
};

type Phase = 'idle' | 'drawing' | 'done';

const base = import.meta.env.BASE_URL.replace(/\/$/, '');
const ART_URL = base + TITLE_LOCKUP.art;
const TIME_URL = base + TITLE_LOCKUP.timeMap;

function prefersLessMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`could not load ${src}`));
    img.src = src;
  });
}

let assets: Promise<[HTMLImageElement, HTMLImageElement]> | null = null;
function loadAssets() {
  assets ??= Promise.all([loadImage(ART_URL), loadImage(TIME_URL)]);
  assets.catch(() => {
    assets = null;
  });
  return assets;
}

const VERT = `attribute vec2 p;varying vec2 v;void main(){v=vec2(p.x*.5+.5,.5-p.y*.5);gl_Position=vec4(p,0.,1.);}`;
// Time is 16 bits over red and green, kept in 0..1 so medium precision is enough.
const FRAG = `precision mediump float;varying vec2 v;uniform sampler2D art;uniform sampler2D tmap;uniform float now;uniform float soft;uniform vec3 ink;
void main(){float a=texture2D(art,v).a;vec2 t=texture2D(tmap,v).rg;float tp=(t.r*65280.+t.g*255.)/65535.;
float r=clamp((now-tp)/soft+1.,0.,1.);a*=r;gl_FragColor=vec4(ink*a,a);}`;

type Renderer = { draw: (ms: number) => void; resize: () => void; dispose: () => void };

function readInk(el: HTMLElement): [number, number, number] {
  const value = getComputedStyle(el).getPropertyValue('--title-lockup-ink').trim() || '#f6f3ea';
  const c = document.createElement('canvas');
  c.width = c.height = 1;
  const g = c.getContext('2d');
  if (!g) return [0.965, 0.953, 0.918];
  g.fillStyle = value;
  g.fillRect(0, 0, 1, 1);
  const d = g.getImageData(0, 0, 1, 1).data;
  return [(d[0] ?? 246) / 255, (d[1] ?? 243) / 255, (d[2] ?? 234) / 255];
}

function createRenderer(canvas: HTMLCanvasElement, art: HTMLImageElement, tmap: HTMLImageElement, ink: [number, number, number]): Renderer | null {
  const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: true });
  if (!gl) return null;
  const shader = (type: number, src: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    return s;
  };
  const prog = gl.createProgram()!;
  gl.attachShader(prog, shader(gl.VERTEX_SHADER, VERT));
  gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FRAG));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
  gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, 'p');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

  const texture = (unit: number, filter: number) => {
    const t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  };
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  // The time map is read exactly as stored: nearest texel, no colour management.
  texture(1, gl.NEAREST);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, tmap);
  texture(0, gl.NEAREST);
  gl.uniform1i(gl.getUniformLocation(prog, 'art'), 0);
  gl.uniform1i(gl.getUniformLocation(prog, 'tmap'), 1);
  gl.uniform3f(gl.getUniformLocation(prog, 'ink'), ink[0], ink[1], ink[2]);
  gl.uniform1f(gl.getUniformLocation(prog, 'soft'), TITLE_LOCKUP.soft / TITLE_LOCKUP.timeSpan);
  const nowLoc = gl.getUniformLocation(prog, 'now');

  // The artwork is scaled once by the browser's own high-quality resampler to the canvas's device
  // pixels, so the drawn pixels match the finished mask, one texel per pixel.
  const scaled = document.createElement('canvas');
  const resize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width * dpr));
    const h = Math.max(1, Math.round(rect.height * dpr));
    if (w === canvas.width && h === canvas.height && scaled.width === w) return;
    canvas.width = scaled.width = w;
    canvas.height = scaled.height = h;
    const g = scaled.getContext('2d')!;
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';
    g.clearRect(0, 0, w, h);
    g.drawImage(art, 0, 0, w, h);
    gl.activeTexture(gl.TEXTURE0);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, scaled);
    gl.viewport(0, 0, w, h);
  };
  resize();
  gl.clearColor(0, 0, 0, 0);
  return {
    draw(ms) {
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform1f(nowLoc, ms / TITLE_LOCKUP.timeSpan);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    },
    resize,
    dispose() {
      scaled.width = scaled.height = 0;
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}

export function TitleLockup({ play = false, instant = false, speed = 1, onDone, settleMs = 0, time, label = 'Yorushika Tribute', className, ref }: TitleLockupProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [lessMotion, setLessMotion] = useState(prefersLessMotion);
  const still = instant || lessMotion;
  const frozen = time !== undefined;
  const [phase, setPhase] = useState<Phase>(still && !frozen ? 'done' : 'idle');
  const [run, setRun] = useState(0); // bumps to restart
  const [canvasOn, setCanvasOn] = useState(false);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;
  const speedRef = useRef(speed);
  speedRef.current = speed;
  const doneSent = useRef(false);

  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!mq) return;
    const change = () => setLessMotion(mq.matches);
    mq.addEventListener('change', change);
    return () => mq.removeEventListener('change', change);
  }, []);

  // A skip mid-drawing: freeze the pen, fade the rest of the ink in, then finish.
  const [settling, setSettling] = useState(false);
  const settlingRef = useRef(false);
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const settleRef = useRef(settleMs);
  settleRef.current = settleMs;
  const finish = useCallback(() => {
    if (phaseRef.current === 'drawing' && settleRef.current > 0 && !prefersLessMotion()) {
      if (settlingRef.current) return;
      settlingRef.current = true;
      setSettling(true);
      return;
    }
    setPhase('done');
  }, []);
  useEffect(() => {
    if (!settling) return;
    const id = window.setTimeout(() => setPhase('done'), settleRef.current);
    return () => window.clearTimeout(id);
  }, [settling]);
  useImperativeHandle(ref, () => ({
    finish,
    replay: () => {
      if (still) return;
      doneSent.current = false;
      settlingRef.current = false;
      setSettling(false);
      setPhase('idle');
      setRun((n) => n + 1);
    },
  }), [finish, still]);

  // Decide the phase.
  useEffect(() => {
    if (frozen) {
      setPhase('drawing');
      return;
    }
    if (still) {
      setPhase('done');
      return;
    }
    if (play && phase === 'idle') setPhase('drawing');
  }, [play, still, frozen, phase, run]);

  // Tell the page once the finished artwork shows.
  useEffect(() => {
    if (phase === 'done' && !doneSent.current) {
      doneSent.current = true;
      onDoneRef.current?.();
    }
  }, [phase]);

  // Warm the cache while waiting for play.
  useEffect(() => {
    if (!still) loadAssets().catch(() => undefined);
  }, [still]);

  // Draw.
  useEffect(() => {
    if (phase !== 'drawing') return;
    let cancelled = false;
    let renderer: Renderer | null = null;
    let raf = 0;
    let observer: ResizeObserver | null = null;
    const stop = () => {
      cancelAnimationFrame(raf);
      observer?.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
    };
    let last = 0;
    let elapsed = 0;
    const onVisibility = () => {
      last = 0; // the clock does not run while the tab is hidden
    };
    setCanvasOn(true);
    loadAssets()
      .then(([art, tmap]) => {
        if (cancelled) return;
        const canvas = canvasRef.current;
        const root = rootRef.current;
        if (!canvas || !root) return;
        renderer = createRenderer(canvas, art, tmap, readInk(root));
        if (!renderer) {
          setPhase('done');
          return;
        }
        canvas.addEventListener('webglcontextlost', () => setPhase('done'), { once: true });
        observer = new ResizeObserver(() => {
          renderer?.resize();
          if (frozen) renderer?.draw(time!);
        });
        observer.observe(canvas);
        if (frozen) {
          renderer.draw(time!);
          return;
        }
        document.addEventListener('visibilitychange', onVisibility);
        const frame = (ts: number) => {
          if (cancelled || !renderer) return;
          if (settlingRef.current) {
            stop(); // the pen stops where it is; the finished mask fades in over it
            return;
          }
          if (last) elapsed += Math.min(ts - last, 64) * Math.max(0.05, speedRef.current);
          last = ts;
          renderer.draw(elapsed);
          if (elapsed >= TITLE_LOCKUP.duration) {
            stop();
            setPhase('done');
            return;
          }
          raf = requestAnimationFrame(frame);
        };
        raf = requestAnimationFrame(frame);
      })
      .catch(() => {
        if (!cancelled) setPhase('done');
      });
    return () => {
      cancelled = true;
      stop();
      renderer?.dispose();
    };
  }, [phase, frozen, time, run]);

  // When done, keep the canvas two more frames over the finished mask so the swap never blinks.
  useLayoutEffect(() => {
    if (phase !== 'done' || !canvasOn) return;
    let id = requestAnimationFrame(() => {
      id = requestAnimationFrame(() => setCanvasOn(false));
    });
    return () => cancelAnimationFrame(id);
  }, [phase, canvasOn]);

  const classes = ['title-lockup', className].filter(Boolean).join(' ');
  return (
    <div ref={rootRef} className={classes} role="img" aria-label={label} data-phase={phase}>
      <div
        className={settling ? 'title-lockup__art title-lockup__art--settle' : 'title-lockup__art'}
        aria-hidden="true"
        style={{ maskImage: `url("${ART_URL}")`, WebkitMaskImage: `url("${ART_URL}")`, visibility: phase === 'done' || settling ? 'visible' : 'hidden', ['--title-lockup-settle' as string]: `${settleMs}ms` }}
      />
      {/* Present from the same commit that starts drawing: with the files already cached, the load
          promise resolves before a canvas added by an effect would exist, and nothing would draw. */}
      {(canvasOn || phase === 'drawing') && <canvas ref={canvasRef} className="title-lockup__canvas" aria-hidden="true" />}
    </div>
  );
}

export default TitleLockup;
