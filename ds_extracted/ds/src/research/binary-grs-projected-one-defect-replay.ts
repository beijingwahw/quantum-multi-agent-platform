import { createHash } from 'node:crypto';
import { createBinaryExtensionField } from './binary-extension-field.js';
import type {
  searchBinaryGrsProjectedOneDefectWitness,
  BinaryGrsProjectedOneDefectSearchRequest,
} from './binary-grs-projected-one-defect-search.js';
export type BinaryGrsProjectedOneDefectSearchReport = ReturnType<
  typeof searchBinaryGrsProjectedOneDefectWitness
>;
/** Verify the concrete candidate with Lagrange interpolation of both
 * constituent words rather than quotient syndrome search. No lower-bound
 * or absence claim is made by this witness-only replay. */
export function verifyBinaryGrsProjectedOneDefectWitness(
  input: BinaryGrsProjectedOneDefectSearchRequest,
  claimed: BinaryGrsProjectedOneDefectSearchReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    code = r.code,
    F = createBinaryExtensionField(code.field),
    q = F.size,
    n = code.first.evaluationPoints.length,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h,
    valid = (g: typeof code.first) =>
      g.evaluationPoints.length === n &&
      g.multipliers.length === n &&
      safe(g.dimension, 1, n) &&
      new Set(g.evaluationPoints).size === n &&
      g.evaluationPoints.every((x) => safe(x, 0, q - 1)) &&
      g.multipliers.every((x) => safe(x, 1, q - 1));
  if (
    !safe(n, 1, Math.min(q, 32)) ||
    !valid(code.first) ||
    !valid(code.second) ||
    code.definingMatrix.length !== 2 ||
    code.definingMatrix.some((row) => row.length !== 2 || row.some((x) => !safe(x, 0, q - 1))) ||
    !safe(r.maxDistinctSupports, 1, 2_000_000) ||
    (r.sampleSeed !== null && !safe(r.sampleSeed, 1, 0xffffffff))
  )
    throw new RangeError('Invalid projected witness replay');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    w = c.witness,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    [a, b] = code.definingMatrix[0]!,
    [x, y] = code.definingMatrix[1]!,
    d2 = n - code.second.dimension + 1,
    weight = (v: readonly number[]) => v.filter((x) => x !== 0).length;
  if (a === 0 || b === 0 || F.add(F.multiply(a!, y!), F.multiply(b!, x!)) === 0)
    throw new RangeError('Non-NSC matrix');
  const l0 = F.multiply(x!, F.inverse(a!)),
    l1 = F.multiply(y!, F.inverse(b!)),
    S = new Set(w.support);
  if (
    S.size !== d2 ||
    w.support.length !== d2 ||
    w.support.some((x, i) => !safe(x, 0, n - 1) || (i > 0 && x <= w.support[i - 1]!)) ||
    !S.has(w.exceptionalPosition) ||
    !safe(w.exceptionalCoefficient, 0, q - 1) ||
    w.exceptionalCoefficient === l0 ||
    w.exceptionalCoefficient === l1 ||
    !/^(0|[1-9][0-9]*)$/.test(w.binaryChoices) ||
    w.binaryChoices.length > 12 ||
    !safe(c.supportsChecked, 1, r.maxDistinctSupports) ||
    !safe(c.exceptionsChecked, 1, c.supportsChecked * d2)
  )
    return mismatch('invalid projected witness metadata');
  const all = Array.from({ length: n }, (_, i) => i),
    zeros = all.filter((j) => !S.has(j)),
    second = all.map((j) =>
      S.has(j)
        ? zeros.reduce(
            (z, k) =>
              F.multiply(z, code.second.evaluationPoints[j]! ^ code.second.evaluationPoints[k]!),
            code.second.multipliers[j]!,
          )
        : 0,
    ),
    rem = w.support.filter((j) => j !== w.exceptionalPosition),
    mask = BigInt(w.binaryChoices),
    first = second.map((v) => F.multiply(l0, v));
  if (mask >= 1n << BigInt(rem.length)) return mismatch('projected choice mask exceeds support');
  first[w.exceptionalPosition] = F.multiply(
    w.exceptionalCoefficient,
    second[w.exceptionalPosition]!,
  );
  for (const [i, j] of rem.entries())
    if ((mask & (1n << BigInt(i))) !== 0n) first[j] = F.multiply(l1, second[j]!);
  function member(g: typeof code.first, word: readonly number[]) {
    const k = g.dimension,
      points = g.evaluationPoints.slice(0, k),
      values = word.slice(0, k).map((v, j) => F.multiply(v, F.inverse(g.multipliers[j]!))),
      den = points.map((x, i) =>
        F.inverse(points.reduce((z, y, j) => (j === i ? z : F.multiply(z, x ^ y)), 1)),
      );
    return g.evaluationPoints.every((x, j) => {
      const v = points.reduce(
        (s, _, i) =>
          s ^
          points.reduce(
            (z, y, k) => (k === i ? z : F.multiply(z, x ^ y)),
            F.multiply(values[i]!, den[i]!),
          ),
        0,
      );
      return F.multiply(v, g.multipliers[j]!) === word[j];
    });
  }
  const product = code.definingMatrix[0]!.flatMap((a, j) =>
      first.map((v, i) => F.multiply(a, v) ^ F.multiply(code.definingMatrix[1]![j]!, second[i]!)),
    ),
    digest = createHash('sha256')
      .update(JSON.stringify([r, w]))
      .digest('hex');
  if (
    !member(code.first, first) ||
    !member(code.second, second) ||
    weight(product) !== d2 + 1 ||
    JSON.stringify([
      w.first,
      w.second,
      w.product,
      c.modelDigest,
      c.classicalDistanceUpperBound,
      c.absenceProved,
      c.quantumDistanceEstablished,
    ]) !== JSON.stringify([first, second, product, digest, d2 + 1, false, false])
  )
    return mismatch('projected witness interpolation or weight mismatch');
  return {
    status: 'verified-binary-GRS-projected-one-defect-upper-witness' as const,
    certificate: {
      modelDigest: digest,
      classicalDistanceUpperBound: d2 + 1,
      productWitness: product,
      quantumDistanceEstablished: false as const,
    },
  };
}
