/** Exact binary64 polynomial scale/offset and raw phase transport evidence. */
import type { AssignmentProblem } from '../core/quantum-optimizer.js';
import {
  prepareAssignmentQuboMilp,
  exactBinary64Units,
  type AssignmentQuboMilpModel,
} from './assignment-qubo-milp-evidence.js';
export interface AssignmentQuboUniformMoments {
  readonly problemDigest: string;
  readonly meanNumerator: string;
  readonly meanExponent2: -1076;
  readonly varianceNumerator: string;
  readonly varianceExponent2: -2152;
  readonly standardDeviationApprox: number | null;
  readonly constant: boolean;
}
export interface QuboRawAngleTransfer {
  readonly sourceGamma: number;
  readonly targetGamma: number | null;
  /** Sum of absolute coefficient phase residuals; exact numerator, exponent -2148. */
  readonly phaseResidualUpperNumerator: string | null;
  readonly phaseResidualExponent2: -2148;
  readonly exactPhaseTransport: boolean;
}
export interface QuboScaleTransportReport {
  readonly sourceDigest: string;
  readonly targetDigest: string;
  readonly status:
    'scaled' | 'incompatible-interpretation' | 'not-proportional' | 'flat-unidentifiable';
  readonly scaleNumerator: string | null;
  readonly scaleDenominator: string | null;
  /** targetOffset-kappa*sourceOffset, numerator * 2^-1074/scaleDenominator. */
  readonly offsetShiftNumerator: string | null;
  readonly offsetShiftExponent2: -1074;
  readonly mismatchTerm: string | null;
  readonly angles: readonly QuboRawAngleTransfer[];
  readonly totalPhaseResidualUpperNumerator: string | null;
  readonly phaseResidualExponent2: -2148;
  readonly quantumAdvantageClaimAllowed: false;
}
function abs(x: bigint) {
  return x < 0n ? -x : x;
}
function gcd(a: bigint, b: bigint) {
  a = abs(a);
  b = abs(b);
  while (b) {
    const r = a % b;
    a = b;
    b = r;
  }
  return a;
}
function sqrtFloor(n: bigint): bigint {
  if (n < 2n) return n;
  let x = 1n << BigInt(Math.ceil(n.toString(2).length / 2));
  for (;;) {
    const next = (x + n / x) >> 1n;
    if (next >= x) return x;
    x = next;
  }
}
function roundedDeviation(variance: bigint): number | null {
  if (variance === 0n) return 0;
  const e = Math.floor((variance.toString(2).length - 1) / 2) - 2,
    step = Math.max(0, e - 52);
  if (step > 2045) return null;
  const d = 4n << BigInt(step),
    floor = sqrtFloor(variance) / d;
  let q = floor;
  const midpoint = (2n * floor + 1n) * d,
    square = midpoint * midpoint;
  if (4n * variance > square || (4n * variance === square && floor % 2n === 1n)) q++;
  const value = Number(q) * 2 ** (step - 1074);
  return Number.isFinite(value) ? value : null;
}
/** Expand x_i=(1-z_i)/2 at common exponent -1076. Distinct nonidentity
 * spin characters are orthogonal under uniform samples, so variance is the
 * sum of squared coefficients, not the Frobenius norm of an arbitrary
 * binary-QUBO matrix convention.
 */
export function summarizeAssignmentQuboUniformMoments(
  problem: AssignmentProblem,
): AssignmentQuboUniformMoments {
  const model = prepareAssignmentQuboMilp(problem),
    h = model.linear.map((v) => -2n * exactBinary64Units(v));
  let mean = 4n * exactBinary64Units(model.offset);
  for (const x of model.linear) mean += 2n * exactBinary64Units(x);
  let variance = 0n;
  for (const term of model.quadratic) {
    const c = exactBinary64Units(term.coefficient);
    mean += c;
    h[term.left]! -= c;
    h[term.right]! -= c;
    variance += c * c;
  }
  for (const c of h) variance += c * c;

  return {
    problemDigest: model.problemDigest,
    meanNumerator: mean.toString(),
    meanExponent2: -1076,
    varianceNumerator: variance.toString(),
    varianceExponent2: -2152,
    standardDeviationApprox: roundedDeviation(variance),
    constant: variance === 0n,
  };
}
function termMap(model: AssignmentQuboMilpModel): Map<string, bigint> {
  const map = new Map<string, bigint>();
  for (let i = 0; i < model.linear.length; i++) {
    const c = exactBinary64Units(model.linear[i]!);
    if (c !== 0n) map.set('l:' + String(i), c);
  }
  for (const t of model.quadratic) {
    const c = exactBinary64Units(t.coefficient);
    if (c !== 0n) map.set('q:' + String(t.left) + ':' + String(t.right), c);
  }
  return map;
}
function hardInterpretation(a: AssignmentProblem, b: AssignmentProblem): boolean {
  return (
    JSON.stringify([a.taskIds, a.agentIds, a.ineligible]) ===
    JSON.stringify([b.taskIds, b.agentIds, b.ineligible])
  );
}
/** Round N/D in binary64 units (2^-1074) to nearest representable double,
 * using integer ties-to-even, including subnormals and normal mantissa carry.
 * Return null for overflow. */
