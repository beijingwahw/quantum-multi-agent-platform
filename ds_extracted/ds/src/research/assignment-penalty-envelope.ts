/** Exact bounded separation certificate for assignment QUBO penalties. */
import type { AssignmentProblem } from '../core/quantum-optimizer.js';
import { decodeCouplingKey } from '../core/quantum-optimizer.js';
import { prepareAssignmentQuboMilp, exactBinary64Units } from './assignment-qubo-milp-evidence.js';

export interface PenaltyViolationClass {
  readonly oneHotAndEligibilityUnits: number;
  readonly capacityUnits: number;
  readonly maxInvalidWelfareNumerator: string;
  readonly welfareExcessOverBestFeasibleNumerator: string;
  readonly witnessBits: readonly number[];
}
export interface ExactUniformPenaltyThreshold {
  /** Strict threshold = numerator * 2^-1074 / denominator; negative is possible. */
  readonly numerator: string;
  readonly exponent2: -1074;
  readonly denominator: number;
  readonly approximate: number | null;
  readonly strict: true;
  readonly zeroPenaltySuffices: boolean;
  readonly minimumNonnegativeIntegerPenalty: number | null;
  readonly witnessBits: readonly number[];
}
export interface AssignmentPenaltyEnvelopeReport {
  readonly problemDigest: string;
  readonly status: 'complete' | 'hard-infeasible' | 'budget-exhausted';
  readonly statesVisited: number;
  readonly feasibleStates: number;
  readonly bestFeasibleWelfareNumerator: string | null;
  readonly exponent2: -1074;
  readonly uniformThreshold: ExactUniformPenaltyThreshold | null;
  readonly violationClasses: readonly PenaltyViolationClass[];
  readonly primitiveConfiguredMarginNumerator: string | null;
  readonly compiledConfiguredMarginNumerator: string | null;
  readonly primitiveAllGroundStatesHardFeasible: boolean | null;
  readonly compiledAllGroundStatesHardFeasible: boolean | null;
  readonly quantumAdvantageClaimAllowed: false;
}
interface Group {
  a: number;
  b: number;
  maxWelfare: bigint;
  state: number;
}
const MAX_WORK = 5_000_000;
function approx(value: bigint, denominator: number): number | null {
  const abs = value < 0n ? -value : value;
  const shift = Math.max(0, abs.toString(2).length - 53);
  const approxValue = (Number(abs >> BigInt(shift)) * 2 ** (shift - 1074)) / denominator;
  return Number.isFinite(approxValue) ? (value < 0n ? -approxValue : approxValue) : null;
}

/** For every invalid binary state x, strict separation from a best feasible
 * assignment W* requires p1*a(x)+pCapacity*b(x) > W(x)-W*. Grouping by the
 * two integer violation counts preserves the strongest RHS per class.
 * This is exact for the declared binary64 primitive coefficients treated
 * as dyadic rationals; the rounded compiled polynomial receives a separate
 * exhaustive check. A finite bound is not a claim of QAOA trainability.
 */
