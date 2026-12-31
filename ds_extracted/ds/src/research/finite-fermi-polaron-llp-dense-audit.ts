import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import {
  verifyFiniteFermiPolaronLlpMpo,
  type FiniteFermiPolaronLlpMpoReport,
} from './finite-fermi-polaron-llp-mpo-replay.js';
import type {
  FiniteFermiPolaronLlpMpoRequest,
  FermiLlpLocalOperator,
} from './finite-fermi-polaron-llp-mpo.js';
export interface FiniteFermiPolaronLlpDenseAuditRequest {
  readonly mpoRequest: FiniteFermiPolaronLlpMpoRequest;
  readonly mpoProof: FiniteFermiPolaronLlpMpoReport;
  readonly maxMatrixElements: number;
}
/** Exhaust all bounded Fock matrix elements of the admitted MPO and
 * compare with direct kinetic recoil, occupancy and Jordan-Wigner hopping.
 * The full matrix is not returned; exact ordered element digest and
 * nonzero count retain reproducible evidence. */
export function certifyFiniteFermiPolaronLlpDenseAudit(
  input: FiniteFermiPolaronLlpDenseAuditRequest,
) {
  const r = structuredClone(input),
    m = r.mpoRequest,
    N = m.momenta.length,
    b = m.maxIntegerBits,
    A = boundedComplexRational(b),
    scope = 'finite-Fermi-LLP-MPO-complete-Fock-matrix-element-audit' as const;
  if (
    !Number.isSafeInteger(r.maxMatrixElements) ||
    r.maxMatrixElements < 1 ||
    r.maxMatrixElements > 65536
  )
    throw new RangeError('Invalid bounded Fermi dense audit');
  if (N > 8 || 4 ** N > r.maxMatrixElements)
    return {
      status: 'Fermi-LLP-dense-audit-element-budget-withheld' as const,
      scope,
      certificate: null,
    };
  const v = verifyFiniteFermiPolaronLlpMpo(m, r.mpoProof),
    c = r.mpoProof.certificate;
  if (!v.certificate || !c)
    return {
      status: 'Fermi-LLP-dense-audit-MPO-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const f = (x: { numerator: number | string; denominator: number | string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    zero = A.f(0n),
    one = A.f(1n),
    size = 2 ** N,
    elem = (op: FermiLlpLocalOperator, input: number, output: number) => {
      if (op === 'identity') return input === output ? 1 : 0;
      if (op === 'number') return input === 1 && output === 1 ? 1 : 0;
      if (op === 'parity') return input === output ? (input ? -1 : 1) : 0;
      if (op === 'annihilate') return input === 1 && output === 0 ? 1 : 0;
      return input === 0 && output === 1 ? 1 : 0;
    };
  try {
    const mass = f(m.impurityMass),
      inv = A.f(mass.d, mass.n),
      mom = m.momenta.map((row) => row.map(f)),
      P = m.totalMomentum.map(f),
      eps = m.bathDispersions.map(f),
      gamma = f(m.contactAmplitude),
      sites = c.sites.map((site) => site.entries.map((e) => ({ ...e, value: f(e.coefficient) }))),
      D = c.virtualBondDimension,
      hash = createHash('sha256');
    let nonzero = 0,
      trace = zero,
      offDiagonal = 0;
    for (let x = 0; x < size; x++)
      for (let y = 0; y < size; y++) {
        let virtual = Array.from({ length: D }, (_, i) => (i === c.leftBoundary ? one : zero));
        for (const [i, site] of sites.entries()) {
          const next = Array.from({ length: D }, () => zero),
            a = (x >> i) & 1,
            z = (y >> i) & 1;
          for (const entry of site) {
            const factor = elem(entry.operator, a, z);
            if (factor !== 0 && virtual[entry.from]!.n !== 0n)
              next[entry.to] = A.add(
                next[entry.to]!,
                A.scale(A.mul(virtual[entry.from]!, entry.value), BigInt(factor)),
              );
          }
          virtual = next;
        }
        const actual = virtual[c.rightBoundary]!;
        let direct: SignedRational = zero;
        if (x === y) {
          const residual = [...P];
          let bath = zero;
          for (let i = 0; i < N; i++)
            if ((x >> i) & 1) {
              bath = A.add(bath, A.add(eps[i]!, gamma));
              for (let k = 0; k < P.length; k++) residual[k] = A.sub(residual[k]!, mom[i]![k]!);
            }
          direct = A.add(
            bath,
            A.scale(
              A.mul(
                residual.reduce((s, v) => A.add(s, A.mul(v, v)), zero),
                inv,
              ),
              1n,
              2n,
            ),
          );
        } else {
          const removed = [],
            added = [];
          for (let i = 0; i < N; i++) {
            if (((x >> i) & 1) !== ((y >> i) & 1)) {
              if ((x >> i) & 1) removed.push(i);
              else added.push(i);
            }
          }
          if (removed.length === 1 && added.length === 1) {
            const a = Math.min(removed[0]!, added[0]!),
              z = Math.max(removed[0]!, added[0]!);
            let parity = 0;
            for (let i = a + 1; i < z; i++) parity ^= (x >> i) & 1;
            direct = A.scale(gamma, parity ? -1n : 1n);
          }
        }
        if (actual.n !== direct.n || actual.d !== direct.d)
          return {
            status: 'Fermi-LLP-dense-matrix-element-mismatch' as const,
            scope,
            certificate: null,
          };
        if (actual.n !== 0n) {
          nonzero++;
          if (x !== y) offDiagonal++;
        }
        if (x === y) trace = A.add(trace, actual);
        hash.update(JSON.stringify([x, y, actual.n.toString(), actual.d.toString()]) + '\n');
      }
    return {
      status: 'certified-finite-Fermi-LLP-dense-audit' as const,
      scope,
      certificate: {
        independentMpoReplay: v,
        fockBasisDimension: size,
        matrixElements: size * size,
        nonzeroElements: nonzero,
        nonzeroOffDiagonalElements: offDiagonal,
        exactTrace: serializeSignedRational(trace),
        orderedMatrixElementDigest: hash.digest('hex'),
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'Fermi-LLP-dense-audit-integer-budget-exhausted' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
