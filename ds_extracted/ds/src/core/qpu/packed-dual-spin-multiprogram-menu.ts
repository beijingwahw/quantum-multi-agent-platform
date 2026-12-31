import { createHash } from 'node:crypto';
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
type Selection = {
  choices: Array<number | null>;
  admissions: boolean[];
  count: number;
  dots: number;
  cycle: bigint;
};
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
  const compare = (x: Selection, y: Selection) => {
    if (x.count !== y.count) return y.count - x.count;
    for (let i = 0; i < x.admissions.length; i++)
      if (x.admissions[i] !== y.admissions[i]) return x.admissions[i] ? -1 : 1;
    if (x.dots !== y.dots) return x.dots - y.dots;
    if (x.cycle !== y.cycle) return x.cycle < y.cycle ? -1 : 1;
    for (let i = 0; i < x.choices.length; i++)
      if (x.choices[i] !== y.choices[i]) return (x.choices[i] ?? -1) - (y.choices[i] ?? -1);
    return 0;
  };
  let dp: Selection[] = [{ choices: [], admissions: [], count: 0, dots: 0, cycle: 0n }],
    transitions = 0,
    peak = 1;
  for (const candidates of options) {
    const next = new Map<string, Selection>();
    for (const state of dp)
      for (const choice of [null, ...candidates]) {
        if (++transitions > r.maximumTransitions)
          return {
            status: 'dual-spin-multiprogram-dynamic-work-withheld' as const,
            scope,
            certificate: null,
          };
        const admitted = choice !== null,
          count = state.count + (admitted ? 1 : 0),
          dots = state.dots + (choice?.dots ?? 0);
        if (count > r.maximumConcurrentJobs || dots > r.maximumTotalPackedDots) continue;
        const v = {
            choices: [...state.choices, choice?.index ?? null],
            admissions: [...state.admissions, admitted],
            count,
            dots,
            cycle: state.cycle + BigInt(choice?.cycle ?? 0),
          },
          key = count + ':' + dots,
          old = next.get(key);
        if (!old) {
          if (next.size >= r.maximumStates)
            return {
              status: 'dual-spin-multiprogram-dynamic-work-withheld' as const,
              scope,
              certificate: null,
            };
          next.set(key, v);
        } else if (compare(v, old) < 0) next.set(key, v);
      }
    dp = [...next.values()];
    peak = Math.max(peak, dp.length);
  }
  const best = dp.sort(compare)[0]!;
  const selected = best.choices.flatMap((j, i) => {
    if (j === null) return [];
    const v = options[i]!.find((x) => x.index === j)!;
    return [
      { taskId: r.tasks[i]!.id, planId: v.id, packedDots: v.dots, repeatedCycleTicks: v.cycle },
    ];
  });
  const ledger = {
      selected,
      totalPackedDots: best.dots,
      totalRepeatedCycleTicks: String(best.cycle),
      concurrentJobs: best.count,
      admissionVector: best.admissions,
    },
    artifactDigest = createHash('sha256')
      .update(JSON.stringify([r, proofs, ledger]))
      .digest('hex');
  return {
    status: 'verified-declared-dual-spin-multiprogram-menu' as const,
    scope,
    producerDiagnostics: { transitions, peakStates: peak },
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