export function evaluateAssignmentPenaltyEnvelope(
  problem: AssignmentProblem,
  maxStates = 65536,
  checkpoint?: () => void,
): AssignmentPenaltyEnvelopeReport {
  if (checkpoint !== undefined) problem = structuredClone(problem);
  if (!Number.isSafeInteger(maxStates) || maxStates < 0 || maxStates > 1_000_000)
    throw new RangeError('Invalid penalty envelope state budget');
  checkpoint?.();
  const model = prepareAssignmentQuboMilp(problem),
    n = model.nVariables,
    m = problem.taskIds.length,
    agents = problem.agentIds.length;
  const states = n <= 22 ? 2 ** n : Infinity;
  function empty(
    status: AssignmentPenaltyEnvelopeReport['status'],
    visited = 0,
  ): AssignmentPenaltyEnvelopeReport {
    return {
      problemDigest: model.problemDigest,
      status,
      statesVisited: visited,
      feasibleStates: 0,
      bestFeasibleWelfareNumerator: null,
      exponent2: -1074,
      uniformThreshold: null,
      violationClasses: [],
      primitiveConfiguredMarginNumerator: null,
      compiledConfiguredMarginNumerator: null,
      primitiveAllGroundStatesHardFeasible: null,
      compiledAllGroundStatesHardFeasible: null,
      quantumAdvantageClaimAllowed: false,
    };
  }
  if (
    states > maxStates ||
    states * (n + model.quadratic.length + problem.couplings.size + m + agents + 1) > MAX_WORK
  )
    return empty('budget-exhausted');
  const weights = problem.weights.flat().map(exactBinary64Units);
  const forbidden = problem.ineligible.flat();
  const interactions = [...problem.couplings].map(([key, value]) => ({
    ...decodeCouplingKey(key, n),
    weight: exactBinary64Units(value),
  }));
  const linear = model.linear.map(exactBinary64Units),
    quadratic = model.quadratic.map((q) => ({ ...q, weight: exactBinary64Units(q.coefficient) })),
    offset = exactBinary64Units(model.offset);
  const groups = new Map<string, Group>(),
    perTask = new Int32Array(m),
    perAgent = new Int32Array(agents);
  let bestValid: bigint | null = null,
    compiledValid: bigint | null = null,
    compiledInvalid: bigint | null = null,
    feasibleStates = 0;
  const bits = (state: number) => Array.from({ length: n }, (_, i) => (state >>> i) & 1);
  for (let state = 0; state < states; state++) {
    if ((state & 255) === 0) checkpoint?.();
    perTask.fill(0);
    perAgent.fill(0);
    let welfare = 0n,
      energy = offset,
      forbiddenCount = 0;
    for (let i = 0; i < n; i++)
      if ((state >>> i) & 1) {
        welfare += weights[i]!;
        energy += linear[i]!;
        perTask[Math.floor(i / agents)]!++;
        perAgent[i % agents]!++;
        if (forbidden[i]) forbiddenCount++;
      }
    for (const c of interactions)
      if ((state >>> c.q1) & 1 && (state >>> c.q2) & 1) welfare += c.weight;
    for (const q of quadratic)
      if ((state >>> q.left) & 1 && (state >>> q.right) & 1) energy += q.weight;
    let a = 2 * forbiddenCount,
      b = 0;
    for (const count of perTask) a += (count - 1) ** 2;
    for (const count of perAgent) b += (count * (count - 1)) / 2;
    if (a === 0 && b === 0) {
      feasibleStates++;
      if (bestValid === null || welfare > bestValid) bestValid = welfare;
      if (compiledValid === null || energy < compiledValid) compiledValid = energy;
    } else {
      const key = `${a}:${b}`,
        existing = groups.get(key);
      if (existing === undefined || welfare > existing.maxWelfare)
        groups.set(key, { a, b, maxWelfare: welfare, state });
      if (compiledInvalid === null || energy < compiledInvalid) compiledInvalid = energy;
    }
  }
  checkpoint?.();
  if (bestValid === null || compiledValid === null) return empty('hard-infeasible', states);
  const valid = bestValid;
  let maxThreshold: { rhs: bigint; denominator: number; state: number } | null = null,
    minimumMargin: bigint | null = null;
  const p1 = exactBinary64Units(problem.penaltyOneHot),
    pcap = exactBinary64Units(problem.penaltyCapacity);
  const violationClasses: PenaltyViolationClass[] = [];
  for (const g of [...groups.values()].sort((x, y) => x.a - y.a || x.b - y.b)) {
    const rhs = g.maxWelfare - valid,
      denominator = g.a + g.b;
    if (
      maxThreshold === null ||
      rhs * BigInt(maxThreshold.denominator) > maxThreshold.rhs * BigInt(denominator)
    )
      maxThreshold = { rhs, denominator, state: g.state };
    const margin = p1 * BigInt(g.a) + pcap * BigInt(g.b) - rhs;
    if (minimumMargin === null || margin < minimumMargin) minimumMargin = margin;
    violationClasses.push({
      oneHotAndEligibilityUnits: g.a,
      capacityUnits: g.b,
      maxInvalidWelfareNumerator: g.maxWelfare.toString(),
      welfareExcessOverBestFeasibleNumerator: rhs.toString(),
      witnessBits: bits(g.state),
    });
  }
  // There is always at least one invalid bitstring (all zeros, nonempty tasks).
  if (maxThreshold === null || minimumMargin === null || compiledInvalid === null)
    throw new Error('Missing invalid assignment class');
  checkpoint?.();
  const threshold = maxThreshold;
  const primitiveMargin = minimumMargin,
    compiledMargin = compiledInvalid - compiledValid;
  const integerCandidate =
    threshold.rhs < 0n ? 0n : threshold.rhs / (BigInt(threshold.denominator) * (1n << 1074n)) + 1n;
  const minimumNonnegativeIntegerPenalty =
    integerCandidate <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(integerCandidate) : null;
  return {
    problemDigest: model.problemDigest,
    status: 'complete',
    statesVisited: states,
    feasibleStates,
    bestFeasibleWelfareNumerator: valid.toString(),
    exponent2: -1074,
    uniformThreshold: {
      numerator: threshold.rhs.toString(),
      exponent2: -1074,
      denominator: threshold.denominator,
      approximate: approx(threshold.rhs, threshold.denominator),
      strict: true,
      zeroPenaltySuffices: threshold.rhs < 0n,
      minimumNonnegativeIntegerPenalty,
      witnessBits: bits(threshold.state),
    },
    violationClasses,
    primitiveConfiguredMarginNumerator: primitiveMargin.toString(),
    compiledConfiguredMarginNumerator: compiledMargin.toString(),
    primitiveAllGroundStatesHardFeasible: primitiveMargin > 0n,
    compiledAllGroundStatesHardFeasible: compiledMargin > 0n,
    quantumAdvantageClaimAllowed: false,
  };
}
