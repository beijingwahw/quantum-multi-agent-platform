import type { AssignmentProblem } from '../core/quantum-optimizer.js';
import { toAssignmentQubo } from '../core/quantum-optimizer.js';
import { evaluateAssignmentPenaltyEnvelope } from './assignment-penalty-envelope.js';
import { exactBinary64Units } from './assignment-qubo-milp-evidence.js';
import { certifyAssignmentIsingSeparation } from './assignment-ising-separation.js';
import { certifyAssignmentIsingRobustRadius } from './assignment-ising-robust-radius.js';

export interface AssignmentDyadicPenaltyRequest {
  readonly additiveTolerance: number;
  readonly maxIntegerPenalty: number;
  readonly maxStates: number;
  readonly maxCompiledVerifications: number;
  /** Optional strict final host-Ising separation and hard-welfare fidelity on the same bounded frontier. */
  readonly requireRoundedIsingProof?: boolean;
  /** Optional declared host coefficient radius, not hardware calibration. */
  readonly requiredUniformIsingRadius?: { readonly radius: number; readonly maxPairWork: number };
}
const unit = 1n << 1074n;
const abs = (v: bigint) => (v < 0n ? -v : v);
function floorDivide(n: bigint, d: bigint) {
  return n >= 0n ? n / d : -((-n + d - 1n) / d);
}
const max = (a: bigint, b: bigint) => (a > b ? a : b);
/** Search a finite integer two-penalty Pareto staircase for real binary64
 * welfare. Directly validate the primitive and actual rounded compiled
 * energy separation against the caller's additive tolerance. Not a
 * proof of all-state lex ordering or analog device fidelity. */
