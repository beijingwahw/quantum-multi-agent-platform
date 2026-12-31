import { createHash } from 'node:crypto';
import { createQuadraticFiniteField } from './quadratic-finite-field.js';
import type {
  certifyQuadraticGrsMatrixProductEquality,
  QuadraticGrsMatrixProductEqualityRequest,
  QuadraticGrsConstituent,
} from './quadratic-grs-matrix-product-equality-criterion.js';
export type QuadraticGrsMatrixProductEqualityReport = ReturnType<
  typeof certifyQuadraticGrsMatrixProductEquality
>;
/** Verify an attained lower-bound witness via direct polynomial
 * interpolation and exact product reconstruction. This verifies a
 * positive equality instance without reusing the syndrome collision
 * search, and makes no claim for a strict/exclusion instance. */
export function verifyQuadraticGrsMatrixProductEqualityWitness(
  input: QuadraticGrsMatrixProductEqualityRequest,
  claimed: QuadraticGrsMatrixProductEqualityReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    F = createQuadraticFiniteField(r.field),
    q = F.size,
    n = r.first.evaluationPoints.length,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h,
    valid = (g: QuadraticGrsConstituent) =>
      g.evaluationPoints.length === n &&
      g.multipliers.length === n &&
      safe(g.dimension, 1, n) &&
      new Set(g.evaluationPoints).size === n &&
      g.evaluationPoints.every((x) => safe(x, 0, q - 1)) &&
      g.multipliers.every((x) => safe(x, 1, q - 1));
  if (
    !safe(n, 1, Math.min(q, 32)) ||
    !valid(r.first) ||
    !valid(r.second) ||
    r.definingMatrix.length !== 2 ||
    r.definingMatrix.some((row) => row.length !== 2 || row.some((x) => !safe(x, 0, q - 1))) ||
    !safe(r.maxMinimumSupports, 1, 1_000_000) ||
    !safe(r.maxHalfAssignments, 1, 20_000_000)
  )
    throw new RangeError('Invalid quadratic GRS witness replay');
  if (!p.certificate?.equalityWitness)
    return { status: 'quadratic-GRS-equality-witness-unavailable' as const, certificate: null };
  const c = p.certificate,
    w = p.certificate.equalityWitness,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    [a, b] = r.definingMatrix[0]!,
    [x, y] = r.definingMatrix[1]!;
  if (a === 0 || b === 0 || F.subtract(F.multiply(a!, y!), F.multiply(b!, x!)) === 0)
    throw new RangeError('Non-NSC defining matrix');
  const d1 = n - r.first.dimension + 1,
    d2 = n - r.second.dimension + 1,
    lower = Math.min(2 * d1, d2),
    l0 = F.negate(F.multiply(x!, F.inverse(a!))),
    l1 = F.negate(F.multiply(y!, F.inverse(b!))),
    weight = (row: readonly number[]) => row.filter((v) => v !== 0).length;
  function member(g: QuadraticGrsConstituent, word: readonly number[]) {
    if (word.length !== n || word.some((v) => !safe(v, 0, q - 1))) return false;
    const h = g.dimension,
      points = g.evaluationPoints.slice(0, h),
      samples = word.slice(0, h).map((v, j) => F.multiply(v, F.inverse(g.multipliers[j]!))),
      den = points.map((a, i) =>
        F.inverse(points.reduce((z, b, j) => (i === j ? z : F.multiply(z, F.subtract(a, b))), 1)),
      );
    return g.evaluationPoints.every((a, j) => {
      const v = points.reduce((sum, b, i) => {
        const term = points.reduce(
          (z, c, k) => (k === i ? z : F.multiply(z, F.subtract(a, c))),
          F.multiply(samples[i]!, den[i]!),
        );
        return F.add(sum, term);
      }, 0);
      return F.multiply(v, g.multipliers[j]!) === word[j];
    });
  }
  const product = (a: readonly number[], b: readonly number[]) =>
    r.definingMatrix[0]!.flatMap((v, j) =>
      a.map((x, t) => F.add(F.multiply(v, x), F.multiply(r.definingMatrix[1]![j]!, b[t]!))),
    );
  if (
    !member(r.first, w.first) ||
    !member(r.second, w.second) ||
    weight(w.product) !== lower ||
    JSON.stringify(product(w.first, w.second)) !== JSON.stringify(w.product)
  )
    return mismatch('interpolated GRS constituent membership or product weight failed');
  if (2 * d1 <= d2) {
    if (weight(w.first) !== d1 || weight(w.second) !== 0)
      return mismatch('first constituent minimizing witness differs');
  } else {
    if (
      weight(w.second) !== d2 ||
      w.first.some(
        (a, j) => a !== F.multiply(l0, w.second[j]!) && a !== F.multiply(l1, w.second[j]!),
      )
    )
      return mismatch('normalized minimum coefficient constraint failed');
  }
  const G1 = Array.from({ length: r.first.dimension }, (_, i) =>
      r.first.evaluationPoints.map((x, j) => F.multiply(F.power(x, i), r.first.multipliers[j]!)),
    ),
    G2 = Array.from({ length: r.second.dimension }, (_, i) =>
      r.second.evaluationPoints.map((x, j) => F.multiply(F.power(x, i), r.second.multipliers[j]!)),
    ),
    G = [
      ...G1.map((row) => r.definingMatrix[0]!.flatMap((v) => row.map((a) => F.multiply(v, a)))),
      ...G2.map((row) => r.definingMatrix[1]!.flatMap((v) => row.map((a) => F.multiply(v, a)))),
    ],
    digest = createHash('sha256')
      .update(JSON.stringify([r, c.firstParityCheck, l0, l1, w, c.firstRowUpperWitness]))
      .digest('hex');
  if (
    !safe(c.minimumSupportsChecked, 0, r.maxMinimumSupports) ||
    !safe(c.halfAssignmentsEvaluated, 0, r.maxHalfAssignments) ||
    JSON.stringify([
      c.modelDigest,
      c.productGenerator,
      c.length,
      c.dimension,
      c.normalizedCoefficientChoices,
      c.standardLowerBound,
      c.certifiedLowerBound,
      c.certifiedUpperBound,
      c.exactClassicalDistance,
      c.quantumDistanceEstablished,
    ]) !==
      JSON.stringify([
        digest,
        G,
        2 * n,
        r.first.dimension + r.second.dimension,
        [l0, l1],
        lower,
        lower,
        2 * d1,
        lower,
        false,
      ])
  )
    return mismatch('exact attained classical distance or identity differs');
  return {
    status: 'verified-quadratic-GRS-equality-witness' as const,
    certificate: {
      modelDigest: digest,
      exactClassicalDistance: lower,
      productWitness: w.product,
      quantumDistanceEstablished: false as const,
    },
  };
}
