import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import { verifyProjectiveQpeDeadlineFilterOptimization } from './projective-qpe-deadline-filter-optimization-replay.js';
import type {
  ProjectiveQpeAdaptiveRestartPolicyRequest,
  certifyProjectiveQpeAdaptiveRestartPolicy,
} from './projective-qpe-adaptive-restart-policy.js';
export type ProjectiveQpeAdaptiveRestartPolicyReport = ReturnType<
  typeof certifyProjectiveQpeAdaptiveRestartPolicy
>;
/** Verify every Bellman inequality and chosen action, then separately
 * propagate forward probability along the selected policy from the root. */
export function verifyProjectiveQpeAdaptiveRestartPolicy(
  input: ProjectiveQpeAdaptiveRestartPolicyRequest,
  claimed: ProjectiveQpeAdaptiveRestartPolicyReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    d = r.fixedPlanMenu.deadline,
    safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b;
  if (!safe(r.maximumPolicyWork, 1, 100000000) || !safe(r.maximumPolicyStates, 1, 1000000))
    throw new RangeError('Invalid QPE adaptive replay caps');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    v = verifyProjectiveQpeDeadlineFilterOptimization(r.fixedPlanMenu, c.fixedPlanProof),
    base = c.fixedPlanProof.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (
    !v.certificate ||
    Object.is(base, null) ||
    JSON.stringify(v) !== JSON.stringify(c.independentFixedPlanReplay)
  )
    return mismatch('fixed declared action menu proof differs');
  const A = boundedComplexRational(d.ledger.maxRationalBits),
    zero = A.f(0n),
    one = A.f(1n),
    f = (x: { numerator: string; denominator: string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    cmp = (x: SignedRational, y: SignedRational) => x.n * y.d - y.n * x.d,
    states = BigInt(d.maximumAttempts) * BigInt(d.deadlineTicks + 1);
  if (
    states > BigInt(r.maximumPolicyStates) ||
    states *
      base.rows.reduce(
        (sum, row) => sum + BigInt(row.proof.certificate.attemptFailures.length + 1),
        0n,
      ) >
      BigInt(r.maximumPolicyWork) ||
    c.table.length !== d.maximumAttempts
  )
    return mismatch('policy replay population exceeds cap');
  try {
    const actions = base.rows.map((row) => {
        const x = row.proof.certificate;
        return {
          q: f(x.attemptQualifiedProbability),
          ticks: x.attemptQualifiedTicks,
          failures: x.attemptFailures.map((y) => ({ ticks: y.ticks, p: f(y.probability) })),
        };
      }),
      lookup = [Array<SignedRational>(d.deadlineTicks + 1).fill(zero)];
    for (const [i, row] of c.table.entries()) {
      const a = i + 1;
      if (
        row.remainingAttempts !== a ||
        row.values.length !== d.deadlineTicks + 1 ||
        row.selectedPlanIndices.length !== row.values.length
      )
        return mismatch('incomplete remaining-time policy row');
      const values = row.values.map(f);
      for (let t = 0; t <= d.deadlineTicks; t++) {
        const value = values[t]!,
          choice = row.selectedPlanIndices[t]!;
        if (!safe(choice, 0, actions.length - 1) || value.n < 0n || value.n > value.d)
          return mismatch('invalid policy value or choice');
        for (const [j, action] of actions.entries()) {
          let score = action.ticks <= t ? action.q : zero;
          for (const failure of action.failures)
            if (failure.ticks <= t)
              score = A.add(score, A.mul(failure.p, lookup[a - 1]![t - failure.ticks]!));
          const gap = cmp(value, score);
          if (gap < 0n || (j === choice && gap !== 0n) || (j < choice && gap === 0n))
            return mismatch('Bellman domination, selected equality or tie-break differs');
        }
      }
      lookup.push(values);
    }
    let active = new Map<number, SignedRational>([[d.deadlineTicks, one]]),
      success = zero;
    for (let a = d.maximumAttempts; a > 0; a--) {
      const next = new Map<number, SignedRational>();
      for (const [t, mass] of active) {
        const action = actions[c.table[a - 1]!.selectedPlanIndices[t]!]!;
        if (action.ticks <= t) success = A.add(success, A.mul(mass, action.q));
        for (const x of action.failures)
          if (x.ticks <= t && x.p.n > 0n) {
            const remaining = t - x.ticks;
            next.set(remaining, A.add(next.get(remaining) ?? zero, A.mul(mass, x.p)));
          }
      }
      active = next;
    }
    const fixed = f(v.certificate.maximumJointSuccess),
      target = f(d.minimumJointSuccess);
    if (
      cmp(success, lookup[d.maximumAttempts]![d.deadlineTicks]!) !== 0n ||
      cmp(success, fixed) < 0n ||
      JSON.stringify([
        p.status,
        p.scope,
        c.maximumJointSuccess,
        c.bestFixedPlanSuccess,
        c.minimumJointSuccessEstablished,
        c.strictAdaptiveImprovementEstablished,
        c.completeDeclaredStateDependentPolicyOptimalityEstablished,
        c.independentStationaryRestartsRequired,
        c.hardwareExecuted,
      ]) !==
        JSON.stringify([
          'certified-optimal-projective-QPE-adaptive-restart-policy',
          'exact-finite-IID-projective-QPE-adaptive-restart-policy',
          serializeSignedRational(success),
          serializeSignedRational(fixed),
          cmp(success, target) >= 0n,
          cmp(success, fixed) > 0n,
          true,
          true,
          false,
        ])
    )
      return mismatch('adaptive restart policy root guarantee differs');
    return {
      status: 'verified-optimal-projective-QPE-adaptive-restart-policy' as const,
      certificate: {
        maximumJointSuccess: serializeSignedRational(success),
        minimumJointSuccessEstablished: cmp(success, target) >= 0n,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'projective-QPE-adaptive-replay-integer-budget-withheld' as const,
        certificate: null,
      };
    throw e;
  }
}
