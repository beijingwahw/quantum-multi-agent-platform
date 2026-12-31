import { createHash } from 'node:crypto';
import { optimizeOrderedBoundedResourceChoices } from '../../research/ordered-bounded-resource-choice.js';
import {
  selectPackedDualSpinRepeatedFaultMenu,
  type PackedDualSpinRepeatedFaultMenuRequest,
} from './packed-dual-spin-repeated-fault-menu.js';
import { verifyPackedDualSpinRepeatedFaultMenu } from './packed-dual-spin-repeated-fault-menu-replay.js';
export interface PackedDualSpinMultiprogramMenuRequest {
  /** Declared ordered ready population. Scheduler binding derives this
   * order from live ready state, not a caller-assigned priority score. */
  readonly tasks: ReadonlyArray<{
    readonly id: string;
    readonly menu: PackedDualSpinRepeatedFaultMenuRequest;
  }>;
  readonly maximumTotalPackedDots: number;
  readonly maximumConcurrentJobs: number;
  readonly maximumAggregateMenuWork: number;
  readonly maximumStates: number;
  readonly maximumTransitions: number;
}
/** Multiple-choice finite resource DP across each original verified task
 * plan population. Maximize count, then ordered admission vector, then
 * minimize total packed dots and declared repeated cycle ticks. */
export function selectPackedDualSpinMultiprogramMenu(input: PackedDualSpinMultiprogramMenuRequest) {
  const r = structuredClone(input),
    scope = 'finite-ordered-verified-dual-spin-multiprogram-packed-dot-menu' as const,
    n = r.tasks.length,
    safe = (x: number, min: number, max: number) => Number.isSafeInteger(x) && x >= min && x <= max;
  if (
    !safe(n, 1, 16) ||
    new Set(r.tasks.map((x) => x.id)).size !== n ||
    r.tasks.some(
      (x) =>
        typeof x.id !== 'string' ||
        !x.id.trim() ||
        !safe(x.menu.maximumAggregateDeclaredWork, 1, 10000000000),
    ) ||
    !safe(r.maximumTotalPackedDots, 1, 1536) ||
    !safe(r.maximumConcurrentJobs, 1, 16) ||
    !safe(r.maximumAggregateMenuWork, 1, 100000000000) ||
    r.tasks.reduce((s, x) => s + x.menu.maximumAggregateDeclaredWork, 0) >
      r.maximumAggregateMenuWork ||
    !safe(r.maximumStates, 1, 100000) ||
    !safe(r.maximumTransitions, 1, 1000000)
  )
    throw new RangeError('Invalid complete dual-spin multiprogram menu caps');
  const proofs = [],
    options: Array<Array<{ index: number; id: string; dots: number; cycle: number }>> = [];
  for (const task of r.tasks) {
    const proof = selectPackedDualSpinRepeatedFaultMenu(task.menu),
      replay = verifyPackedDualSpinRepeatedFaultMenu(task.menu, proof);
    if (!replay.certificate)
      return {
        status: 'dual-spin-multiprogram-task-menu-proof-withheld' as const,
        scope,
        certificate: null,
      };
    proofs.push({ taskId: task.id, proof, replay });
    options.push(
      replay.certificate.rows.flatMap((row, i) =>
        row.classification === 'verified-declared-resource-and-restricted-fault-caps' &&
        row.resources
          ? [
              {
                index: i,
                id: row.id,
                dots: row.resources.packedDotCount,
                cycle: row.resources.totalRepeatedCycleTicks,
              },
            ]
          : [],
      ),
    );
  }
  const generic = optimizeOrderedBoundedResourceChoices({
    tasks: r.tasks.map((task, i) => ({
      id: task.id,
      choices: options[i]!.map((x) => ({
        sourceIndex: x.index,
        id: x.id,
        units: x.dots,
        costTicks: x.cycle,
      })),
    })),
    maximumTotalUnits: r.maximumTotalPackedDots,
    maximumConcurrentTasks: r.maximumConcurrentJobs,
    maximumStates: r.maximumStates,
    maximumTransitions: r.maximumTransitions,
  });
  if (!generic.certificate)
    return {
      status: 'dual-spin-multiprogram-dynamic-work-withheld' as const,
      scope,
      certificate: null,
    };
  const g = generic.certificate,
    ledger = {
      selected: g.selected.map((x) => ({
        taskId: x.taskId,
        planId: x.choiceId,
        packedDots: x.units,
        repeatedCycleTicks: x.costTicks,
      })),
      totalPackedDots: g.totalUnits,
      totalRepeatedCycleTicks: g.totalCostTicks,
      concurrentJobs: g.concurrentTasks,
      admissionVector: g.admissionVector,
    },
    artifactDigest = createHash('sha256')
      .update(JSON.stringify([r, proofs, ledger]))
      .digest('hex');
  return {
    status: 'verified-declared-dual-spin-multiprogram-menu' as const,
    scope,
    producerDiagnostics: { transitions: g.transitions, peakStates: g.peakStates },
    certificate: {
      proofs,
      ledger,
      artifactDigest,
      optimalAmongVerifiedDeclaredCandidatesEstablished: true as const,
      physicalCoexecutionEstablished: false as const,
      hardwareExecuted: false as const,
    },
  };
}
