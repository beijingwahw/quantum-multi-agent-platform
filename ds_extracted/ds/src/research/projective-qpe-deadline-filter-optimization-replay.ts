import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import { evaluateProjectiveQpeCost } from './projective-qpe-cost-ledger.js';
import { verifyProjectiveQpeDeadlineRestarts } from './projective-qpe-deadline-restarts-replay.js';
import type {
  ProjectiveQpeDeadlineFilterOptimizationRequest,
  optimizeProjectiveQpeDeadlineFilters,
} from './projective-qpe-deadline-filter-optimization.js';
export type ProjectiveQpeDeadlineFilterOptimizationReport = ReturnType<
  typeof optimizeProjectiveQpeDeadlineFilters
>;
/** Generate by fixed length instead of the producer prefix traversal,
 * independently replay each deadline distribution and check the full optimum. */
export function verifyProjectiveQpeDeadlineFilterOptimization(
  input: ProjectiveQpeDeadlineFilterOptimizationRequest,
  claimed: ProjectiveQpeDeadlineFilterOptimizationReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    l = r.deadline.ledger,
    n = l.filters.length,
    safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b;
  if (
    n > 7 ||
    !['all-filters', 'optional-filters'].includes(r.selection) ||
    !safe(r.maximumPlans, 1, 10000) ||
    !safe(r.maximumAggregateWork, 1, 100000000) ||
    !safe(r.deadline.maximumAttempts, 1, 100000) ||
    !safe(r.deadline.deadlineTicks, 1, 100000) ||
    !safe(r.deadline.maximumWork, 1, 100000000)
  )
    throw new RangeError('Invalid bounded QPE deadline optimization replay caps');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    A = boundedComplexRational(l.maxRationalBits),
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    f = (x: { numerator: string; denominator: string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    cmp = (x: SignedRational, y: SignedRational) => x.n * y.d - y.n * x.d,
    lex = (a: number[], b: number[]) => {
      for (let i = 0; i < Math.min(a.length, b.length); i++)
        if (a[i] !== b[i]) return a[i]! - b[i]!;
      return a.length - b.length;
    };
  const original = evaluateProjectiveQpeCost(l),
    map = new Map(c.rows.map((x) => [JSON.stringify(x.order), x]));
  if (
    c.rows.length > r.maximumPlans ||
    map.size !== c.rows.length ||
    JSON.stringify(original) !== JSON.stringify(c.original)
  )
    return mismatch('original ledger or population differs');
  let count = 0,
    work = 0n;
  function* lengthOrders(length: number, order: number[], unused: number[]): Generator<number[]> {
    if (order.length === length) {
      yield order;
      return;
    }
    for (const i of unused)
      yield* lengthOrders(
        length,
        [...order, i],
        unused.filter((x) => x !== i),
      );
  }
  try {
    let best: { order: number[]; success: SignedRational } | null = null;
    for (let k = r.selection === 'all-filters' ? n : 0; k <= n; k++)
      for (const order of lengthOrders(
        k,
        [],
        Array.from({ length: n }, (_, i) => i),
      )) {
        if (++count > r.maximumPlans) return mismatch('complete population exceeds cap');
        work +=
          BigInt(k + 2) * BigInt(r.deadline.maximumAttempts) * BigInt(r.deadline.deadlineTicks + 1);
        if (work > BigInt(r.maximumAggregateWork))
          return mismatch('aggregate replay work exceeds cap');
        const row = map.get(JSON.stringify(order));
        if (!row) return mismatch('missing canonical ordered filter plan');
        const v = verifyProjectiveQpeDeadlineRestarts(
          { ...r.deadline, ledger: { ...l, filters: order.map((i) => l.filters[i]!) } },
          row.proof,
        );
        if (!v.certificate || JSON.stringify(v) !== JSON.stringify(row.replay))
          return mismatch('ordered plan deadline evidence differs');
        const success = f(v.certificate.successWithinDeadline);
        if (
          !best ||
          cmp(success, best.success) > 0n ||
          (cmp(success, best.success) === 0n && lex(order, best.order) < 0)
        )
          best = { order, success };
      }
    if (
      !best ||
      count !== map.size ||
      JSON.stringify([
        p.status,
        p.scope,
        c.selectedOrder,
        c.selectedFilterIds,
        c.maximumJointSuccess,
        c.completeDeclaredPlanPopulationOptimalityEstablished,
        c.adaptiveRestartPolicyOptimalityEstablished,
        c.hardwareExecuted,
      ]) !==
        JSON.stringify([
          'certified-optimal-projective-QPE-deadline-filter-plan',
          'complete-ordered-projective-QPE-filter-deadline-optimization',
          best.order,
          best.order.map((i) => l.filters[i]!.id),
          serializeSignedRational(best.success),
          true,
          false,
          false,
        ])
    )
      return mismatch('complete ordered-plan optimum or scope differs');
    return {
      status: 'verified-optimal-projective-QPE-deadline-filter-plan' as const,
      certificate: {
        selectedOrder: best.order,
        maximumJointSuccess: serializeSignedRational(best.success),
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'projective-QPE-deadline-optimization-replay-integer-budget-withheld' as const,
        certificate: null,
      };
    throw e;
  }
}
