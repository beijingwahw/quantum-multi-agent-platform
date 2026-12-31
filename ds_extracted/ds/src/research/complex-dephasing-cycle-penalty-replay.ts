import {
  boundedComplexRational,
  serializeSignedRational,
  type GaussianRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import { verifyExactHermitianPsdFactor } from './exact-hermitian-psd-factor-replay.js';
import type {
  ComplexDephasingCyclePenaltyRequest,
  certifyComplexDephasingCyclePenalty,
} from './complex-dephasing-cycle-penalty.js';
export type ComplexDephasingCyclePenaltyReport = ReturnType<
  typeof certifyComplexDephasingCyclePenalty
>;
/** Independently recompute magnitudes via Newton integer square root and
 * cycle products from directed edges, checking disjointness in an adjacency mask. */
export function verifyComplexDephasingCyclePenalty(
  input: ComplexDephasingCyclePenaltyRequest,
  claimed: ComplexDephasingCyclePenaltyReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    n = r.weightedCorrelation.length,
    b = r.maxIntegerBits;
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
    throw new RangeError('Invalid finite dephasing cycle replay menu');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    A = boundedComplexRational(b),
    zero = A.f(0n),
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    same = (x: GaussianRational, y: GaussianRational) =>
      x.re.n * y.re.d === y.re.n * x.re.d && x.im.n * y.im.d === y.im.n * x.im.d,
    sqrt = (x: bigint) => {
      if (x === 0n) return 0n;
      let y = 1n << BigInt(Math.ceil(x.toString(2).length / 2));
      let next = (y + x / y) >> 1n;
      while (next < y) {
        y = next;
        next = (y + x / y) >> 1n;
      }
      return y;
    },
    replay = verifyExactHermitianPsdFactor(
      { matrix: r.weightedCorrelation, maxIntegerBits: b },
      c.psdProof,
    );
  if (!replay.certificate || JSON.stringify(replay) !== JSON.stringify(c.independentPsdReplay))
    return mismatch('PSD factor replay differs');
  try {
    const B = r.weightedCorrelation.map((row) => row.map(A.pc)),
      q = B[0]![0]!;
    if (q.im.n !== 0n || q.re.n < 0n || q.re.n > q.re.d || B.some((row, i) => !same(row[i]!, q)))
      return mismatch('weighted correlation diagonal differs');
    const magnitudes: SignedRational[][] = Array.from({ length: n }, () =>
      Array<SignedRational>(n).fill(zero),
    );
    let sum = zero;
    for (let u = 0; u < n; u++)
      for (let v = u; v < n; v++) {
        const squared = A.norm(B[u]![v]!),
          a = sqrt(squared.n),
          d = sqrt(squared.d);
        if (a * a !== squared.n || d * d !== squared.d)
          return mismatch('nonrational edge magnitude');
        const w = A.f(a, d);
        magnitudes[u]![v] = w;
        magnitudes[v]![u] = w;
        sum = A.add(sum, A.scale(w, u === v ? 1n : 2n));
      }
    let used = 0n,
      total = zero;
    const cycles = [];
    for (const vertices of r.edgeDisjointCycles) {
      let phase = A.one,
        reciprocal = zero;
      for (let j = 0; j < vertices.length; j++) {
        const u = vertices[j]!,
          v = vertices[(j + 1) % vertices.length]!,
          bit = 1n << BigInt(Math.min(u, v) * n + Math.max(u, v)),
          w = magnitudes[u]![v]!;
        if ((used & bit) !== 0n || w.n <= 0n) return mismatch('overlapping or absent edge');
        used |= bit;
        phase = A.cmul(phase, A.cscale(B[u]![v]!, w.d, w.n));
        reciprocal = A.add(reciprocal, A.f(w.d, w.n));
      }
      const defect = A.add(A.sub(A.f(1n), phase.re), A.sub(A.f(1n), phase.re)),
        penalty = A.scale(defect, reciprocal.d, reciprocal.n * BigInt(n * n));
      if (A.norm(phase).n !== A.norm(phase).d) return mismatch('cycle phase is not unit modulus');
      total = A.add(total, penalty);
      cycles.push({
        vertices,
        phase: A.serialize(phase),
        inverseWeightSum: serializeSignedRational(reciprocal),
        squaredPhaseDefect: serializeSignedRational(defect),
        penalty: serializeSignedRational(penalty),
      });
    }
    const modulus = A.scale(sum, 1n, BigInt(n * n)),
      upper = A.sub(modulus, total);
    if (
      upper.n < 0n ||
      upper.n > upper.d ||
      JSON.stringify([
        p.status,
        p.scope,
        c.modulusUpperBound,
        c.cycles,
        c.totalCyclePenalty,
        c.cycleRefinedUpperBound,
        c.exactRecoveryOptimumEstablished,
        c.hardwareExecuted,
      ]) !==
        JSON.stringify([
          'certified-complex-dephasing-cycle-upper-bound',
          'exact-rational-dephasing-edge-disjoint-cycle-upper-bound',
          serializeSignedRational(modulus),
          cycles,
          serializeSignedRational(total),
          serializeSignedRational(upper),
          false,
          false,
        ])
    )
      return mismatch('cycle-refined upper bound or proof scope differs');
    return {
      status: 'verified-complex-dephasing-cycle-upper-bound' as const,
      certificate: {
        cycleRefinedUpperBound: serializeSignedRational(upper),
        totalCyclePenalty: serializeSignedRational(total),
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'dephasing-cycle-replay-integer-budget-withheld' as const,
        certificate: null,
      };
    throw e;
  }
}
