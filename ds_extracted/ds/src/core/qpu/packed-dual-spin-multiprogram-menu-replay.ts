import { createHash } from 'node:crypto';
import { verifyPackedDualSpinRepeatedFaultMenu } from './packed-dual-spin-repeated-fault-menu-replay.js';
import type {
  PackedDualSpinMultiprogramMenuRequest,
  selectPackedDualSpinMultiprogramMenu,
} from './packed-dual-spin-multiprogram-menu.js';
export type PackedDualSpinMultiprogramMenuReport = ReturnType<
  typeof selectPackedDualSpinMultiprogramMenu
>;
type Selection = {
  choices: Array<number | null>;
  admissions: boolean[];
  count: number;
  dots: number;
  cycle: bigint;
};
/** Independently enumerate every finite verified-plan choice vector, no
 * producer state merging. Verify declared aggregate resource caps and
 * exact original ordered admission objective. */
export function verifyPackedDualSpinMultiprogramMenu(
  input: PackedDualSpinMultiprogramMenuRequest,
  claimed: PackedDualSpinMultiprogramMenuReport,
  maxIndependentTransitions: number,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (!c) return { status: 'producer-withheld' as const, certificate: null };
  try {
    const n = r.tasks.length,
      safe = (x: number, min: number, max: number) =>
        Number.isSafeInteger(x) && x >= min && x <= max;
    if (
      !safe(n, 1, 16) ||
      c.proofs.length !== n ||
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
      !safe(r.maximumTransitions, 1, 1000000) ||
      !safe(maxIndependentTransitions, 1, 10000000)
    )
      return mismatch('Original complete multiprogram resource menu caps differ');
    const options: Array<Array<{ index: number; id: string; dots: number; cycle: number }>> = [];
    for (const [i, task] of r.tasks.entries()) {
      const e = c.proofs[i]!,
        replay = verifyPackedDualSpinRepeatedFaultMenu(task.menu, e.proof);
      if (
        e.taskId !== task.id ||
        !replay.certificate ||
        JSON.stringify(replay) !== JSON.stringify(e.replay)
      )
        return mismatch('Original per-task repeated fault menu independently withheld or changed');
      options.push(
        replay.certificate.rows.flatMap((row, j) =>
          row.classification === 'verified-declared-resource-and-restricted-fault-caps' &&
          row.resources
            ? [
                {
                  index: j,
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
      if (x.count !== y.count) return x.count > y.count ? -1 : 1;
      for (let i = 0; i < x.admissions.length; i++)
        if (x.admissions[i] !== y.admissions[i]) return x.admissions[i] ? -1 : 1;
      if (x.dots !== y.dots) return x.dots - y.dots;
      if (x.cycle !== y.cycle) return x.cycle < y.cycle ? -1 : 1;
      for (let i = 0; i < x.choices.length; i++)
        if (x.choices[i] !== y.choices[i]) return (x.choices[i] ?? -1) - (y.choices[i] ?? -1);
      return 0;
    };
    const pending: Selection[] = [{ choices: [], admissions: [], count: 0, dots: 0, cycle: 0n }];
    let best: Selection | null = null,
      transitions = 0;
    while (pending.length) {
      const x = pending.pop()!,
        i = x.choices.length;
      if (i === n) {
        if (!best || compare(x, best) < 0) best = x;
        continue;
      }
      for (const choice of [null, ...options[i]!]) {
        if (++transitions > maxIndependentTransitions)
          return {
            status: 'independent-dual-spin-multiprogram-work-withheld' as const,
            certificate: null,
          };
        const count = x.count + (choice ? 1 : 0),
          dots = x.dots + (choice?.dots ?? 0);
        if (count > r.maximumConcurrentJobs || dots > r.maximumTotalPackedDots) continue;
        pending.push({
          choices: [...x.choices, choice?.index ?? null],
          admissions: [...x.admissions, choice !== null],
          count,
          dots,
          cycle: x.cycle + BigInt(choice?.cycle ?? 0),
        });
      }
    }
    if (!best) return mismatch('Independent multiprogram choice enumeration unexpectedly empty');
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
      digest = createHash('sha256')
        .update(JSON.stringify([r, c.proofs, ledger]))
        .digest('hex');
    if (
      !Object.is(p.status, 'verified-declared-dual-spin-multiprogram-menu') ||
      !Object.is(p.scope, 'finite-ordered-verified-dual-spin-multiprogram-packed-dot-menu') ||
      JSON.stringify([
        c.ledger,
        c.artifactDigest,
        c.optimalAmongVerifiedDeclaredCandidatesEstablished,
        c.physicalCoexecutionEstablished,
        c.hardwareExecuted,
      ]) !== JSON.stringify([ledger, digest, true, false, false])
    )
      return mismatch(
        'Original complete declared packed-dot multiprogram selection or scope differs',
      );
    return {
      status: 'verified-declared-dual-spin-multiprogram-menu-replay' as const,
      certificate: { ledger, artifactDigest: digest, hardwareExecuted: false as const },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
