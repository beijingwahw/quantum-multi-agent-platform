/** Internal exact fractions in [0,1], with a caller-supplied denominator bit budget. */
export interface ExactProbability {
  readonly p: bigint;
  readonly q: bigint;
}
function gcd(a: bigint, b: bigint): bigint {
  while (b !== 0n) {
    const r = a % b;
    a = b;
    b = r;
  }
  return a;
}
export function exactProbability(p: bigint, q: bigint, bits: number): ExactProbability {
  if (q <= 0n || p < 0n || p > q) throw new RangeError('Invalid exact probability');
  const g = gcd(p, q),
    result = { p: p / g, q: q / g };
  if (result.q.toString(2).length > bits)
    throw new RangeError('Exact probability rational bit budget exceeded');
  return result;
}
export function addExactProbability(
  a: ExactProbability,
  b: ExactProbability,
  bits: number,
): ExactProbability {
  return exactProbability(a.p * b.q + b.p * a.q, a.q * b.q, bits);
}
export function xorExactProbability(
  a: ExactProbability,
  b: ExactProbability,
  bits: number,
): ExactProbability {
  return exactProbability(a.p * b.q + b.p * a.q - 2n * a.p * b.p, a.q * b.q, bits);
}
export function conditionalExactProbability(
  event: ExactProbability,
  condition: ExactProbability,
  bits: number,
): ExactProbability | null {
  return condition.p === 0n
    ? null
    : exactProbability(event.p * condition.q, event.q * condition.p, bits);
}
export function serializeExactProbability(value: ExactProbability): {
  readonly numerator: string;
  readonly denominator: string;
} {
  return { numerator: value.p.toString(), denominator: value.q.toString() };
}
