/*
  The poster at the top of the main page (docs/design.md, "The top of the page").

  It copies the composition of the "One Planet" reference poster:
  - The working title in giant Inter capitals, the whole block turned -45
    degrees so it reads upward to the right. The word pair is set once the
    right way up ("WORKING" over "TITLE") and once more turned 180 degrees
    beside it, so the block is point-symmetric, like a playing card: four rows,
    the lower two upside down, stepped sideways against each other.
  - The character stands upright at the centre, where the two pairs meet.
    Three layers make it stand inside the word: the back letters, the
    character, the front letters (the few that cross its limbs).
  - "Yorushika Tribute" above the block at its start and "kodomare band"
    below it at its end, in Ink on the same diagonal; tiny quiet lines in the
    serif turned the other way near the top right.
  This is the one place on the site where anything is turned (theme 3).

  Wide screens (from 900 px) are a cinema frame: Night bars top and bottom
  (the top one is the SiteHeader), mostly empty Sky between. Phones have no
  bars: the screen is the poster.

  Arrival timings live in choreography.ts, shared with the header.
*/
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from "react";
import {
  m,
  useAnimate,
  useReducedMotion,
  useScroll,
  useTransform,
  type AnimationPlaybackControls,
} from "motion/react";
import { Button } from "../components/Button";
import { EVENT, ROUTES } from "../data/event";
import { formatShowDate, useLang, useT } from "../i18n";
import { scrollToId } from "../motion/useSmoothScroll";
import { useSession } from "../state/session";
import { barModeFromUrl, useMusicBars } from "./bars";
import { choreography, fadeAt, glideAt, onSkip } from "./choreography";
import { measureGlyphs, type GlyphTable } from "./glyphs";
import { useOnScreen, usePageVisible, useWide } from "./hooks";
import { Mascot } from "./Mascot";
import { ROW, TitleCopy, type TitleRow } from "./TitleCopy";
import { useDepth } from "./useDepth";
import "./Poster.css";

export type PosterProps = {
  /**
   * 'full': first visit, the layers assemble one by one.
   * 'quick': a returning visitor, a short version of the same.
   * 'none': everything is simply there (direct links, less motion).
   */
  arrival: "full" | "quick" | "none";
  /** Layers wait, hidden, until this turns true. Ignored when arrival is 'none'. */
  play: boolean;
  /** The last layer (the booking button) has landed. */
  onArrived?: () => void;
};

const [FIRST, SECOND] = EVENT.workingTitle;
const LETTERS = `${FIRST}${SECOND}`;

/*
  The block, in em of the giant letters, before it is turned. The upright pair
  sits on top; the turned pair is the same two rows rotated 180 degrees about
  the centre (CX, 2 rows down), so it lands below, stepped right.
  Widths in Inter 700 capitals: "WORKING" 4.56 em, "TITLE" 2.54 em.
*/
/** The pivot of the point symmetry, em along the rows. */
const CX = 2.2;
const CY = 2 * ROW;
/**
  Which letters pass in front of the character (index within the row). They
  cross its limbs, never the white torso: a white letter over a white body
  loses its shape.
*/
const UPRIGHT: readonly TitleRow[] = [
  { text: FIRST, x: 0, front: [] },
  { text: SECOND, x: 0.46, front: [4] },
];
const TURNED: readonly TitleRow[] = [
  { text: FIRST, x: 0, front: [] },
  { text: SECOND, x: 0.46, front: [2] },
];

/** How far the rows glide along their diagonal as they arrive, em. */
const GLIDE_EM = 0.22;

