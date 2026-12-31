import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  verifyCapacityAssignmentDual,
  verifyCapacityAdmissionExtension,
} from '../src/research/capacity-assignment-dual-proof.js';
import type {
  CapacityAssignmentModel,
  CapacityAssignmentPrimalDualWitness,
} from '../src/research/capacity-assignment-dual-proof.js';
let seed = 811;
const draw = (n: number) => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return (seed >>> 8) % n;
};
const models: CapacityAssignmentModel[] = Array.from({ length: 24 }, () => {
  const n = 1 + draw(4),
    t = 1 + draw(7);
  return {
    agentIds: Array.from({ length: n }, (_, i) => 'a' + i),
    capacities: Array.from({ length: n }, () => draw(3)),
    taskIds: Array.from({ length: t }, (_, i) => 't' + i),
    scores: Array.from({ length: t }, () =>
      Array.from({ length: n }, () => (draw(4) === 0 ? null : draw(15) - 5)),
    ),
  };
});
const child = spawnSync(process.env.PYTHON ?? 'python', ['scripts/capacity-dual-lp.py'], {
  encoding: 'utf8',
  input: JSON.stringify(models),
  timeout: 60000,
});
assert.equal(child.status, 0, child.stderr);
const result = JSON.parse(child.stdout) as {
  scipyVersion: string;
  results: Array<{
    witness: CapacityAssignmentPrimalDualWitness;
    candidateScores: number[];
    extendedWitness: CapacityAssignmentPrimalDualWitness;
  }>;
};
for (const [i, m] of models.entries()) {
  const { witness, candidateScores, extendedWitness } = result.results[i]!;
  const r = verifyCapacityAssignmentDual(m, witness);
  assert.equal(r.status, 'proven-optimal');
  const ext = verifyCapacityAdmissionExtension(m, witness, {
    taskId: 'extension',
    scores: m.agentIds.map((agentId, j) => ({ agentId, score: candidateScores[j]! })),
  });
  assert.equal(ext.status, 'proven-zero-incremental-welfare');
  const augmented = verifyCapacityAssignmentDual(
    { ...m, taskIds: [...m.taskIds, 'extension'], scores: [...m.scores, candidateScores] },
    extendedWitness,
  );
  assert.equal(augmented.status, 'proven-optimal');
  assert.equal(augmented.exactWelfareNumerator, r.exactWelfareNumerator);
}
console.log(
  JSON.stringify({
    cases: models.length,
    baseAndExtendedProofs: 2 * models.length,
    scipyVersion: result.scipyVersion,
  }),
);
