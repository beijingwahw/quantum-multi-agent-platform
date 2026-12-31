import { boundedComplexRational, type GaussianRational } from './bounded-complex-rational.js';
import {
  verifyFiniteFrohlichPolaronLlpDenseAudit,
  type FiniteFrohlichPolaronLlpDenseAuditReport,
} from './finite-frohlich-polaron-llp-dense-audit-replay.js';
import type { FiniteFrohlichPolaronLlpDenseAuditRequest } from './finite-frohlich-polaron-llp-dense-audit.js';
export interface FiniteFrohlichPolaronLlpOperatorRankRequest {
  readonly denseRequest: FiniteFrohlichPolaronLlpDenseAuditRequest;
  readonly denseProof: FiniteFrohlichPolaronLlpDenseAuditReport;
}
/** Exact operator (not state) Schmidt ranks across every contiguous
 * mode cut. Rank is computed over Gaussian rationals, equivalent to
 * complex rank. Exact coordinate metric rescaling preserves rank. */
export function certifyFiniteFrohlichPolaronLlpOperatorRank(
  input: FiniteFrohlichPolaronLlpOperatorRankRequest,
) {
  const r = structuredClone(input),
    m = r.denseRequest.mpoRequest,
    A = boundedComplexRational(m.maxIntegerBits),
    scope = 'finite-Frohlich-LLP-operator-Schmidt-ranks' as const;
  const checked = verifyFiniteFrohlichPolaronLlpDenseAudit(r.denseRequest, r.denseProof);
  if (!checked.certificate)
    return {
      status: 'Frohlich-operator-rank-dense-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const bases = m.localOccupationCutoffs.map((n) => n + 1),
    strides: number[] = [];
  let size = 1;
  for (const base of bases) {
    strides.push(size);
    size *= base;
  }
  const f = (v: { numerator: number | string; denominator: number | string }) =>
      A.pc({ realNumerator: v.numerator, imaginaryNumerator: 0, denominator: v.denominator }).re,
    nonzero = (v: GaussianRational) => v.re.n !== 0n || v.im.n !== 0n,
    sub = (x: GaussianRational, y: GaussianRational) => A.cadd(x, A.cscale(y, -1n)),
    div = (x: GaussianRational, y: GaussianRational) => {
      const z = A.cmul(x, A.conj(y)),
        n = A.norm(y);
      return { re: A.mul(z.re, A.f(n.d, n.n)), im: A.mul(z.im, A.f(n.d, n.n)) };
    };
  try {
    const mass = f(m.impurityMass),
      inv = A.f(mass.d, mass.n),
      P = m.totalMomentum.map(f),
      K = m.momenta.map((x) => x.map(f)),
      omega = m.phononEnergies.map(f),
      V = m.couplings.map(A.pc);
    const columns = Array.from({ length: size }, (_, word) => {
      const occ = strides.map((stride, i) => Math.floor(word / stride) % bases[i]!),
        residual = [...P],
        target = new Map<number, GaussianRational>();
      let energy = A.f(0n);
      for (const [i, n] of occ.entries()) {
        energy = A.add(energy, A.scale(omega[i]!, BigInt(n)));
        for (let j = 0; j < P.length; j++)
          residual[j] = A.sub(residual[j]!, A.scale(K[i]![j]!, BigInt(n)));
        if (n + 1 < bases[i]!) target.set(word + strides[i]!, V[i]!);
        if (n > 0) target.set(word - strides[i]!, A.cscale(A.conj(V[i]!), BigInt(n)));
      }
      for (const q of residual) energy = A.add(energy, A.scale(A.mul(A.mul(q, q), inv), 1n, 2n));
      target.set(word, { re: energy, im: A.f(0n) });
      return target;
    });
    const cuts = [];
    for (let c = 1; c < bases.length; c++) {
      const L = strides[c]!,
        R = size / L,
        rows = L * L,
        cols = R * R;
      const a = Array.from({ length: rows }, (_, i) =>
        Array.from(
          { length: cols },
          (_, j) =>
            columns[(i % L) + L * (j % R)]!.get(Math.floor(i / L) + L * Math.floor(j / R)) ??
            A.zero,
        ),
      );
      const pivots: number[] = [];
      let rank = 0;
      for (let j = 0; j < cols && rank < rows; j++) {
        const pivot = a.findIndex((row, k) => k >= rank && nonzero(row[j]!));
        if (pivot < 0) continue;
        [a[rank], a[pivot]] = [a[pivot]!, a[rank]!];
        for (let k = rank + 1; k < rows; k++)
          if (nonzero(a[k]![j]!)) {
            const factor = div(a[k]![j]!, a[rank]![j]!);
            for (let z = j; z < cols; z++) a[k]![z] = sub(a[k]![z]!, A.cmul(factor, a[rank]![z]!));
          }
        pivots.push(j);
        rank++;
      }
      cuts.push({
        leftModes: c,
        leftOperatorDimension: rows,
        rightOperatorDimension: cols,
        exactOperatorSchmidtRank: rank,
        pivotColumns: pivots,
      });
    }
    const maxRank = cuts.reduce((a, x) => Math.max(a, x.exactOperatorSchmidtRank), 0);
    if (maxRank > m.totalMomentum.length + 2)
      throw new Error('Operator Schmidt rank exceeds certified MPO virtual dimension');
    return {
      status: 'certified-finite-Frohlich-LLP-operator-ranks' as const,
      scope,
      certificate: {
        fockBasisDimension: size,
        cuts,
        maximumInternalOperatorSchmidtRank: maxRank,
        constructedMpoVirtualDimension: m.totalMomentum.length + 2,
        operatorRankIsNotStateRank: true as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'Frohlich-operator-rank-integer-budget-exhausted' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
