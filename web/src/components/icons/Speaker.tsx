/*
  The music switch's two marks: a speaker with an X (off) and a speaker with
  sound lines (on). Drawn in currentColor so the switch decides the colour.
*/
const BODY = 'M3.5 9.4H7L12 5.3V18.7L7 14.6H3.5Z';

function Body() {
  return <path d={BODY} fill="currentColor" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />;
}

export function SpeakerOff({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <Body />
      <path d="M15.6 9.4L20.8 14.6M20.8 9.4L15.6 14.6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

export function SpeakerOn({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <Body />
      <path
        d="M15.2 9.2A4 4 0 0 1 15.2 14.8M17.9 6.5A7.8 7.8 0 0 1 17.9 17.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}
