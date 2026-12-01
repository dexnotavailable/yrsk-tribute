/*
  The small loading line: a plucked guitar string and a few words. The same
  mark as the white screen in index.html, so waiting always looks the same.
*/
import './LoadingLine.css';

const STRING_VALUES =
  'M2 7 Q36 7 70 7;M2 7 Q36 -3 70 7;M2 7 Q36 14 70 7;M2 7 Q36 2 70 7;M2 7 Q36 10 70 7;M2 7 Q36 6 70 7;M2 7 Q36 7 70 7';

export function LoadingLine({ text, className }: { text: string; className?: string }) {
  return (
    <div className={['loading-line', className].filter(Boolean).join(' ')} role="status">
      <svg viewBox="0 0 72 14" aria-hidden="true" focusable="false">
        <path d="M2 7 Q36 7 70 7">
          <animate
            attributeName="d"
            dur="1.5s"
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
