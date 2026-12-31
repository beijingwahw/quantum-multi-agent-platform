import { createHash } from 'node:crypto';
/** Observable-specific finite digital Ising/Pauli dynamics reference,
 * motivated by arXiv:2612.39709v2 coherent cores. Rational rotation
 * cosines/sines enable exact Heisenberg propagation and explicit truncation
 * operator-norm error. Not the analog CCS bath algorithm. */
export interface CoherentCorePauliRotation {
  readonly pauli: string;
  readonly cosNumerator: number;
  readonly sinNumerator: number;
  readonly denominator: number;
}
export interface ObservableCoherentCoreRequest {
  readonly contextId: string;
  readonly qubits: number;
  readonly observable: string;
  readonly gates: readonly CoherentCorePauliRotation[];
  readonly initialBloch: ReadonlyArray<{
    readonly numerators: readonly [number, number, number];
    readonly denominator: number;
  }>;
  readonly maxTerms: number;
  readonly maxWork: number;
  readonly maxIntegerBits: number;
  readonly maximumObservableErrorNumerator: number;
  readonly maximumObservableErrorDenominator: number;
}
type F = { n: bigint; d: bigint };
type P = { x: bigint; z: bigint };
const abs = (a: bigint) => (a < 0n ? -a : a);
const isArray = (x: unknown): boolean => Array.isArray(x);
const pos = (x: number) => Number.isSafeInteger(x) && x > 0;
function gcd(a: bigint, b: bigint) {
  a = abs(a);
  b = abs(b);
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}
function pop(x: bigint) {
  let n = 0;
  while (x !== 0n) {
    x &= x - 1n;
    n++;
  }
  return n;
}
function pauli(s: string, n: number): P {
  if (typeof s !== 'string' || s.length !== n || !/^[IXYZ]+$/.test(s))
    throw new RangeError('Invalid Pauli word');
  let x = 0n,
    z = 0n;
  for (let i = 0; i < n; i++) {
    const b = 1n << BigInt(i);
    if (s[i] === 'X' || s[i] === 'Y') x |= b;
    if (s[i] === 'Z' || s[i] === 'Y') z |= b;
  }
  return { x, z };
}
const key = (x: P) => x.x.toString(16) + ':' + x.z.toString(16);
const anticommutes = (a: P, b: P) => (pop((a.x & b.z) ^ (a.z & b.x)) & 1) !== 0;
function productWithI(a: P, b: P): { p: P; sign: bigint } {
  const p = { x: a.x ^ b.x, z: a.z ^ b.z };
  const exponent =
    (((1 + pop(a.x & a.z) + pop(b.x & b.z) + 2 * pop(a.z & b.x) - pop(p.x & p.z)) % 4) + 4) % 4;
  if (exponent !== 0 && exponent !== 2) throw new Error('Nonreal anticommuting Pauli product');
  return { p, sign: exponent === 0 ? 1n : -1n };
}
export function evaluateObservableCoherentCore(r: ObservableCoherentCoreRequest) {
  const {
    contextId,
    qubits: n,
    observable,
    gates,
    initialBloch,
    maxTerms,
    maxWork,
    maxIntegerBits: bits,
    maximumObservableErrorNumerator: en,
    maximumObservableErrorDenominator: ed,
  } = r;
  if (
    typeof contextId !== 'string' ||
    !contextId.trim() ||
    !pos(n) ||
    n > 128 ||
    !isArray(gates) ||
    gates.length > 10000 ||
    !isArray(initialBloch) ||
    initialBloch.length !== n ||
    !pos(maxTerms) ||
    maxTerms > 100000 ||
    !pos(maxWork) ||
    maxWork > 10000000 ||
    !pos(bits) ||
    bits > 65536 ||
    !Number.isSafeInteger(en) ||
    en < 0 ||
    !pos(ed) ||
    BigInt(en) > 2n * BigInt(ed)
  )
    throw new RangeError('Invalid bounded coherent core');
  function check(v: bigint) {
    if (abs(v).toString(2).length > bits)
      throw new RangeError('Coherent-core rational bit budget exceeded');
    return v;
  }
  function f(n: bigint, d: bigint): F {
    const g = gcd(n, d);
    return { n: check(n / g), d: check(d / g) };
  }
  const add = (a: F, b: F) => f(a.n * b.d + b.n * a.d, a.d * b.d);
  const mul = (a: F, b: F) => f(a.n * b.n, a.d * b.d);
  const s = (v: F) => ({ numerator: v.n.toString(), denominator: v.d.toString() });
  const initial = Array.from(initialBloch, (v) => {
    const raw: unknown = v;
    if (
      raw === null ||
      typeof raw !== 'object' ||
      !pos(v.denominator) ||
      !isArray(v.numerators) ||
      Array.from(v.numerators).length !== 3 ||
      !Array.from(v.numerators).every(Number.isSafeInteger)
    )
      throw new RangeError('Invalid coherent-core product input');
    const a = Array.from(v.numerators, BigInt),
      d = BigInt(v.denominator);
    if (a.reduce((sum, k) => sum + k * k, 0n) > d * d)
      throw new RangeError('Product input outside Bloch ball');
    return a.map((x) => f(x, d));
  });
  const rotations = Array.from(gates, (g) => {
    if (
      !pos(g.denominator) ||
      !Number.isSafeInteger(g.cosNumerator) ||
      !Number.isSafeInteger(g.sinNumerator)
    )
      throw new RangeError('Invalid rational rotation');
    const c = BigInt(g.cosNumerator),
      s = BigInt(g.sinNumerator),
      d = BigInt(g.denominator);
    if (c * c + s * s !== d * d)
      throw new RangeError('Rotation sine/cosine must lie on unit circle');
    return { p: pauli(g.pauli, n), c, s, d };
  });
  const O = pauli(observable, n),
    initialKey = key(O);
  let terms = new Map<string, { p: P; n: bigint }>([[initialKey, { p: O, n: 1n }]]),
    den = 1n,
    error: F = { n: 0n, d: 1n },
    work = 0,
    peakTerms = 1,
    truncated = 0,
    core = O.x | O.z;
  const activeGates: number[] = [];
  for (let i = rotations.length - 1; i >= 0; i--) {
    const g = rotations[i]!;
    // A commuting gate changes nothing, including the exact denominator.
    let active = false;
    for (const t of terms.values()) {
      if (work === maxWork) throw new RangeError('Coherent-core work budget exceeded');
      work++;
      if (anticommutes(g.p, t.p)) {
        active = true;
        break;
      }
    }
    if (!active) continue;
    activeGates.push(i);
    core |= g.p.x | g.p.z;
    const next = new Map<string, { p: P; n: bigint }>();
    const accumulate = (p: P, v: bigint) => {
      if (v === 0n) return;
      const k = key(p),
        prev = next.get(k);
      const sum = check((prev?.n ?? 0n) + v);
      if (sum === 0n) next.delete(k);
      else next.set(k, { p, n: sum });
    };
    for (const t of terms.values()) {
      if (work === maxWork) throw new RangeError('Coherent-core work budget exceeded');
      work++;
      if (!anticommutes(g.p, t.p)) {
        accumulate(t.p, check(t.n * g.d));
        continue;
      }
      accumulate(t.p, check(t.n * g.c));
      const q = productWithI(g.p, t.p);
      accumulate(q.p, check(t.n * g.s * q.sign));
    }
    den = check(den * g.d);
    peakTerms = Math.max(peakTerms, next.size);
    const common = [...next.values()].reduce((a, t) => gcd(a, t.n), den);
    den /= common;
    for (const t of next.values()) t.n /= common;
    if (next.size > maxTerms) {
      const sorted = [...next].sort((a, b) =>
        abs(a[1].n) > abs(b[1].n) ? -1 : abs(a[1].n) < abs(b[1].n) ? 1 : a[0] < b[0] ? -1 : 1,
      );
      let drop = 0n;
      for (const [k, t] of sorted.slice(maxTerms)) {
        drop += abs(t.n);
        next.delete(k);
        truncated++;
      }
      error = add(error, f(drop, den));
    }
    terms = next;
  }
  let expectation: F = { n: 0n, d: 1n };
  for (const t of terms.values()) {
    let value = f(t.n, den);
    for (let i = 0; i < n; i++) {
      const bit = 1n << BigInt(i),
        x = (t.p.x & bit) !== 0n,
        z = (t.p.z & bit) !== 0n;
      if (x || z) value = mul(value, initial[i]![x && z ? 1 : x ? 0 : 2]!);
    }
    expectation = add(expectation, value);
  }
  const L = add(expectation, f(-error.n, error.d)),
    U = add(expectation, error);
  const lower = L.n < -L.d ? f(-1n, 1n) : L,
    upper = U.n > U.d ? f(1n, 1n) : U;
  if (lower.n * upper.d > upper.n * lower.d)
    throw new Error('Coherent-core expectation envelope inconsistent');
  const qbits = Array.from({ length: n }, (_, i) => i).filter(
    (i) => (core & (1n << BigInt(i))) !== 0n,
  );
  const bound = error.n * BigInt(ed) <= BigInt(en) * error.d;
  return {
    contextDigest: createHash('sha256')
      .update(JSON.stringify({ contextId, n, observable, gates, initialBloch, en, ed, maxTerms }))
      .digest('hex'),
    exact: truncated === 0,
    activeGateIndices: activeGates.reverse(),
    coreQubits: qbits,
    retainedTerms: terms.size,
    peakTerms,
    truncatedTerms: truncated,
    work,
    estimate: s(expectation),
    observableInterval: { lower: s(lower), upper: s(upper) },
    operatorErrorUpper: s(error),
    meetsErrorBudget: bound,
    scope: 'declared-digital-pauli-observable-specific-core' as const,
    quantumAdvantageClaimAllowed: false as const,
  };
}
