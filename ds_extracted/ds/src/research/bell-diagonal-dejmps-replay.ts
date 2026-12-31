import {
  exactProbability,
  parseExactProbabilityFraction,
  addExactProbability,
  conditionalExactProbability,
  serializeExactProbability,
  type ExactProbability,
} from './exact-probability.js';
import type {
  BellDiagonalDejmpsRequest,
  BellDiagonalProbability,
  evaluateBellDiagonalDejmps,
} from './bell-diagonal-dejmps.js';
/** Independent explicit four-bin ideal DEJMPS map in the original Bell
 * label order [00,01,10,11]. Use named joint entries rather than the
 * primary symplectic parity loop. */
export function evaluateBellDiagonalDejmpsIndependently(
  r: BellDiagonalDejmpsRequest,
): ReturnType<typeof evaluateBellDiagonalDejmps> {
  const bits = r.maxIntegerBits;
  if (!Number.isSafeInteger(bits) || bits < 1 || bits > 65536)
    throw new RangeError('Invalid independent Bell probability budget');
  const zero = exactProbability(0n, 1n, bits),
    parse = (x: BellDiagonalProbability) =>
      parseExactProbabilityFraction(x.numerator, x.denominator, bits),
    add = (a: ExactProbability, b: ExactProbability) => addExactProbability(a, b, bits),
    mul = (a: ExactProbability, b: ExactProbability) =>
      exactProbability(a.p * b.p, a.q * b.q, bits);
  const normalize = (raw: readonly BellDiagonalProbability[], length: number) => {
    if (raw.length !== length) throw new RangeError('Invalid original Bell mass population');
    const values = Array.from(raw, parse),
      sum = values.reduce(add, zero);
    if (sum.p !== sum.q) throw new RangeError('Unnormalized original Bell mass');
    return values;
  };
  let j: ExactProbability[][];
  if (r.inputs.independence === 'independent') {
    const a = normalize(r.inputs.control, 4),
      b = normalize(r.inputs.target, 4);
    j = a.map((x) => b.map((y) => mul(x, y)));
  } else {
    const isArray = (x: unknown): boolean => Array.isArray(x);
    if (
      !Object.is(r.inputs.independence, 'declared-joint') ||
      !isArray(r.inputs.joint) ||
      !Object.is(r.inputs.joint.length, 4) ||
      r.inputs.joint.some((row) => !Object.is(row.length, 4))
    )
      throw new RangeError('Invalid original declared Bell joint');
    const flat = normalize(r.inputs.joint.flat(), 16);
    j = Array.from({ length: 4 }, (_, i) => flat.slice(4 * i, 4 * i + 4));
  }
  const out = [
    add(j[0]![0]!, j[3]![3]!),
    add(j[0]![3]!, j[3]![0]!),
    add(j[1]![1]!, j[2]![2]!),
    add(j[1]![2]!, j[2]![1]!),
  ];
  const success = out.reduce(add, zero),
    posterior =
      success.p === 0n
        ? null
        : out.map((x) => serializeExactProbability(conditionalExactProbability(x, success, bits)!));
  return {
    successProbability: serializeExactProbability(success),
    conditionalOutput: posterior,
    unconditionalRetainedBellMass: out.map(serializeExactProbability),
    scope: 'declared-ideal-bell-diagonal-dejmps' as const,
  };
}
export function verifyBellDiagonalDejmps(
  r: BellDiagonalDejmpsRequest,
  e: ReturnType<typeof evaluateBellDiagonalDejmps>,
) {
  try {
    const v = evaluateBellDiagonalDejmpsIndependently(r);
    return {
      valid: JSON.stringify(v) === JSON.stringify(e),
      error:
        JSON.stringify(v) === JSON.stringify(e)
          ? null
          : 'Independent explicit Bell outcome bins differ',
    };
  } catch (error) {
    return { valid: false, error: error instanceof Error ? error.message : String(error) };
  }
}
