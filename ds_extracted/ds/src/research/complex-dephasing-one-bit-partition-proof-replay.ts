import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import { verifyExactHermitianPsdFactor } from './exact-hermitian-psd-factor-replay.js';
import { verifyComplexDephasingSdp } from './complex-dephasing-sdp-certificate-replay.js';
import type {
  certifyComplexDephasingOneBitPartition,
  ComplexDephasingOneBitPartitionProofRequest,
} from './complex-dephasing-one-bit-partition-proof.js';
export type ComplexDephasingOneBitPartitionProofReport = ReturnType<
  typeof certifyComplexDephasingOneBitPartition
>;
/** Independently replay every unlabeled binary partition, each label PSD
 * proof and every cell primal/dual Gram witness. Derive the best feasible
 * fidelity and complete global upper envelope; reject omitted partitions. */
export function verifyComplexDephasingOneBitPartition(
  input: ComplexDephasingOneBitPartitionProofRequest,
  claimed: ComplexDephasingOneBitPartitionProofReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    m = r.labels.length,
    d = r.labels[0]?.weightedCorrelation.length ?? 0,
    b = r.maxIntegerBits,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    !safe(m, 1, 10) ||
    !safe(d, 2, 16) ||
    (d & (d - 1)) !== 0 ||
    !safe(b, 1, 4096) ||
    !safe(r.maxPartitions, 1, 512) ||
    new Set(r.labels.map((x) => x.id)).size !== m ||
    r.labels.some(
      (x) =>
        typeof x.id !== 'string' ||
        !x.id.trim() ||
        x.weightedCorrelation.length !== d ||
        x.weightedCorrelation.some((row) => row.length !== d),
    )
  )
    throw new RangeError('Invalid dephasing partition replay request');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    required = 2 ** (m - 1),
    A = boundedComplexRational(b),
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    f = (x: { numerator: string; denominator: string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: '0', denominator: x.denominator }).re,
    cmp = (x: SignedRational, y: SignedRational) => x.n * y.d - y.n * x.d,
    eq = (x: ReturnType<typeof A.pc>, y: ReturnType<typeof A.pc>) =>
      x.re.n === y.re.n && x.re.d === y.re.d && x.im.n === y.im.n && x.im.d === y.im.d;
  if (
    required > r.maxPartitions ||
    c.rows.length !== required ||
    c.labelProofs.length !== m ||
    r.candidates.length !== required ||
    new Set(r.candidates.map((x) => x.mask)).size !== required
  )
    return mismatch('incomplete candidate proof population');
  try {
    const labels = r.labels.map((x) => x.weightedCorrelation.map((row) => row.map(A.pc)));
    let mass = A.f(0n);
    for (const [i, M] of labels.entries()) {
      const q = M[0]![0]!;
      if (q.im.n !== 0n || q.re.n < 0n || q.re.n > q.re.d || M.some((row, j) => !eq(row[j]!, q)))
        return mismatch('weighted label diagonal invalid');
      if (
        !verifyExactHermitianPsdFactor(
          { matrix: r.labels[i]!.weightedCorrelation, maxIntegerBits: b },
          c.labelProofs[i]!,
        ).certificate
      )
        return { status: 'partition-label-PSD-replay-withheld' as const, certificate: null };
      mass = A.add(mass, q.re);
    }
    if (mass.n !== mass.d) return mismatch('label mass is not normalized');
    let best: SignedRational | null = null,
      upper: SignedRational | null = null,
      selected: number | null = null;
    for (let i = 0; i < required; i++) {
      const mask = 2 * i,
        row = c.rows[i]!,
        candidate = r.candidates.find((x) => x.mask === mask),
        count = mask === 0 ? 1 : 2;
      if (
        row.mask !== mask ||
        !candidate ||
        row.cells.length !== count ||
        candidate.cells.length !== count
      )
        return mismatch('partition row identity or cell count differs');
      let lo = A.f(0n),
        hi = A.f(0n);
      for (let g = 0; g < count; g++) {
        const members = r.labels
            .map((_, j) => (((mask >> j) & 1) === g ? j : -1))
            .filter((j) => j >= 0),
          M = Array.from({ length: d }, (_, a) =>
            Array.from({ length: d }, (_, z) =>
              members.reduce((s, j) => A.cadd(s, labels[j]![a]![z]!), A.zero),
            ),
          ),
          proof = row.cells[g]!,
          opt = candidate.cells[g]!;
        if (JSON.stringify(proof.labelIds) !== JSON.stringify(members.map((i) => r.labels[i]!.id)))
          return mismatch('partition cell member labels differ');
        const v = verifyComplexDephasingSdp(
          {
            weightedCorrelation: M.map((row) => row.map(A.serialize)),
            primalCorrelation: opt.primalCorrelation,
            dualDiagonal: opt.dualDiagonal,
            maxIntegerBits: b,
          },
          proof.proof,
        );
        if (!v.certificate)
          return { status: 'partition-cell-SDP-replay-withheld' as const, certificate: null };
        lo = A.add(lo, f(v.certificate.primalFidelity));
        hi = A.add(hi, f(v.certificate.dualFidelityUpperBound));
      }
      if (
        JSON.stringify([row.lower, row.upper]) !==
        JSON.stringify([serializeSignedRational(lo), serializeSignedRational(hi)])
      )
        return mismatch('partition row envelope mismatch');
      if (best === null || cmp(lo, best) > 0n) {
        best = lo;
        selected = mask;
      }
      if (upper === null || cmp(hi, upper) > 0n) upper = hi;
    }
    if (best === null || upper === null || selected === null || cmp(best, upper) > 0n)
      throw new Error('Complex partition replay invariant');
    const exact = cmp(best, upper) === 0n,
      digest = createHash('sha256')
        .update(JSON.stringify([r, c.labelProofs, c.rows, selected]))
        .digest('hex');
    if (
      JSON.stringify([
        c.modelDigest,
        c.labels,
        c.partitionCount,
        c.selectedMask,
        c.bestFidelityLowerBound,
        c.globalFidelityUpperBound,
        c.exactGlobalOptimum,
        c.completeOneBitPartitionOptimalityEstablished,
        c.hardwareRecoveryExecuted,
      ]) !==
      JSON.stringify([
        digest,
        m,
        required,
        selected,
        serializeSignedRational(best),
        serializeSignedRational(upper),
        exact ? serializeSignedRational(best) : null,
        exact,
        false,
      ])
    )
      return mismatch('complete one-bit partition envelope or optimum differs');
    return {
      status: 'verified-complete-complex-dephasing-one-bit-partition-proof' as const,
      certificate: {
        modelDigest: digest,
        partitionCount: required,
        selectedMask: selected,
        exactGlobalOptimum: exact ? serializeSignedRational(best) : null,
        completeOneBitPartitionOptimalityEstablished: exact,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return { status: 'partition-replay-integer-budget-exhausted' as const, certificate: null };
    throw e;
  }
}
