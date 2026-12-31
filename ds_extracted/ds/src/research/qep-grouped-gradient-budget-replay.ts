import { verifyQepShotBudget } from './qep-shot-budget-replay.js';
import { verifyQepQubitwiseMeasurementGroups } from './qep-qubitwise-measurement-groups-replay.js';
import type {
  QepGroupedGradientBudgetRequest,
  certifyQepGroupedGradientBudget,
} from './qep-grouped-gradient-budget.js';
export type QepGroupedGradientBudgetReport = ReturnType<typeof certifyQepGroupedGradientBudget>;
/** Independently replay every product-basis shot optimum and reconstruct
 * the exact joint union bound and total copies/interaction resources. */
export function verifyQepGroupedGradientBudget(
  input: QepGroupedGradientBudgetRequest,
  claimed: QepGroupedGradientBudgetReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    !safe(r.maximumComparisonsPerGroup, 1, 50000000) ||
    !safe(r.maximumTotalMeasuredCopies, 1, 1000000000) ||
    !safe(r.maximumTotalInteractionApplications, 1, 1000000000)
  )
    throw new RangeError('Invalid grouped QEP replay caps');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    v = verifyQepQubitwiseMeasurementGroups(r.groupsRequest, r.groupsProof);
  if (v.certificate?.groups.length !== c.groups.length)
    return mismatch('incomplete verified measurement group census');
  const delta = r.shotTemplate.confidenceFailure;
  if (
    !safe(delta.numerator, 1, 1000000) ||
    !safe(delta.denominator, 1, 1000000) ||
    delta.numerator >= delta.denominator
  )
    throw new RangeError('Invalid grouped failure probability');
  function gcd(a: bigint, b: bigint) {
    while (b) [a, b] = [b, a % b];
    return a;
  }
  const k = BigInt(c.groups.length),
    nn = BigInt(delta.numerator),
    dd = BigInt(delta.denominator) * k,
    d = gcd(nn, dd),
    perGroupConfidenceFailure = { numerator: Number(nn / d), denominator: Number(dd / d) };
  if (perGroupConfidenceFailure.denominator > 1000000)
    return mismatch('equal confidence split exceeds declared ratio cap');
  let copies = 0,
    interactions = 0,
    weighted = 0n,
    num = 0n,
    den = 1n;
  for (const [i, g] of v.certificate.groups.entries()) {
    const row = c.groups[i]!;
    if (
      JSON.stringify([row.productBasis, row.termIds, row.perGroupConfidenceFailure]) !==
      JSON.stringify([g.productBasis, g.termIds, perGroupConfidenceFailure])
    )
      return mismatch('group or allocated confidence differs');
    const request = {
        ...r.shotTemplate,
        parameterCount: g.termIds.length,
        confidenceFailure: perGroupConfidenceFailure,
      },
      replay = verifyQepShotBudget(
        { budget: request, maximumComparisons: r.maximumComparisonsPerGroup },
        row.shotProof,
      );
    if (
      replay.status !== 'verified-QEP-minimum-weighted-shot-cost' ||
      JSON.stringify(replay) !== JSON.stringify(row.independentShotReplay)
    )
      return mismatch('independent endpoint shot proof differs');
    const n = replay.certificate.plusShots,
      q = replay.certificate.minusShots;
    copies += n + q;
    interactions += (n + q) * request.rounds;
    weighted += BigInt(replay.certificate.weightedShotCost);
    const a = BigInt(replay.certificate.dyadicFailureUpper.numerator),
      b = BigInt(replay.certificate.dyadicFailureUpper.denominator),
      common = gcd(den, b),
      newDen = (den / common) * b;
    num = num * (newDen / den) + a * (newDen / b);
    den = newDen;
  }
  const reduce = gcd(num, den);
  num /= reduce;
  den /= reduce;
  if (num * BigInt(delta.denominator) > den * BigInt(delta.numerator))
    return mismatch('joint failure bound exceeds declared target');
  const jointFailureUpper = { numerator: num.toString(), denominator: den.toString() },
    admitted =
      copies <= r.maximumTotalMeasuredCopies &&
      interactions <= r.maximumTotalInteractionApplications;
  if (
    !Object.is(p.status, 'certified-QEP-grouped-gradient-budget') ||
    !Object.is(p.scope, 'finite-QEP-product-basis-grouped-gradient-budget') ||
    JSON.stringify([
      c.admitted,
      c.totalMeasuredCopies,
      c.totalInteractionApplications,
      c.totalWeightedShotCost,
      c.jointFailureUpper,
      c.independentGroupsReplay,
      c.uniformConfidenceSplit,
      c.globalUnequalConfidenceAllocationOptimalityEstablished,
      c.hardwareExecuted,
    ]) !==
      JSON.stringify([
        admitted,
        copies,
        interactions,
        weighted.toString(),
        jointFailureUpper,
        v,
        true,
        false,
        false,
      ])
  )
    return mismatch('grouped resource or union confidence evidence differs');
  return {
    status: 'verified-QEP-grouped-gradient-budget' as const,
    certificate: {
      admitted,
      totalMeasuredCopies: copies,
      totalInteractionApplications: interactions,
      totalWeightedShotCost: weighted.toString(),
      jointFailureUpper,
      hardwareExecuted: false as const,
    },
  };
}
