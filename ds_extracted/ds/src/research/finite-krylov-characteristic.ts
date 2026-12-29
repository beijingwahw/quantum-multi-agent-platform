import { createHash } from 'node:crypto';
/** Exact finite discrete spectral measure and monic Krylov/Lanczos recurrence.
 * Rational unit-circle phases avoid numerical orthogonalization and trigonometric ambiguity. */
interface UnitPhase {
  readonly realNumerator: number;
  readonly imagNumerator: number;
  readonly denominator: number;
}
export interface FiniteKrylovCharacteristicRequest {
  readonly contextId: string;
  readonly spectrum: ReadonlyArray<{
    readonly energy: number;
    readonly weightNumerator: number;
    readonly weightDenominator: number;
  }>;
  /** exp(-i t) and exp(i phi), with integer energies in the declared time unit. */
  readonly timePhase: UnitPhase;
  readonly complexityPhase: UnitPhase;
  readonly maxWork: number;
  readonly maxIntegerBits: number;
}
type F = { n: bigint; d: bigint };
type C = { re: F; im: F };
const Z: F = { n: 0n, d: 1n },
  O: F = { n: 1n, d: 1n };
const ONE: C = { re: O, im: Z };
const abs = (x: bigint) => (x < 0n ? -x : x);
const pos = (x: number) => Number.isSafeInteger(x) && x > 0;
const nonneg = (x: number) => Number.isSafeInteger(x) && x >= 0;
const isArray = (x: unknown): boolean => Array.isArray(x);
function gcd(a: bigint, b: bigint) {
  a = abs(a);
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}
const out = (x: F) => ({ numerator: x.n.toString(), denominator: x.d.toString() });
export function evaluateFiniteKrylovCharacteristic(r: FiniteKrylovCharacteristicRequest) {
  if (
    typeof r.contextId !== 'string' ||
    !r.contextId.trim() ||
    !isArray(r.spectrum) ||
    r.spectrum.length < 1 ||
    r.spectrum.length > 64 ||
    !pos(r.maxWork) ||
    r.maxWork > 2000000 ||
    !pos(r.maxIntegerBits) ||
    r.maxIntegerBits > 65536
  )
    throw new RangeError('Invalid bounded finite Krylov request');
  let work = 0;
  const charge = () => {
    if (work === r.maxWork) throw new RangeError('Krylov work budget exhausted');
    work++;
  };
  function f(a: bigint, b = 1n): F {
    charge();
    if (b <= 0n) throw new RangeError('Invalid Krylov denominator');
    const g = gcd(a, b),
      n = a / g,
      d = b / g;
    if (abs(n).toString(2).length > r.maxIntegerBits || d.toString(2).length > r.maxIntegerBits)
      throw new RangeError('Krylov integer budget exhausted');
    return { n, d };
  }
  const add = (a: F, b: F) => f(a.n * b.d + b.n * a.d, a.d * b.d),
    neg = (a: F): F => ({ n: -a.n, d: a.d }),
    sub = (a: F, b: F) => add(a, neg(b)),
    mul = (a: F, b: F) => f(a.n * b.n, a.d * b.d),
    div = (a: F, b: F) => {
      if (b.n <= 0n) throw new Error('Nonpositive Krylov norm');
      return f(a.n * b.d, a.d * b.n);
    };
  const ca = (a: C, b: C): C => ({ re: add(a.re, b.re), im: add(a.im, b.im) }),
    cs = (a: C, b: F): C => ({ re: mul(a.re, b), im: mul(a.im, b) }),
    cm = (a: C, b: C): C => ({
      re: sub(mul(a.re, b.re), mul(a.im, b.im)),
      im: add(mul(a.re, b.im), mul(a.im, b.re)),
    });
  const cp = (a: C, n: number) => {
    let x = n < 0 ? { re: a.re, im: neg(a.im) } : a,
      y = ONE,
      k = Math.abs(n);
    while (k > 0) {
      if (k % 2 === 1) y = cm(y, x);
      k = Math.floor(k / 2);
      if (k > 0) x = cm(x, x);
    }
    return y;
  };
  function phase(v: UnitPhase): C {
    const raw: unknown = v;
    if (
      raw === null ||
      typeof raw !== 'object' ||
      !Number.isSafeInteger(v.realNumerator) ||
      !Number.isSafeInteger(v.imagNumerator) ||
      !pos(v.denominator)
    )
      throw new RangeError('Invalid Krylov phase');
    const a = BigInt(v.realNumerator),
      b = BigInt(v.imagNumerator),
      d = BigInt(v.denominator);
    if (a * a + b * b !== d * d) throw new RangeError('Krylov phase must be exactly unitary');
    return { re: f(a, d), im: f(b, d) };
  }
  const time = phase(r.timePhase),
    angle = phase(r.complexityPhase),
    measure = new Map<number, F>();
  let total = Z;
  for (const row of r.spectrum) {
    const raw: unknown = row;
    if (
      raw === null ||
      typeof raw !== 'object' ||
      !Number.isSafeInteger(row.energy) ||
      Math.abs(row.energy) > 1024 ||
      !nonneg(row.weightNumerator) ||
      !pos(row.weightDenominator) ||
      row.weightNumerator > row.weightDenominator
    )
      throw new RangeError('Invalid Krylov spectral mass');
    const w = f(BigInt(row.weightNumerator), BigInt(row.weightDenominator));
    total = add(total, w);
    if (w.n !== 0n) measure.set(row.energy, add(measure.get(row.energy) ?? Z, w));
  }
  if (total.n !== total.d) throw new RangeError('Krylov spectral masses must sum to one');
  const rows = [...measure].sort((a, b) => a[0] - b[0]),
    d = rows.length;
  const E = rows.map(([e]) => f(BigInt(e))),
    W = rows.map(([, w]) => w),
    ph = rows.map(([e]) => cp(time, e));
  const dot = (a: F[], b: F[]) => a.reduce((s, x, i) => add(s, mul(W[i]!, mul(x, b[i]!))), Z);
  let p = Array<F>(d).fill(O),
    prev = Array<F>(d).fill(Z),
    prevNorm = O;
  let mass = Z,
    mean = Z,
    second = Z,
    characteristic: C = { re: Z, im: Z },
    z = ONE;
  const recurrence = [];
  for (let k = 0; k < d; k++) {
    const norm = dot(p, p),
      beta = k === 0 ? Z : div(norm, prevNorm);
    const ep = p.map((x, i) => mul(x, E[i]!)),
      alpha = div(dot(p, ep), norm);
    let a: C = { re: Z, im: Z };
    for (let i = 0; i < d; i++) a = ca(a, cs(ph[i]!, mul(W[i]!, p[i]!)));
    const probability = div(add(mul(a.re, a.re), mul(a.im, a.im)), norm);
    mass = add(mass, probability);
    mean = add(mean, mul(probability, f(BigInt(k))));
    second = add(second, mul(probability, f(BigInt(k * k))));
    characteristic = ca(characteristic, cs(z, probability));
    z = cm(z, angle);
    recurrence.push({
      index: k,
      alpha: out(alpha),
      betaSquared: out(beta),
      monicNormSquared: out(norm),
      probability: out(probability),
    });
    const next = p.map((x, i) => sub(mul(sub(E[i]!, alpha), x), mul(beta, prev[i]!)));
    // At exact finite support exhaustion the monic polynomial vanishes everywhere.
    if (k === d - 1 && next.some((v) => v.n !== 0n))
      throw new Error('Krylov finite support recurrence did not close');
    prev = p;
    prevNorm = norm;
    p = next;
  }
  if (mass.n !== mass.d) throw new Error('Krylov probability normalization mismatch');
  const variance = sub(second, mul(mean, mean));
  return {
    contextDigest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
    dimension: d,
    recurrence,
    complexityMean: out(mean),
    complexityVariance: out(variance),
    loschmidtCharacteristic: { real: out(characteristic.re), imag: out(characteristic.im) },
    characteristicDerivativeAtZero: { real: out(Z), imag: out(mean) },
    work,
    scope: 'finite-declared-discrete-krylov-spectral-measure' as const,
    chaosClassificationProved: false as const,
  };
}
