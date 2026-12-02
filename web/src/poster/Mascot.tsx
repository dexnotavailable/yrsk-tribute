/*
  The character standing inside the title. For now the guitar drawing Dex
  supplied (a placeholder; the team's artist draws the real one).

  The drawing is fetched as text and inlined, once, so its parts can be
  reached: #sticker (the cut-out ground, kept: it is what separates the
  character from the navy letters), #body, and line frames #line-a, #line-b,
  #line-c. The line stands still, so only the first frame is shown. No colour
  fringe, no shadow, no boiling.

  The placeholder files are not in git. Without the file, a plain outline
  stands in the same place, and the box keeps the drawing's shape, so the
  masthead does not move.
*/
import { useEffect, useRef, useState } from 'react';

const DRAWING_URL = '/placeholders/mascot-guitar.svg';

let source: Promise<string | null> | null = null;

function loadDrawing(): Promise<string | null> {
  if (!source) {
    source = fetch(DRAWING_URL)
      .then((response) => (response.ok ? response.text() : null))
      .then((text) => (text && text.trimStart().startsWith('<svg') && text.includes('id="lines"') ? text : null))
      .catch(() => null);
  }
  return source;
}

export function Mascot() {
  const holder = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'missing'>('loading');

  useEffect(() => {
    let live = true;
    void loadDrawing().then((text) => {
      const element = holder.current;
      if (!live || !element) return;
      if (!text) {
        setState('missing');
        return;
      }
      // Our own file, inserted exactly once into this one holder.
      element.innerHTML = text;
      const svg = element.querySelector('svg');
      svg?.setAttribute('aria-hidden', 'true');
      svg?.setAttribute('focusable', 'false');
      svg?.removeAttribute('width');
      svg?.removeAttribute('height');
      svg?.querySelector('title')?.remove();
      // One still line: the first frame only.
      ['line-a', 'line-b', 'line-c'].forEach((id, i) => {
        element.querySelector(`#${id}`)?.setAttribute('display', i === 0 ? 'inline' : 'none');
      });
      setState('ready');
    });
    return () => {
      live = false;
    };
  }, []);

  return (
    <div className="mascot" data-state={state}>
      <div ref={holder} className="mascot__drawing" />
      {state === 'missing' ? <div className="mascot__standin" /> : null}
    </div>
  );
}
