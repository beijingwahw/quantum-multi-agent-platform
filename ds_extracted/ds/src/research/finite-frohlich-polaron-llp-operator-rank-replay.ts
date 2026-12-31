import { boundedComplexRational, type GaussianRational } from './bounded-complex-rational.js';
import { verifyFiniteFrohlichPolaronLlpDenseAudit } from './finite-frohlich-polaron-llp-dense-audit-replay.js';
import type {
  FiniteFrohlichPolaronLlpOperatorRankRequest,
  certifyFiniteFrohlichPolaronLlpOperatorRank,
} from './finite-frohlich-polaron-llp-operator-rank.js';
export type FiniteFrohlichPolaronLlpOperatorRankReport = ReturnType<
  typeof certifyFiniteFrohlichPolaronLlpOperatorRank
>;
/** Independent fraction-free column basis replay of reshaped virtual MPO
 * contractions. Compare rank and greedily independent columns. */
export function verifyFiniteFrohlichPolaronLlpOperatorRank(
  input: FiniteFrohlichPolaronLlpOperatorRankRequest,
  claimed: FiniteFrohlichPolaronLlpOperatorRankReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    m = r.denseRequest.mpoRequest,
    A = boundedComplexRational(m.maxIntegerBits),
    mpo = r.denseRequest.mpoProof.certificate;
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    c = p.certificate;
  if (!mpo || !verifyFiniteFrohlichPolaronLlpDenseAudit(r.denseRequest, r.denseProof).certificate)
    return mismatch('full weighted audit withheld');
  const bases = m.localOccupationCutoffs.map((n) => n + 1),
    strides: number[] = [];
  let size = 1;
  for (const base of bases) {
    strides.push(size);
    size *= base;
  }
  const nonzero = (z: GaussianRational) => z.re.n !== 0n || z.im.n !== 0n,
    sub = (x: GaussianRational, y: GaussianRational) => A.cadd(x, A.cscale(y, -1n));
  try {
    const sites = mpo.sites.map((site) =>
        site.entries.map((e) => ({ ...e, value: A.pc(e.coefficient) })),
      ),
      D = mpo.virtualBondDimension;
    const element = (x: number, y: number) => {
      let state = Array.from({ length: D }, (_, i) => (i === mpo.rightBoundary ? A.one : A.zero));
      for (let k = sites.length - 1; k >= 0; k--) {
        const a = Math.floor(x / strides[k]!) % bases[k]!,
          b = Math.floor(y / strides[k]!) % bases[k]!,
          next = Array.from({ length: D }, () => A.zero);
        const factor = {
          identity: Number(a === b),
          number: a === b ? a : 0,
          'number-squared': a === b ? a * a : 0,
          create: Number(b === a + 1),
          annihilate: b === a - 1 ? a : 0,
        };
        for (const e of sites[k]!)
          if (factor[e.operator] !== 0 && nonzero(state[e.to]!))
            next[e.from] = A.cadd(
              next[e.from]!,
              A.cscale(A.cmul(state[e.to]!, e.value), BigInt(factor[e.operator])),
            );
        state = next;
      }
      return state[mpo.leftBoundary]!;
    };
    const matrix = Array.from({ length: size }, (_, x) =>
        Array.from({ length: size }, (_, y) => element(x, y)),
      ),
      cuts = [];
    for (let k = 1; k < bases.length; k++) {
      const L = strides[k]!,
        R = size / L,
        rows = L * L,
        cols = R * R,
        basis: Array<{ pivot: number; column: GaussianRational[] }> = [],
        pivots: number[] = [];
      for (let j = 0; j < cols; j++) {
        let col = Array.from(
          { length: rows },
          (_, i) => matrix[(i % L) + L * (j % R)]![Math.floor(i / L) + L * Math.floor(j / R)]!,
        );
        for (const b of basis) {
          const v = col[b.pivot]!;
          if (nonzero(v)) {
            const scale = b.column[b.pivot]!;
            col = col.map((x, i) => sub(A.cmul(x, scale), A.cmul(b.column[i]!, v)));
          }
        }
        const pivot = col.findIndex(nonzero);
        if (pivot >= 0) {
          basis.push({ pivot, column: col });
          pivots.push(j);
        }
      }
      cuts.push({
        leftModes: k,
        leftOperatorDimension: rows,
        rightOperatorDimension: cols,
        exactOperatorSchmidtRank: basis.length,
        pivotColumns: pivots,
      });
    }
    const maxRank = cuts.reduce((a, x) => Math.max(a, x.exactOperatorSchmidtRank), 0);
    if (
      maxRank > D ||
      !Object.is(p.status, 'certified-finite-Frohlich-LLP-operator-ranks') ||
      !Object.is(p.scope, 'finite-Frohlich-LLP-operator-Schmidt-ranks') ||
      JSON.stringify([
        c.fockBasisDimension,
        c.cuts,
        c.maximumInternalOperatorSchmidtRank,
        c.constructedMpoVirtualDimension,
        c.operatorRankIsNotStateRank,
        c.hardwareExecuted,
      ]) !== JSON.stringify([size, cuts, maxRank, D, true, false])
    )
      return mismatch('rank, pivot columns or operator scope differs');
    return {
      status: 'verified-finite-Frohlich-LLP-operator-ranks' as const,
      certificate: {
        cuts,
        maximumInternalOperatorSchmidtRank: maxRank,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'Frohlich-operator-rank-replay-integer-budget-exhausted' as const,
        certificate: null,
      };
    throw e;
  }
}
