// Every user-visible string outside puzzle data lives here, so the copy-rules
// unit check can sweep all of it (§10).

export const STRINGS = {
  appTitle: 'FLOW LAB',
  appTagline: "Eight small worlds. Change how they're connected.",
  begin: 'Begin',

  run: 'Run',
  undo: 'Undo',
  reset: 'Reset',
  adjustPlan: 'Adjust plan',
  nextPuzzle: 'Next puzzle',
  continueBtn: 'Continue',
  tryAnother: 'Try another solution',
  seeWhatHappened: 'See what happened',
  replayFlow: 'Replay the flow',
  hintButton: 'Show me more',
  hintLocked: 'Run again to learn more.',
  speedToggle: '2×',
  muteOn: 'Sound off',
  muteOff: 'Sound on',
  turnLabel: 'Turn',

  toolConnect: 'Connect',
  toolRedirect: 'Redirect',
  toolStrengthen: 'Strengthen',
  toolProtect: 'Protect',
  shieldsLeft: 'Shields',

  onboardingNudge: 'Reconnect the stream.',
  p2Vignette: 'The pool you filled is brimming now.',
  forecastLabel: 'Two possible storm paths',
  surgeLabel: 'High water expected',

  replayTitle: 'The flow, turn by turn',
  replayCauseFound: 'Here is where it began.',
  replayClose: 'Back',

  completionHeadline: 'You changed eight small worlds.',
  q1: 'Which was most enjoyable?',
  q1Options: [
    'Making connections',
    'Discovering causes',
    'Watching consequences',
    'Balancing trade-offs',
    'Finding another solution',
  ],
  q2: 'Which world should exist in a larger game?',
  q2Options: [
    'Water systems',
    'Settlements',
    'Machines',
    'Rumours & trust',
    'Storms & resilience',
  ],
  q3: 'Would you play another scenario now?',
  q3Options: ['Yes', 'Maybe later', 'No'],
  exportData: 'Export session data',
  playAgain: 'Play again',
  thanks: 'Thank you for visiting.',

  deltaChoseLine: 'There was no right answer. Your delta chose',
  otherPaths: 'Other deltas were possible.',

  lockedThread: 'This thread is fixed.',
  levelWord: 'Level',
} as const;

export function allUiStrings(): string[] {
  const out: string[] = [];
  for (const v of Object.values(STRINGS)) {
    if (typeof v === 'string') out.push(v);
    else out.push(...v);
  }
  return out;
}

// Copy rules (§10): shared by copy.test.ts and inspect.test.ts so both the
// static UI/puzzle text and the dynamically-generated inspect readouts are
// swept against the same list.
export const BANNED_WORDS = [
  'Perfect',
  'Genius',
  'Brilliant',
  'Best solution',
  'IQ',
  'intelligence',
  'score',
  'test',
  'personality',
  'assessment',
  'cognitive',
  'profile',
  'grade',
] as const;
