import { createHash } from 'node:crypto';
import { createBinaryExtensionField } from './binary-extension-field.js';
import { verifyBinaryGrsMatrixProductEquality } from './binary-grs-matrix-product-equality-replay.js';
import type { findBinaryGrsMatrixProductOneDefectWitness } from './binary-grs-matrix-product-one-defect-witness.js';
import type { BinaryGrsMatrixProductEqualityRequest } from './binary-grs-matrix-product-equality-criterion.js';
export type BinaryGrsMatrixProductOneDefectWitnessReport = ReturnType<
  typeof findBinaryGrsMatrixProductOneDefectWitness
>;
/** Verify a concrete upper witness independently of the search: replay the
 * strict lower bound, reconstruct minimum GRS word and its one exceptional
 * coefficient, check analytic parity membership and exact product weight. */
export function verifyBinaryGrsMatrixProductOneDefectWitness(
  input: BinaryGrsMatrixProductEqualityRequest,
  claimed: BinaryGrsMatrixProductOneDefectWitnessReport,
  maxHalfAssignmentEvaluations: number,
  maxDefectTrials: number,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    F = createBinaryExtensionField(r.field),
    q = F.size,
    n = r.first.evaluationPoints.length;
  if (!Number.isSafeInteger(maxDefectTrials) || maxDefectTrials < 1 || maxDefectTrials > 2_000_000)
    throw new RangeError('Invalid one-defect replay budget');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    v = verifyBinaryGrsMatrixProductEquality(r, c.criterion, maxHalfAssignmentEvaluations);
  if (!v.certificate || Object.is(c.criterion.certificate, null))
    return { status: 'one-defect-lower-bound-replay-withheld' as const, certificate: null };
  const cl = c.criterion.certificate,
    d2 = cl.secondDistance,
    w = c.witness,
    [l0, l1] = cl.normalizedCoefficientChoices,
    delta = F.add(l0!, l1!),
    S = new Set(w.support),
    all = Array.from({ length: n }, (_, i) => i),
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    v.certificate.equality ||
    v.certificate.certifiedLowerBound !== d2 + 1 ||
    S.size !== d2 ||
    w.support.length !== d2 ||
    w.support.some((x, i) => !safe(x, 0, n - 1) || (i > 0 && x <= w.support[i - 1]!)) ||
    !S.has(w.exceptionalPosition) ||
    !safe(w.exceptionalCoefficient, 0, q - 1) ||
    w.exceptionalCoefficient === l0 ||
    w.exceptionalCoefficient === l1 ||
    !/^(0|[1-9][0-9]*)$/.test(w.binaryChoices) ||
    w.binaryChoices.length > 12 ||
    !safe(c.defectTrials, 1, maxDefectTrials) ||
    !safe(c.supportsVisited, 1, r.maxMinimumSupports)
  )
    return mismatch('one-defect witness metadata malformed');
  const mask = BigInt(w.binaryChoices),
    index = w.support.indexOf(w.exceptionalPosition);
  if (mask >= 1n << BigInt(d2) || (mask & (1n << BigInt(index))) !== 0n)
    return mismatch('invalid one-defect binary choices');
  const zeros = all.filter((j) => !S.has(j)),
    second = all.map((j) =>
      S.has(j)
        ? zeros.reduce(
            (z, k) =>
              F.multiply(z, F.add(r.second.evaluationPoints[j]!, r.second.evaluationPoints[k]!)),
            r.second.multipliers[j]!,
          )
        : 0,
    ),
    first = second.map((x) => F.multiply(l0!, x));
  first[w.exceptionalPosition] = F.multiply(
    w.exceptionalCoefficient,
    second[w.exceptionalPosition]!,
  );
  for (const [i, j] of w.support.entries())
    if ((mask & (1n << BigInt(i))) !== 0n)
      first[j] = F.add(first[j]!, F.multiply(delta, second[j]!));
  const weights = r.first.evaluationPoints.map((x, j) =>
      F.inverse(
        r.first.evaluationPoints.reduce(
          (z, y, k) => (k === j ? z : F.multiply(z, F.add(x, y))),
          r.first.multipliers[j]!,
        ),
      ),
    ),
    H = Array.from({ length: n - r.first.dimension }, (_, i) =>
      r.first.evaluationPoints.map((x, j) => F.multiply(weights[j]!, F.power(x, i))),
    ),
    dot = (a: readonly number[], b: readonly number[]) =>
      a.reduce((z, x, j) => F.add(z, F.multiply(x, b[j]!)), 0),
    product = r.definingMatrix[0]!.flatMap((a, j) =>
      first.map((x, i) =>
        F.add(F.multiply(a, x), F.multiply(r.definingMatrix[1]![j]!, second[i]!)),
      ),
    ),
    digest = createHash('sha256')
      .update(JSON.stringify([cl.modelDigest, w]))
      .digest('hex');
  if (
    H.some((h) => dot(first, h) !== 0) ||
    product.filter((x) => x !== 0).length !== d2 + 1 ||
    JSON.stringify([
      w.first,
      w.second,
      w.product,
      c.modelDigest,
      c.exactClassicalDistance,
      c.quantumDistanceEstablished,
    ]) !== JSON.stringify([first, second, product, digest, d2 + 1, false])
  )
    return mismatch('one-defect constituent membership or product weight mismatch');
  return {
    status: 'verified-matrix-product-one-defect-upper-witness' as const,
    certificate: {
      modelDigest: digest,
      exactClassicalDistance: d2 + 1,
      productWitness: product,
      quantumDistanceEstablished: false as const,
    },
  };
}
