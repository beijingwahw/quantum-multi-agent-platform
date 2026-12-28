import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  scheduleMagicRotationBatches,
  verifyMagicRotationBatches,
  type MagicBatchScheduleRequest,
} from '../src/research/magic-batch-schedule.js';
interface Artifact {
  status: 'optimal' | 'unresolved';
  batchCount?: number;
  batches?: string[][];
  solverVersion: string;
  wallClockMs: number;
}
const script = fileURLToPath(new URL('./magic-batch-milp.py', import.meta.url));
let seed = 0x61103;
function rng(n: number) {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return (seed >>> 8) % n;
}
const rows = [];
for (let k = 0; k < 16; k++) {
  const q: MagicBatchScheduleRequest = {
    contextId: 'magic-milp-' + k,
    qubits: 3,
    factories: 1 + rng(3),
    factoryPeriodCycles: 10,
    measurementCycles: 4,
    rotations: Array.from({ length: 5 + rng(6) }, (_, j) => {
      let word = Array.from({ length: 3 }, () => 'IXYZ'[rng(4)]!).join('');
      if (word === 'III') word = 'XII';
      return { id: String(j), pauli: word };
    }),
  };
  const exact = scheduleMagicRotationBatches(q);
  if (!exact.optimalBatchCountProved)
    throw new Error('Exact scheduler failed to prove small test case');
  const proc = spawnSync(process.env.PYTHON ?? 'python', [script], {
    input: JSON.stringify(q),
    encoding: 'utf8',
    timeout: 30000,
  });
  if (proc.error || proc.status !== 0) throw new Error(proc.error?.message ?? proc.stderr);
  const artifact = JSON.parse(proc.stdout) as Artifact;
  if (
    artifact.status !== 'optimal' ||
    artifact.batchCount !== exact.batches.length ||
    !artifact.batches
  )
    throw new Error('Independent MILP disagrees with exact scheduling proof');
  const witness = artifact.batches.map((rotationIds, b) => ({
    rotationIds,
    startCycle: b * q.factoryPeriodCycles,
    endCycle: b * q.factoryPeriodCycles + q.measurementCycles,
  }));
  if (!verifyMagicRotationBatches(q, witness))
    throw new Error('MILP schedule fails independent witness validation');
  rows.push({
    modelDigest: exact.modelDigest,
    batchCount: exact.batches.length,
    fifoBatches: exact.fifoBatches,
    proof: exact.proof,
    solverVersion: artifact.solverVersion,
    milpWallClockMs: artifact.wallClockMs,
  });
}
console.log(
  JSON.stringify(
    {
      cases: rows.length,
      strictFifoImprovements: rows.filter((r) => r.batchCount < r.fifoBatches).length,
      independentExactSearch: rows.filter((r) => r.proof === 'exhaustive').length,
      scope:
        'periodic no-carry magic-state supply abstraction, not physical hardware or quantum advantage',
      rows,
    },
    null,
    2,
  ),
);
