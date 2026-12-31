import {
  boundedComplexRational,
  serializeSignedRational,
  type GaussianRationalInput,
  type GaussianRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import { certifyExactHermitianPsdFactor } from './exact-hermitian-psd-factor.js';
import { verifyExactHermitianPsdFactor } from './exact-hermitian-psd-factor-replay.js';
export interface ComplexDephasingCyclePenaltyRequest {
  readonly weightedCorrelation: ReadonlyArray<readonly GaussianRationalInput[]>;
  /** Each cycle lists distinct vertices; the last vertex closes to the first. */
  readonly edgeDisjointCycles: ReadonlyArray<readonly number[]>;
  readonly maxIntegerBits: number;
}
/** Exact rational cycle-frustration upper bound, Eq. (13) of arXiv:2612.45816v1.
 * Requires rational edge magnitudes and verifies the PSD weighted correlation.
 * Edge-disjointness is required before adding the individual penalties. */
export function certifyComplexDephasingCyclePenalty(input: ComplexDephasingCyclePenaltyRequest) {
  const r = structuredClone(input),
    n = r.weightedCorrelation.length,
    b = r.maxIntegerBits,
    scope = 'exact-rational-dephasing-edge-disjoint-cycle-upper-bound' as const;
  if (
    !Number.isSafeInteger(n) ||
    n < 2 ||
    n > 16 ||
    (n & (n - 1)) !== 0 ||
    !Number.isSafeInteger(b) ||
    b < 1 ||
    b > 4096 ||
    r.weightedCorrelation.some((row) => row.length !== n) ||
    r.edgeDisjointCycles.length > (n * (n - 1)) / 6 ||
    r.edgeDisjointCycles.some(
      (c) =>
        c.length < 3 ||
        c.length > n ||
        new Set(c).size !== c.length ||
        c.some((x) => !Number.isSafeInteger(x) || x < 0 || x >= n),
    )
  )
    throw new RangeError('Invalid finite dephasing cycle menu');
  const A = boundedComplexRational(b),
    zero = A.f(0n),
    one = A.f(1n),
    eq = (x: GaussianRational, y: GaussianRational) =>
      x.re.n === y.re.n && x.re.d === y.re.d && x.im.n === y.im.n && x.im.d === y.im.d,
    root = (x: bigint) => {
      let lo = 0n,
        hi = 1n;
      while (hi * hi < x) hi *= 2n;
      while (lo < hi) {
        const m = (lo + hi) >> 1n;
        if (m * m < x) lo = m + 1n;
        else hi = m;
      }
      return lo;
    },
    edge = (x: number, y: number) => (x < y ? x + ':' + y : y + ':' + x);
  try {
    const B = r.weightedCorrelation.map((row) => row.map(A.pc)),
      q = B[0]![0]!,
      psdRequest = { matrix: r.weightedCorrelation, maxIntegerBits: b },
      psd = certifyExactHermitianPsdFactor(psdRequest),
      replay = verifyExactHermitianPsdFactor(psdRequest, psd);
    if (
      q.im.n !== 0n ||
      q.re.n < 0n ||
      q.re.n > q.re.d ||
      B.some((row, i) => !eq(row[i]!, q)) ||
      !replay.certificate
    )
      return {
        status: 'dephasing-cycle-weighted-correlation-withheld' as const,
        scope,
        certificate: null,
      };
    const magnitudes: SignedRational[][] = [];
    for (const row of B) {
      const weights: SignedRational[] = [];
      for (const z of row) {
        const norm = A.norm(z),
          u = root(norm.n),
          v = root(norm.d);
        if (u * u !== norm.n || v * v !== norm.d)
          return {
            status: 'dephasing-cycle-irrational-magnitude-withheld' as const,
            scope,
            certificate: null,
          };
        weights.push(A.f(u, v));
      }
      magnitudes.push(weights);
    }
    const used = new Set<string>(),
      cycles = [];
    let total = zero;
    for (const vertices of r.edgeDisjointCycles) {
      let phase = A.one,
        inverseWeight = zero;
      for (const [i, u] of vertices.entries()) {
        const v = vertices[(i + 1) % vertices.length]!,
          w = magnitudes[u]![v]!,
          k = edge(u, v);
        if (w.n === 0n || used.has(k))
          return {
            status: 'dephasing-cycle-invalid-or-overlapping-edge-withheld' as const,
            scope,
            certificate: null,
          };
        used.add(k);
        phase = A.cmul(phase, A.cscale(B[u]![v]!, w.d, w.n));
        inverseWeight = A.add(inverseWeight, A.f(w.d, w.n));
      }
      const frustration = A.norm(A.cadd(A.one, A.cscale(phase, -1n))),
        penalty = A.scale(frustration, inverseWeight.d, inverseWeight.n * BigInt(n * n));
      total = A.add(total, penalty);
      cycles.push({
        vertices,
        phase: A.serialize(phase),
        inverseWeightSum: serializeSignedRational(inverseWeight),
        squaredPhaseDefect: serializeSignedRational(frustration),
        penalty: serializeSignedRational(penalty),
      });
    }
    const modulus = A.scale(magnitudes.flat().reduce(A.add, zero), 1n, BigInt(n * n)),
      upper = A.sub(modulus, total);
    if (upper.n < 0n || A.sub(one, upper).n < 0n)
      throw new Error('Physical dephasing cycle upper bound invariant');
    return {
      status: 'certified-complex-dephasing-cycle-upper-bound' as const,
      scope,
      certificate: {
        psdProof: psd,
        independentPsdReplay: replay,
        modulusUpperBound: serializeSignedRational(modulus),
        cycles,
        totalCyclePenalty: serializeSignedRational(total),
        cycleRefinedUpperBound: serializeSignedRational(upper),
        exactRecoveryOptimumEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'dephasing-cycle-integer-budget-withheld' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
