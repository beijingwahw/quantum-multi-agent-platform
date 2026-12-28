import { createHash } from 'node:crypto';
import { oddParity } from './binary-linear.js';
type F = { n: bigint; d: bigint };
function gcd(a: bigint, b: bigint) {
  while (b !== 0n) [a, b] = [b, a % b];
  return a < 0n ? -a : a;
}
function f(n: bigint, d: bigint): F {
  const g = gcd(n, d);
  return { n: n / g, d: d / g };
}
const add = (a: F, b: F) => f(a.n * b.d + b.n * a.d, a.d * b.d);
const mul = (a: F, b: F) => f(a.n * b.n, a.d * b.d);
const cmp = (a: F, b: F) => a.n * b.d - b.n * a.d;
const show = (a: F) => ({ numerator: a.n.toString(), denominator: a.d.toString() });
const arr = (x: unknown): boolean => Array.isArray(x);
const int = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
type P = { x: bigint; z: bigint; phase: number };
const multiply = (a: P, b: P): P => ({
  x: a.x ^ b.x,
  z: a.z ^ b.z,
  phase: (a.phase + b.phase + (oddParity(a.z & b.x) ? 2 : 0)) % 4,
});
const anticommute = (a: P, b: P) => oddParity((a.x & b.z) ^ (a.z & b.x));
export interface DaviesMirrorRequest {
  readonly qubits: number;
  readonly stabilizers: ReadonlyArray<{ readonly pauli: string; readonly sign: 1 | -1 }>;
  /** Exact rational thermal odds q=exp(2 beta), strictly positive beta. */
  readonly odds: { readonly numerator: number; readonly denominator: number };
  readonly logSeriesTerms: number;
  /** Optional finite mirror quotient; 4^n enumeration explicitly bounded. */
  readonly maxErrorConfigurations: number;
}
/** arXiv:2612.40063v1 Theorems A/B and Corollary 2.7 for unit-strength
 * stabilizer Hamiltonians with single-site X/Z heat-bath jumps. q=e^(2 beta)
 * rationalizes every even-energy transition. Validate commutation AND signed
 * dependency identity, use exact rational atanh log bounds for strict high
 * temperature, and a downward conservative charged-sector bound. */
