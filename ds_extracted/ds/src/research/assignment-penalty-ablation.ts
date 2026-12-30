import type { AssignmentProblem } from '../core/quantum-optimizer.js';
import {
  evaluateAssignmentPenaltyEnvelope,
  type AssignmentPenaltyEnvelopeReport,
} from './assignment-penalty-envelope.js';
import {
  calibrateAssignmentDyadicPenaltyFrontier,
  type AssignmentDyadicPenaltyRequest,
} from './assignment-dyadic-penalty.js';
import { calibrateAssignmentPriorities } from './assignment-lexicographic-calibration.js';
import { prepareAssignmentQuboMilp, exactBinary64Units } from './assignment-qubo-milp-evidence.js';
export interface AssignmentPenaltyAblationRequest extends AssignmentDyadicPenaltyRequest {
  readonly includeLexicographic: boolean;
  readonly lexicographicMaxWork: number;
  readonly lexicographicMaxWeightedSolves: number;
}
const unit = 1n << 1074n;
const abs = (v: bigint) => (v < 0n ? -v : v);
const floor = (n: bigint, d: bigint) => (n >= 0n ? n / d : -((-n + d - 1n) / d));
const int = (n: number, lo: number, hi: number) => Number.isSafeInteger(n) && n >= lo && n <= hi;
/** Same-instance comparison inspired by arXiv:2612.46761v1 penalty
 * calibration. A normalized zero-penalty hard-objective identity binds
 * configured, zero, uniform critical, dyadic frontier and optional integer
 * lexicographic arms. Exact primitive and rounded compiled separation are
 * evaluated against the same tolerance; coefficient magnitude is a proxy,
 * not a measured QPU effect or solver speed.
 */
