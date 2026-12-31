import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import { verifyProjectiveQpeDeadlineFilterOptimization } from './projective-qpe-deadline-filter-optimization-replay.js';
import type {
  ProjectiveQpeAdaptiveResourcePolicyRequest,
  certifyProjectiveQpeAdaptiveResourcePolicy,
} from './projective-qpe-adaptive-resource-policy.js';
export type ProjectiveQpeAdaptiveResourcePolicyReport = ReturnType<
  typeof certifyProjectiveQpeAdaptiveResourcePolicy
>;
/** Independent complete Bellman inequalities, exact chosen-action equality
 * and forward propagation with residual volume; every positive outcome of
 * every chosen action must fit its original remaining hard cap. */
export function verifyProjectiveQpeAdaptiveResourcePolicy(
  input: ProjectiveQpeAdaptiveResourcePolicyRequest,
  claimed: ProjectiveQpeAdaptiveResourcePolicyReport,
  maxIndependentWork: number,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    c = p.certificate,
    d = r.fixedPlanMenu.deadline,
    l = d.ledger;
  const mismatch = (reason: string) => ({
    status: 'proof-mismatch' as const,
    reason,
    certificate: null,
  });
  if (!c) return { status: 'producer-withheld' as const, certificate: null };
  const safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b;
  if (
    !safe(r.maximumQubitTicks, 0, 100000) ||
    !safe(r.maximumPolicyStates, 1, 1000000) ||
    !safe(r.maximumPolicyWork, 1, 100000000) ||
    !safe(maxIndependentWork, 1, 100000000) ||
    (r.maximumPeakPhysicalQubits !== undefined &&
      !safe(r.maximumPeakPhysicalQubits, 1, Number.MAX_SAFE_INTEGER))
  )
    return mismatch('Invalid original resource replay caps');
  const replay = verifyProjectiveQpeDeadlineFilterOptimization(r.fixedPlanMenu, c.fixedPlanProof),
    base = c.fixedPlanProof.certificate;
  if (
    !replay.certificate ||
    Object.is(base, null) ||
    JSON.stringify(replay) !== JSON.stringify(c.independentFixedPlanReplay)
  )
    return mismatch('Original complete fixed action menu proof differs');
  const eligible = base.rows.flatMap((row, index) =>
    r.maximumPeakPhysicalQubits === undefined ||
    row.proof.certificate.ledger.projected.peakPhysicalQubits <= r.maximumPeakPhysicalQubits
      ? [index]
      : [],
  );
  const states =
      BigInt(d.maximumAttempts) * BigInt(d.deadlineTicks + 1) * BigInt(r.maximumQubitTicks + 1),
    perState = eligible.reduce(
      (sum, index) => sum + BigInt(base.rows[index]!.proof.certificate.attemptFailures.length + 1),
      1n,
    ),
    work = states * perState + BigInt(base.rows.length);
  if (
    states > BigInt(r.maximumPolicyStates) ||
    work > BigInt(r.maximumPolicyWork) ||
    c.table.length !== d.maximumAttempts ||
    JSON.stringify(eligible) !== JSON.stringify(c.eligiblePlanIndices)
  )
    return mismatch('Original peak-admissible action or state population differs');
  const independent = 2n * states * perState + BigInt(base.rows.length);
  if (independent > BigInt(maxIndependentWork))
    return { status: 'independent-resource-policy-work-withheld' as const, certificate: null };
  try {
    const A = boundedComplexRational(l.maxRationalBits),
      zero = A.f(0n),
      one = A.f(1n),
      f = (x: { numerator: string; denominator: string }) =>
        A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
      cmp = (a: SignedRational, b: SignedRational) => a.n * b.d - b.n * a.d;
    const resources = (x: { ticks: number; physicalQubits: number }) =>
      BigInt(x.ticks) * BigInt(x.physicalQubits);
    const actions = new Map(
      eligible.map((index) => {
        const row = base.rows[index]!,
          x = row.proof.certificate;
        const volumeFor = (k: number) =>
          resources(l.preparation) +
          row.order.slice(0, k).reduce((sum, i) => sum + resources(l.filters[i]!.resources), 0n) +
          (k > row.order.length ? resources(l.phaseEstimation) : 0n);
        const full = volumeFor(row.order.length + 1),
          q = f(x.attemptQualifiedProbability);
        const failures = x.attemptFailures.map((z, i) => ({
          ticks: z.ticks,
          p: f(z.probability),
          volume: volumeFor(i + 1),
        }));
        const max = [
          ...(q.n > 0n ? [full] : []),
          ...failures.flatMap((z) => (z.p.n > 0n ? [z.volume] : [])),
        ].reduce((a, b) => (a > b ? a : b), 0n);
        return [index, { q, ticks: x.attemptQualifiedTicks, volume: full, failures, max }] as const;
      }),
    );
    if (
      JSON.stringify(c.actionMaximumQubitTicks) !==
      JSON.stringify(
        [...actions].map(([planIndex, x]) => ({ planIndex, maximumQubitTicks: String(x.max) })),
      )
    )
      return mismatch('Original positive-outcome action volume differs');
    const width = r.maximumQubitTicks + 1,
      grid = (d.deadlineTicks + 1) * width,
      at = (t: number, v: number) => t * width + v;
    const lookup = [Array<SignedRational>(grid).fill(zero)];
    for (let i = 0; i < c.table.length; i++) {
      const row = c.table[i]!,
        a = i + 1;
      if (
        row.remainingAttempts !== a ||
        row.values.length !== grid ||
        row.selectedPlanIndices.length !== grid
      )
        return mismatch('Incomplete exact time-volume policy table');
      const values = row.values.map(f);
      for (let t = 0; t <= d.deadlineTicks; t++)
        for (let v = 0; v <= r.maximumQubitTicks; v++) {
          const ix = at(t, v),
            value = values[ix]!,
            choice = row.selectedPlanIndices[ix];
          if (choice === undefined) return mismatch('Incomplete original action table');
          if (value.n < 0n || value.n > value.d)
            return mismatch('Invalid resource-policy probability');
          if (choice !== null) {
            const action = actions.get(choice);
            if (!action || action.max > BigInt(v) || value.n === 0n)
              return mismatch('Inadmissible hard-volume action or zero-value tie');
          } else if (value.n !== 0n) return mismatch('Stop action cannot claim positive success');
          for (const [j, action] of actions) {
            if (action.max > BigInt(v)) continue;
            let score = action.ticks <= t && action.volume <= BigInt(v) ? action.q : zero;
            for (const z of action.failures)
              if (z.p.n > 0n && z.ticks <= t && z.volume <= BigInt(v))
                score = A.add(
                  score,
                  A.mul(z.p, lookup[a - 1]![at(t - z.ticks, v - Number(z.volume))]!),
                );
            const gap = cmp(value, score);
            if (
              gap < 0n ||
              (j === choice && gap !== 0n) ||
              (choice !== null && j < choice && gap === 0n)
            )
              return mismatch('Hard-volume Bellman inequality, selected equality or tie differs');
          }
        }
      lookup.push(values);
    }
    let active = new Map<number, SignedRational>([[at(d.deadlineTicks, r.maximumQubitTicks), one]]),
      success = zero;
    for (let a = d.maximumAttempts; a > 0; a--) {
      const next = new Map<number, SignedRational>();
      for (const [ix, mass] of active) {
        const t = Math.floor(ix / width),
          v = ix % width,
          choice = c.table[a - 1]!.selectedPlanIndices[ix];
        if (choice === undefined) return mismatch('Missing original forward action');
        if (choice === null) continue;
        const action = actions.get(choice);
        if (!action || action.max > BigInt(v))
          return mismatch('Forward policy exceeded hard pathwise resource');
        if (action.ticks <= t && action.volume <= BigInt(v))
          success = A.add(success, A.mul(mass, action.q));
        for (const z of action.failures)
          if (z.p.n > 0n && z.ticks <= t) {
            if (z.volume > BigInt(v))
              return mismatch('Forward failure exceeded hard pathwise volume');
            const dest = at(t - z.ticks, v - Number(z.volume));
            next.set(dest, A.add(next.get(dest) ?? zero, A.mul(mass, z.p)));
          }
      }
      active = next;
    }
    const target = f(d.minimumJointSuccess);
    if (
      cmp(success, lookup[d.maximumAttempts]![at(d.deadlineTicks, r.maximumQubitTicks)]!) !== 0n ||
      !Object.is(p.status, 'certified-projective-QPE-pathwise-resource-restart-policy') ||
      !Object.is(p.scope, 'exact-finite-IID-projective-QPE-pathwise-resource-restart-policy') ||
      JSON.stringify([
        c.maximumJointSuccess,
        c.minimumJointSuccessEstablished,
        c.independentStationaryRestartsRequired,
        c.hardPathwiseQubitTickCapEstablished,
        c.hardwareExecuted,
      ]) !==
        JSON.stringify([
          serializeSignedRational(success),
          cmp(success, target) >= 0n,
          true,
          true,
          false,
        ])
    )
      return mismatch('Original cumulative resource policy root guarantee or scope differs');
    return {
      status: 'verified-projective-QPE-pathwise-resource-restart-policy' as const,
      certificate: {
        maximumJointSuccess: serializeSignedRational(success),
        minimumJointSuccessEstablished: cmp(success, target) >= 0n,
        independentWork: String(independent),
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
