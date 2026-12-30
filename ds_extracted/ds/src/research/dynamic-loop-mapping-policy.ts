import {
  evaluateDynamicLoopMappingReward,
  type DynamicLoopMappingRewardRequest,
} from './dynamic-loop-mapping-reward.js';
import { boundedComplexRational } from './bounded-complex-rational.js';

type Representative = DynamicLoopMappingRewardRequest['representatives'][number];
type Outcome = Representative['outcomes'][number];
export interface DynamicLoopMappingPolicyRequest extends Omit<
  DynamicLoopMappingRewardRequest,
  'representatives'
> {
  readonly representatives: ReadonlyArray<
    Omit<Representative, 'outcomes'> & {
      readonly outcomes: ReadonlyArray<
        Omit<Outcome, 'nextRepresentativeId' | 'repair'> & {
          /** Program termination is immutable: routing is not allowed to change branch semantics. */
          readonly disposition: 'continue' | 'exit';
          readonly alternatives: ReadonlyArray<
            Pick<Outcome, 'nextRepresentativeId' | 'repair'> & { readonly id: string }
          >;
        }
      >;
    }
  >;
  readonly maxPolicies: number;
  readonly maxWork: number;
  readonly maximumExpectedIterations?: { readonly numerator: number; readonly denominator: number };
}

/** Exact finite candidate deterministic stationary routing-policy search.
 * Complete enumeration is required before any optimum claim. */
export function optimizeDynamicLoopMappingPolicy(r: DynamicLoopMappingPolicyRequest) {
  if (
    !Number.isSafeInteger(r.maxPolicies) ||
    r.maxPolicies < 1 ||
    r.maxPolicies > 2048 ||
    !Number.isSafeInteger(r.maxWork) ||
    r.maxWork < 1 ||
    r.maxWork > 10_000_000 ||
    !Number.isSafeInteger(r.qubits) ||
    r.qubits < 1 ||
    r.qubits > 32 ||
    r.representatives.length < 1 ||
    r.representatives.length > 12
  )
    throw new RangeError('Invalid bounded dynamic mapping policy request');
  const a = boundedComplexRational(r.maxRationalBits);
  const cap = r.maximumExpectedIterations;
  if (
    cap !== undefined &&
    (!Number.isSafeInteger(cap.numerator) ||
      cap.numerator < 0 ||
      !Number.isSafeInteger(cap.denominator) ||
      cap.denominator < 1)
  )
    throw new RangeError('Invalid expected iteration constraint');
  const slots = r.representatives.flatMap((rep) => {
    if (rep.outcomes.length < 1 || rep.outcomes.length > 16)
      throw new RangeError('Invalid bounded policy outcomes');
    return rep.outcomes.map((outcome) => {
      const disposition: unknown = outcome.disposition;
      if (
        (disposition !== 'continue' && disposition !== 'exit') ||
        outcome.alternatives.length < 1 ||
        outcome.alternatives.length > 16
      )
        throw new RangeError('Invalid declared policy disposition or alternatives');
      const seen = new Set<string>();
      for (const alternative of outcome.alternatives) {
        if (
          alternative.repair.length > 2048 ||
          !alternative.id ||
          seen.has(alternative.id) ||
          (alternative.nextRepresentativeId === null) !== (disposition === 'exit')
        )
          throw new RangeError(
            'Policy alternative may not change outcome disposition or reuse an ID',
          );
        seen.add(alternative.id);
      }
      return { repId: rep.id, outcomeId: outcome.id, alternatives: outcome.alternatives };
    });
  });
  const policyCount = slots.reduce((x, s) => x * BigInt(s.alternatives.length), 1n);
  if (policyCount > BigInt(r.maxPolicies))
    return {
      status: 'policy-budget-exhausted' as const,
      requiredPolicies: policyCount.toString(),
      examined: 0,
      optimum: null,
    };
  // Conservative deterministic census of worst repair/layout operations and
  // dense rational elimination per policy, before entering the census.
  const n = r.representatives.length;
  const perPolicyWork =
    4 * n * n * n +
    slots.reduce(
      (v, s) => v + 4 * r.qubits * (1 + Math.max(...s.alternatives.map((x) => x.repair.length))),
      0,
    );
  const requiredWork = policyCount * BigInt(perPolicyWork);
  if (requiredWork > BigInt(r.maxWork))
    return {
      status: 'work-budget-exhausted' as const,
      requiredPolicies: policyCount.toString(),
      requiredWork: requiredWork.toString(),
      examined: 0,
      optimum: null,
    };
  let examined = 0,
    absorbing = 0,
    eligible = 0;
  type Reward = ReturnType<typeof evaluateDynamicLoopMappingReward>;
  type Winner = {
    report: Reward;
    selection: Array<{ representativeId: string; outcomeId: string; alternativeId: string }>;
    cost: { n: bigint; d: bigint };
  };
  let winner: Winner | null = null;
  const compare = (x: { n: bigint; d: bigint }, y: { n: bigint; d: bigint }) =>
    x.n * y.d - y.n * x.d;
  for (let k = 0; k < Number(policyCount); k++) {
    let code = k;
    const chosen = slots.map((s) => {
      const i = code % s.alternatives.length;
      code = Math.floor(code / s.alternatives.length);
      return s.alternatives[i]!;
    });
    let cursor = 0;
    const reps = r.representatives.map((rep) => ({
      ...rep,
      outcomes: rep.outcomes.map((outcome) => {
        const alternative = chosen[cursor++]!;
        return {
          id: outcome.id,
          probability: outcome.probability,
          bodyOutputLayout: outcome.bodyOutputLayout,
          nextRepresentativeId: alternative.nextRepresentativeId,
          repair: alternative.repair,
        };
      }),
    }));
    const report = evaluateDynamicLoopMappingReward({ ...r, representatives: reps });
    examined++;
    if (report.status !== 'exact-absorbing-reward') continue;
    absorbing++;
    const iterations = a.f(
      BigInt(report.expected.iterations.numerator),
      BigInt(report.expected.iterations.denominator),
    );
    if (
      cap !== undefined &&
      compare(iterations, a.f(BigInt(cap.numerator), BigInt(cap.denominator))) > 0n
    )
      continue;
    eligible++;
    const cost = a.f(
      BigInt(report.expected.swaps.numerator),
      BigInt(report.expected.swaps.denominator),
    );
    if (winner === null || compare(cost, winner.cost) < 0n)
      winner = {
        report,
        cost,
        selection: slots.map((s, i) => ({
          representativeId: s.repId,
          outcomeId: s.outcomeId,
          alternativeId: chosen[i]!.id,
        })),
      };
  }
  const common = {
    requiredPolicies: policyCount.toString(),
    requiredWork: requiredWork.toString(),
    examined,
    absorbing,
    eligible,
    scope:
      'finite-declared-deterministic-stationary-routing-policies-not-program-or-hardware' as const,
  };
  if (winner === null)
    return { ...common, status: 'no-eligible-absorbing-policy' as const, optimum: null };
  return {
    ...common,
    status: 'optimal-declared-policy' as const,
    optimum: { report: winner.report, selection: winner.selection },
  };
}
