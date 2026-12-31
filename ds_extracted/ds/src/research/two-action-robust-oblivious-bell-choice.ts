import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
type Fraction = { readonly numerator: number | string; readonly denominator: number | string };
export interface TwoActionRobustObliviousBellChoiceRequest {
  readonly actions: readonly [
    { readonly id: string; readonly ticks: number; readonly physicalQubits: number },
    { readonly id: string; readonly ticks: number; readonly physicalQubits: number },
  ];
  readonly scenarios: ReadonlyArray<{
    readonly id: string;
    readonly successByAction: readonly [Fraction, Fraction];
  }>;
  readonly maximumTicks: number;
  readonly maximumQubitTicks: number;
  readonly maximumPhysicalQubits: number;
  /** Whether an unknown scenario can condition its choice on the internal
   * random ticket. No known scenario distribution is assumed. */
  readonly scenarioSelection: 'oblivious-to-random-ticket' | 'can-observe-random-ticket';
  readonly maxRationalBits: number;
}
/** Exact two-action maximin success with a common first observation.
 * Every branch must be individually resource admissible. Randomization
 * helps against an oblivious scenario, not one that observes its ticket. */
export function optimizeTwoActionRobustBellChoice(
  input: TwoActionRobustObliviousBellChoiceRequest,
) {
  const r = structuredClone(input),
    scope = 'finite-two-action-Bell-maximin-conditional-success-oblivious-vs-ticket-aware' as const;
  const safe = (x: number, min: number, max = Number.MAX_SAFE_INTEGER) =>
      Number.isSafeInteger(x) && x >= min && x <= max,
    id = (x: string) => typeof x === 'string' && x.trim().length > 0;
  if (
    !Object.is(r.actions.length, 2) ||
    new Set(r.actions.map((x) => x.id)).size !== 2 ||
    r.actions.some((x) => !id(x.id) || !safe(x.ticks, 1) || !safe(x.physicalQubits, 1)) ||
    !safe(r.scenarios.length, 1, 128) ||
    new Set(r.scenarios.map((x) => x.id)).size !== r.scenarios.length ||
    r.scenarios.some((x) => !id(x.id) || !Object.is(x.successByAction.length, 2)) ||
    !safe(r.maximumTicks, 0) ||
    !safe(r.maximumQubitTicks, 0) ||
    !safe(r.maximumPhysicalQubits, 0) ||
    !['oblivious-to-random-ticket', 'can-observe-random-ticket'].includes(r.scenarioSelection)
  )
    throw new RangeError('Invalid declared two-action Bell choice model');
  const a = boundedComplexRational(r.maxRationalBits),
    zero = a.f(0n),
    one = a.f(1n),
    f = (x: Fraction) =>
      a.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    cmp = (x: SignedRational, y: SignedRational) => a.sub(x, y).n,
    min = (x: SignedRational, y: SignedRational) => (cmp(x, y) <= 0n ? x : y);
  const lines = r.scenarios.map((s) => {
    const l = f(s.successByAction[0]),
      right = f(s.successByAction[1]);
    if ([l, right].some((x) => x.n < 0n || x.n > x.d))
      throw new RangeError('Original scenario success outside unit interval');
    return { id: s.id, l, right, slope: a.sub(l, right) };
  });
  const admissible = r.actions.map(
    (x) =>
      x.ticks <= r.maximumTicks &&
      x.physicalQubits <= r.maximumPhysicalQubits &&
      BigInt(x.ticks) * BigInt(x.physicalQubits) <= BigInt(r.maximumQubitTicks),
  );
  if (admissible.every((x) => !x))
    return {
      status: 'no-pathwise-resource-admissible-Bell-action' as const,
      scope,
      certificate: null,
    };
  const value = (w: SignedRational) => lines.map((s) => a.add(s.right, a.mul(s.slope, w))),
    worst = (w: SignedRational) => value(w).reduce(min, one);
  const deterministic = r.actions.map((x, i) => ({
    id: x.id,
    admissible: admissible[i]!,
    guarantee: admissible[i] ? serializeSignedRational(worst(i === 0 ? one : zero)) : null,
  }));
  const deterministicWeight =
      admissible[0] && (!admissible[1] || cmp(worst(one), worst(zero)) >= 0n) ? one : zero,
    deterministicValue = worst(deterministicWeight);
  const points: SignedRational[] = [];
  if (admissible[0]) points.push(one);
  if (admissible[1]) points.push(zero);
  if (admissible.every(Boolean)) {
    for (let i = 0; i < lines.length; i++)
      for (let j = i + 1; j < lines.length; j++) {
        const x = lines[i]!,
          y = lines[j]!,
          den = a.sub(x.slope, y.slope),
          num = a.sub(y.right, x.right);
        if (den.n === 0n) continue;
        const w = den.n > 0n ? a.scale(num, den.d, den.n) : a.scale(num, -den.d, -den.n);
        if (w.n >= 0n && w.n <= w.d) points.push(w);
      }
  }
  let bestWeight = deterministicWeight,
    best = deterministicValue;
  for (const w of points) {
    const v = worst(w);
    if (cmp(v, best) > 0n || (cmp(v, best) === 0n && cmp(w, bestWeight) > 0n)) {
      bestWeight = w;
      best = v;
    }
  }
  const active = lines.filter((s, i) => cmp(value(bestWeight)[i]!, best) === 0n),
    activeUpperWitness = [];
  if (admissible.every(Boolean)) {
    if (bestWeight.n === 0n) {
      const s = active.find((s) => s.slope.n <= 0n);
      if (!s) throw new Error('Missing robust endpoint supporting scenario');
      activeUpperWitness.push(s.id);
    } else if (bestWeight.n === bestWeight.d) {
      const s = active.find((s) => s.slope.n >= 0n);
      if (!s) throw new Error('Missing robust endpoint supporting scenario');
      activeUpperWitness.push(s.id);
    } else {
      const left = active.find((s) => s.slope.n <= 0n),
        right = active.find((s) => s.slope.n >= 0n);
      if (!left || !right) throw new Error('Missing robust interior supporting scenarios');
      activeUpperWitness.push(left.id, right.id);
    }
  }
  const selectedWeight =
      r.scenarioSelection === 'oblivious-to-random-ticket' ? bestWeight : deterministicWeight,
    selectedValue =
      r.scenarioSelection === 'oblivious-to-random-ticket' ? best : deterministicValue;
  return {
    status: 'certified-two-action-robust-Bell-choice' as const,
    scope,
    certificate: {
      deterministic,
      obliviousOptimalFirstActionProbability: serializeSignedRational(bestWeight),
      obliviousWorstScenarioGuarantee: serializeSignedRational(best),
      ticketAwareOptimalFirstActionProbability: serializeSignedRational(deterministicWeight),
      ticketAwareWorstScenarioGuarantee: serializeSignedRational(deterministicValue),
      selectedFirstActionProbability: serializeSignedRational(selectedWeight),
      selectedWorstScenarioGuarantee: serializeSignedRational(selectedValue),
      obliviousSupportingScenarioIds: activeUpperWitness,
      hardResourceCapsApplyToEveryUsedAction: true as const,
      scenarioDistributionKnown: false as const,
      physicalSuccessProbabilityEstablished: false as const,
      hardwareExecuted: false as const,
    },
  };
}
