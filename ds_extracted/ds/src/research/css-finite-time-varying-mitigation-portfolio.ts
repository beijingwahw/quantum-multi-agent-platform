import {
  evaluateCssFiniteJointFaultMemory,
  type CssFiniteJointFaultMemoryRequest,
} from './css-finite-joint-fault-memory.js';
import { verifyCssFiniteJointFaultMemory } from './css-finite-joint-fault-memory-replay.js';
import { parseExactProbabilityFraction } from './exact-probability.js';
export interface CssFiniteTimeVaryingMitigationPortfolioRequest extends CssFiniteJointFaultMemoryRequest {
  readonly options: ReadonlyArray<{
    readonly round: number;
    readonly locationId: string;
    readonly declaredCost: number;
  }>;
  readonly maximumCost: number;
  readonly targetFailure: { readonly numerator: string; readonly denominator: string };
  readonly failureCriterion: 'terminal-marginal' | 'first-passage';
  readonly maxEvaluations: number;
  readonly maxMemoryReplayTransitions: number;
  readonly maxTotalReplayReservation: number;
}
/** Complete affordable round/location intervention menu. Interventions act
 * on explicitly named chronological locations only; they do not silently
 * change a repeated location in every round. Every sequence is replayed. */
export function selectCssFiniteTimeVaryingMitigationPortfolio(
  input: CssFiniteTimeVaryingMitigationPortfolioRequest,
) {
  const r = structuredClone(input),
    scope =
      'complete-finite-chronological-round-location-intervention-minimum-declared-cost' as const,
    criterion = (x: unknown) => x === 'terminal-marginal' || x === 'first-passage';
  if (!Number.isSafeInteger(r.memory.rounds) || r.memory.rounds < 1 || r.memory.rounds > 64)
    throw new RangeError('Invalid temporal intervention round population');
  const sequence =
    r.subsequentDistributions === undefined
      ? Array.from({ length: r.memory.rounds }, () => r.distribution)
      : [r.distribution, ...r.subsequentDistributions];
  if (sequence.length !== r.memory.rounds)
    throw new RangeError('Invalid temporal intervention law chronology');
  const key = (round: number, id: string) => JSON.stringify([round, id]),
    seen = new Set<string>();
  if (
    r.options.length < 1 ||
    r.options.length > 12 ||
    r.options.some((x) => {
      if (
        !Number.isSafeInteger(x.round) ||
        x.round < 1 ||
        x.round > sequence.length ||
        !sequence[x.round - 1]!.locations.some((l) => l.id === x.locationId) ||
        !Number.isSafeInteger(x.declaredCost) ||
        x.declaredCost < 0 ||
        seen.has(key(x.round, x.locationId))
      )
        return true;
      seen.add(key(x.round, x.locationId));
      return false;
    }) ||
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
    throw new RangeError('Invalid bounded round/location intervention portfolio');
  const target = parseExactProbabilityFraction(
      r.targetFailure.numerator,
      r.targetFailure.denominator,
      r.memory.maxIntegerBits,
    ),
    plans: Array<{ chosen: typeof r.options; cost: bigint }> = [];
  for (let mask = 0; mask < 2 ** r.options.length; mask++) {
    const chosen = r.options.filter((_, i) => (mask & (1 << i)) !== 0),
      cost = chosen.reduce((s, x) => s + BigInt(x.declaredCost), 0n);
    if (cost <= BigInt(r.maximumCost)) plans.push({ chosen, cost });
  }
  if (
    plans.length > r.maxEvaluations ||
    plans.length * r.maxMemoryReplayTransitions > r.maxTotalReplayReservation
  )
    return { status: 'portfolio-work-budget-exhausted' as const, scope, certificate: null };
  let selected: {
    chosen: typeof r.options;
    cost: bigint;
    failure: ReturnType<typeof parseExactProbabilityFraction>;
  } | null = null;
  const rows = [];
  for (const plan of plans) {
    const chosen = new Set(plan.chosen.map((x) => key(x.round, x.locationId)));
    const laws = sequence.map((d, i) => ({
      ...d,
      locations: d.locations.map((l) =>
        chosen.has(key(i + 1, l.id))
          ? {
              id: l.id,
              denominator: '1',
              outcomes: [
                { data: '0'.repeat(d.qubits), syndrome: '0'.repeat(d.checks), numerator: '1' },
              ],
            }
          : l,
      ),
    }));
    const req = { ...r, distribution: laws[0]!, subsequentDistributions: laws.slice(1) };
    const p = evaluateCssFiniteJointFaultMemory(req);
    if (
      p.certificate === null ||
      verifyCssFiniteJointFaultMemory(req, p, r.maxMemoryReplayTransitions).certificate === null
    )
      return { status: 'portfolio-incomplete' as const, scope, certificate: null };
    const last = p.certificate.rounds.at(-1)!,
      fraction =
        r.failureCriterion === 'first-passage'
          ? last.firstPassageTerminalFailure
          : last.logicalFailure,
      failure = parseExactProbabilityFraction(
        fraction.numerator,
        fraction.denominator,
        r.memory.maxIntegerBits,
      ),
      admitted = failure.p * target.q <= target.p * failure.q;
    rows.push({
      interventions: plan.chosen,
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
      selected = { chosen: plan.chosen, cost: plan.cost, failure };
  }
  return {
    status:
      selected === null
        ? ('no-affordable-subset-under-target' as const)
        : ('certified-minimum-declared-cost' as const),
    scope,
    certificate: {
      selectedInterventions: selected?.chosen ?? null,
      selectedCost: selected?.cost.toString() ?? null,
      failureCriterion: r.failureCriterion,
      rows,
      familyThresholdClaimAllowed: false as const,
    },
  };
}
