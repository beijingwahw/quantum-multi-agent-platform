import {
  boundedComplexRational,
  serializeSignedRational,
  type GaussianRational,
} from './bounded-complex-rational.js';
import {
  certifyNonpauliKnillLaflamme,
  type NonpauliKnillLaflammeRequest,
} from './nonpauli-knill-laflamme.js';

/** Exact rational orthogonal syndrome decomposition of a certified dense
 * error span. The common Gram form permits the same rational linear
 * combination of error images on every logical basis state. Normalized
 * recovery vectors are represented by vector + squared norm (no rounded
 * square roots, no physical circuit synthesized). */
export function certifyNonpauliSyndromeDecomposition(r: NonpauliKnillLaflammeRequest) {
  const proof = certifyNonpauliKnillLaflamme(r);
  const common = {
    proof,
    scope: 'exact-orthogonal-unnormalized-syndrome-witness-not-recovery-circuit-or-device' as const,
  };
  if (proof.status !== 'exact-correctable-combined-span')
    return { ...common, status: 'combined-error-span-not-certified' as const, decomposition: null };
  const k = r.codeVectors.length,
    d = r.codeVectors[0]!.length,
    m = r.errors.length;
  const additionalWork = m * k * d * d + 2 * m * m * m * m + 3 * m * m * k * d + (m * k) ** 2 * d;
  if (proof.requiredWork + additionalWork > r.maxWork)
    return {
      ...common,
      status: 'syndrome-work-budget-exhausted' as const,
      additionalWork,
      decomposition: null,
    };
  const a = boundedComplexRational(r.maxRationalBits),
    alpha = proof.certificate.alpha.map((row) => row.map(a.pc)),
    vectors = r.codeVectors.map((row) => row.map(a.pc));
  const images = r.errors.map((e) => {
    const matrix = e.matrix.map((row) => row.map(a.pc));
    return vectors.map((v) =>
      matrix.map((row) => row.reduce((s, x, i) => a.cadd(s, a.cmul(x, v[i]!)), a.zero)),
    );
  });
  const metric = (u: readonly GaussianRational[], v: readonly GaussianRational[]) =>
    a.dot(
      u,
      alpha.map((row) => row.reduce((sum, x, i) => a.cadd(sum, a.cmul(x, v[i]!)), a.zero)),
    );
  const eq = (x: GaussianRational, y: GaussianRational) =>
    a.sub(x.re, y.re).n === 0n && a.sub(x.im, y.im).n === 0n;
  const orthogonal: Array<{ coefficients: GaussianRational[]; norm: ReturnType<typeof a.f> }> = [],
    redundantErrorIds: string[] = [];
  for (let i = 0; i < m; i++) {
    let w = Array.from({ length: m }, (_, j) => (i === j ? a.one : a.zero));
    for (const previous of orthogonal) {
      const projection = a.cscale(
        metric(previous.coefficients, w),
        previous.norm.d,
        previous.norm.n,
      );
      w = w.map((x, j) => a.cadd(x, a.cscale(a.cmul(previous.coefficients[j]!, projection), -1n)));
    }
    const norm = metric(w, w);
    if (norm.im.n !== 0n || norm.re.n < 0n)
      throw new Error('Certified syndrome Gram metric not positive');
    if (norm.re.n === 0n) {
      redundantErrorIds.push(r.errors[i]!.id);
      continue;
    }
    orthogonal.push({ coefficients: w, norm: norm.re });
  }
  const syndromes = orthogonal.map((s, i) => {
    const logicalVectors = vectors.map((_v, l) =>
      Array.from({ length: d }, (_, p) =>
        s.coefficients.reduce((sum, c, j) => a.cadd(sum, a.cmul(c, images[j]![l]![p]!)), a.zero),
      ),
    );
    return { i, s, logicalVectors };
  });
  for (const x of syndromes)
    for (const y of syndromes)
      for (let i = 0; i < k; i++)
        for (let j = 0; j < k; j++) {
          const target = x.i === y.i && i === j ? { re: x.s.norm, im: a.f(0n) } : a.zero;
          if (!eq(a.dot(x.logicalVectors[i]!, y.logicalVectors[j]!), target))
            throw new Error('Orthogonal syndrome physical-image replay mismatch');
        }
  // For each original error and logical state, replay the projection onto
  // the orthogonal spanning syndrome vectors; no discarded component.
  for (let e = 0; e < m; e++)
    for (let l = 0; l < k; l++) {
      const v = images[e]![l]!;
      const coeffs = syndromes.map((s) =>
        a.cscale(a.dot(s.logicalVectors[l]!, v), s.s.norm.d, s.s.norm.n),
      );
      const projected = v.map((_x, p) =>
        syndromes.reduce(
          (sum, s, i) => a.cadd(sum, a.cmul(s.logicalVectors[l]![p]!, coeffs[i]!)),
          a.zero,
        ),
      );
      if (projected.some((x, j) => !eq(x, v[j]!)))
        throw new Error('Orthogonal syndrome span replay mismatch');
    }
  return {
    ...common,
    status: 'exact-orthogonal-syndrome-span' as const,
    additionalWork,
    decomposition: {
      rank: syndromes.length,
      physicalSubspaceDimension: k * syndromes.length,
      redundantErrorIds,
      syndromes: syndromes.map((s) => ({
        errorCoefficients: s.s.coefficients.map(a.serialize),
        commonSquaredNorm: serializeSignedRational(s.s.norm),
        logicalVectors: s.logicalVectors.map((v) => v.map(a.serialize)),
      })),
    },
  };
}
