import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  fixedCnotOperations,
  rescheduleFixedCnotCircuit,
  verifyFixedCnotLayers,
} from '../src/research/fixed-cnot-rescheduling.js';
import {
  verifyEventMilpBaseline,
  type EventMilpArtifact,
} from '../src/research/event-milp-evidence.js';
import type { FixedCnotCircuit } from '../src/research/fixed-cnot-rescheduling.js';
const fixtures: FixedCnotCircuit[] = [
  {
    numQubits: 5,
    gates: [
      { control: 1, target: 0 },
      { control: 1, target: 4 },
      { control: 1, target: 3 },
      { control: 3, target: 0 },
      { control: 3, target: 2 },
    ],
  },
];
let seed = 293;
const draw = (n: number) => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return (seed >>> 8) % n;
};
for (let i = 0; i < 15; i++) {
  const numQubits = 3 + draw(4);
  const gates = Array.from({ length: 3 + draw(5) }, () => {
    const control = draw(numQubits);
    return { control, target: (control + 1 + draw(numQubits - 1)) % numQubits };
  });
  fixtures.push({ numQubits, gates });
}
for (const c of fixtures) {
  const operations = fixedCnotOperations(c),
    r = rescheduleFixedCnotCircuit(c, 100000);
  const proc = spawnSync(process.env.PYTHON ?? 'python', ['scripts/event-schedule-milp.py'], {
    encoding: 'utf8',
    input: JSON.stringify({ operations, timeLimitSeconds: 10 }),
    timeout: 20000,
  });
  assert.equal(proc.status, 0, proc.stderr);
  const artifact = JSON.parse(proc.stdout) as EventMilpArtifact;
  const checked = verifyEventMilpBaseline(operations, artifact, 100000);
  assert.ok(checked.baseline.provenOptimal);
  assert.equal(artifact.objective, r.certificate.depth);
  const layers = Array.from({ length: artifact.objective }, () => [] as number[]);
  for (const op of artifact.schedule!.scheduled)
    layers[op.startCycle]!.push(Number(op.id.slice(5)));
  assert.equal(
    verifyFixedCnotLayers(c, layers).linearTransformDigest,
    r.certificate.linearTransformDigest,
  );
  console.log(
    JSON.stringify({
      gates: c.gates.length,
      greedy: r.initialGreedyDepth,
      depth: r.certificate.depth,
      milp: artifact.objective,
      scipy: artifact.scipyVersion,
      solverMs: artifact.solverTimeMs,
    }),
  );
}
