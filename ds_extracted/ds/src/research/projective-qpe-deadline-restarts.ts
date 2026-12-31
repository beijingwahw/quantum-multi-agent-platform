import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import {
  evaluateProjectiveQpeCost,
  type ProjectiveQpeRequest,
} from './projective-qpe-cost-ledger.js';
export interface ProjectiveQpeDeadlineRestartsRequest {
  readonly ledger: ProjectiveQpeRequest;
  readonly deadlineTicks: number;
  readonly maximumAttempts: number;
  readonly maximumWork: number;
  readonly minimumJointSuccess: { readonly numerator: string; readonly denominator: string };
}
/** Exact bounded IID restart probability accounting for rejected filter prefixes
 * and unqualified final readout. Resource times are declared deterministic ticks. */
export function certifyProjectiveQpeDeadlineRestarts(input: ProjectiveQpeDeadlineRestartsRequest) {
  const r = structuredClone(input),
    l = r.ledger,
    scope = 'exact-declared-projective-QPE-finite-IID-restart-deadline' as const,
    safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b;
  if (
    !safe(r.deadlineTicks, 1, 100000) ||
    !safe(r.maximumAttempts, 1, 100000) ||
    !safe(r.maximumWork, 1, 100000000)
  )
    throw new RangeError('Invalid QPE finite deadline restart caps');
  const ledger = evaluateProjectiveQpeCost(l),
    A = boundedComplexRational(l.maxRationalBits),
    zero = A.f(0n),
    one = A.f(1n),
    f = (x: { numerator: string; denominator: string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    target = f(r.minimumJointSuccess),
    cmp = (x: SignedRational, y: SignedRational) => x.n * y.d - y.n * x.d;
  if (target.n < 0n || target.n > target.d)
    throw new RangeError('Invalid QPE finite deadline success target');
  if (
    BigInt(r.maximumAttempts) * BigInt(r.deadlineTicks + 1) * BigInt(l.filters.length + 2) >
    BigInt(r.maximumWork)
  )
    return { status: 'projective-QPE-deadline-work-withheld' as const, scope, certificate: null };
  try {
    let masses = l.levels.map((x) => f(x.initialMass)),
      ticks = l.preparation.ticks,
      arrival = one;
    const failures: Array<{ ticks: number; mass: SignedRational; stageId: string }> = [];
    for (const filter of l.filters) {
      if (!Number.isSafeInteger(ticks + filter.resources.ticks))
        throw new RangeError('QPE attempt ticks overflow');
      ticks += filter.resources.ticks;
      const survival = new Map(filter.survival.map((x) => [x.levelId, f(x.probability)]));
      masses = masses.map((mass, i) => A.mul(mass, survival.get(l.levels[i]!.id)!));
      const after = masses.reduce(A.add, zero);
      failures.push({ ticks, mass: A.sub(arrival, after), stageId: filter.id });
      arrival = after;
    }
    if (!Number.isSafeInteger(ticks + l.phaseEstimation.ticks))
      throw new RangeError('QPE attempt ticks overflow');
    ticks += l.phaseEstimation.ticks;
    const qualified = masses.reduce(
      (s, x, i) =>
        A.add(s, l.levels[i]!.target ? A.mul(x, f(l.levels[i]!.qpeTargetReadout)) : zero),
      zero,
    );
    failures.push({
      ticks,
      mass: A.sub(arrival, qualified),
      stageId: 'phase-estimation-unqualified',
    });
    if (
      cmp(
        A.add(
          failures.reduce((s, x) => A.add(s, x.mass), zero),
          qualified,
        ),
        one,
      ) !== 0n
    )
      throw new Error('Complete attempt probability invariant');
    const arrivalByTick = new Map<number, SignedRational>([[0, one]]),
      byAttempt = [];
    let active = arrivalByTick,
      success = zero;
    for (let attempt = 1; attempt <= r.maximumAttempts; attempt++) {
      const next = new Map<number, SignedRational>();
      let accepted = zero;
      for (const [t, mass] of active) {
        if (ticks <= r.deadlineTicks - t) accepted = A.add(accepted, A.mul(mass, qualified));
        for (const failure of failures) {
          if (failure.ticks > r.deadlineTicks - t || failure.mass.n === 0n) continue;
          const dest = t + failure.ticks;
          next.set(dest, A.add(next.get(dest) ?? zero, A.mul(mass, failure.mass)));
        }
      }
      success = A.add(success, accepted);
      byAttempt.push({
        attempt,
        qualifiedWithinDeadline: serializeSignedRational(accepted),
        cumulativeQualifiedSuccess: serializeSignedRational(success),
      });
      active = next;
      if (active.size === 0) break;
    }
    return {
      status: 'certified-projective-QPE-finite-deadline-success' as const,
      scope,
      certificate: {
        ledger,
        attemptQualifiedTicks: ticks,
        attemptQualifiedProbability: serializeSignedRational(qualified),
        attemptFailures: failures.map((x) => ({
          ticks: x.ticks,
          stageId: x.stageId,
          probability: serializeSignedRational(x.mass),
        })),
        byAttempt,
        successWithinDeadline: serializeSignedRational(success),
        minimumJointSuccessEstablished: cmp(success, target) >= 0n,
        independentStationaryRestartsRequired: true as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'projective-QPE-deadline-integer-budget-withheld' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
