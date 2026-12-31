import { boundedComplexRational, serializeSignedRational } from './bounded-complex-rational.js';
import { evaluateProjectiveQpeCost } from './projective-qpe-cost-ledger.js';
import {
  certifyProjectiveQpeDeadlineRestarts,
  type ProjectiveQpeDeadlineRestartsRequest,
} from './projective-qpe-deadline-restarts.js';
import { verifyProjectiveQpeDeadlineRestarts } from './projective-qpe-deadline-restarts-replay.js';
export interface ProjectiveQpeDeadlineFilterOptimizationRequest {
  readonly deadline: ProjectiveQpeDeadlineRestartsRequest;
  readonly selection: 'all-filters' | 'optional-filters';
  readonly maximumPlans: number;
  readonly maximumAggregateWork: number;
}
/** Complete bounded ordered subset census for maximizing joint qualified
 * probability by a finite restart deadline (not expected cost). */
export function optimizeProjectiveQpeDeadlineFilters(
  input: ProjectiveQpeDeadlineFilterOptimizationRequest,
) {
  const r = structuredClone(input),
    l = r.deadline.ledger,
    n = l.filters.length,
    scope = 'complete-ordered-projective-QPE-filter-deadline-optimization' as const,
    safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b;
  if (
    n > 7 ||
    !['all-filters', 'optional-filters'].includes(r.selection) ||
    !safe(r.maximumPlans, 1, 10000) ||
    !safe(r.maximumAggregateWork, 1, 100000000)
  )
    throw new RangeError('Invalid finite QPE deadline optimization caps');
  const original = evaluateProjectiveQpeCost(l),
    A = boundedComplexRational(l.maxRationalBits),
    f = (x: { numerator: string; denominator: string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    cmp = (x: ReturnType<typeof f>, y: ReturnType<typeof f>) => x.n * y.d - y.n * x.d;
  if (
    !safe(r.deadline.maximumAttempts, 1, 100000) ||
    !safe(r.deadline.deadlineTicks, 1, 100000) ||
    !safe(r.deadline.maximumWork, 1, 100000000)
  )
    throw new RangeError('Invalid finite QPE deadline optimization subplan caps');
  let population = r.selection === 'optional-filters' ? 1 : 0,
    permutations = 1,
    aggregate = r.selection === 'optional-filters' ? 2n : 0n;
  for (let k = 1; k <= n; k++) {
    permutations *= n - k + 1;
    if (r.selection === 'optional-filters' || k === n) {
      population += permutations;
      aggregate += BigInt(permutations) * BigInt(k + 2);
    }
  }
  if (n === 0 && r.selection === 'all-filters') {
    population = 1;
    aggregate = 2n;
  }
  aggregate *= BigInt(r.deadline.maximumAttempts) * BigInt(r.deadline.deadlineTicks + 1);
  if (population > r.maximumPlans || aggregate > BigInt(r.maximumAggregateWork))
    return {
      status: 'projective-QPE-deadline-plan-population-withheld' as const,
      scope,
      certificate: null,
    };
  const rows = [];
  function* visit(order: number[], used: number): Generator<number[]> {
    if (r.selection === 'optional-filters' || order.length === n) yield order;
    if (order.length === n) return;
    for (let i = 0; i < n; i++)
      if ((used & (1 << i)) === 0) yield* visit([...order, i], used | (1 << i));
  }
  try {
    let best: { order: number[]; success: ReturnType<typeof f> } | null = null;
    for (const order of visit([], 0)) {
      const req = { ...r.deadline, ledger: { ...l, filters: order.map((i) => l.filters[i]!) } },
        proof = certifyProjectiveQpeDeadlineRestarts(req),
        replay = verifyProjectiveQpeDeadlineRestarts(req, proof);
      if (!proof.certificate || !replay.certificate)
        return {
          status: 'projective-QPE-deadline-plan-proof-withheld' as const,
          scope,
          certificate: null,
        };
      const success = f(replay.certificate.successWithinDeadline);
      if (!best || cmp(success, best.success) > 0n) best = { order, success };
      rows.push({ order, proof, replay });
    }
    if (!best || rows.length !== population)
      throw new Error('Complete QPE deadline optimization population invariant');
    return {
      status: 'certified-optimal-projective-QPE-deadline-filter-plan' as const,
      scope,
      certificate: {
        original,
        rows,
        selectedOrder: best.order,
        selectedFilterIds: best.order.map((i) => l.filters[i]!.id),
        maximumJointSuccess: serializeSignedRational(best.success),
        completeDeclaredPlanPopulationOptimalityEstablished: true as const,
        adaptiveRestartPolicyOptimalityEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'projective-QPE-deadline-optimization-integer-budget-withheld' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