function roundedUnits(n: bigint, d: bigint): number | null {
  if (n === 0n) return 0;
  const sign = n < 0n ? -1 : 1,
    a = abs(n);
  let e = a.toString(2).length - d.toString(2).length;
  if (e >= 0 ? a < d << BigInt(e) : a << BigInt(-e) < d) e--;
  const step = Math.max(0, e - 52);
  if (step > 2045) return null;
  const denom = d << BigInt(step);
  let q = a / denom;
  const r = a % denom;
  if (r * 2n > denom || (r * 2n === denom && q % 2n === 1n)) q++;
  const value = sign * Number(q) * 2 ** (step - 1074);
  return Number.isFinite(value) ? value : null;
}
/** Eq. 11–12 of arXiv:2509.19035v3 apply when the ACTUAL cost
 * polynomial changes by a positive scalar plus a constant, with the same
 * hard assignment interpretation. Transport is for raw cost-phase angles,
 * not angles already trained on a normalized spectrum. A rounded target
 * angle may fail exact equality; the exact coefficient L1 phase residual
 * is reported rather than claiming perfect phase preservation.
 */
export function certifyAssignmentQuboScaleTransport(
  source: AssignmentProblem,
  target: AssignmentProblem,
  rawGammas: readonly number[],
): QuboScaleTransportReport {
  if (
    rawGammas.length < 1 ||
    rawGammas.length > 4096 ||
    Array.from(rawGammas).some((x: unknown) => typeof x !== 'number' || !Number.isFinite(x))
  )
    throw new RangeError('Invalid raw QUBO angle schedule');
  const a = prepareAssignmentQuboMilp(source),
    b = prepareAssignmentQuboMilp(target),
    am = termMap(a),
    bm = termMap(b);
  const keys = [...new Set([...am.keys(), ...bm.keys()])].sort();
  if (keys.length * rawGammas.length > 5_000_000)
    throw new RangeError('Raw phase transport work budget exceeded');
  function failure(
    status: QuboScaleTransportReport['status'],
    mismatchTerm: string | null = null,
  ): QuboScaleTransportReport {
    return {
      sourceDigest: a.problemDigest,
      targetDigest: b.problemDigest,
      status,
      scaleNumerator: null,
      scaleDenominator: null,
      offsetShiftNumerator: null,
      offsetShiftExponent2: -1074,
      mismatchTerm,
      angles: [],
      totalPhaseResidualUpperNumerator: null,
      phaseResidualExponent2: -2148,
      quantumAdvantageClaimAllowed: false,
    };
  }
  if (!hardInterpretation(source, target)) return failure('incompatible-interpretation');
  if (keys.length === 0) return failure('flat-unidentifiable');
  let num = 0n,
    den = 0n;
  for (const key of keys) {
    const x = am.get(key) ?? 0n,
      y = bm.get(key) ?? 0n;
    if (x === 0n || y === 0n || x < 0n !== y < 0n) return failure('not-proportional', key);
    if (den === 0n) {
      const d = gcd(x, y);
      num = abs(y) / d;
      den = abs(x) / d;
    } else if (x * num !== y * den) return failure('not-proportional', key);
  }
  const offset = exactBinary64Units(b.offset) * den - exactBinary64Units(a.offset) * num;
  let total = 0n;
  const angles = rawGammas.map((sourceGamma) => {
    const g = exactBinary64Units(sourceGamma),
      targetGamma = roundedUnits(g * den, num);
    if (targetGamma === null) {
      return {
        sourceGamma,
        targetGamma,
        phaseResidualUpperNumerator: null,
        phaseResidualExponent2: -2148 as const,
        exactPhaseTransport: false,
      };
    }
    const h = exactBinary64Units(targetGamma);
    let residual = 0n;
    for (const key of keys) residual += abs(h * bm.get(key)! - g * am.get(key)!);
    total += residual;
    return {
      sourceGamma,
      targetGamma,
      phaseResidualUpperNumerator: residual.toString(),
      phaseResidualExponent2: -2148 as const,
      exactPhaseTransport: residual === 0n,
    };
  });
  return {
    sourceDigest: a.problemDigest,
    targetDigest: b.problemDigest,
    status: 'scaled',
    scaleNumerator: num.toString(),
    scaleDenominator: den.toString(),
    offsetShiftNumerator: offset.toString(),
    offsetShiftExponent2: -1074,
    mismatchTerm: null,
    angles,
    totalPhaseResidualUpperNumerator: angles.every((angle) => angle.targetGamma !== null)
      ? total.toString()
      : null,
    phaseResidualExponent2: -2148,
    quantumAdvantageClaimAllowed: false,
  };
}
