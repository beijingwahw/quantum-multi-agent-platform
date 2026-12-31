import {
  certifyRmAcceptanceConfidence,
  type RmAcceptanceConfidenceRequest,
} from './rm-acceptance-confidence.js';
import {
  evaluateHeterogeneousProbabilisticMagicSupply,
  type HeterogeneousProbabilisticMagicSupplyRequest,
} from './probabilistic-magic-supply.js';
import {
  exactProbability,
  parseExactProbabilityFraction,
  serializeExactProbability,
} from './exact-probability.js';
type Fraction = { readonly numerator: number | string; readonly denominator: number | string };

export interface ConfidentRmCohortAdmissionRequest extends Omit<
  HeterogeneousProbabilisticMagicSupplyRequest,
  'factoryAcceptances'
> {
  readonly factoryCalibration: readonly RmAcceptanceConfidenceRequest[];
  readonly maximumFamilyConfidenceFailure: Fraction;
  readonly minimumJointSuccess: Fraction;
  readonly maxTotalConfidenceWork: number;
  readonly futureAttemptsMatchCalibrationDeclared: boolean;
  readonly independentFutureAttemptsDeclared: boolean;
}

/** Combine independent stationary per-factory ideal RM pass-record bounds
 * with Bonferroni simultaneous coverage. Deadline survival is monotone in
 * each success probability; use conservative lower rates and a conditional
 * union bound on all consumed errors. Keep confidence and future operational
 * probability separate rather than multiplying them. */
export function certifyConfidentRmCohortAdmission(input: ConfidentRmCohortAdmissionRequest) {
  const r = structuredClone(input),
    F = r.factoryCalibration.length,
    bits = r.maxIntegerBits;
  const safe = (v: number, lo: number, hi: number) => Number.isSafeInteger(v) && v >= lo && v <= hi;
  if (!safe(F, 1, 32) || r.initialStored !== 0 || !safe(r.maxTotalConfidenceWork, 1, 100000000))
    throw new RangeError('Invalid bounded confident RM cohort or uncharacterized stock');
  const family = parseExactProbabilityFraction(
    r.maximumFamilyConfidenceFailure.numerator,
    r.maximumFamilyConfidenceFailure.denominator,
    bits,
  );
  if (family.p === 0n || family.p >= family.q)
    throw new RangeError('Invalid family confidence failure budget');
  const target = parseExactProbabilityFraction(
    r.minimumJointSuccess.numerator,
    r.minimumJointSuccess.denominator,
    bits,
  );
  let alpha = exactProbability(0n, 1n, bits),
    reservedWork = 0;
  for (const f of r.factoryCalibration) {
    const a = parseExactProbabilityFraction(f.alpha.numerator, f.alpha.denominator, bits);
    const p = alpha.p * a.q + a.p * alpha.q,
      q = alpha.q * a.q;
    if (p * family.q > family.p * q)
      throw new RangeError('Factory failure allocations exceed family confidence budget');
    alpha = exactProbability(p, q, bits);
    if (!safe(f.maxWork, 1, 5000000))
      throw new RangeError('Invalid factory confidence work budget');
    reservedWork += f.maxWork;
  }
  const explicitlyTrue = (v: unknown) => v === true;
  const scope =
    'simultaneous-conditional-ideal-rm-confidence-and-monotone-deadline-lower-bound-not-model-validation' as const;
  if (
    !explicitlyTrue(r.futureAttemptsMatchCalibrationDeclared) ||
    !explicitlyTrue(r.independentFutureAttemptsDeclared)
  )
    return { status: 'future-model-assumptions-withheld' as const, scope, certificate: null };
  if (reservedWork > r.maxTotalConfidenceWork)
    return { status: 'confidence-work-budget-exhausted' as const, scope, certificate: null };
  const reports = r.factoryCalibration.map(certifyRmAcceptanceConfidence);
  if (reports.some((x) => x.certificate === null))
    return { status: 'factory-confidence-withheld' as const, scope, certificate: null };
  const certs = reports.map((x) => x.certificate!);
  const supply = evaluateHeterogeneousProbabilisticMagicSupply({
    ...r,
    factoryAcceptances: certs.map((c) => c.acceptanceLower),
  });
  const errors = certs.map((c) =>
    parseExactProbabilityFraction(
      c.conditionalLogicalErrorUpper.numerator,
      c.conditionalLogicalErrorUpper.denominator,
      bits,
    ),
  );
  const worst = errors.reduce((x, y) => (x.p * y.q >= y.p * x.q ? x : y));
  const demand = r.demands.reduce((sum, d) => sum + d.states, 0),
    bad = BigInt(demand) * worst.p;
  const quality =
    bad >= worst.q
      ? exactProbability(0n, 1n, bits)
      : exactProbability(worst.q - bad, worst.q, bits);
  const deadline = parseExactProbabilityFraction(
    supply.probabilityAllDeadlines.numerator,
    supply.probabilityAllDeadlines.denominator,
    bits,
  );
  const joint = exactProbability(deadline.p * quality.p, deadline.q * quality.q, bits);
  const eligible = supply.eligible && joint.p * target.q >= target.p * joint.q;
  return {
    status: eligible
      ? ('declared-confidence-cohort-admitted' as const)
      : ('declared-confidence-cohort-not-admitted' as const),
    scope,
    certificate: {
      simultaneousConfidenceLower: serializeExactProbability(
        exactProbability(alpha.q - alpha.p, alpha.q, bits),
      ),
      factoryConfidenceCertificates: certs,
      supply,
      consumedStates: demand,
      worstConditionalOutputErrorUpper: serializeExactProbability(worst),
      conditionalFutureDeadlinesAndNoConsumedErrorLower: serializeExactProbability(joint),
      eligible,
      reservedWork,
      quantumAdvantageClaimAllowed: false as const,
    },
  };
}
