import { createHash } from 'node:crypto';
/** Fixed-spectrum diagonal conserved-charge transport by exact CNOT conjugation.
 * Eq. 11 of arXiv:2508.19556v2 motivates a local/wide split. */
export interface IsospectralLocalChargeRequest {
  readonly contextId: string;
  readonly qubits: number;
  readonly gates: ReadonlyArray<{ readonly control: number; readonly target: number }>;
  readonly terms: ReadonlyArray<{ readonly pauli: string; readonly numerator: number }>;
  readonly coefficientDenominator: number;
  readonly initialZ: ReadonlyArray<{ readonly numerator: number; readonly denominator: number }>;
  readonly maximumVisibleWeight: number;
  readonly maxExactNormRank: number;
  readonly maxWork: number;
  readonly maxIntegerBits: number;
}
type F = { n: bigint; d: bigint };
const abs = (x: bigint) => (x < 0n ? -x : x);
const nonneg = (x: number) => Number.isSafeInteger(x) && x >= 0;
const pos = (x: number) => nonneg(x) && x > 0;
const isArray = (x: unknown): boolean => Array.isArray(x);
const pop = (x: bigint) => {
  let p = 0;
  while (x !== 0n) {
    x &= x - 1n;
    p++;
  }
  return p;
};
function gcd(a: bigint, b: bigint) {
  a = abs(a);
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}
const out = (x: F) => ({ numerator: x.n.toString(), denominator: x.d.toString() });
export function evaluateIsospectralLocalCharge(r: IsospectralLocalChargeRequest) {
  const n = r.qubits;
  if (
    typeof r.contextId !== 'string' ||
    !r.contextId.trim() ||
    !pos(n) ||
    n > 128 ||
    !isArray(r.gates) ||
    r.gates.length > 4096 ||
    !isArray(r.terms) ||
    r.terms.length < 1 ||
    r.terms.length > 4096 ||
    !pos(r.coefficientDenominator) ||
    !isArray(r.initialZ) ||
    r.initialZ.length !== n ||
    !nonneg(r.maximumVisibleWeight) ||
    r.maximumVisibleWeight > n ||
    !nonneg(r.maxExactNormRank) ||
    r.maxExactNormRank > 20 ||
    !pos(r.maxWork) ||
    r.maxWork > 20000000 ||
    !pos(r.maxIntegerBits) ||
    r.maxIntegerBits > 65536
  )
    throw new RangeError('Invalid bounded isospectral charge');
  const wire = (i: number) => nonneg(i) && i < n,
    bit = (i: number) => 1n << BigInt(i),
    d = BigInt(r.coefficientDenominator);
  let work = 0;
  const charge = () => {
    if (work === r.maxWork) throw new RangeError('Charge transport work exceeded');
    work++;
  };
  const check = (x: bigint) => {
    if (abs(x).toString(2).length > r.maxIntegerBits)
      throw new RangeError('Charge integer budget exceeded');
    return x;
  };
  const f = (a: bigint, b: bigint): F => {
    const g = gcd(a, b);
    return { n: check(a / g), d: check(b / g) };
  };
  const add = (a: F, b: F) => f(a.n * b.d + b.n * a.d, a.d * b.d);
  const input = r.initialZ.map((z) => {
    const raw: unknown = z;
    if (
      raw === null ||
      typeof raw !== 'object' ||
      !Number.isSafeInteger(z.numerator) ||
      !pos(z.denominator) ||
      Math.abs(z.numerator) > z.denominator
    )
      throw new RangeError('Invalid initial Z moment');
    return f(BigInt(z.numerator), BigInt(z.denominator));
  });
  const gates = r.gates.map((g) => {
    const raw: unknown = g;
    if (
      raw === null ||
      typeof raw !== 'object' ||
      !wire(g.control) ||
      !wire(g.target) ||
      g.control === g.target
    )
      throw new RangeError('Invalid charge transport CNOT');
    return { c: bit(g.control), t: bit(g.target) };
  });
  const original = new Map<bigint, bigint>();
  for (const t of r.terms) {
    const raw: unknown = t;
    if (
      raw === null ||
      typeof raw !== 'object' ||
      typeof t.pauli !== 'string' ||
      t.pauli.length !== n ||
      !/^[IZ]+$/.test(t.pauli) ||
      !Number.isSafeInteger(t.numerator)
    )
      throw new RangeError('Invalid diagonal charge term');
    let mask = 0n;
    for (let i = 0; i < n; i++) if (t.pauli[i] === 'Z') mask |= bit(i);
    const v = check((original.get(mask) ?? 0n) + BigInt(t.numerator));
    if (v === 0n) original.delete(mask);
    else original.set(mask, v);
  }
  const deformed = new Map<bigint, bigint>();
  // U† Q U with U equal to the chronological CNOT circuit.
  for (const [mask, v] of original) {
    let x = mask;
    for (let i = gates.length - 1; i >= 0; i--) {
      charge();
      const g = gates[i]!;
      if ((x & g.t) !== 0n) x ^= g.c;
    }
    if (deformed.has(x)) throw new Error('Noninvertible charge conjugation');
    deformed.set(x, v);
  }
  function inspect(m: Map<bigint, bigint>) {
    let q: F = { n: 0n, d: 1n };
    const wide: Array<[bigint, bigint]> = [];
    let triangle = 0n,
      maxWeight = 0;
    for (const [mask, v] of m) {
      let moment = f(v, d);
      for (let i = 0; i < n; i++) {
        charge();
        if ((mask & bit(i)) !== 0n) moment = f(moment.n * input[i]!.n, moment.d * input[i]!.d);
      }
      q = add(q, moment);
      const w = pop(mask);
      maxWeight = Math.max(maxWeight, w);
      if (w > r.maximumVisibleWeight) {
        wide.push([mask, v]);
        triangle = check(triangle + abs(v));
      }
    }
    const pivots = new Map<number, bigint>();
    for (const [mask] of wide) {
      let x = mask;
      for (let i = n - 1; i >= 0; i--) {
        charge();
        if ((x & bit(i)) === 0n) continue;
        const p = pivots.get(i);
        if (p === undefined) {
          pivots.set(i, x);
          break;
        }
        x ^= p;
      }
    }
    const rank = pivots.size,
      states = 2 ** rank;
    const canExact = rank <= r.maxExactNormRank && states * wide.length <= r.maxWork - work;
    let norm = triangle;
    if (canExact && wide.length > 0) {
      const columns = [...pivots.keys()],
        compressed = wide.map(([mask, v]) => ({
          v,
          mask: columns.reduce((a, c, j) => a | ((mask & bit(c)) === 0n ? 0 : 1 << j), 0),
        }));
      norm = 0n;
      for (let x = 0; x < states; x++) {
        let e = 0n;
        for (const t of compressed) {
          charge();
          e += pop(BigInt(x & t.mask)) % 2 === 0 ? t.v : -t.v;
        }
        norm = norm > abs(e) ? norm : abs(e);
      }
    }
    const width = f(norm, d);
    return {
      conservedInitialValue: out(q),
      localTermCount: m.size - wide.length,
      wideTermCount: wide.length,
      maxWeight,
      wideRank: rank,
      wideNormUpper: out(width),
      triangleUpper: out(f(triangle, d)),
      wideNormExact: wide.length === 0 || canExact,
      localConstraint: {
        lower: out(add(q, { n: -width.n, d: width.d })),
        upper: out(add(q, width)),
      },
      localEquality: wide.length === 0,
    };
  }
  const before = inspect(original),
    after = inspect(deformed);
  return {
    contextDigest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
    before,
    after,
    work,
    exactIsospectralConjugation: true as const,
    scope: 'diagonal-commuting-charge-cnot-conjugation' as const,
    thermalizationProved: false as const,
  };
}
