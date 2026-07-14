// P8 end classification: an outcome vector mapped to a philosophy card.
// Never a grade — the other two philosophies are shown as unlabeled silhouettes.

import type { Philosophy, Plan, SimResult } from './types';

export function classifyDelta(plan: Plan, result: SimResult): Philosophy {
  const millLevel = plan.threads.find((t) => t.id === 't-junction-mill')?.level ?? 1;
  const last = result.logs[result.logs.length - 1];

  let settAHighIntakeTurns = 0;
  let channelOpenInWindow = 0;
  for (const log of result.logs) {
    if ((log.nodes['setta']?.intake ?? 0) >= 4) settAHighIntakeTurns++;
    if (log.turn >= 5 && log.turn <= 8 && (log.nodes['channel']?.intake ?? 0) >= 2) channelOpenInWindow++;
  }
  const wetlandHealth = last.nodes['wetland']?.health ?? 0;

  if (millLevel === 3 && settAHighIntakeTurns >= 5) return 'output';
  if (millLevel <= 2 && wetlandHealth >= 4 && channelOpenInWindow >= 3) return 'ecology';
  return 'resilience';
}

export const PHILOSOPHY_COPY: Record<Philosophy, { name: string; line: string }> = {
  resilience: {
    name: 'Resilience',
    line: 'Everything essential held, and nothing was pushed to its limit.',
  },
  output: {
    name: 'Output',
    line: 'The mill ran hard and the settlement prospered, at a cost elsewhere.',
  },
  ecology: {
    name: 'Ecological Balance',
    line: 'The wetland and the channel thrived, and the water found room to move.',
  },
};
