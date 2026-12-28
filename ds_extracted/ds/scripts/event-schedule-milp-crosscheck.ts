/** Optional local integration: requires Python with SciPy already installed. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  eventScheduleProblemDigest,
  verifyEventDrivenSchedule,
  type EventDrivenOperation,
} from '../src/research/event-driven-scheduling.js';
import { solveExactEventSchedule } from '../src/research/exact-event-scheduling.js';
import {
  verifyEventMilpBaseline,
  type EventMilpArtifact,
} from '../src/research/event-milp-evidence.js';
const fixtures: EventDrivenOperation[][] = [
  [
    { id: '0', durationCycles: 1, resources: ['a', 'b'] },
    { id: '1', durationCycles: 2, resources: ['a', 'b'] },
    { id: '2', durationCycles: 2, resources: ['a', 'b'], dependencies: ['1'] },
    { id: '3', durationCycles: 4, resources: ['a'] },
    { id: '4', durationCycles: 2, resources: ['b'], dependencies: ['0'] },
  ],
  [
    { id: '星🛰', durationCycles: 2, resources: ['u', ''] },
    { id: '🛰', durationCycles: 3, resources: ['', 'u'] },
    { id: '东', durationCycles: 4, resources: ['x'], dependencies: ['星🛰'] },
    { id: '\uE000', durationCycles: 1, resources: ['\u{1F680}'] },
  ],
];
for (const operations of fixtures) {
  const processResult = spawnSync(
    process.env.PYTHON ?? 'python',
    ['scripts/event-schedule-milp.py'],
    {
      input: JSON.stringify({ operations, timeLimitSeconds: 10 }),
      encoding: 'utf8',
      timeout: 20000,
    },
  );
  if (processResult.status !== 0)
    throw new Error('MILP baseline failed: ' + String(processResult.error ?? processResult.stderr));
  const milp = JSON.parse(processResult.stdout) as EventMilpArtifact;
  assert.equal(milp.problemDigest, eventScheduleProblemDigest(operations));
  assert.equal(milp.feasible, true);
  assert.ok(milp.schedule);
  assert.equal(verifyEventDrivenSchedule(operations, milp.schedule).valid, true);
  assert.equal(milp.solverReportedOptimal, true);
  const exact = solveExactEventSchedule({ operations, maxNodes: 10000 });
  assert.equal(exact.status, 'proven-optimal');
  assert.equal(exact.problemDigest, milp.problemDigest);
  assert.equal(milp.objective, exact.schedule.makespanCycles);
  const verified = verifyEventMilpBaseline(operations, milp, 10000);
  assert.equal(verified.baseline.provenOptimal, true);
  assert.equal(verified.baseline.objective, exact.schedule.makespanCycles);
  console.log(
    JSON.stringify({
      problemDigest: milp.problemDigest,
      scipyVersion: milp.scipyVersion,
      objective: milp.objective,
      solverTimeMs: milp.solverTimeMs,
      independentExactProof: true,
    }),
  );
}
