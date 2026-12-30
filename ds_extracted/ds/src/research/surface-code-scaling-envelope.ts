import {
  DEFAULT_FT_ASSUMPTIONS,
  estimateFtCircuit,
  surfaceCode,
  type LogicalCircuitProfile,
  type FtEstimateAssumptions,
  type FtEstimate,
} from '../core/qpu/ft-estimate.js';
import { exactBinary64Units } from '../utils/exact-binary64.js';
/** Conditional surface-code scaling envelope motivated by arXiv:2612.46505v1
 * Sec. II and IV, Eq. (1). Exact rational replay of a declared constant
 * per-ring growth extrapolation; not a measured physical noise law. */
interface Ratio {
  readonly numerator: number;
  readonly denominator: number;
}
interface Rat {
  n: bigint;
  d: bigint;
}
function gcd(a: bigint, b: bigint) {
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}
function frac(n: bigint, d: bigint): Rat {
  const g = gcd(n, d);
  return { n: n / g, d: d / g };
}
const mul = (a: Rat, b: Rat) => frac(a.n * b.n, a.d * b.d);
const compare = (a: Rat, b: Rat) => a.n * b.d - b.n * a.d;
const wire = (a: Rat) => ({ numerator: a.n.toString(), denominator: a.d.toString() });
const integer = (x: number, min: number, max: number) =>
  Number.isSafeInteger(x) && x >= min && x <= max;
