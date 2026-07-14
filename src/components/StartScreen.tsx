import { STRINGS } from '../ui/strings';

export function StartScreen({ onBegin }: { onBegin: () => void }) {
  return (
    <div className="start" data-testid="start-screen">
      <svg className="start-threads" width="200" height="110" viewBox="0 0 200 110">
        <path d="M 20 90 Q 60 20 100 55 Q 140 90 180 25" fill="none" stroke="var(--thread)" strokeWidth="2.5" opacity="0.85" strokeLinecap="round" />
        <path d="M 30 25 Q 80 80 130 45 Q 160 25 185 60" fill="none" stroke="var(--rumour)" strokeWidth="2" opacity="0.5" strokeLinecap="round" />
        <path d="M 15 55 Q 70 40 110 80 Q 150 110 190 85" fill="none" stroke="var(--life)" strokeWidth="2" opacity="0.5" strokeLinecap="round" />
        <circle cx="20" cy="90" r="5" fill="var(--thread)" />
        <circle cx="180" cy="25" r="5" fill="var(--thread)" />
        <circle cx="100" cy="55" r="3.5" fill="var(--life)" />
      </svg>
      <h1>{STRINGS.appTitle}</h1>
      <p>{STRINGS.appTagline}</p>
      <button className="btn primary" onClick={onBegin} data-testid="begin-btn">
        {STRINGS.begin}
      </button>
    </div>
  );
}