export function Poster({ arrival, play, onArrived }: PosterProps) {
  const t = useT();
  const lang = useLang();
  const wide = useWide();
  const lessMotion = useReducedMotion() ?? false;
  const session = useSession();
  const [scope, animate] = useAnimate<HTMLElement>();
  const [stage, setStage] = useState<"waiting" | "done">(
    arrival === "none" ? "done" : "waiting",
  );
  const [glyphs, setGlyphs] = useState<GlyphTable | null>(null);
  const [barMode] = useState(barModeFromUrl);
  const onScreen = useOnScreen(scope);
  const pageVisible = usePageVisible();
  const area = useRef<HTMLDivElement>(null);
  const depth = useDepth(area, !lessMotion);
  const arrivedRef = useRef(onArrived);
  arrivedRef.current = onArrived;

  useEffect(() => {
    let live = true;
    void measureGlyphs(LETTERS).then((table) => {
      if (live) setGlyphs(table);
    });
    return () => {
      live = false;
    };
  }, []);

  const moving = onScreen && pageVisible && !lessMotion;
  useMusicBars(moving, LETTERS.length, barMode, glyphs !== null);

  // Wide screens: the bottom bar slides down out of the frame over the first 20% of a screen of scrolling.
  const { scrollY } = useScroll();
  const barSlide = useTransform(scrollY, (value) => {
    if (lessMotion) return "0%";
    const reach =
      (typeof window === "undefined" ? 800 : window.innerHeight) * 0.2;
    return `${Math.min(1, Math.max(0, value / reach)) * 100}%`;
  });

  // Arrival: the page comes together in layers, gliding and fading.
  useEffect(() => {
    if (arrival === "none") {
      setStage("done");
      return;
    }
    if (!play || stage === "done") return;
    const root = scope.current;
    if (!root) return;
    const c = choreography(arrival);
    const em =
      parseFloat(
        getComputedStyle(root.querySelector(".poster__comp") ?? root).fontSize,
      ) || 100;
    const all = (name: string) =>
      Array.from(root.querySelectorAll<HTMLElement>(`[data-arrive="${name}"]`));
    const controls: AnimationPlaybackControls[] = [];
    const run = (
      elements: HTMLElement[],
      keyframes: Record<string, unknown>,
      transition: Record<string, unknown>,
    ) => {
      if (elements.length)
        controls.push(
          animate(elements, keyframes as never, transition as never),
        );
    };

    // Rows glide a short way along their own diagonal (the turned rows glide the other way).
    run(
      all("back"),
      { x: [-GLIDE_EM * em, 0], opacity: [0, 1] },
      glideAt(c.back, c, 1),
    );
    run(
      all("mascot"),
      { y: [16, 0], opacity: [0, 1] },
      glideAt(c.mascot, c, 0.9),
    );
    run(
      all("front"),
      { x: [-GLIDE_EM * em, 0], opacity: [0, 1] },
      glideAt(c.front, c, 1),
    );
    all("text").forEach((element, i) => {
      run(
        [element],
        { opacity: [0, 1] },
        fadeAt(c.text + i * c.textStep, c, 0.7),
      );
    });
    run(all("bar"), { opacity: [0, 1] }, fadeAt(c.bars, c, 0.6));
    run(
      all("button"),
      { y: [12, 0], opacity: [0, 1] },
      glideAt(c.button, c, 0.7),
    );
    run(all("link"), { opacity: [0, 1] }, fadeAt(c.link, c, 0.6));

    let live = true;
    const finish = () => controls.forEach((control) => control.complete());
    const stopSkip = onSkip(finish);
    void Promise.all(controls.map((control) => control.finished)).then(() => {
      if (!live) return;
      stopSkip();
      setStage("done");
      arrivedRef.current?.();
    });
    return () => {
      live = false;
      stopSkip();
      controls.forEach((control) => control.stop());
    };
    // Runs once per arrival; `stage` only guards against replaying it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [arrival, play]);

  // The visitor never saw an arrival (arrival 'none'): still tell the page we are there.
  useEffect(() => {
    if (arrival === "none") arrivedRef.current?.();
  }, [arrival]);

  const goToProgramme = useCallback((event: MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    scrollToId("chuong-trinh");
  }, []);

  const date = formatShowDate(lang, EVENT.date);
  const venue: ReactNode = EVENT.venue ?? (
    <span className="copy-needed">{t("poster.venue.pending")}</span>
  );
  const ownsTickets = session.user !== null && session.ticketCount > 0;

  const block = (layer: "back" | "front") => (
    <div
      className="poster__block"
      style={{ transform: `rotate(-45deg) translate(${-CX}em, ${-CY}em)` }}
    >
      <TitleCopy rows={UPRIGHT} layer={layer} glyphs={glyphs} barFrom={0} />
      <div
        className="poster__turned"
        style={{ transformOrigin: `${CX}em ${CY}em` }}
      >
        <TitleCopy rows={TURNED} layer={layer} glyphs={glyphs} />
      </div>
      {layer === "front" ? (
        <>
          <div className="poster__kicker">
            <span data-arrive="text">{t("poster.kicker")}</span>
          </div>
          <div className="poster__band">
            <span data-arrive="text">{t("poster.band")}</span>
          </div>
          <div className="poster__notes-at">
            <div className="poster__notes">
              <p className="poster__note" data-arrive="text">
                <span>{date}</span>
                <span>{t("programme.doors", { time: EVENT.doors })}</span>
              </p>
              <p className="poster__note" data-arrive="text">
                <span>{venue}</span>
              </p>
            </div>
          </div>
        </>
      ) : null}
    </div>
  );

  return (
    <section
      ref={scope}
      id="poster"
      className={`poster poster--${wide ? "wide" : "phone"}`}
      data-stage={stage}
      aria-labelledby="poster-title"
    >
      <h1 id="poster-title" className="sr-only">
        {EVENT.workingTitle.join(" ")}
      </h1>

      <div ref={area} className="poster__frame">
        <div className="poster__field">
          <div className="poster__comp">
            <m.div className="poster__layer" style={depth.back}>
              {block("back")}
            </m.div>
            <m.div className="poster__layer" style={depth.mascot}>
              <div className="poster__mascot">
                <div className="poster__mascot-arrive" data-arrive="mascot">
                  <Mascot />
                </div>
              </div>
            </m.div>
            <m.div className="poster__layer" style={depth.front}>
              {block("front")}
            </m.div>
          </div>
        </div>

        <div className="poster__actions">
          <div className="poster__buttons">
            <span className="poster__button" data-arrive="button">
              <Button tone="marker" size="lg" href={ROUTES.booking}>
                {t("poster.book")}
              </Button>
            </span>
            {ownsTickets ? (
              <span className="poster__button" data-arrive="button">
                <Button tone="paper" size="lg" href={ROUTES.tickets}>
                  {t("poster.tickets")}
                </Button>
              </span>
            ) : null}
          </div>
          <a
            className="poster__programme"
            href="#chuong-trinh"
            onClick={goToProgramme}
            data-arrive="link"
          >
            {t("poster.programme")}
          </a>
        </div>
      </div>

      {wide ? (
        <m.div className="poster__bottom" style={{ y: barSlide }}>
          <div className="poster__bottom-bar on-night" data-arrive="bar">
            <span>{t("poster.time", { date, time: EVENT.doors })}</span>
            <span>{venue}</span>
          </div>
        </m.div>
      ) : null}
    </section>
  );
}
