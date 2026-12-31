import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  type GaussianRational,
  type SignedRational,
  serializeSignedRational,
} from './bounded-complex-rational.js';
import {
  verifyFiniteFrohlichPolaronLlpMpo,
  type FiniteFrohlichPolaronLlpMpoReport,
} from './finite-frohlich-polaron-llp-mpo-replay.js';
import type {
  FiniteFrohlichPolaronLlpMpoRequest,
  FrohlichLlpLocalOperator,
} from './finite-frohlich-polaron-llp-mpo.js';
export interface FiniteFrohlichPolaronLlpDenseAuditRequest {
  readonly mpoRequest: FiniteFrohlichPolaronLlpMpoRequest;
  readonly mpoProof: FiniteFrohlichPolaronLlpMpoReport;
  readonly maxMatrixElements: number;
}
/** Exhaust bounded Fock-mode matrix elements in the exact unnormalized
 * basis, compare with direct LLP Hamiltonian action, and verify weighted
 * Hermiticity G H = H† G using factorial metric G. */
export function certifyFiniteFrohlichPolaronLlpDenseAudit(
  input: FiniteFrohlichPolaronLlpDenseAuditRequest,
) {
  const r = structuredClone(input),
    m = r.mpoRequest,
    b = m.maxIntegerBits,
    A = boundedComplexRational(b),
    scope = 'finite-Frohlich-LLP-weighted-Fock-matrix-audit' as const;
  if (
    !Number.isSafeInteger(r.maxMatrixElements) ||
    r.maxMatrixElements < 1 ||
    r.maxMatrixElements > 4096
  )
    throw new RangeError('Invalid bounded bosonic dense audit');
  const sizes = m.localOccupationCutoffs.map((x) => x + 1),
    size = sizes.reduce((a, b) => a * b, 1);
  if (!Number.isSafeInteger(size) || size * size > r.maxMatrixElements)
    return { status: 'Frohlich-dense-audit-budget-withheld' as const, scope, certificate: null };
  const v = verifyFiniteFrohlichPolaronLlpMpo(m, r.mpoProof),
    c = r.mpoProof.certificate;
  if (!v.certificate || !c)
    return { status: 'Frohlich-dense-audit-MPO-proof-withheld' as const, scope, certificate: null };
  const f = (x: { numerator: number | string; denominator: number | string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    real = (x: SignedRational): GaussianRational => ({ re: x, im: A.f(0n) }),
    eq = (x: GaussianRational, y: GaussianRational) =>
      x.re.n === y.re.n && x.re.d === y.re.d && x.im.n === y.im.n && x.im.d === y.im.d,
    occupations = (word: number) =>
      sizes.map((n, i) => Math.floor(word / sizes.slice(0, i).reduce((s, x) => s * x, 1)) % n),
    element = (operator: FrohlichLlpLocalOperator, x: number, y: number) => {
      if (operator === 'identity') return x === y ? 1 : 0;
      if (operator === 'number') return x === y ? x : 0;
      if (operator === 'number-squared') return x === y ? x * x : 0;
      if (operator === 'create') return y === x + 1 ? 1 : 0;
      return y === x - 1 ? x : 0;
    };
  try {
    const mass = f(m.impurityMass),
      inv = A.f(mass.d, mass.n),
      P = m.totalMomentum.map(f),
      K = m.momenta.map((row) => row.map(f)),
      omega = m.phononEnergies.map(f),
      V = m.couplings.map(A.pc),
      occ = Array.from({ length: size }, (_, i) => occupations(i)),
      metrics = occ.map((x) =>
        x.reduce((s, n, i) => s * BigInt(c.sites[i]!.basisMetricDiagonal[n]!), 1n),
      ),
      sites = c.sites.map((site) =>
        site.entries.map((e) => ({ ...e, value: A.pc(e.coefficient) })),
      ),
      D = c.virtualBondDimension,
      hash = createHash('sha256'),
      matrix = Array.from({ length: size }, () => Array.from({ length: size }, () => A.zero));
    let nonzero = 0,
      off = 0,
      trace = A.zero;
    for (let i = 0; i < size; i++)
      for (let j = 0; j < size; j++) {
        const x = occ[i]!,
          y = occ[j]!;
        let virtual = Array.from({ length: D }, (_, k) => (k === c.leftBoundary ? A.one : A.zero));
        for (const [k, site] of sites.entries()) {
          const next = Array.from({ length: D }, () => A.zero);
          for (const e of site) {
            const coefficient = element(e.operator, x[k]!, y[k]!);
            if (coefficient !== 0)
              next[e.to] = A.cadd(
                next[e.to]!,
                A.cscale(A.cmul(virtual[e.from]!, e.value), BigInt(coefficient)),
              );
          }
          virtual = next;
        }
        const actual = virtual[c.rightBoundary]!;
        let direct = A.zero;
        if (i === j) {
          const residual = [...P];
          let energy = A.f(0n);
          for (let k = 0; k < x.length; k++) {
            energy = A.add(energy, A.scale(omega[k]!, BigInt(x[k]!)));
            for (let a = 0; a < P.length; a++)
              residual[a] = A.sub(residual[a]!, A.scale(K[k]![a]!, BigInt(x[k]!)));
          }
          direct = real(
            A.add(
              energy,
              A.scale(
                A.mul(
                  inv,
                  residual.reduce((s, x) => A.add(s, A.mul(x, x)), A.f(0n)),
                ),
                1n,
                2n,
              ),
            ),
          );
        } else {
          const diffs = x.map((n, k) => y[k]! - n),
            changed = diffs.map((z, k) => (z === 0 ? -1 : k)).filter((k) => k >= 0);
          if (changed.length === 1) {
            const k = changed[0]!;
            if (diffs[k] === 1) direct = V[k]!;
            else if (diffs[k] === -1) direct = A.cscale(A.conj(V[k]!), BigInt(x[k]!));
          }
        }
        if (!eq(actual, direct))
          return {
            status: 'Frohlich-dense-matrix-element-mismatch' as const,
            scope,
            certificate: null,
          };
        matrix[j]![i] = actual;
        if (actual.re.n || actual.im.n) {
          nonzero++;
          if (i !== j) off++;
        }
        if (i === j) trace = A.cadd(trace, actual);
        hash.update(JSON.stringify([i, j, A.serialize(actual)]) + '\n');
      }
    for (let i = 0; i < size; i++)
      for (let j = 0; j < size; j++)
        if (
          !eq(A.cscale(matrix[j]![i]!, metrics[j]!), A.cscale(A.conj(matrix[i]![j]!), metrics[i]!))
        )
          throw new Error('Weighted Fock Hermiticity invariant');
    if (trace.im.n !== 0n) throw new Error('Hermitian trace invariant');
    return {
      status: 'certified-finite-Frohlich-LLP-dense-audit' as const,
      scope,
      certificate: {
        independentMpoReplay: v,
        fockBasisDimension: size,
        matrixElements: size * size,
        nonzeroElements: nonzero,
        nonzeroOffDiagonalElements: off,
        exactTrace: serializeSignedRational(trace.re),
        orderedMatrixElementDigest: hash.digest('hex'),
        factorialMetricHermiticityEstablished: true as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'Frohlich-dense-audit-integer-budget-exhausted' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
