/*
  The small loading line: a plucked guitar string and a few words. The same
  mark as the boot screen in index.html, so waiting always looks the same.

  It fades in after a short pause, so a quick load never flashes it. Pass
  `instant` where it takes over from the boot screen's line in the same spot.
*/
import './LoadingLine.css';

const STRING_VALUES =
  'M2 7 Q36 7 70 7;M2 7 Q36 -3 70 7;M2 7 Q36 14 70 7;M2 7 Q36 2 70 7;M2 7 Q36 10 70 7;M2 7 Q36 6 70 7;M2 7 Q36 7 70 7';

export function LoadingLine({ text, className, instant = false }: { text: string; className?: string; instant?: boolean }) {
  return (
    <div className={['loading-line', instant && 'loading-line--instant', className].filter(Boolean).join(' ')} role="status">
      <svg viewBox="0 0 72 14" aria-hidden="true" focusable="false">
        <path d="M2 7 Q36 7 70 7">
          <animate
            attributeName="d"
            dur="1.8s"
            repeatCount="indefinite"
            calcMode="spline"
            keyTimes="0;0.08;0.2;0.34;0.5;0.68;1"
            keySplines="0.3 0 0.3 1;0.3 0 0.3 1;0.3 0 0.3 1;0.3 0 0.3 1;0.3 0 0.3 1;0.3 0 0.3 1"
            values={STRING_VALUES}
          />
        </path>
      </svg>
      <span>{text}</span>
    </div>
  );
}