function ratio(r: Ratio) {
  if (!integer(r.numerator, 0, 1_000_000_000) || !integer(r.denominator, 1, 1_000_000_000))
    throw new RangeError('Invalid scaling ratio');
  return frac(BigInt(r.numerator), BigInt(r.denominator));
}
export interface SurfaceCodeScalingEnvelopeRequest {
  readonly anchorDistance: number;
  readonly calibrationMidDistance: number;
  readonly maximumDistance: number;
  readonly patchCount: number;
  readonly cycleNanoseconds: number;
  readonly dataEchoesPerCycle: number;
  readonly checkEchoesPerCycle: number;
  readonly targetLogicalErrorPerCycle: Ratio;
  readonly regions: ReadonlyArray<{
    readonly id: string;
    readonly anchorLogicalErrorUpper: Ratio;
    readonly suppressionLower: Ratio;
    readonly perRingGrowthUpper: Ratio;
  }>;
  /** Energy is attojoules deposited at this stage, cooling and other load are nanowatts. */
  readonly coolingStages: ReadonlyArray<{
    readonly id: string;
    readonly pulseEnergyAttojoules: number;
    readonly coolingNanowatts: number;
    readonly reservedOtherNanowatts: number;
  }>;
}
export function evaluateSurfaceCodeScalingEnvelope(r: SurfaceCodeScalingEnvelopeRequest) {
  const odd = (x: number) => integer(x, 3, 63) && x % 2 === 1;
  if (
    !odd(r.anchorDistance) ||
    !odd(r.maximumDistance) ||
    !odd(r.calibrationMidDistance) ||
    r.calibrationMidDistance > r.anchorDistance ||
    r.anchorDistance > r.maximumDistance ||
    !integer(r.patchCount, 1, 1_000_000) ||
    !integer(r.cycleNanoseconds, 1, 1_000_000_000) ||
    !integer(r.dataEchoesPerCycle, 0, 1000) ||
    !integer(r.checkEchoesPerCycle, 0, 1000) ||
    r.regions.length < 1 ||
    r.regions.length > 16 ||
    r.coolingStages.length < 1 ||
    r.coolingStages.length > 16
  )
    throw new RangeError('Invalid bounded surface-code envelope');
  const target = ratio(r.targetLogicalErrorPerCycle);
  if (target.n === 0n || target.n > target.d) throw new RangeError('Invalid logical error target');
  const ids = new Set<string>();
  function id(s: string) {
    if (typeof s !== 'string' || !s.trim() || s.length > 128 || ids.has(s))
      throw new RangeError('Invalid or duplicate scaling identity');
    ids.add(s);
  }
  const regions = r.regions.map((x) => {
    id(x.id);
    const error = ratio(x.anchorLogicalErrorUpper),
      suppression = ratio(x.suppressionLower),
      growth = ratio(x.perRingGrowthUpper);
    if (error.n === 0n || error.n > error.d || suppression.n < suppression.d || growth.n > growth.d)
      throw new RangeError('Invalid region scaling interval');
    return { id: x.id, error, suppression, growth: frac(growth.n + growth.d, growth.d) };
  });
  ids.clear();
  const stages = r.coolingStages.map((x) => {
    id(x.id);
    if (
      !integer(x.pulseEnergyAttojoules, 0, 1_000_000_000) ||
      !integer(x.coolingNanowatts, 0, 1_000_000_000) ||
      !integer(x.reservedOtherNanowatts, 0, x.coolingNanowatts)
    )
      throw new RangeError('Invalid cooling stage ledger');
    return x;
  });
  const scope =
    'conditional-extrapolation-and-echo-only-thermal-ledger-not-measured-device' as const;
  const rows: Array<{
    distance: number;
    physicalQubitsPerPatch: number;
    echoPulsesPerPatchPerCycle: number;
    cooling: Array<{
      id: string;
      echoNanowatts: ReturnType<typeof wire>;
      maxPatches: string | null;
      withinBudget: boolean;
    }>;
    regions: Array<{ id: string; logicalErrorModel: ReturnType<typeof wire> }>;
    worstRegionId: string;
    worstLogicalErrorModel: ReturnType<typeof wire>;
    withinThermalBudget: boolean;
    meetsTarget: boolean;
    rawModelOutsideProbabilityRange: boolean;
  }> = [];
  let bestDistance: number | null = null,
    bestError: Rat | null = null,
    selected: number | null = null;
  for (let d = r.anchorDistance; d <= r.maximumDistance; d += 2) {
    const data = BigInt(d * d),
      checks = data - 1n,
      pulses = data * BigInt(r.dataEchoesPerCycle) + checks * BigInt(r.checkEchoesPerCycle);
    const cooling = stages.map((s) => {
      const perPatchEnergy = pulses * BigInt(s.pulseEnergyAttojoules),
        heat = frac(perPatchEnergy * BigInt(r.patchCount), BigInt(r.cycleNanoseconds));
      const available = BigInt(s.coolingNanowatts - s.reservedOtherNanowatts);
      const maxPatches =
        perPatchEnergy === 0n
          ? null
          : ((available * BigInt(r.cycleNanoseconds)) / perPatchEnergy).toString();
      return {
        id: s.id,
        echoNanowatts: wire(heat),
        maxPatches,
        withinBudget: heat.n <= available * heat.d,
      };
    });
    let worst = regions[0]!;
    for (const a of regions) if (compare(a.error, worst.error) > 0n) worst = a;
    const withinThermalBudget = cooling.every((s) => s.withinBudget),
      meetsTarget = compare(worst.error, target) <= 0n;
    if (withinThermalBudget && (bestError === null || compare(worst.error, bestError) < 0n)) {
      bestError = worst.error;
      bestDistance = d;
    }
    if (withinThermalBudget && meetsTarget && selected === null) selected = d;
    rows.push({
      distance: d,
      physicalQubitsPerPatch: Number(data + checks),
      echoPulsesPerPatchPerCycle: Number(pulses),
      cooling,
      regions: regions.map((a) => ({ id: a.id, logicalErrorModel: wire(a.error) })),
      worstRegionId: worst.id,
      worstLogicalErrorModel: wire(worst.error),
      withinThermalBudget,
      meetsTarget,
      rawModelOutsideProbabilityRange: worst.error.n > worst.error.d,
    });
    // Ratio of E(d+2)/E(d), calibrated so geometric suppression over the
    // two symmetric calibration steps about d_mid equals Lambda.
    // Avoid clamping the raw model during recursion; only probabilities
    // in its validity range should be used as empirical error estimates.
    const exponent = BigInt(d + 1 - r.calibrationMidDistance);
    for (const a of regions) {
      const step = frac(
        a.suppression.d * a.growth.n ** exponent,
        a.suppression.n * a.growth.d ** exponent,
      );
      a.error = mul(a.error, step);
    }
  }
  return {
    scope,
    rows,
    minimumErrorDistanceWithinThermalBudget: bestDistance,
    minimumErrorModelWithinThermalBudget: bestError === null ? null : wire(bestError),
    firstDistanceMeetingBothBudgets: selected,
    status:
      selected !== null
        ? ('model-feasible' as const)
        : bestDistance === null
          ? ('echo-thermal-cap-infeasible' as const)
          : ('no-target-distance-in-declared-model' as const),
  };
}

export interface SurfaceFtScalingAuditRequest {
  readonly profile: LogicalCircuitProfile;
  readonly distance: number;
  readonly threshold?: number;
  readonly assumptions?: Partial<FtEstimateAssumptions>;
  readonly scaling: Omit<
    SurfaceCodeScalingEnvelopeRequest,
    'patchCount' | 'cycleNanoseconds' | 'maximumDistance' | 'targetLogicalErrorPerCycle'
  >;
}
/** Additional opt-in audit of the real FT resource estimator. Never turns
 * a rejected baseline into an admission or equates echo-only heat with
 * complete device feasibility. The declared per-round model is bound
 * to the estimator's actual patch count, duration and exposure count. */
