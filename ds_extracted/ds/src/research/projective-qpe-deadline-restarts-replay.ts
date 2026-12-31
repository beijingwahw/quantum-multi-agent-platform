import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import { evaluateProjectiveQpeCost } from './projective-qpe-cost-ledger.js';
import type {
  ProjectiveQpeDeadlineRestartsRequest,
  certifyProjectiveQpeDeadlineRestarts,
} from './projective-qpe-deadline-restarts.js';
export type ProjectiveQpeDeadlineRestartsReport = ReturnType<
  typeof certifyProjectiveQpeDeadlineRestarts
>;
/** Independently derive per-level first rejection masses and a backward
 * time/remaining-attempt recurrence rather than forward elapsed-time propagation. */
export function verifyProjectiveQpeDeadlineRestarts(
  input: ProjectiveQpeDeadlineRestartsRequest,
  claimed: ProjectiveQpeDeadlineRestartsReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    l = r.ledger,
    safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b;
  if (
    !safe(r.deadlineTicks, 1, 100000) ||
    !safe(r.maximumAttempts, 1, 100000) ||
    !safe(r.maximumWork, 1, 100000000)
  )
    throw new RangeError('Invalid QPE deadline replay caps');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    A = boundedComplexRational(l.maxRationalBits),
    zero = A.f(0n),
    one = A.f(1n),
    f = (x: { numerator: string; denominator: string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    target = f(r.minimumJointSuccess),
    cmp = (x: SignedRational, y: SignedRational) => x.n * y.d - y.n * x.d,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (target.n < 0n || target.n > target.d)
    throw new RangeError('Invalid QPE deadline replay target');
  if (
    BigInt(r.maximumAttempts) * BigInt(r.deadlineTicks + 1) * BigInt(l.filters.length + 2) >
    BigInt(r.maximumWork)
  )
    return mismatch('claimed proof exceeds declared work');
  try {
    const ledger = evaluateProjectiveQpeCost(l);
    if (JSON.stringify(ledger) !== JSON.stringify(c.ledger))
      return mismatch('declared attempt ledger differs');
    let ticks = l.preparation.ticks,
      qualified = zero,
      unqualified = zero;
    const failures = l.filters.map((x) => {
      ticks += x.resources.ticks;
      if (!Number.isSafeInteger(ticks)) throw new RangeError('QPE attempt ticks overflow');
      return { ticks, stageId: x.id, mass: zero };
    });
    ticks += l.phaseEstimation.ticks;
    if (!Number.isSafeInteger(ticks)) throw new RangeError('QPE attempt ticks overflow');
    for (const level of l.levels) {
      let reached = f(level.initialMass);
      for (const [i, filter] of l.filters.entries()) {
        const survival = f(filter.survival.find((x) => x.levelId === level.id)!.probability);
        failures[i]!.mass = A.add(failures[i]!.mass, A.mul(reached, A.sub(one, survival)));
        reached = A.mul(reached, survival);
      }
      const q = level.target ? f(level.qpeTargetReadout) : zero;
      qualified = A.add(qualified, A.mul(reached, q));
      unqualified = A.add(unqualified, A.mul(reached, A.sub(one, q)));
    }
    failures.push({ ticks, stageId: 'phase-estimation-unqualified', mass: unqualified });
    const shortest = Math.min(...failures.filter((x) => x.mass.n > 0n).map((x) => x.ticks)),
      attempts = Math.min(
        r.maximumAttempts,
        Number.isFinite(shortest) ? Math.floor(r.deadlineTicks / shortest) + 1 : 1,
      ),
      byAttempt = [];
    let previous = Array<SignedRational>(r.deadlineTicks + 1).fill(zero);
    for (let a = 1; a <= attempts; a++) {
      const next = Array.from({ length: r.deadlineTicks + 1 }, (_, t) =>
        failures.reduce(
          (sum, x) => (x.ticks <= t ? A.add(sum, A.mul(x.mass, previous[t - x.ticks]!)) : sum),
          t >= ticks ? qualified : zero,
        ),
      );
      const value = next[r.deadlineTicks]!,
        added = A.sub(value, previous[r.deadlineTicks]!);
      byAttempt.push({
        attempt: a,
        qualifiedWithinDeadline: serializeSignedRational(added),
        cumulativeQualifiedSuccess: serializeSignedRational(value),
      });
      previous = next;
    }
    const success = previous[r.deadlineTicks]!;
    if (
      JSON.stringify([
        p.status,
        p.scope,
        c.attemptQualifiedTicks,
        c.attemptQualifiedProbability,
        c.attemptFailures,
        c.byAttempt,
        c.successWithinDeadline,
        c.minimumJointSuccessEstablished,
        c.independentStationaryRestartsRequired,
        c.hardwareExecuted,
      ]) !==
      JSON.stringify([
        'certified-projective-QPE-finite-deadline-success',
        'exact-declared-projective-QPE-finite-IID-restart-deadline',
        ticks,
        serializeSignedRational(qualified),
        failures.map((x) => ({
          ticks: x.ticks,
          stageId: x.stageId,
          probability: serializeSignedRational(x.mass),
        })),
        byAttempt,
        serializeSignedRational(success),
        cmp(success, target) >= 0n,
        true,
        false,
      ])
    )
      return mismatch('finite restart probability or deadline semantics differs');
    return {
      status: 'verified-projective-QPE-finite-deadline-success' as const,
      certificate: {
        successWithinDeadline: serializeSignedRational(success),
        minimumJointSuccessEstablished: cmp(success, target) >= 0n,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'projective-QPE-deadline-replay-integer-budget-withheld' as const,
        certificate: null,
      };
    throw e;
  }
}
