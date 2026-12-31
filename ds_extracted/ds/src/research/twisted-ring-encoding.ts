/** First-harmonic angular Ising encoding, arXiv:2612.45580v1 §II, III, V.
 * Analytic readout is exact on codewords; binary64 compiled values are numerical.
 * The optional ground-manifold guard uses exact dyadic units of stored coefficients. */
import { exactBinary64Units as units } from '../utils/exact-binary64.js';

export interface RingComplex {
  readonly re: number;
  readonly im: number;
}
export interface RingPairCost extends RingComplex {
  readonly left: number;
  readonly right: number;
}
export interface RingIsingTerm {
  readonly left: number;
  readonly right: number;
  readonly coefficient: number;
}
function dimension(n: number): void {
  if (!Number.isSafeInteger(n) || n < 3 || n > 32)
    throw new RangeError('Twisted ring requires 3–32 qubits');
}
function bitWord(bits: readonly number[]): void {
  dimension(bits.length);
  if (Array.from(bits).some((b) => b !== 0 && b !== 1))
    throw new RangeError('Invalid twisted-ring bit');
}
export function twistedRingCodeword(n: number, value: number): number[] {
  dimension(n);
  if (!Number.isSafeInteger(value) || value < 0 || value >= 2 * n)
    throw new RangeError('Invalid twisted-ring value');
  return Array.from({ length: n }, (_, i) =>
    value <= n ? Number(i < value) : Number(i >= value - n),
  );
}
export function twistedRingUnsatisfiedBonds(bits: readonly number[]): number {
  bitWord(bits);
  let count = Number(bits[0] === bits.at(-1));
  for (let i = 1; i < bits.length; i++) if (bits[i] !== bits[i - 1]) count++;
  return count;
}
export function decodeTwistedRing(bits: readonly number[]): number | null {
  if (twistedRingUnsatisfiedBonds(bits) !== 1) return null;
  const w = bits.reduce((a, b) => a + b, 0);
  return bits[0] === 1 ? w : (2 * bits.length - w) % (2 * bits.length);
}
export function twistedRingReadoutCoefficients(n: number): RingComplex[] {
  dimension(n);
  const a = Math.PI / n;
  return Array.from({ length: n }, (_, i) => ({
    re: (Math.cos(a * i) - Math.cos(a * (i + 1))) / 2,
    im: (Math.sin(a * i) - Math.sin(a * (i + 1))) / 2,
  }));
}
export function twistedRingReadout(bits: readonly number[]): RingComplex {
  bitWord(bits);
  const coeff = twistedRingReadoutCoefficients(bits.length);
  return coeff.reduce(
    (acc, c, i) => ({
      re: acc.re + (1 - 2 * bits[i]!) * c.re,
      im: acc.im + (1 - 2 * bits[i]!) * c.im,
    }),
    { re: 0, im: 0 },
  );
}
function complex(z: RingComplex): void {
  if (
    !Number.isFinite(z.re) ||
    !Number.isFinite(z.im) ||
    Math.abs(z.re) > 1e9 ||
    Math.abs(z.im) > 1e9
  )
    throw new RangeError('Angular cost coefficient exceeds bounded finite range');
}
/** Compile cost 2Re(sum conjugate(u_a)x_a + sum Q_ab conjugate(x_a)x_b).
 * Diagonal Q entries are not accepted: their constant on codewords cannot
 * simply be extended as |x|^2 on invalid states. */
export function compileTwistedRingFirstHarmonic(
  n: number,
  fields: readonly RingComplex[],
  pairs: readonly RingPairCost[],
  penalty: number,
) {
  dimension(n);
  if (
    fields.length < 1 ||
    fields.length > 16 ||
    pairs.length > 120 ||
    !Number.isFinite(penalty) ||
    penalty <= 0 ||
    penalty > 1e12
  )
    throw new RangeError('Invalid bounded angular compilation');
  const r = fields.length,
    coeff = twistedRingReadoutCoefficients(n);
  const linear: number[] = [];
  for (const u of fields) {
    complex(u);
    for (const c of coeff) linear.push(2 * (u.re * c.re + u.im * c.im));
  }
  const quadratic: RingIsingTerm[] = [];
  const seen = new Set<string>();
  const incident = Array.from({ length: r }, () => 0n);
  const abs = (x: bigint) => (x < 0n ? -x : x);
  for (const [i, h] of linear.entries()) incident[Math.floor(i / n)]! += abs(units(h));
  for (const pair of pairs) {
    complex(pair);
    const { left, right } = pair;
    if (
      !Number.isSafeInteger(left) ||
      !Number.isSafeInteger(right) ||
      left < 0 ||
      right >= r ||
      left >= right
    )
      throw new RangeError('Angular pairs require distinct ordered register indices');
    const key = left + ':' + right;
    if (seen.has(key)) throw new RangeError('Duplicate angular pair');
    seen.add(key);
    for (const [i, a] of coeff.entries())
      for (const [j, b] of coeff.entries()) {
        const re = a.re * b.re + a.im * b.im,
          im = a.re * b.im - a.im * b.re;
        const value = 2 * (pair.re * re - pair.im * im);
        if (value === 0) continue;
        quadratic.push({ left: left * n + i, right: right * n + j, coefficient: value });
        const size = abs(units(value));
        incident[left]! += size;
        incident[right]! += size;
      }
  }
  // Independent ring term is kept separate rather than folding rounded
  // numbers into other coefficients. Replacing an invalid register removes
  // >=4J of ring energy; the stored cost can increase by at most 2 C_a.
  const ring: RingIsingTerm[] = [];
  const margins = incident.map((c) => (4n * units(penalty) - 2n * c).toString());
  for (let a = 0; a < r; a++)
    for (let i = 0; i < n; i++)
      ring.push({
        left: a * n + i,
        right: a * n + ((i + 1) % n),
        coefficient: i === n - 1 ? penalty : -penalty,
      });
  return {
    registers: r,
    qubits: r * n,
    linear,
    quadratic,
    ring,
    penalty,
    exactMarginNumerators: margins,
    exponent2: -1074 as const,
    strictStoredCoefficientGroundManifoldCertified: margins.every((m) => BigInt(m) > 0n),
    analyticScope: 'first-harmonic-codeword-readout',
  };
}