export function auditSurfaceFtEstimateUnderScaling(r: SurfaceFtScalingAuditRequest) {
  const assumptions = { ...DEFAULT_FT_ASSUMPTIONS, ...r.assumptions };
  const estimate = estimateFtCircuit(r.profile, surfaceCode(r.distance, r.threshold), assumptions);
  const envelope = evaluateSurfaceCodeScalingEnvelope({
    ...r.scaling,
    patchCount: estimate.blocks,
    cycleNanoseconds: assumptions.cycleTimeUs * 1000,
    maximumDistance: r.distance,
    targetLogicalErrorPerCycle: { numerator: 1, denominator: 1 },
  });
  return auditScalingRow(estimate, envelope.rows[envelope.rows.length - 1]!, assumptions);
}
type ScalingRow = ReturnType<typeof evaluateSurfaceCodeScalingEnvelope>['rows'][number];
function auditScalingRow(
  estimate: FtEstimate,
  row: ScalingRow,
  assumptions: FtEstimateAssumptions,
) {
  if (estimate.code.d !== row.distance) throw new Error('Scaling row distance mismatch');
  const { meetsTarget: validRawProbability, ...scenario } = row;
  const per = frac(
    BigInt(row.worstLogicalErrorModel.numerator),
    BigInt(row.worstLogicalErrorModel.denominator),
  );
  const binaryDen = 1n << 1074n;
  const other =
    exactBinary64Units(estimate.epsilonDistillation) +
    (estimate.epsilonSynthesis === null ? 0n : exactBinary64Units(estimate.epsilonSynthesis));
  const exposure = BigInt(estimate.syndromeRoundsTotal);
  const conditionalError = frac(per.n * exposure * binaryDen + other * per.d, per.d * binaryDen);
  const target = frac(exactBinary64Units(assumptions.targetCircuitError), binaryDen);
  const conditionalErrorMeetsBudget =
    validRawProbability && compare(conditionalError, target) <= 0n;
  return {
    estimate,
    scenario,
    conditionalCircuitErrorModel: wire(conditionalError),
    conditionalErrorMeetsBudget,
    passesAdditionalDeclaredChecks:
      estimate.meetsBudget && conditionalErrorMeetsBudget && row.withinThermalBudget,
    scope:
      'baseline-ft-plus-conditional-scaling-and-echo-only-checks-not-device-admission' as const,
  };
}

export interface SurfaceFtScalingSearchRequest extends Omit<
  SurfaceFtScalingAuditRequest,
  'distance'
> {
  readonly maximumDistance: number;
}
/** Finite odd-distance search for the smallest complete baseline resource
 * estimate passing every declared scenario check. Evaluates one shared
 * scaling envelope then binds each row to its actual distance/exposure. */
export function selectSurfaceFtEstimateUnderScaling(r: SurfaceFtScalingSearchRequest) {
  const assumptions = { ...DEFAULT_FT_ASSUMPTIONS, ...r.assumptions };
  const first = estimateFtCircuit(
    r.profile,
    surfaceCode(r.scaling.anchorDistance, r.threshold),
    assumptions,
  );
  const envelope = evaluateSurfaceCodeScalingEnvelope({
    ...r.scaling,
    patchCount: first.blocks,
    cycleNanoseconds: assumptions.cycleTimeUs * 1000,
    maximumDistance: r.maximumDistance,
    targetLogicalErrorPerCycle: { numerator: 1, denominator: 1 },
  });
  const audits = envelope.rows.map((row, i) =>
    auditScalingRow(
      i === 0
        ? first
        : estimateFtCircuit(r.profile, surfaceCode(row.distance, r.threshold), assumptions),
      row,
      assumptions,
    ),
  );
  const feasible = audits.filter((a) => a.passesAdditionalDeclaredChecks);
  const selected = [...(feasible.length > 0 ? feasible : audits)].sort(
    (a, b) =>
      a.estimate.totalPhysicalQubits - b.estimate.totalPhysicalQubits ||
      a.estimate.wallTimeMs - b.estimate.wallTimeMs ||
      a.estimate.code.d - b.estimate.code.d,
  )[0]!;
  return {
    status:
      feasible.length > 0
        ? ('optimal-in-declared-distance-range' as const)
        : ('no-feasible-distance-in-declared-range' as const),
    selectedAudit: selected,
    candidates: audits.map((a) => ({
      distance: a.estimate.code.d,
      totalPhysicalQubits: a.estimate.totalPhysicalQubits,
      conditionalCircuitErrorModel: a.conditionalCircuitErrorModel,
      baselineMeetsBudget: a.estimate.meetsBudget,
      conditionalErrorMeetsBudget: a.conditionalErrorMeetsBudget,
      echoThermalMeetsBudget: a.scenario.withinThermalBudget,
      passesAdditionalDeclaredChecks: a.passesAdditionalDeclaredChecks,
    })),
    scope: 'finite-declared-surface-range-only-not-global-device-admission' as const,
  };
}
