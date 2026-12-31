import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
  type GaussianRational,
} from './bounded-complex-rational.js';
import { verifyFiniteFrohlichPolaronLlpMpo } from './finite-frohlich-polaron-llp-mpo-replay.js';
import type {
  FiniteFrohlichPolaronLlpDenseAuditRequest,
  certifyFiniteFrohlichPolaronLlpDenseAudit,
} from './finite-frohlich-polaron-llp-dense-audit.js';
export type FiniteFrohlichPolaronLlpDenseAuditReport = ReturnType<
  typeof certifyFiniteFrohlichPolaronLlpDenseAudit
>;
/** Independently construct sparse Hamiltonian columns and contract the
 * virtual operator from right to left. Check all coefficients and factorial
 * metric adjoint identities without calling the dense audit producer. */
export function verifyFiniteFrohlichPolaronLlpDenseAudit(
  input: FiniteFrohlichPolaronLlpDenseAuditRequest,
  claimed: FiniteFrohlichPolaronLlpDenseAuditReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    m = r.mpoRequest,
    A = boundedComplexRational(m.maxIntegerBits);
  if (
    !Number.isSafeInteger(r.maxMatrixElements) ||
    r.maxMatrixElements < 1 ||
    r.maxMatrixElements > 4096
  )
    throw new RangeError('Invalid Frohlich dense replay cap');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    c = p.certificate,
    v = verifyFiniteFrohlichPolaronLlpMpo(m, r.mpoProof),
    mpo = r.mpoProof.certificate;
  if (!v.certificate || !mpo) return mismatch('MPO structural proof withheld');
  const radices = m.localOccupationCutoffs.map((n) => n + 1),
    strides: number[] = [];
  let size = 1;
  for (const n of radices) {
    strides.push(size);
    size *= n;
  }
  if (!Number.isSafeInteger(size) || size * size > r.maxMatrixElements)
    return mismatch('complete Fock matrix cap exceeded');
  const f = (x: { numerator: number | string; denominator: number | string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    eq = (a: GaussianRational, b: GaussianRational) =>
      a.re.n === b.re.n && a.re.d === b.re.d && a.im.n === b.im.n && a.im.d === b.im.d;
  try {
    const mass = f(m.impurityMass),
      inv = A.f(mass.d, mass.n),
      K = m.momenta.map((row) => row.map(f)),
      P = m.totalMomentum.map(f),
      omega = m.phononEnergies.map(f),
      V = m.couplings.map(A.pc),
      occ = Array.from({ length: size }, (_, word) =>
        strides.map((stride, i) => Math.floor(word / stride) % radices[i]!),
      ),
      metrics = occ.map((row) =>
        row.reduce((product, n) => {
          for (let j = 2; j <= n; j++) product *= BigInt(j);
          return product;
        }, 1n),
      ),
      sites = mpo.sites.map((site) =>
        site.entries.map((e) => ({ ...e, value: A.pc(e.coefficient) })),
      ),
      D = mpo.virtualBondDimension,
      hash = createHash('sha256');
    const columns = occ.map((x, word) => {
      const target = new Map<number, GaussianRational>(),
        residual = [...P];
      let diagonal = A.f(0n);
      for (const [i, n] of x.entries()) {
        diagonal = A.add(diagonal, A.scale(omega[i]!, BigInt(n)));
        for (let j = 0; j < P.length; j++)
          residual[j] = A.sub(residual[j]!, A.scale(K[i]![j]!, BigInt(n)));
        if (n + 1 < radices[i]!) target.set(word + strides[i]!, V[i]!);
        if (n > 0) target.set(word - strides[i]!, A.cscale(A.conj(V[i]!), BigInt(n)));
      }
      for (const q of residual)
        diagonal = A.add(diagonal, A.scale(A.mul(A.mul(q, q), inv), 1n, 2n));
      target.set(word, { re: diagonal, im: A.f(0n) });
      return target;
    });
    let nonzero = 0,
      off = 0,
      trace = A.zero;
    for (let x = 0; x < size; x++)
      for (let y = 0; y < size; y++) {
        const expected = columns[x]!.get(y) ?? A.zero,
          opposite = columns[y]!.get(x) ?? A.zero;
        if (!eq(A.cscale(expected, metrics[y]!), A.cscale(A.conj(opposite), metrics[x]!)))
          return mismatch('factorial metric adjoint identity differs');
        let vector = Array.from({ length: D }, (_, k) =>
          k === mpo.rightBoundary ? A.one : A.zero,
        );
        for (let i = sites.length - 1; i >= 0; i--) {
          const a = occ[x]![i]!,
            z = occ[y]![i]!,
            next = Array.from({ length: D }, () => A.zero);
          const factors = {
            identity: Number(a === z),
            number: a === z ? a : 0,
            'number-squared': a === z ? a * a : 0,
            create: Number(z === a + 1),
            annihilate: z === a - 1 ? a : 0,
          };
          for (const e of sites[i]!) {
            const factor = factors[e.operator];
            if (factor !== 0 && (vector[e.to]!.re.n !== 0n || vector[e.to]!.im.n !== 0n))
              next[e.from] = A.cadd(
                next[e.from]!,
                A.cscale(A.cmul(e.value, vector[e.to]!), BigInt(factor)),
              );
          }
          vector = next;
        }
        const actual = vector[mpo.leftBoundary]!;
        if (!eq(actual, expected))
          return mismatch('reverse contraction differs from sparse column action');
        if (actual.re.n || actual.im.n) {
          nonzero++;
          if (x !== y) off++;
        }
        if (x === y) trace = A.cadd(trace, actual);
        hash.update(JSON.stringify([x, y, A.serialize(actual)]) + '\n');
      }
    const digest = hash.digest('hex'),
      t = serializeSignedRational(trace.re);
    if (
      trace.im.n !== 0n ||
      !Object.is(p.status, 'certified-finite-Frohlich-LLP-dense-audit') ||
      !Object.is(p.scope, 'finite-Frohlich-LLP-weighted-Fock-matrix-audit') ||
      JSON.stringify([
        c.independentMpoReplay,
        c.fockBasisDimension,
        c.matrixElements,
        c.nonzeroElements,
        c.nonzeroOffDiagonalElements,
        c.exactTrace,
        c.orderedMatrixElementDigest,
        c.factorialMetricHermiticityEstablished,
        c.hardwareExecuted,
      ]) !== JSON.stringify([v, size, size * size, nonzero, off, t, digest, true, false])
    )
      return mismatch('complete matrix census or digest differs');
    return {
      status: 'verified-finite-Frohlich-LLP-dense-audit' as const,
      certificate: {
        matrixElements: size * size,
        exactTrace: t,
        orderedMatrixElementDigest: digest,
        factorialMetricHermiticityEstablished: true as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'Frohlich-dense-replay-integer-budget-exhausted' as const,
        certificate: null,
      };
    throw e;
  }
}
