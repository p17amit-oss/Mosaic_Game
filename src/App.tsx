import { useEffect, useMemo, useState } from 'react';
import { PUZZLES } from './puzzles';
import { StartScreen } from './components/StartScreen';
import { PuzzleScreen } from './components/PuzzleScreen';
import { CompletionScreen } from './components/CompletionScreen';
import { startSession } from './telemetry';
import { randomSeed } from './engine/prng';

type Screen = 'start' | 'puzzle' | 'complete';

function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(
    () => window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  );
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setReduced(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return reduced;
}

export default function App() {
  const [screen, setScreen] = useState<Screen>('start');
  const [puzzleIndex, setPuzzleIndex] = useState(0);
  const [sessionKey, setSessionKey] = useState(0);
  const reduced = useReducedMotion();

  // ?seed=N makes a whole session reproducible (dev/playtest affordance).
  const baseSeed = useMemo(() => {
    const raw = new URLSearchParams(window.location.search).get('seed');
    if (raw === null) return null;
    const n = Number(raw);
    return Number.isFinite(n) ? Math.floor(n) : null;
  }, []);

  const begin = () => {
    const id = `fl-${Date.now().toString(36)}-${randomSeed().toString(36)}`;
    startSession(id);
    setPuzzleIndex(0);
    setScreen('puzzle');
  };

  const next = () => {
    if (puzzleIndex >= PUZZLES.length - 1) {
      setScreen('complete');
    } else {
      setPuzzleIndex((i) => i + 1);
    }
  };

  const playAgain = () => {
    setSessionKey((k) => k + 1);
    setScreen('start');
    setPuzzleIndex(0);
  };

  return (
    <div className="frame" key={sessionKey}>
      {screen === 'start' && <StartScreen onBegin={begin} />}
      {screen === 'puzzle' && (
        <PuzzleScreen
          key={PUZZLES[puzzleIndex].id}
          puzzle={PUZZLES[puzzleIndex]}
          puzzleIndex={puzzleIndex}
          total={PUZZLES.length}
          reduced={reduced}
          baseSeed={baseSeed !== null ? baseSeed + puzzleIndex * 100 : null}
          onNext={next}
        />
      )}
      {screen === 'complete' && <CompletionScreen onPlayAgain={playAgain} />}
    </div>
  );
}