export function certifyDaviesMirror(r: DaviesMirrorRequest) {
  const n = r.qubits;
  if (
    !int(n, 1, 1024) ||
    !arr(r.stabilizers) ||
    r.stabilizers.length < 1 ||
    r.stabilizers.length > 4096 ||
    !int(r.odds.numerator, 1, 1000000) ||
    !int(r.odds.denominator, 1, 1000000) ||
    r.odds.numerator <= r.odds.denominator ||
    !int(r.logSeriesTerms, 1, 128) ||
    !int(r.maxErrorConfigurations, 1, 4096)
  )
    throw new RangeError('Invalid bounded Davies mirror model');
  const P: P[] = [],
    m = r.stabilizers.length,
    sites = new Array<number>(n).fill(0);
  if ((m * (m - 1)) / 2 > 2_000_000)
    throw new RangeError('Stabilizer commutation work budget exceeded');
  let w = 0;
  for (const s of Array.from(r.stabilizers)) {
    if (
      typeof s.pauli !== 'string' ||
      s.pauli.length !== n ||
      /[^IXYZ]/.test(s.pauli) ||
      ![1, -1].includes(s.sign)
    )
      throw new RangeError('Invalid stabilizer Hamiltonian term');
    let x = 0n,
      z = 0n,
      phase = s.sign === 1 ? 0 : 2,
      weight = 0;
    for (let i = 0; i < n; i++) {
      const p = s.pauli[i]!;
      if (p === 'I') continue;
      weight++;
      sites[i]!++;
      if (p === 'X' || p === 'Y') x |= 1n << BigInt(i);
      if (p === 'Z' || p === 'Y') z |= 1n << BigInt(i);
      if (p === 'Y') phase = (phase + 1) % 4;
    }
    if (weight === 0) throw new RangeError('Identity stabilizer Hamiltonian term not admitted');
    w = Math.max(w, weight);
    P.push({ x, z, phase });
  }
  const ell = Math.max(...sites);
  if (ell * (w + 1) > 2048) throw new RangeError('Exact charged-gap exponent budget exceeded');
  const piv = new Map<number, P>();
  for (const [i, p] of P.entries()) {
    for (let j = 0; j < i; j++)
      if (anticommute(p, P[j]!)) throw new RangeError('Noncommuting Davies stabilizer terms');
    let a = p;
    for (;;) {
      const key = a.x | (a.z << BigInt(n));
      if (key === 0n) {
        if (a.phase !== 0) throw new RangeError('Signed stabilizer dependency generates -I');
        break;
      }
      const bit = key.toString(2).length - 1,
        base = piv.get(bit);
      if (base === undefined) {
        piv.set(bit, a);
        break;
      }
      a = multiply(a, base);
    }
  }
  const A = BigInt(r.odds.numerator),
    B = BigInt(r.odds.denominator),
    z = f(A - B, A + B),
    z2 = mul(z, z);
  let logLower = f(0n, 1n),
    term = z;
  for (let j = 0; j < r.logSeriesTerms; j++) {
    logLower = add(logLower, f(2n * term.n, BigInt(2 * j + 1) * term.d));
    term = mul(term, z2);
  }
  // tail <= 2*z^(2N+1)/((2N+1)*(1-z²))
  const logUpper = add(
    logLower,
    f(2n * term.n * z2.d, BigInt(2 * r.logSeriesTerms + 1) * term.d * (z2.d - z2.n)),
  );
  const temperatureThreshold = f(1n, BigInt(2 * ell * w));
  const highTemperature =
    cmp(logUpper, temperatureThreshold) < 0
      ? ('certified' as const)
      : cmp(logLower, temperatureThreshold) >= 0
        ? ('outside-sufficient-condition' as const)
        : ('unresolved' as const);
  const qa = A ** BigInt(ell),
    qb = B ** BigInt(ell),
    gamma = f(qb, qa + qb);
  const exponent = Math.ceil((ell * (w + 1)) / 2),
    charged = f(
      gamma.n * B ** BigInt(exponent),
      gamma.d * BigInt(w * ell * (ell + 1)) * A ** BigInt(exponent),
    );
  const rawCount = n <= 6 ? 2 ** (2 * n) : Infinity;
  let quotient: null | {
    states: number;
    rawConfigurations: number;
    undirectedEdges: number;
    unchargedGapLower: ReturnType<typeof show>;
    treeDepth: number;
    independentDetailedBalance: boolean;
    quotientDigest: string;
    bottleneckTreeEdge: {
      from: number;
      to: number;
      pathLoad: string;
      conductance: ReturnType<typeof show>;
    };
  } = null;
  let quantum = highTemperature === 'certified' ? charged : null;
  const finiteMirrorAdmitted =
    rawCount <= r.maxErrorConfigurations && m <= 256 && rawCount * m <= 200000;
  if (finiteMirrorAdmitted) {
    const keys = [...piv.keys()].sort((a, b) => b - a);
    const canonical = (v: bigint) => {
      for (const bit of keys)
        if ((v & (1n << BigInt(bit))) !== 0n) {
          const p = piv.get(bit)!;
          v ^= p.x | (p.z << BigInt(n));
        }
      return v;
    };
    const reps = [...new Set(Array.from({ length: rawCount }, (_, i) => canonical(BigInt(i))))];
    const indices = new Map(reps.map((x, i) => [x, i]));
    if (reps.length !== rawCount / 2 ** piv.size) throw new Error('Davies quotient size invariant');
    const mask = (1n << BigInt(n)) - 1n;
    const syndromeWeight = (v: bigint) =>
      P.reduce((s, p) => s + (oddParity((p.x & (v >> BigInt(n))) ^ (p.z & (v & mask))) ? 1 : 0), 0);
    const energy = reps.map(syndromeWeight),
      weights = energy.map((v) => A ** BigInt(m - v) * B ** BigInt(v));
    const rates = Array.from({ length: 2 * ell + 1 }, (_, i) => {
      const dv = i - ell,
        hi = A ** BigInt(Math.abs(dv)),
        lo = B ** BigInt(Math.abs(dv));
      return dv >= 0 ? f(lo, hi + lo) : f(hi, hi + lo);
    });
    const adj = reps.map((v, i) => {
      const counts = new Map<number, number>();
      for (let j = 0; j < 2 * n; j++) {
        const k = indices.get(canonical(v ^ (1n << BigInt(j))))!;
        if (k !== i) counts.set(k, (counts.get(k) ?? 0) + 1);
      }
      return new Map(
        [...counts].map(([j, c]) => {
          const dv = energy[j]! - energy[i]!;
          if (Math.abs(dv) > ell) throw new Error('Davies jump outside locality bound');
          const rate = rates[dv + ell]!;
          return [j, f(BigInt(c) * rate.n, rate.d)];
        }),
      );
    });
    let edges = 0;
    for (const [i, neighbors] of adj.entries())
      for (const [j, v] of neighbors) {
        const back = adj[j]!.get(i);
        if (back === undefined || weights[i]! * v.n * back.d !== weights[j]! * back.n * v.d)
          throw new Error('Davies exact detailed-balance invariant');
        if (i < j) edges++;
      }
    const parent = new Array<number>(reps.length).fill(-1),
      depth = new Array<number>(reps.length).fill(0),
      queue = [0];
    parent[0] = 0;
    for (const v of queue)
      for (const j of adj[v]!.keys())
        if (parent[j] === -1) {
          parent[j] = v;
          depth[j] = depth[v]! + 1;
          queue.push(j);
        }
    if (queue.length !== reps.length) throw new Error('Davies quotient not connected');
    const load = weights.map((v, i) => v * BigInt(depth[i]!));
    let gap: F | null = null,
      bottleneck: {
        from: number;
        to: number;
        pathLoad: string;
        conductance: ReturnType<typeof show>;
      } | null = null;
    for (let j = queue.length - 1; j > 0; j--) {
      const v = queue[j]!,
        p = parent[v]!,
        rate = adj[p]!.get(v)!;
      // Var <= sum_i pi_i(f_i-f_root)^2, path Cauchy-Schwarz.
      const edge = f(weights[p]! * rate.n, rate.d * load[v]!);
      if (gap === null || cmp(edge, gap) < 0) {
        gap = edge;
        bottleneck = {
          from: p,
          to: v,
          pathLoad: load[v]!.toString(),
          conductance: show(f(weights[p]! * rate.n, rate.d)),
        };
      }
      load[p]! += load[v]!;
    }
    if (!gap || bottleneck === null) throw new Error('Empty Davies Poincare witness');
    quotient = {
      states: reps.length,
      rawConfigurations: rawCount,
      undirectedEdges: edges,
      unchargedGapLower: show(gap),
      treeDepth: Math.max(...depth),
      independentDetailedBalance: true,
      quotientDigest: createHash('sha256')
        .update(
          JSON.stringify({
            reps: reps.map(String),
            energy,
            edges: adj.map((neighbors) => [...neighbors].map(([j, v]) => [j, show(v)])),
            parent,
            depth,
          }),
        )
        .digest('hex'),
      bottleneckTreeEdge: bottleneck,
    };
    const both = cmp(gap, charged) < 0 ? gap : charged;
    if (quantum === null || cmp(both, quantum) > 0) quantum = both;
  }
  return {
    modelDigest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
    qubits: n,
    stabilizerRank: piv.size,
    logicalQubits: n - piv.size,
    ell,
    w,
    thermalModel: 'unit-stabilizer-hamiltonian-single-site-XZ-heat-bath' as const,
    logOddsInterval: { lower: show(logLower), upper: show(logUpper) },
    highTemperature,
    gammaMin: show(gamma),
    chargedGapLower: show(charged),
    chargedExponentCeiling: exponent,
    classicalGapLowerAtHighTemperature:
      highTemperature === 'certified' ? show(f(gamma.n, 2n * gamma.d)) : null,
    finiteMirrorStatus: finiteMirrorAdmitted
      ? ('certified-quotient' as const)
      : ('bounded-work-not-enumerated' as const),
    quotient,
    quantumGapLower: quantum === null ? null : show(quantum),
    scope:
      'rigorous-declared-Davies-gap-lower-not-decoder-threshold-or-hardware-memory-lifetime' as const,
  };
}
