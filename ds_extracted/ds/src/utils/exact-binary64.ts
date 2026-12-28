/** Exact finite binary64 arithmetic on the common unit 2^-1074. */
const view = new DataView(new ArrayBuffer(8));
export function exactBinary64Units(value: number): bigint {
  if (!Number.isFinite(value)) throw new RangeError('Expected finite binary64 value');
  view.setFloat64(0, value);
  const bits = view.getBigUint64(0),
    exponent = Number((bits >> 52n) & 0x7ffn),
    fraction = bits & ((1n << 52n) - 1n);
  const magnitude = exponent === 0 ? fraction : ((1n << 52n) | fraction) << BigInt(exponent - 1);
  return bits >> 63n === 0n ? magnitude : -magnitude;
}
/** Round N/D in binary64 units, with ties-to-even and overflow reported
 * separately. The underlying rational remains exact. */
export function roundExactBinary64Units(n: bigint, d: bigint): number | null {
  if (d <= 0n) throw new RangeError('Expected positive exact binary64 denominator');
  if (n === 0n) return 0;
  const sign = n < 0n ? -1 : 1,
    a = n < 0n ? -n : n;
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
/** Largest representable nonnegative binary64 value no larger than exact
 * units. Used for a sufficient lower bound on a declared dual price. */
export function floorPositiveBinary64Units(units: bigint): number | null {
  if (units < 0n) throw new RangeError('Expected nonnegative exact binary64 units');
  if (units > exactBinary64Units(Number.MAX_VALUE)) return null;
  const rounded = roundExactBinary64Units(units, 1n);
  if (rounded === null) return null;
  if (exactBinary64Units(rounded) <= units) return rounded;
  view.setFloat64(0, rounded);
  view.setBigUint64(0, view.getBigUint64(0) - 1n);
  return view.getFloat64(0);
}
