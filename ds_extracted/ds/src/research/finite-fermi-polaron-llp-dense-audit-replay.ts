import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import { verifyFiniteFermiPolaronLlpMpo } from './finite-fermi-polaron-llp-mpo-replay.js';
import type { FermiLlpLocalOperator } from './finite-fermi-polaron-llp-mpo.js';
import type {
  FiniteFermiPolaronLlpDenseAuditRequest,
  certifyFiniteFermiPolaronLlpDenseAudit,
} from './finite-fermi-polaron-llp-dense-audit.js';
export type FiniteFermiPolaronLlpDenseAuditReport = ReturnType<
  typeof certifyFiniteFermiPolaronLlpDenseAudit
>;
/** Independent reverse virtual contraction and explicit creation/annihilation
 * action in the Fock basis. Recompute all elements and digest without
 * trusting a pairwise hopping-sign formula from the producer. */
export function verifyFiniteFermiPolaronLlpDenseAudit(
  input: FiniteFermiPolaronLlpDenseAuditRequest,
  claimed: FiniteFermiPolaronLlpDenseAuditReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    m = r.mpoRequest,
    N = m.momenta.length,
    b = m.maxIntegerBits,
    A = boundedComplexRational(b);
  if (
    !Number.isSafeInteger(r.maxMatrixElements) ||
    r.maxMatrixElements < 1 ||
    r.maxMatrixElements > 65536
  )
    throw new RangeError('Invalid Fermi dense replay cap');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (N > 8 || 4 ** N > r.maxMatrixElements)
    return mismatch('complete Fock matrix element cap exceeded');
  const v = verifyFiniteFermiPolaronLlpMpo(m, r.mpoProof),
    mpo = r.mpoProof.certificate;
  if (!v.certificate || !mpo) return mismatch('MPO structural replay withheld');
  const f = (x: { numerator: number | string; denominator: number | string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    zero = A.f(0n),
    one = A.f(1n),
    size = 2 ** N,
    local: Record<FermiLlpLocalOperator, readonly number[]> = {
      identity: [1, 0, 0, 1],
      number: [0, 0, 0, 1],
      annihilate: [0, 1, 0, 0],
      create: [0, 0, 1, 0],
      parity: [1, 0, 0, -1],
    },
    sign = (word: number, site: number) => {
      let q = word & ((1 << site) - 1),
        parity = 0;
      while (q) {
        parity ^= 1;
        q &= q - 1;
      }
      return parity ? -1n : 1n;
    };
  try {
    const mass = f(m.impurityMass),
      inv = A.f(mass.d, mass.n),
      mom = m.momenta.map((row) => row.map(f)),
      P = m.totalMomentum.map(f),
      eps = m.bathDispersions.map(f),
      gamma = f(m.contactAmplitude),
      sites = mpo.sites.map((site) => site.entries.map((e) => ({ ...e, value: f(e.coefficient) }))),
      D = mpo.virtualBondDimension,
      hash = createHash('sha256');
    let nonzero = 0,
      trace = zero,
      offDiagonal = 0;
    for (let x = 0; x < size; x++) {
      const target = new Map<number, SignedRational>(),
        residual = [...P];
      let diagonal = zero;
      for (let j = 0; j < N; j++)
        if ((x >> j) & 1) {
          diagonal = A.add(diagonal, eps[j]!);
          for (let k = 0; k < P.length; k++) residual[k] = A.sub(residual[k]!, mom[j]![k]!);
          const after = x ^ (1 << j),
            s1 = sign(x, j);
          for (let i = 0; i < N; i++)
            if (((after >> i) & 1) === 0) {
              const y = after | (1 << i),
                value = A.scale(gamma, s1 * sign(after, i));
              target.set(y, A.add(target.get(y) ?? zero, value));
            }
        }
      diagonal = A.add(
        diagonal,
        A.scale(
          A.mul(
            residual.reduce((z, a) => A.add(z, A.mul(a, a)), zero),
            inv,
          ),
          1n,
          2n,
        ),
      );
      target.set(x, A.add(target.get(x) ?? zero, diagonal));
      for (let y = 0; y < size; y++) {
        let vector = Array.from({ length: D }, (_, i) => (i === mpo.rightBoundary ? one : zero));
        for (let i = N - 1; i >= 0; i--) {
          const next = Array.from({ length: D }, () => zero),
            a = (x >> i) & 1,
            z = (y >> i) & 1;
          for (const e of sites[i]!) {
            const factor = local[e.operator][2 * z + a]!;
            if (factor !== 0 && vector[e.to]!.n !== 0n)
              next[e.from] = A.add(
                next[e.from]!,
                A.scale(A.mul(e.value, vector[e.to]!), BigInt(factor)),
              );
          }
          vector = next;
        }
        const actual = vector[mpo.leftBoundary]!,
          expected = target.get(y) ?? zero;
        if (actual.n !== expected.n || actual.d !== expected.d)
          return mismatch('independent Fock matrix action differs');
        if (actual.n !== 0n) {
          nonzero++;
          if (x !== y) offDiagonal++;
        }
        if (x === y) trace = A.add(trace, actual);
        hash.update(JSON.stringify([x, y, actual.n.toString(), actual.d.toString()]) + '\n');
      }
    }
    const digest = hash.digest('hex'),
      t = serializeSignedRational(trace);
    if (
      JSON.stringify([
        c.independentMpoReplay,
        c.fockBasisDimension,
        c.matrixElements,
        c.nonzeroElements,
        c.nonzeroOffDiagonalElements,
        c.exactTrace,
        c.orderedMatrixElementDigest,
        c.hardwareExecuted,
      ]) !== JSON.stringify([v, size, size * size, nonzero, offDiagonal, t, digest, false])
    )
      return mismatch('complete exact matrix census or digest differs');
    return {
      status: 'verified-finite-Fermi-LLP-dense-audit' as const,
      certificate: {
        matrixElements: size * size,
        nonzeroOffDiagonalElements: offDiagonal,
        exactTrace: t,
        orderedMatrixElementDigest: digest,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'Fermi-LLP-dense-replay-integer-budget-exhausted' as const,
        certificate: null,
      };
    throw e;
  }
}
