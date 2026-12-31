import { createHash } from 'node:crypto';

export interface SineWindowEnergyContext {
  readonly hamiltonianDigest: string;
  readonly energyWitnessDigest: string;
  /** All energy quantities must use the SAME caller-declared fixed-point unit. */
  readonly energyUnit: string;
  readonly lowerBoundUnits: number;
  readonly upperGroundBoundUnits: number;
  readonly normalizationUnits: number;
  readonly cutoffAllowanceUnits: number;
  readonly idealRmsAllowanceUnits: number;
}
export interface SineWindowDegreePlan {
  readonly contextDigest: string;
  readonly windowWidthUnits: string;
  readonly slopeSquaredUnits: string;
  readonly sufficientDegree: string;
  readonly minimumPhaseRegisterBits: number;
  readonly piUpper: { numerator: '355'; denominator: '113' };
  readonly scope: 'conditional-sine-window-envelope';
}
const hasObject = (v: unknown): boolean => typeof v === 'object' && v !== null;
const isArray = (v: unknown): boolean => Array.isArray(v);
const safe = (v: number, min = 0) => Number.isSafeInteger(v) && v >= min;
const digest = (v: unknown): v is string => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
const hash = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
function ceilSqrt(x: bigint): bigint {
  if (x <= 1n) return x;
  let hi = 1n << BigInt(Math.ceil(x.toString(2).length / 2)),
    lo = 0n;
  while (lo + 1n < hi) {
    const m = (hi + lo) >> 1n;
    if (m * m >= x) hi = m;
    else lo = m;
  }
  return hi;
}
function ceilDivide(a: bigint, b: bigint): bigint {
  return (a + b - 1n) / b;
}
function gcd(a: bigint, b: bigint): bigint {
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}
function fraction(n: bigint, d: bigint) {
  const g = gcd(n, d);
  return { numerator: (n / g).toString(), denominator: (d / g).toString() };
}

/** arXiv:2612.41007v1 Eq. (3), (12): conservative exact squared inequality.
 * g is a window width, NOT an excitation gap. Restrict g to [0,Lambda] so
 * the max slope over the window is attained at its upper endpoint. Energy
 * and witness proof digests declare external evidence; this is arithmetic
 * verification of the specified envelope, not a Lean proof of a Hamiltonian. */
export function planSineWindowDegree(c: SineWindowEnergyContext): SineWindowDegreePlan {
  if (
    !digest(c.hamiltonianDigest) ||
    !digest(c.energyWitnessDigest) ||
    typeof c.energyUnit !== 'string' ||
    !c.energyUnit.trim() ||
    c.energyUnit.length > 128 ||
    !Number.isSafeInteger(c.lowerBoundUnits) ||
    !Number.isSafeInteger(c.upperGroundBoundUnits) ||
    c.upperGroundBoundUnits < c.lowerBoundUnits ||
    !safe(c.normalizationUnits, 1) ||
    !safe(c.cutoffAllowanceUnits) ||
    !safe(c.idealRmsAllowanceUnits, 1)
  )
    throw new RangeError('Invalid same-unit sine-window energy evidence');
  const g =
    BigInt(c.upperGroundBoundUnits) - BigInt(c.lowerBoundUnits) + BigInt(c.cutoffAllowanceUnits);
  const lambda = BigInt(c.normalizationUnits);
  if (g > lambda) throw new RangeError('Window exceeds monotone-slope domain');
  const slope = g * (2n * lambda - g);
  const num = 355n ** 2n * slope,
    den = (226n * BigInt(c.idealRmsAllowanceUnits)) ** 2n;
  const k = ceilSqrt(ceilDivide(num, den));
  const j = k > 0n ? k - 1n : 0n;
  const bits = (j + 1n).toString(2).length; // ceil(log2(J+2))
  return {
    contextDigest: hash({
      hamiltonianDigest: c.hamiltonianDigest,
      energyWitnessDigest: c.energyWitnessDigest,
      energyUnit: c.energyUnit,
      lowerBoundUnits: c.lowerBoundUnits,
      upperGroundBoundUnits: c.upperGroundBoundUnits,
      normalizationUnits: c.normalizationUnits,
      cutoffAllowanceUnits: c.cutoffAllowanceUnits,
      idealRmsAllowanceUnits: c.idealRmsAllowanceUnits,
    }),
    windowWidthUnits: g.toString(),
    slopeSquaredUnits: slope.toString(),
    sufficientDegree: j.toString(),
    minimumPhaseRegisterBits: bits,
    piUpper: { numerator: '355', denominator: '113' },
    scope: 'conditional-sine-window-envelope',
  };
}
export interface CappedResidualBudgetRequest {
  readonly context: SineWindowEnergyContext;
  readonly referenceCircuitDigest: string;
  readonly candidateCircuitDigest: string;
  /** Digest identifying separately established common ideal contribution and orthogonal residual proof. */
  readonly orthogonalResidualProofDigest: string;
  readonly residualAmplitudeBoundNumerator: number;
  readonly residualAmplitudeBoundDenominator: number;
  readonly referenceRmsBoundUnits: number;
  readonly targetRmsUnits: number;
  readonly falseLowMarginUnits: number;
}
/** Conditional arithmetic for Eq. (2), (10), not valid for arbitrary
 * coherent residual interference or a generic norm bound. If common ideal
 * outcome contributions and nonnegative residuals have been established,
 * added MSE <= delta^2 g^2 for outputs/targets capped to the window. */