export function calibrateAssignmentDyadicPenaltyFrontier(
  problem: AssignmentProblem,
  r: AssignmentDyadicPenaltyRequest,
  checkpoint?: () => void,
) {
  if (checkpoint !== undefined) {
    problem = structuredClone(problem);
    r = structuredClone(r);
  }
  const radiusPolicy = r.requiredUniformIsingRadius;
  const rawRadiusPolicy: unknown = radiusPolicy;
  if (
    radiusPolicy !== undefined &&
    (r.requireRoundedIsingProof !== true ||
      typeof rawRadiusPolicy !== 'object' ||
      rawRadiusPolicy === null ||
      Array.isArray(rawRadiusPolicy) ||
      !Number.isFinite(radiusPolicy.radius) ||
      radiusPolicy.radius < 0 ||
      radiusPolicy.radius > 1e12 ||
      !Number.isSafeInteger(radiusPolicy.maxPairWork) ||
      radiusPolicy.maxPairWork < 1 ||
      radiusPolicy.maxPairWork > 20_000_000)
  )
    throw new RangeError('Invalid declared uniform Ising radius policy');
  if (
    !Number.isFinite(r.additiveTolerance) ||
    r.additiveTolerance < 0 ||
    r.additiveTolerance > 1e12 ||
    !Number.isSafeInteger(r.maxIntegerPenalty) ||
    r.maxIntegerPenalty < 0 ||
    r.maxIntegerPenalty > 4096 ||
    !Number.isSafeInteger(r.maxStates) ||
    r.maxStates < 0 ||
    r.maxStates > 1_000_000 ||
    (r.requireRoundedIsingProof === true && (r.maxStates < 1 || r.maxStates > 65536)) ||
    (r.requireRoundedIsingProof !== undefined && typeof r.requireRoundedIsingProof !== 'boolean') ||
    !Number.isSafeInteger(r.maxCompiledVerifications) ||
    r.maxCompiledVerifications < 1 ||
    r.maxCompiledVerifications > 32
  )
    throw new RangeError('Invalid bounded dyadic assignment calibration');
  checkpoint?.();
  const base = { ...problem, penaltyOneHot: 0, penaltyCapacity: 0 };
  const envelope = evaluateAssignmentPenaltyEnvelope(base, r.maxStates, checkpoint),
    eps = exactBinary64Units(r.additiveTolerance);
  const common = {
    problemDigest: envelope.problemDigest,
    statesVisited: envelope.statesVisited,
    toleranceNumerator: eps.toString(),
    exponent2: -1074,
    scope: 'bounded-ground-and-near-optimal-feasibility-not-all-state-lex-or-analog' as const,
  };
  if (envelope.status !== 'complete')
    return {
      ...common,
      status: envelope.status,
      frontier: [],
      calibrated: null,
      verificationCount: 0,
      isingVerificationCount: 0,
      radiusVerificationCount: 0,
      expandedCandidateCount: 0,
    };
  const classes = envelope.violationClasses.map((c) => ({
    a: BigInt(c.oneHotAndEligibilityUnits),
    b: BigInt(c.capacityUnits),
    rhs: BigInt(c.welfareExcessOverBestFeasibleNumerator) + eps,
  }));
  const cap = BigInt(r.maxIntegerPenalty);
  let lowestCap = 0n;
  for (const c of classes)
    if (c.a === 0n) {
      if (c.b === 0n) throw new Error('Invalid zero-violation infeasible class');
      lowestCap = max(lowestCap, floorDivide(c.rhs, c.b * unit) + 1n);
    }
  const frontier: Array<{ oneHot: number; capacity: number; peakCoefficient: bigint }> = [];
  // Rank candidates by actual rounded QUBO peak; offset does not matter.
  function candidate(oneHot: number, capacity: number) {
    const q = toAssignmentQubo({ ...base, penaltyOneHot: oneHot, penaltyCapacity: capacity });
    let peak = 0n;
    for (const v of q.linear) peak = max(peak, abs(exactBinary64Units(v)));
    for (const v of q.quadratic.values()) peak = max(peak, abs(exactBinary64Units(v)));
    return { oneHot, capacity, peakCoefficient: peak };
  }
  let priorOne = cap + 1n;
  for (let b = lowestCap; b <= cap; b++) {
    if ((b & 15n) === 0n) checkpoint?.();
    let a = 0n;
    for (const c of classes)
      if (c.a > 0n) a = max(a, floorDivide(c.rhs - b * c.b * unit, c.a * unit) + 1n);
    if (a > cap || a >= priorOne) continue;
    priorOne = a;
    frontier.push(candidate(Number(a), Number(b)));
  }
  checkpoint?.();
  const view = frontier.map((x) => ({
    oneHot: x.oneHot,
    capacity: x.capacity,
    peakCoefficientNumerator: x.peakCoefficient.toString(),
  }));
  if (frontier.length === 0)
    return {
      ...common,
      status: 'no-primitive-separation-within-cap' as const,
      frontier: view,
      calibrated: null,
      verificationCount: 0,
      isingVerificationCount: 0,
      radiusVerificationCount: 0,
      expandedCandidateCount: 0,
    };
  type Candidate = (typeof frontier)[number];
  const compareCandidates = (a: Candidate, b: Candidate) =>
    a.peakCoefficient < b.peakCoefficient
      ? -1
      : a.peakCoefficient > b.peakCoefficient
        ? 1
        : a.oneHot + a.capacity - (b.oneHot + b.capacity) || a.oneHot - b.oneHot;
  const rank = [...frontier].sort(compareCandidates);
  const key = (a: number, b: number) => `${a}:${b}`;
  const seen = new Set(rank.map((c) => key(c.oneHot, c.capacity)));
  const oneHotMatters = classes.some((c) => c.a > 0n),
    capacityMatters = classes.some((c) => c.b > 0n);
  let verificationCount = 0,
    isingVerificationCount = 0,
    radiusVerificationCount = 0,
    expandedCandidateCount = 0;
  let strongestRadiusCandidate: {
    oneHot: number;
    capacity: number;
    isingModelDigest: string;
    strictRadiusCeiling: { numerator: string; denominator: number; exponent2: -1074; strict: true };
  } | null = null;
  // The robust opt-in may require more than a primitive-minimal penalty.
  // Explore at most two unique adjacent larger candidates per verification;
  // no exhaustive grid search or global optimum claim.
  const expand = (c: Candidate) => {
    if (radiusPolicy === undefined) return;
    for (const [a, b] of [
      [c.oneHot + 1, c.capacity],
      [c.oneHot, c.capacity + 1],
    ] as const) {
      if (
        a > r.maxIntegerPenalty ||
        b > r.maxIntegerPenalty ||
        (a !== c.oneHot && !oneHotMatters) ||
        (b !== c.capacity && !capacityMatters) ||
        seen.has(key(a, b))
      )
        continue;
      seen.add(key(a, b));
      rank.push(candidate(a, b));
      expandedCandidateCount++;
    }
    rank.sort(compareCandidates);
  };
  while (rank.length > 0 && verificationCount < r.maxCompiledVerifications) {
    checkpoint?.();
    const c = rank.shift()!;
    verificationCount++;
    expand(c);
    const p = { ...structuredClone(problem), penaltyOneHot: c.oneHot, penaltyCapacity: c.capacity };
    let proof;
    try {
      proof = evaluateAssignmentPenaltyEnvelope(p, r.maxStates, checkpoint);
    } catch (e) {
      if (
        e instanceof RangeError &&
        e.message === 'QUBO coefficient outside bounded numerical MILP range'
      )
        continue;
      throw e;
    }
    if (proof.status !== 'complete') continue;
    const primitive = proof.primitiveConfiguredMarginNumerator,
      compiled = proof.compiledConfiguredMarginNumerator;
    // No infeasible states is a vacuous strict separation, not missing evidence.
    const safe =
      proof.violationClasses.length === 0 ||
      (primitive !== null &&
        compiled !== null &&
        BigInt(primitive) > eps &&
        BigInt(compiled) > eps);
    if (safe) {
      const isingProof =
        r.requireRoundedIsingProof === true
          ? certifyAssignmentIsingSeparation(p, r, checkpoint)
          : null;
      if (isingProof !== null) {
        isingVerificationCount++;
        if (
          isingProof.status !== 'complete' ||
          !isingProof.allNearGroundHardFeasible ||
          !isingProof.allFeasibleGroundStatesHardOptimal
        )
          continue;
      }
      const radiusProof =
        radiusPolicy === undefined
          ? null
          : certifyAssignmentIsingRobustRadius(
              p,
              {
                mode: 'hard-optimality',
                additiveTolerance: r.additiveTolerance,
                maxStates: r.maxStates,
                maxPairWork: radiusPolicy.maxPairWork,
              },
              checkpoint,
            );
      if (radiusProof !== null) {
        radiusVerificationCount++;
        if (
          radiusProof.nominal.status === 'complete' &&
          radiusProof.nominal.isingModelDigest !== isingProof?.isingModelDigest
        )
          throw new Error('Robust Ising radius proof model identity mismatch');
        if (radiusProof.status !== 'vacuous-unbounded-cover-radius') {
          if (radiusProof.strictRadiusCeiling !== null) {
            const ceiling = radiusProof.strictRadiusCeiling;
            if (
              strongestRadiusCandidate === null ||
              BigInt(ceiling.numerator) *
                BigInt(strongestRadiusCandidate.strictRadiusCeiling.denominator) >
                BigInt(strongestRadiusCandidate.strictRadiusCeiling.numerator) *
                  BigInt(ceiling.denominator)
            ) {
              strongestRadiusCandidate = {
                oneHot: c.oneHot,
                capacity: c.capacity,
                isingModelDigest: radiusProof.nominal.isingModelDigest,
                strictRadiusCeiling: ceiling,
              };
            }
          }
          if (
            radiusProof.status !== 'positive-strict-cover-radius' ||
            exactBinary64Units(radiusPolicy!.radius) *
              BigInt(radiusProof.strictRadiusCeiling.denominator) >=
              BigInt(radiusProof.strictRadiusCeiling.numerator)
          )
            continue;
        }
      }
      return {
        ...common,
        status: 'exact-primitive-and-compiled-separation' as const,
        frontier: view,
        calibrated: p,
        calibratedProblemDigest: proof.problemDigest,
        primitiveMarginNumerator: primitive,
        compiledMarginNumerator: compiled,
        verificationCount,
        isingVerificationCount,
        isingProof,
        radiusVerificationCount,
        expandedCandidateCount,
        radiusProof,
      };
    }
  }
  return {
    ...common,
    status:
      radiusVerificationCount > 0
        ? ('ising-radius-not-certified' as const)
        : isingVerificationCount > 0
          ? ('ising-separation-not-certified' as const)
          : ('compiled-separation-not-certified' as const),
    frontier: view,
    calibrated: null,
    verificationCount,
    isingVerificationCount,
    radiusVerificationCount,
    expandedCandidateCount,
    strongestRadiusCandidate,
    unexaminedCandidateCount: rank.length,
  };
}
