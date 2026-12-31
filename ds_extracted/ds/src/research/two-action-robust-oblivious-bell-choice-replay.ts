import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import type {
  TwoActionRobustObliviousBellChoiceRequest,
  optimizeTwoActionRobustBellChoice,
} from './two-action-robust-oblivious-bell-choice.js';
export type TwoActionRobustBellChoiceReport = ReturnType<typeof optimizeTwoActionRobustBellChoice>;
/** Verify active supporting scenario lines, rather than enumerating
 * intersections. On either side of the claimed optimum at least one
 * supporting line cannot increase; endpoints require one such line. */
export function verifyTwoActionRobustBellChoice(
  input: TwoActionRobustObliviousBellChoiceRequest,
  claimed: TwoActionRobustBellChoiceReport,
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
      return mismatch('Original declared two-action success or resource model invalid');
    const a = boundedComplexRational(r.maxRationalBits),
      zero = a.f(0n),
      one = a.f(1n),
      f = (v: { numerator: number | string; denominator: number | string }) =>
        a.pc({ realNumerator: v.numerator, imaginaryNumerator: 0, denominator: v.denominator }).re,
      min = (x: SignedRational, y: SignedRational) => (a.sub(x, y).n <= 0n ? x : y);
    const lines = r.scenarios.map((s) => ({
      id: s.id,
      left: f(s.successByAction[0]),
      right: f(s.successByAction[1]),
    }));
    if (lines.some((s) => [s.left, s.right].some((v) => v.n < 0n || v.n > v.d)))
      return mismatch('Original conditional success not a probability');
    const admissible = r.actions.map(
        (x) =>
          x.ticks <= r.maximumTicks &&
          x.physicalQubits <= r.maximumPhysicalQubits &&
          BigInt(x.ticks) * BigInt(x.physicalQubits) <= BigInt(r.maximumQubitTicks),
      ),
      w = f(c.obliviousOptimalFirstActionProbability);
    if (w.n < 0n || w.n > w.d || (w.n > 0n && !admissible[0]) || (w.n < w.d && !admissible[1]))
      return mismatch(
        'Claimed common randomization violates original per-action hard resource cap',
      );
    const value = (line: (typeof lines)[number], w: SignedRational) =>
        a.add(a.mul(line.left, w), a.mul(line.right, a.sub(one, w))),
      worst = (w: SignedRational) => lines.map((s) => value(s, w)).reduce(min, one);
    const candidate = worst(w),
      detWeight =
        admissible[0] && (!admissible[1] || a.sub(worst(one), worst(zero)).n >= 0n) ? one : zero,
      det = worst(detWeight),
      deterministic = r.actions.map((x, i) => ({
        id: x.id,
        admissible: admissible[i]!,
        guarantee: admissible[i] ? serializeSignedRational(worst(i === 0 ? one : zero)) : null,
      }));
    const active = c.obliviousSupportingScenarioIds.map((id) => lines.find((x) => x.id === id));
    if (admissible.every(Boolean)) {
      if (active.some((s) => !s || a.sub(value(s, w), candidate).n !== 0n))
        return mismatch('Original robust supporting scenario not active');
      if (w.n === 0n) {
        if (active.length !== 1 || a.sub(active[0]!.left, active[0]!.right).n > 0n)
          return mismatch('Original left endpoint lacks supporting slope');
      } else if (w.n === w.d) {
        if (active.length !== 1 || a.sub(active[0]!.left, active[0]!.right).n < 0n)
          return mismatch('Original right endpoint lacks supporting slope');
      } else if (
        active.length !== 2 ||
        a.sub(active[0]!.left, active[0]!.right).n > 0n ||
        a.sub(active[1]!.left, active[1]!.right).n < 0n
      )
        return mismatch('Original interior optimum lacks opposite supporting slopes');
    } else if (active.length !== 0)
      return mismatch('Unexpected supporting scenario for fixed hard-admissible action');
    if (a.sub(candidate, det).n < 0n)
      return mismatch(
        'Claimed oblivious maximin is worse than original deterministic feasible action',
      );
    // Canonical tie-break prefers the largest w. Any feasible strictly larger
    // w with the same lower-envelope value implies this was not canonical.
    // A positive slope active line on the right does not block a plateau;
    // compute the exact largest feasible w satisfying all line >= candidate.
    let upper = admissible[0] ? one : zero;
    if (admissible[1])
      for (const line of lines) {
        const slope = a.sub(line.left, line.right);
        if (slope.n < 0n) {
          const numerator = a.sub(line.right, candidate);
          const bound = a.scale(numerator, slope.d, -slope.n);
          upper = min(upper, bound);
        }
      }
    if (a.sub(w, upper).n !== 0n)
      return mismatch('Original canonical maximum-weight tie-break differs');
    const selected = r.scenarioSelection === 'oblivious-to-random-ticket' ? w : detWeight,
      selectedValue = r.scenarioSelection === 'oblivious-to-random-ticket' ? candidate : det;
    if (
      !Object.is(p.status, 'certified-two-action-robust-Bell-choice') ||
      !Object.is(
        p.scope,
        'finite-two-action-Bell-maximin-conditional-success-oblivious-vs-ticket-aware',
      ) ||
      JSON.stringify([
        c.deterministic,
        c.obliviousOptimalFirstActionProbability,
        c.obliviousWorstScenarioGuarantee,
        c.ticketAwareOptimalFirstActionProbability,
        c.ticketAwareWorstScenarioGuarantee,
        c.selectedFirstActionProbability,
        c.selectedWorstScenarioGuarantee,
        c.hardResourceCapsApplyToEveryUsedAction,
        c.scenarioDistributionKnown,
        c.physicalSuccessProbabilityEstablished,
        c.hardwareExecuted,
      ]) !==
        JSON.stringify([
          deterministic,
          serializeSignedRational(w),
          serializeSignedRational(candidate),
          serializeSignedRational(detWeight),
          serializeSignedRational(det),
          serializeSignedRational(selected),
          serializeSignedRational(selectedValue),
          true,
          false,
          false,
          false,
        ])
    )
      return mismatch('Original robust conditional success guarantee or scope differs');
    return {
      status: 'verified-two-action-robust-Bell-choice' as const,
      certificate: {
        selectedFirstActionProbability: serializeSignedRational(selected),
        selectedWorstScenarioGuarantee: serializeSignedRational(selectedValue),
        obliviousWorstScenarioGuarantee: serializeSignedRational(candidate),
        ticketAwareWorstScenarioGuarantee: serializeSignedRational(det),
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
