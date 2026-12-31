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
/** Parse canonical, bounded exact probability input without a binary64 round trip. */
export function parseExactProbabilityFraction(
  numerator: number | string,
  denominator: number | string,
  bits: number,
): ExactProbability {
  if (!Number.isSafeInteger(bits) || bits < 1 || bits > 65536)
    throw new RangeError('Invalid exact probability integer bound');
  const integer = (value: number | string) => {
    let n: bigint;
    if (typeof value === 'number') {
      if (!Number.isSafeInteger(value) || value < 0)
        throw new RangeError('Invalid exact probability integer');
      n = BigInt(value);
    } else {
      if (
        typeof value !== 'string' ||
        value.length > Math.ceil(bits / 3) + 1 ||
        !/^(0|[1-9][0-9]*)$/.test(value)
      )
        throw new RangeError('Invalid bounded exact probability integer');
      n = BigInt(value);
    }
    if (n.toString(2).length > bits)
      throw new RangeError('Exact probability integer bound exceeded');
    return n;
  };
  return exactProbability(integer(numerator), integer(denominator), bits);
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

/** Log representation of a validated reduced fraction without a binary64 probability round-trip. */
function logRatio(p: bigint, q: bigint): number {
  const split = (x: bigint) => {
    const shift = Math.max(0, x.toString(2).length - 53);
    return { mantissa: Number(x >> BigInt(shift)), shift };
  };
  const a = split(p),
    b = split(q);
  return Math.log(a.mantissa / b.mantissa) + (a.shift - b.shift) * Math.LN2;
}
export function exactProbabilityLog(v: ExactProbability): number | null {
  if (v.p === 0n) return null;
  if (v.p === v.q) return 0;
  return v.p * 2n <= v.q ? logRatio(v.p, v.q) : Math.log1p(-Math.exp(logRatio(v.q - v.p, v.q)));
}
