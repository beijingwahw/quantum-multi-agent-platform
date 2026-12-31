import {
  evaluateCssFiniteJointFaultMemory,
  type CssFiniteJointFaultMemoryRequest,
} from './css-finite-joint-fault-memory.js';
import { verifyCssFiniteJointFaultMemory } from './css-finite-joint-fault-memory-replay.js';
import { parseExactProbabilityFraction } from './exact-probability.js';
export interface CssFiniteJointMitigationPortfolioRequest extends CssFiniteJointFaultMemoryRequest {
  readonly options: ReadonlyArray<{ readonly locationId: string; readonly declaredCost: number }>;
  readonly maximumCost: number;
  readonly targetFailure: { readonly numerator: string; readonly denominator: string };
  readonly failureCriterion: 'terminal-marginal' | 'first-passage';
  readonly maxEvaluations: number;
  readonly maxMemoryReplayTransitions: number;
  readonly maxTotalReplayReservation: number;
}
/** Exact finite portfolio over explicitly named hypothetical identity
 * interventions and declared integer costs. Enumerate every affordable
 * subset: parity cancellation makes greedy monotonic assumptions unsound. */
export function selectCssFiniteJointMitigationPortfolio(
  input: CssFiniteJointMitigationPortfolioRequest,
) {
  const r = structuredClone(input),
    scope =
      'complete-finite-affordable-joint-fault-intervention-menu-minimum-declared-cost' as const;
  const ids = new Set(r.distribution.locations.map((x) => x.id)),
    criterion = (x: unknown) => x === 'terminal-marginal' || x === 'first-passage';
  if (r.subsequentDistributions !== undefined)
    throw new RangeError(
      'This matched intervention currently requires a stationary original joint fault law',
    );
  if (
    r.options.length < 1 ||
    r.options.length > 12 ||
    new Set(r.options.map((x) => x.locationId)).size !== r.options.length ||
    r.options.some(
      (x) => !ids.has(x.locationId) || !Number.isSafeInteger(x.declaredCost) || x.declaredCost < 0,
    ) ||
    !Number.isSafeInteger(r.maximumCost) ||
    r.maximumCost < 0 ||
    !criterion(r.failureCriterion) ||
    !Number.isSafeInteger(r.maxEvaluations) ||
    r.maxEvaluations < 1 ||
    r.maxEvaluations > 4096 ||
    !Number.isSafeInteger(r.maxMemoryReplayTransitions) ||
    r.maxMemoryReplayTransitions < 1 ||
    r.maxMemoryReplayTransitions > 2_000_000 ||
    !Number.isSafeInteger(r.maxTotalReplayReservation) ||
    r.maxTotalReplayReservation < 1
  )
    throw new RangeError('Invalid bounded joint mitigation portfolio');
  const target = parseExactProbabilityFraction(
      r.targetFailure.numerator,
      r.targetFailure.denominator,
      r.memory.maxIntegerBits,
    ),
    plans: Array<{ ids: string[]; cost: bigint }> = [];
  for (let mask = 0; mask < 2 ** r.options.length; mask++) {
    const chosen = r.options.filter((_, i) => (mask & (1 << i)) !== 0),
      cost = chosen.reduce((s, x) => s + BigInt(x.declaredCost), 0n);
    if (cost <= BigInt(r.maximumCost)) plans.push({ ids: chosen.map((x) => x.locationId), cost });
  }
  if (
    plans.length > r.maxEvaluations ||
    plans.length * r.maxMemoryReplayTransitions > r.maxTotalReplayReservation
  )
    return { status: 'portfolio-work-budget-exhausted' as const, scope, certificate: null };
  const rows = [];
  let selected: {
    ids: string[];
    cost: bigint;
    failure: ReturnType<typeof parseExactProbabilityFraction>;
  } | null = null;
  for (const plan of plans) {
    const chosen = new Set(plan.ids),
      distribution = {
        ...r.distribution,
        locations: r.distribution.locations.map((l) =>
          chosen.has(l.id)
            ? {
                id: l.id,
                denominator: '1',
                outcomes: [
                  {
                    data: '0'.repeat(r.distribution.qubits),
                    syndrome: '0'.repeat(r.distribution.checks),
                    numerator: '1',
                  },
                ],
              }
            : l,
        ),
      };
    const request = {
      distribution,
      memory: r.memory,
      maxJointReplayWork: r.maxJointReplayWork,
      ...(r.distributionAlgorithm === undefined
        ? {}
        : { distributionAlgorithm: r.distributionAlgorithm }),
    };
    const p = evaluateCssFiniteJointFaultMemory(request);
    if (
      p.certificate === null ||
      verifyCssFiniteJointFaultMemory(request, p, r.maxMemoryReplayTransitions).certificate === null
    )
      return { status: 'portfolio-incomplete' as const, scope, certificate: null };
    const last = p.certificate.rounds.at(-1)!,
      fraction =
        r.failureCriterion === 'first-passage'
          ? last.firstPassageTerminalFailure
          : last.logicalFailure;
    const failure = parseExactProbabilityFraction(
        fraction.numerator,
        fraction.denominator,
        r.memory.maxIntegerBits,
      ),
      admitted = failure.p * target.q <= target.p * failure.q;
    rows.push({
      locationIds: plan.ids,
      declaredCost: plan.cost.toString(),
      modelDigest: p.certificate.modelDigest,
      terminalFailure: last.logicalFailure,
      firstPassageFailure: last.firstPassageTerminalFailure,
      admitted,
    });
    if (
      admitted &&
      (selected === null ||
        plan.cost < selected.cost ||
        (plan.cost === selected.cost &&
          failure.p * selected.failure.q < selected.failure.p * failure.q))
    )
      selected = { ids: plan.ids, cost: plan.cost, failure };
  }
  return {
    status:
      selected === null
        ? ('no-affordable-subset-under-target' as const)
        : ('certified-minimum-declared-cost' as const),
    scope,
    certificate: {
      selectedLocationIds: selected?.ids ?? null,
      selectedCost: selected?.cost.toString() ?? null,
      failureCriterion: r.failureCriterion,
      rows,
      familyThresholdClaimAllowed: false as const,
    },
  };
}