export function evaluateCappedResidualBudget(r: CappedResidualBudgetRequest) {
  const plan = planSineWindowDegree(r.context);
  if (
    !digest(r.referenceCircuitDigest) ||
    !digest(r.candidateCircuitDigest) ||
    !digest(r.orthogonalResidualProofDigest) ||
    !safe(r.residualAmplitudeBoundNumerator) ||
    !safe(r.residualAmplitudeBoundDenominator, 1) ||
    r.residualAmplitudeBoundNumerator > r.residualAmplitudeBoundDenominator ||
    !safe(r.referenceRmsBoundUnits) ||
    !safe(r.targetRmsUnits, 1) ||
    !safe(r.falseLowMarginUnits, 1)
  )
    throw new RangeError('Invalid declared orthogonal residual evidence');
  const d = BigInt(r.residualAmplitudeBoundDenominator) ** 2n,
    p = BigInt(r.residualAmplitudeBoundNumerator) ** 2n;
  const ref = BigInt(r.referenceRmsBoundUnits) ** 2n * d;
  const added = p * BigInt(plan.windowWidthUnits) ** 2n;
  const risk = ref + added,
    limit = BigInt(r.targetRmsUnits) ** 2n * d;
  const tailDen = BigInt(r.falseLowMarginUnits) ** 2n * d;
  return {
    contextDigest: plan.contextDigest,
    evidenceDigest: hash({
      contextDigest: plan.contextDigest,
      referenceCircuitDigest: r.referenceCircuitDigest,
      candidateCircuitDigest: r.candidateCircuitDigest,
      orthogonalResidualProofDigest: r.orthogonalResidualProofDigest,
      residualAmplitudeBoundNumerator: r.residualAmplitudeBoundNumerator,
      residualAmplitudeBoundDenominator: r.residualAmplitudeBoundDenominator,
      referenceRmsBoundUnits: r.referenceRmsBoundUnits,
      targetRmsUnits: r.targetRmsUnits,
      falseLowMarginUnits: r.falseLowMarginUnits,
    }),
    status:
      risk <= limit
        ? ('within-declared-rms-budget' as const)
        : ('exceeds-declared-rms-budget' as const),
    addedMeanSquaredLossBound: fraction(added, d),
    totalMeanSquaredLossBound: fraction(risk, d),
    falseLowProbabilityUpper: fraction(risk < tailDen ? risk : tailDen, tailDen),
    falseLowScope: 'true-energy-at-or-above-cutoff' as const,
    scope: 'conditional-orthogonal-residual-not-proof-replay' as const,
  };
}
export interface QpeTCountGroup {
  readonly id: string;
  readonly count: number;
  readonly tPerOccurrence: number;
}
export interface SineWindowResourceRequest {
  readonly context: SineWindowEnergyContext;
  readonly contextDigest: string;
  readonly compilerArtifactDigest: string;
  readonly referenceDegree: number;
  readonly phaseRegisterBits: number;
  readonly logicalQubits: number;
  /** All executed walks; no truncation allowed by this untruncated ledger. */
  readonly queryGroups: readonly QpeTCountGroup[];
  readonly overheadGroups: readonly QpeTCountGroup[];
}
export function verifySineWindowResourceLedger(r: SineWindowResourceRequest) {
  const plan = planSineWindowDegree(r.context);
  if (
    r.contextDigest !== plan.contextDigest ||
    !digest(r.compilerArtifactDigest) ||
    !safe(r.referenceDegree) ||
    BigInt(r.referenceDegree) < BigInt(plan.sufficientDegree) ||
    !safe(r.phaseRegisterBits, 1) ||
    r.phaseRegisterBits > 64 ||
    1n << BigInt(r.phaseRegisterBits) < BigInt(r.referenceDegree) + 2n ||
    !safe(r.logicalQubits, r.phaseRegisterBits) ||
    !isArray(r.queryGroups) ||
    !isArray(r.overheadGroups) ||
    r.queryGroups.length + r.overheadGroups.length > 4096
  )
    throw new RangeError('Invalid bound or phase register for untruncated sine window');
  const ids = new Set<string>();
  function sum(groups: readonly QpeTCountGroup[]) {
    let count = 0n,
      t = 0n;
    for (const g of groups) {
      if (
        !hasObject(g) ||
        typeof g.id !== 'string' ||
        !g.id.trim() ||
        g.id.length > 256 ||
        ids.has(g.id) ||
        !safe(g.count, 1) ||
        !safe(g.tPerOccurrence)
      )
        throw new RangeError('Invalid or duplicate T-count group');
      ids.add(g.id);
      count += BigInt(g.count);
      t += BigInt(g.count) * BigInt(g.tPerOccurrence);
    }
    return { count, t };
  }
  const query = sum(r.queryGroups),
    overhead = sum(r.overheadGroups);
  if (query.count !== BigInt(r.referenceDegree))
    throw new RangeError('Untruncated ledger must execute every reference query');
  const total = query.t + overhead.t;
  return {
    contextDigest: plan.contextDigest,
    compilerArtifactDigest: r.compilerArtifactDigest,
    ledgerDigest: hash({
      contextDigest: plan.contextDigest,
      compilerArtifactDigest: r.compilerArtifactDigest,
      referenceDegree: r.referenceDegree,
      phaseRegisterBits: r.phaseRegisterBits,
      logicalQubits: r.logicalQubits,
      queryGroups: r.queryGroups.map((g) => ({
        id: g.id,
        count: g.count,
        tPerOccurrence: g.tPerOccurrence,
      })),
      overheadGroups: r.overheadGroups.map((g) => ({
        id: g.id,
        count: g.count,
        tPerOccurrence: g.tPerOccurrence,
      })),
    }),
    referenceDegree: r.referenceDegree,
    queryCount: query.count.toString(),
    queryTCount: query.t.toString(),
    overheadTCount: overhead.t.toString(),
    totalTCount: total.toString(),
    logicalQubitTVolume: (BigInt(r.logicalQubits) * total).toString(),
    scope: 'declared-logical-t-count-not-physical-runtime' as const,
  };
}
