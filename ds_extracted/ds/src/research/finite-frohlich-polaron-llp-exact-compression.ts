import {
  boundedComplexRational,
  type GaussianRational,
  type GaussianRationalInput,
} from './bounded-complex-rational.js';
import {
  verifyFiniteFrohlichPolaronLlpOperatorRank,
  type FiniteFrohlichPolaronLlpOperatorRankReport,
} from './finite-frohlich-polaron-llp-operator-rank-replay.js';
import type { FiniteFrohlichPolaronLlpOperatorRankRequest } from './finite-frohlich-polaron-llp-operator-rank.js';
export interface FiniteFrohlichPolaronLlpExactCompressionRequest {
  readonly rankRequest: FiniteFrohlichPolaronLlpOperatorRankRequest;
  readonly rankProof: FiniteFrohlichPolaronLlpOperatorRankReport;
  readonly maximumDenseScalarSlots: number;
  readonly maximumSparseEntries: number;
}
export interface FrohlichCompressedLocalEntry {
  readonly from: number;
  readonly to: number;
  readonly inputOccupation: number;
  readonly outputOccupation: number;
  readonly coefficient: GaussianRationalInput;
}
/** Materialize exact positive-bond tensor-train operator factors through
 * sequential Gaussian-rational column-basis factorization. Each interior
 * rank is independently certified before compression. No SVD tolerance,
 * state MPS approximation, or quantum execution is involved. */
export function compileFiniteFrohlichPolaronLlpExactCompression(
  input: FiniteFrohlichPolaronLlpExactCompressionRequest,
) {
  const r = structuredClone(input),
    scope = 'finite-Frohlich-LLP-exact-operator-compression' as const,
    m = r.rankRequest.denseRequest.mpoRequest,
    A = boundedComplexRational(m.maxIntegerBits),
    mpo = r.rankRequest.denseRequest.mpoProof.certificate;
  if (
    [r.maximumDenseScalarSlots, r.maximumSparseEntries].some(
      (x) => !Number.isSafeInteger(x) || x < 1 || x > 1000000,
    )
  )
    throw new RangeError('Invalid finite exact compression cap');
  const v = verifyFiniteFrohlichPolaronLlpOperatorRank(r.rankRequest, r.rankProof);
  if (!mpo || !v.certificate)
    return {
      status: 'Frohlich-exact-compression-rank-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const sizes = m.localOccupationCutoffs.map((x) => x + 1),
    dims = sizes.map((x) => x * x),
    ranks = [1, ...v.certificate.cuts.map((x) => Math.max(1, x.exactOperatorSchmidtRank)), 1],
    slots = dims.reduce((a, n, i) => a + n * ranks[i]! * ranks[i + 1]!, 0);
  if (slots > r.maximumDenseScalarSlots)
    return {
      status: 'Frohlich-exact-compression-dense-cap-withheld' as const,
      scope,
      certificate: null,
    };
  const nonzero = (z: GaussianRational) => z.re.n !== 0n || z.im.n !== 0n,
    sub = (x: GaussianRational, y: GaussianRational) => A.cadd(x, A.cscale(y, -1n)),
    div = (x: GaussianRational, y: GaussianRational) => {
      const n = A.norm(y),
        q = A.cmul(x, A.conj(y)),
        inv = A.f(n.d, n.n);
      return { re: A.mul(q.re, inv), im: A.mul(q.im, inv) };
    };
  try {
    const D = mpo.virtualBondDimension,
      sites = mpo.sites.map((site) =>
        site.entries.map((e) => ({ ...e, value: A.pc(e.coefficient) })),
      ),
      total = dims.reduce((n, d) => n * d, 1),
      factors = [];
    let remaining = total;
    let residual = [
      Array.from({ length: total }, (_, word) => {
        let value = word,
          virtual = Array.from({ length: D }, (_, i) => (i === mpo.leftBoundary ? A.one : A.zero));
        for (const [i, site] of sites.entries()) {
          const dim = sizes[i]!,
            physical = value % dims[i]!;
          value = Math.floor(value / dims[i]!);
          const a = physical % dim,
            b = Math.floor(physical / dim),
            next = Array.from({ length: D }, () => A.zero),
            factor = {
              identity: Number(a === b),
              number: a === b ? a : 0,
              'number-squared': a === b ? a * a : 0,
              create: Number(b === a + 1),
              annihilate: b === a - 1 ? a : 0,
            };
          for (const e of site)
            if (factor[e.operator] !== 0 && nonzero(virtual[e.from]!))
              next[e.to] = A.cadd(
                next[e.to]!,
                A.cscale(A.cmul(virtual[e.from]!, e.value), BigInt(factor[e.operator])),
              );
          virtual = next;
        }
        return virtual[mpo.rightBoundary]!;
      }),
    ];
    let sparseEntries = 0;
    for (let i = 0; i < dims.length; i++) {
      const dim = dims[i]!,
        left = ranks[i]!,
        right = ranks[i + 1]!,
        rows = left * dim;
      remaining /= dim;
      const entries: FrohlichCompressedLocalEntry[] = [];
      const append = (row: number, to: number, x: GaussianRational) => {
        if (nonzero(x)) {
          const p = row % dim,
            n = sizes[i]!;
          entries.push({
            from: Math.floor(row / dim),
            to,
            inputOccupation: p % n,
            outputOccupation: Math.floor(p / n),
            coefficient: A.serialize(x),
          });
        }
      };
      if (i === dims.length - 1) {
        for (let row = 0; row < rows; row++)
          append(row, 0, residual[Math.floor(row / dim)]![row % dim]!);
      } else {
        const basis: Array<{ pivot: number; normalized: GaussianRational[] }> = [],
          coeffs: GaussianRational[][] = [];
        for (let j = 0; j < remaining; j++) {
          let col = Array.from(
            { length: rows },
            (_, row) => residual[Math.floor(row / dim)]![(row % dim) + dim * j]!,
          );
          const coefficients: GaussianRational[] = [];
          for (const b of basis) {
            const factor = col[b.pivot]!;
            coefficients.push(factor);
            if (nonzero(factor)) col = col.map((x, k) => sub(x, A.cmul(factor, b.normalized[k]!)));
          }
          const pivot = col.findIndex(nonzero);
          if (pivot >= 0) {
            const scale = col[pivot]!;
            basis.push({ pivot, normalized: col.map((x) => div(x, scale)) });
            coefficients.push(scale);
          }
          coeffs.push(coefficients);
        }
        if (Math.max(1, basis.length) !== right)
          throw new Error('Exact operator compression rank invariant');
        for (const [j, b] of basis.entries())
          for (const [row, value] of b.normalized.entries()) append(row, j, value);
        residual = Array.from({ length: right }, (_, k) => coeffs.map((col) => col[k] ?? A.zero));
      }
      sparseEntries += entries.length;
      if (sparseEntries > r.maximumSparseEntries)
        return {
          status: 'Frohlich-exact-compression-sparse-cap-withheld' as const,
          scope,
          certificate: null,
        };
      factors.push({
        site: i,
        localOccupationCutoff: sizes[i]! - 1,
        leftBondDimension: left,
        rightBondDimension: right,
        entries,
      });
    }
    return {
      status: 'compiled-finite-Frohlich-LLP-exact-compression' as const,
      scope,
      certificate: {
        ranks,
        denseOperatorScalarSlots: slots,
        totalNonzeroLocalEntries: sparseEntries,
        factors,
        independentRankReplay: v,
        basis: 'unnormalized-boson-Fock-factorial-metric' as const,
        stateApproximationPerformed: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'Frohlich-exact-compression-integer-budget-exhausted' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
