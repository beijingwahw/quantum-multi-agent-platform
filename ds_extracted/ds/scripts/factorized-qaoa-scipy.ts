import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  evaluateFactorizedQaoaReference,
  type FactorizedQaoaReferenceRequest,
} from '../src/research/factorized-qaoa-reference.js';
import { couplingKey, type AssignmentProblem } from '../src/core/quantum-optimizer.js';
let seed = 261240045;
const rng = (n: number) => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return (seed >>> 9) % n;
};
const cases = Array.from({ length: 48 }, (_, id) => {
  const tags = [0, 0, 1],
    agentTags = id % 3 === 0 ? [0, 0, 1] : [0, 0, 1, 1];
  const m = tags.length,
    n = agentTags.length;
  const p: AssignmentProblem = {
    taskIds: tags.map((_, i) => 't' + i),
    agentIds: agentTags.map((_, i) => 'a' + i),
    weights: tags.map(() => agentTags.map(() => rng(41) - 20)),
    ineligible: tags.map((t) => agentTags.map((a) => a !== t)),
    couplings: new Map([[couplingKey(0, n + 1, m * n), rng(11) - 5]]),
    penaltyOneHot: 100,
    penaltyCapacity: 100,
  };
  const topology = id % 2 === 0 ? 'legacy' : 'move-and-swap',
    mixer = id % 4 < 2 ? 'adjacency' : 'laplacian',
    alpha = (1 + rng(7)) / 8;
  const target = id < 24 ? null : rng(41) - 20;
  const r: FactorizedQaoaReferenceRequest = {
    problem: p,
    gammas: [0.3 + rng(20) / 10, 0.2 + rng(15) / 10],
    betas: [0.1 + rng(10) / 10, 0.1 + rng(10) / 10],
    mixer,
    mixerTopology: topology,
    shots: 16,
    seed: id,
    maxFactorDimension: 32,
    maxTotalFactorStates: 128,
    maxProofNodes: 10000,
    maxProofWork: 100000,
    maxWork: 100000,
    ...(target === null
      ? {
          cvar: {
            alpha,
            maxBins: 128,
            maxRationalBits: 8192,
            maxConvolutionWorkPerEvaluation: 1000,
          },
        }
      : {
          targetProbability: {
            welfareThreshold: target,
            maxBins: 128,
            maxRationalBits: 8192,
            maxConvolutionWorkPerEvaluation: 1000,
          },
        }),
    ...(id % 2 === 1 ? { optimization: { maxEvaluations: 10, restarts: 1 } } : {}),
  };
  const result = evaluateFactorizedQaoaReference(r);
  return {
    id,
    result,
    request: {
      id,
      m,
      n,
      weights: p.weights,
      ineligible: p.ineligible,
      couplings: [...p.couplings].map(([k, w]) => [Math.floor(k / (m * n)), k % (m * n), w]),
      topology,
      mixer,
      alpha,
      target,
      gammas: result.angles.gammas,
      betas: result.angles.betas,
    },
  };
});
const processResult = spawnSync(
  process.env.PYTHON ?? 'python',
  [fileURLToPath(new URL('./factorized-qaoa-scipy.py', import.meta.url))],
  { input: JSON.stringify(cases.map((c) => c.request)), encoding: 'utf8', timeout: 60000 },
);
if (processResult.error || processResult.status !== 0)
  throw new Error(processResult.error?.message ?? processResult.stderr);
const oracle = JSON.parse(processResult.stdout) as {
  scipyVersion: string;
  rows: Array<{
    id: number;
    basis: number[][];
    probabilities: number[];
    mean: number;
    cvar: number;
    targetMiss: number | null;
  }>;
};
assert.equal(oracle.rows.length, cases.length);
let maxProbabilityError = 0,
  maxMeanError = 0,
  maxCvarError = 0,
  maxTargetError = 0;
for (const [i, c] of cases.entries()) {
  const x = oracle.rows[i]!;
  assert.equal(x.id, c.id);
  const r = c.result;
  assert.equal(String(x.basis.length), r.globalFeasibleDimension);
  for (const [j, a] of x.basis.entries()) {
    let probability = 1;
    for (const f of r.factors) {
      const local = f.taskIds.map((t) => f.agentIds.indexOf('a' + a[Number(t.slice(1))]!));
      let index = -1;
      for (let k = 0; k < f.dimension; k++)
        if (local.every((v, l) => v === f.assignmentAt[k * local.length + l])) {
          index = k;
          break;
        }
      assert.ok(index >= 0);
      probability *= f.probabilities[index]!;
    }
    maxProbabilityError = Math.max(
      maxProbabilityError,
      Math.abs(probability - x.probabilities[j]!),
    );
  }
  maxMeanError = Math.max(maxMeanError, Math.abs(r.normalizedMeanEnergy - x.mean));
  if (c.request.target === null)
    maxCvarError = Math.max(maxCvarError, Math.abs(r.normalizedObjectiveEnergy - x.cvar));
  else {
    assert.notEqual(x.targetMiss, null);
    maxTargetError = Math.max(
      maxTargetError,
      Math.abs(r.normalizedObjectiveEnergy - x.targetMiss!),
    );
  }
}
assert.ok(
  maxProbabilityError < 1e-11 &&
    maxMeanError < 1e-11 &&
    maxCvarError < 1e-11 &&
    maxTargetError < 1e-11,
);
console.log(
  JSON.stringify(
    {
      scipyVersion: oracle.scipyVersion,
      cases: cases.length,
      maxProbabilityError,
      maxMeanError,
      maxCvarError,
      maxTargetError,
    },
    null,
    2,
  ),
);
