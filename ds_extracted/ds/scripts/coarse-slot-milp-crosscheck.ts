import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  liftCoarseSlotSchedule,
  verifyCoarseSlotLift,
  type CoarseSlotLiftRequest,
  type FineSlotAssignment,
} from '../src/research/coarse-slot-lift.js';
interface MilpArtifact {
  status: 'feasible' | 'infeasible' | 'coarse-infeasible' | 'unresolved';
  witness: FineSlotAssignment[] | null;
  solverVersion?: string;
  wallClockMs: number;
}
const script = fileURLToPath(new URL('./coarse-slot-milp.py', import.meta.url));
let seed = 0x817263;
function rng(n: number) {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return (seed >>> 8) % n;
}
const rows = [];
for (let i = 0; i < 24; i++) {
  const tasks = Array.from({ length: 3 }, (_, j) => {
    const releaseSlot = rng(4),
      deadlineSlot = releaseSlot + 1 + rng(4 - releaseSlot);
    return { id: String(j), releaseSlot, deadlineSlot, workUnits: 1 };
  });
  const request: CoarseSlotLiftRequest = {
    contextId: 'milp-' + i,
    slotCapacity: Array.from({ length: 4 }, () => rng(3)),
    tasks,
    buckets: [
      { id: 'early', startSlot: 0, endSlot: 2 },
      { id: 'late', startSlot: 2, endSlot: 4 },
    ],
    allocations: tasks.map((t) => ({
      taskId: t.id,
      bucketId: t.releaseSlot + rng(t.deadlineSlot - t.releaseSlot) < 2 ? 'early' : 'late',
      units: 1,
    })),
  };
  const exact = liftCoarseSlotSchedule(request);
  if (!verifyCoarseSlotLift(request, exact)) throw new Error('Exact flow certificate invalid');
  const proc = spawnSync(process.env.PYTHON ?? 'python', [script], {
    encoding: 'utf8',
    input: JSON.stringify(request),
    timeout: 30000,
  });
  if (proc.error || proc.status !== 0)
    throw new Error(`Optional coarse MILP failed: ${proc.error?.message ?? proc.stderr}`);
  const artifact = JSON.parse(proc.stdout) as MilpArtifact;
  if (
    artifact.status === 'unresolved' ||
    (artifact.status === 'feasible') !== (exact.status === 'feasible')
  )
    throw new Error('Independent coarse MILP disagrees with exact lift');
  if (
    artifact.witness !== null &&
    !verifyCoarseSlotLift(request, {
      ...exact,
      status: 'feasible',
      reason: null,
      cutWitness: null,
      fineAssignments: artifact.witness,
    })
  )
    throw new Error('External coarse MILP witness invalid');
  rows.push({
    modelDigest: exact.modelDigest,
    flowStatus: exact.status,
    milpStatus: artifact.status,
    solverVersion: artifact.solverVersion ?? null,
    wallClockMs: artifact.wallClockMs,
  });
}
console.log(
  JSON.stringify(
    {
      cases: rows.length,
      feasible: rows.filter((r) => r.flowStatus === 'feasible').length,
      fineInfeasible: rows.filter((r) => r.flowStatus === 'fine-infeasible').length,
      coarseInfeasible: rows.filter((r) => r.flowStatus === 'coarse-infeasible').length,
      scope:
        'seeded preemptive slot-capacity models; independent binary MILP and exact flow certificates; not hardware evidence',
      rows,
    },
    null,
    2,
  ),
);
