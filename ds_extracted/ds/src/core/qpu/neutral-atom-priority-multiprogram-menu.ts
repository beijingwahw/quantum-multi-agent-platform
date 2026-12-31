import { createHash } from 'node:crypto';
import type { TaskPriority } from '../../types/quantum-types.js';
import {
  selectNeutralAtomMultiprogramMenu,
  type NeutralAtomMultiprogramMenuRequest,
} from './neutral-atom-multiprogram-menu.js';
import { verifyNeutralAtomMultiprogramMenu } from './neutral-atom-multiprogram-menu-replay.js';
export interface NeutralAtomPriorityMultiprogramMenuRequest {
  readonly menu: Omit<NeutralAtomMultiprogramMenuRequest, 'objective'>;
  readonly jobPriorities: ReadonlyArray<{
    readonly jobId: string;
    readonly priority: TaskPriority;
  }>;
}
const tiers: readonly TaskPriority[] = ['critical', 'high', 'medium', 'low'];
/** Order complete admitted candidates lexicographically by summed
 * turnaround within each declared priority tier, then total makespan.
 * No arbitrary scalar weights and no mutation of live task state. */
export function selectNeutralAtomPriorityMultiprogramMenu(
  input: NeutralAtomPriorityMultiprogramMenuRequest,
) {
  const r = structuredClone(input),
    scope = 'verified-finite-priority-lexicographic-multiprogram-menu' as const;
  const jobs = r.menu.common.composition.jobs;
  if (
    r.jobPriorities.length !== jobs.length ||
    r.jobPriorities.some((x, i) => x.jobId !== jobs[i]!.id || !tiers.includes(x.priority))
  )
    throw new RangeError('Priority manifest must exactly match original job order');
  const model = { ...r.menu, objective: 'makespan-then-turnaround' as const },
    proof = selectNeutralAtomMultiprogramMenu(model),
    replay = verifyNeutralAtomMultiprogramMenu(model, proof);
  if (!replay.certificate || !proof.certificate)
    return {
      status: 'priority-multiprogram-menu-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const priority = new Map(r.jobPriorities.map((x) => [x.jobId, x.priority]));
  const rows = [];
  let selectedId: string | null = null,
    best: bigint[] | null = null;
  for (const candidate of proof.certificate.proofs) {
    const c = candidate.replay.certificate;
    if (Object.is(c, null) || Object.is(c, undefined))
      throw new Error('Original verified candidate report missing');
    let objective: bigint[] | null = null;
    if (c.admitted && c.completion !== null && c.metrics.minimumTicks !== null) {
      const sums = [0n, 0n, 0n, 0n];
      for (const job of c.completion) {
        const tier = priority.get(job.jobId),
          i = tier === undefined ? -1 : tiers.indexOf(tier);
        if (i < 0) throw new Error('Original priority identity mismatch');
        sums[i] = sums[i]! + BigInt(job.turnaroundTicksToLastNativePulse);
      }
      objective = [...sums, BigInt(c.metrics.minimumTicks)];
      let lower = best === null;
      if (best)
        for (let k = 0; k < objective.length; k++) {
          if (objective[k] !== best[k]) {
            lower = objective[k]! < best[k]!;
            break;
          }
        }
      if (lower) {
        best = objective;
        selectedId = candidate.id;
      }
    }
    rows.push({
      id: candidate.id,
      admitted: c.admitted,
      objective: objective?.map(String) ?? null,
    });
  }
  const artifactDigest = createHash('sha256')
    .update(JSON.stringify([r, proof, replay, rows, selectedId]))
    .digest('hex');
  return {
    status: 'verified-priority-lexicographic-multiprogram-selection' as const,
    scope,
    certificate: {
      selectedId,
      rows,
      objectiveOrder: [
        'critical-turnaround',
        'high-turnaround',
        'medium-turnaround',
        'low-turnaround',
        'makespan',
      ] as const,
      proof,
      replay,
      artifactDigest,
      hardwareExecuted: false as const,
      globalRuntimeOptimumProved: false as const,
    },
  };
}