export function compareAssignmentPenaltyAblation(
  problem: AssignmentProblem,
  r: AssignmentPenaltyAblationRequest,
) {
  const include: unknown = r.includeLexicographic;
  if (
    typeof include !== 'boolean' ||
    !Number.isFinite(r.additiveTolerance) ||
    r.additiveTolerance < 0 ||
    r.additiveTolerance > 1e9 ||
    !int(r.maxIntegerPenalty, 0, 4096) ||
    !int(r.maxStates, 0, 65536) ||
    !int(r.maxCompiledVerifications, 1, 32) ||
    !int(r.lexicographicMaxWork, 1, 50_000_000) ||
    !int(r.lexicographicMaxWeightedSolves, 0, 128)
  )
    throw new RangeError('Invalid bounded assignment penalty ablation');
  const base: AssignmentProblem = {
      ...structuredClone(problem),
      penaltyOneHot: 0,
      penaltyCapacity: 0,
    },
    identity = prepareAssignmentQuboMilp(base).assignmentDigest;
  const baseline = evaluateAssignmentPenaltyEnvelope(base, r.maxStates),
    epsilon = exactBinary64Units(r.additiveTolerance);
  if (baseline.status !== 'complete')
    return {
      status: baseline.status,
      hardObjectiveDigest: identity,
      arms: [],
      hardBestWelfareNumerator: null,
    };
  const cache = new Map<string, AssignmentPenaltyEnvelopeReport>([
      [baseline.problemDigest, baseline],
    ]),
    firstArm = new Map<string, string>();
  const arms: Array<{
    name: string;
    status: string;
    penaltyOneHot: number | null;
    penaltyCapacity: number | null;
    modelDigest: string | null;
    sameCompiledModelAs: string | null;
    primitiveMarginNumerator: string | null;
    compiledMarginNumerator: string | null;
    primitiveToleranceCertified: boolean | null;
    compiledToleranceCertified: boolean | null;
    peakCoefficientNumerator: string | null;
    minimumNonzeroCoefficientNumerator: string | null;
    feasibleStates: number | null;
  }> = [];
  const unavailable = (name: string, status: string) => {
    arms.push({
      name,
      status,
      penaltyOneHot: null,
      penaltyCapacity: null,
      modelDigest: null,
      sameCompiledModelAs: null,
      primitiveMarginNumerator: null,
      compiledMarginNumerator: null,
      primitiveToleranceCertified: null,
      compiledToleranceCertified: null,
      peakCoefficientNumerator: null,
      minimumNonzeroCoefficientNumerator: null,
      feasibleStates: null,
    });
  };
  function arm(name: string, variant: AssignmentProblem) {
    if (
      prepareAssignmentQuboMilp({ ...variant, penaltyOneHot: 0, penaltyCapacity: 0 })
        .assignmentDigest !== identity
    )
      throw new Error('Penalty ablation changed the hard assignment objective');
    try {
      const model = prepareAssignmentQuboMilp(variant);
      let proof = cache.get(model.problemDigest);
      if (proof === undefined) {
        proof = evaluateAssignmentPenaltyEnvelope(variant, r.maxStates);
        cache.set(model.problemDigest, proof);
      }
      if (proof.status !== 'complete') {
        unavailable(name, proof.status);
        return;
      }
      if (
        proof.bestFeasibleWelfareNumerator !== baseline.bestFeasibleWelfareNumerator ||
        proof.feasibleStates !== baseline.feasibleStates
      )
        throw new Error('Penalty ablation changed hard feasible population');
      const values = [...model.linear, ...model.quadratic.map((q) => q.coefficient)].map((v) =>
        abs(exactBinary64Units(v)),
      );
      const peak = values.reduce((a, b) => (a > b ? a : b), 0n);
      let minimum: bigint | null = null;
      for (const v of values) if (v > 0n && (minimum === null || v < minimum)) minimum = v;
      const primitive = proof.primitiveConfiguredMarginNumerator,
        compiled = proof.compiledConfiguredMarginNumerator,
        vacuous = proof.violationClasses.length === 0;
      const previous = firstArm.get(model.problemDigest);
      if (previous === undefined) firstArm.set(model.problemDigest, name);
      arms.push({
        name,
        status: 'evaluated',
        penaltyOneHot: variant.penaltyOneHot,
        penaltyCapacity: variant.penaltyCapacity,
        modelDigest: model.problemDigest,
        sameCompiledModelAs: previous ?? null,
        primitiveMarginNumerator: primitive,
        compiledMarginNumerator: compiled,
        primitiveToleranceCertified: vacuous || (primitive !== null && BigInt(primitive) > epsilon),
        compiledToleranceCertified: vacuous || (compiled !== null && BigInt(compiled) > epsilon),
        peakCoefficientNumerator: peak.toString(),
        minimumNonzeroCoefficientNumerator: minimum?.toString() ?? null,
        feasibleStates: proof.feasibleStates,
      });
    } catch (e) {
      if (
        e instanceof RangeError &&
        e.message === 'QUBO coefficient outside bounded numerical MILP range'
      ) {
        unavailable(name, 'compiled-coefficient-range-unavailable');
        return;
      }
      throw e;
    }
  }
  arm('configured', problem);
  arm('zero', base);
  let uniform = 0n;
  for (const c of baseline.violationClasses) {
    const candidate =
      floor(
        BigInt(c.welfareExcessOverBestFeasibleNumerator) + epsilon,
        BigInt(c.oneHotAndEligibilityUnits + c.capacityUnits) * unit,
      ) + 1n;
    if (candidate > uniform) uniform = candidate;
  }
  if (uniform > BigInt(r.maxIntegerPenalty))
    unavailable('uniform-critical', 'outside-comparison-cap');
  else
    arm('uniform-critical', {
      ...base,
      penaltyOneHot: Number(uniform),
      penaltyCapacity: Number(uniform),
    });
  const calibrated = calibrateAssignmentDyadicPenaltyFrontier(base, r);
  if (calibrated.calibrated === null) unavailable('dyadic-frontier', calibrated.status);
  else arm('dyadic-frontier', calibrated.calibrated);
  if (r.includeLexicographic) {
    const integerDomain =
      [...base.weights.flat(), ...base.couplings.values()].every((x) => int(x, -1e9, 1e9)) &&
      base.taskIds.length * base.agentIds.length <= 16;
    if (!integerDomain) unavailable('integer-lexicographic', 'outside-integer-domain');
    else {
      const lex = calibrateAssignmentPriorities(base, {
        additiveTolerance: Math.ceil(r.additiveTolerance),
        maxStates: r.maxStates,
        maxWork: r.lexicographicMaxWork,
        maxWeightedSolves: r.lexicographicMaxWeightedSolves,
      });
      if (lex.calibrated === null) unavailable('integer-lexicographic', lex.status);
      else if (
        lex.calibrated.penaltyOneHot > r.maxIntegerPenalty ||
        lex.calibrated.penaltyCapacity > r.maxIntegerPenalty
      )
        unavailable('integer-lexicographic', 'outside-comparison-cap');
      else arm('integer-lexicographic', lex.calibrated);
    }
  }
  return {
    status: 'compared' as const,
    hardObjectiveDigest: identity,
    hardBestWelfareNumerator: baseline.bestFeasibleWelfareNumerator,
    additiveToleranceNumerator: epsilon.toString(),
    exponent2: -1074,
    arms,
    distinctExplicitModelCensuses: cache.size,
    dyadicCompiledVerificationCount: calibrated.verificationCount,
    scope: 'same-hard-assignment-exact-penalty-parameter-ablation-not-device-evidence' as const,
  };
}
