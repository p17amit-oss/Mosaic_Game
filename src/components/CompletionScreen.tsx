// Completion screen (§7.6): headline, three optional single-tap questions,
// Export session data, Play again. No mention of anything about the person.

import { useState } from 'react';
import { STRINGS } from '../ui/strings';
import { exportSessionJson, track } from '../telemetry';

const CARD_ICONS = [
  // water systems
  <svg key="w" width="42" height="30" viewBox="0 0 42 30"><path d="M 3 22 Q 12 8 21 15 Q 30 22 39 10" fill="none" stroke="var(--thread)" strokeWidth="2.5" strokeLinecap="round" /><circle cx="3" cy="22" r="3" fill="var(--thread)" /></svg>,
  // settlements
  <svg key="s" width="42" height="30" viewBox="0 0 42 30"><circle cx="12" cy="18" r="7" fill="none" stroke="var(--text-dim)" strokeWidth="2" /><circle cx="30" cy="14" r="9" fill="none" stroke="var(--text-dim)" strokeWidth="2" /></svg>,
  // machines
  <svg key="m" width="42" height="30" viewBox="0 0 42 30"><rect x="8" y="6" width="26" height="18" rx="5" fill="none" stroke="var(--warn)" strokeWidth="2" /><circle cx="21" cy="15" r="5" fill="none" stroke="var(--warn)" strokeWidth="2" /></svg>,
  // rumours & trust
  <svg key="r" width="42" height="30" viewBox="0 0 42 30"><circle cx="10" cy="15" r="3" fill="var(--rumour)" /><circle cx="21" cy="9" r="2.4" fill="var(--rumour)" opacity="0.7" /><circle cx="32" cy="17" r="3" fill="#f4fbfd" /></svg>,
  // storms & resilience
  <svg key="t" width="42" height="30" viewBox="0 0 42 30"><path d="M 6 12 Q 14 4 22 10 Q 30 16 38 8" fill="none" stroke="var(--warn)" strokeWidth="2" strokeDasharray="2 4" strokeLinecap="round" /><path d="M 14 24 A 8 8 0 0 1 30 24 Z" fill="rgba(127,216,232,0.3)" stroke="var(--thread)" strokeWidth="1.5" /></svg>,
];

export function CompletionScreen({ onPlayAgain }: { onPlayAgain: () => void }) {
  const [a1, setA1] = useState<string | null>(null);
  const [a2, setA2] = useState<string | null>(null);
  const [a3, setA3] = useState<string | null>(null);

  const answer = (q: string, value: string, set: (v: string) => void) => {
    set(value);
    track('prototype_completed', null, 0, { question: q, answer: value });
  };

  const exportData = () => {
    const blob = new Blob([exportSessionJson()], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'flow-lab-session.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="complete" data-testid="completion-screen">
      <h1>{STRINGS.completionHeadline}</h1>

      <div className="question">
        <h3>{STRINGS.q1}</h3>
        <div className="options">
          {STRINGS.q1Options.map((o) => (
            <button
              key={o}
              className={`option${a1 === o ? ' selected' : ''}`}
              onClick={() => answer('most_enjoyable', o, setA1)}
            >
              {o}
            </button>
          ))}
        </div>
      </div>

      <div className="question">
        <h3>{STRINGS.q2}</h3>
        <div className="options">
          {STRINGS.q2Options.map((o, i) => (
            <button
              key={o}
              className={`option card${a2 === o ? ' selected' : ''}`}
              onClick={() => answer('world_for_larger_game', o, setA2)}
            >
              {CARD_ICONS[i]}
              {o}
            </button>
          ))}
        </div>
      </div>

      <div className="question">
        <h3>{STRINGS.q3}</h3>
        <div className="options">
          {STRINGS.q3Options.map((o) => (
            <button
              key={o}
              className={`option${a3 === o ? ' selected' : ''}`}
              onClick={() => answer('play_another', o, setA3)}
            >
              {o}
            </button>
          ))}
        </div>
      </div>

      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 8 }}>
        <button className="btn primary" onClick={exportData} data-testid="export-btn">
          {STRINGS.exportData}
        </button>
        <button className="btn" onClick={onPlayAgain} data-testid="play-again-btn">
          {STRINGS.playAgain}
        </button>
      </div>
      <p style={{ color: 'var(--text-dim)', fontSize: 13 }}>{STRINGS.thanks}</p>
    </div>
  );
}
