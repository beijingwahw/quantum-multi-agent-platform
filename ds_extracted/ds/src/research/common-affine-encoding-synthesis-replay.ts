import { boundedComplexRational, type GaussianRational } from './bounded-complex-rational.js';
import type {
  CommonAffineEncodingSynthesisRequest,
  synthesizeCommonAffineEncoding,
} from './common-affine-encoding-synthesis.js';
export type CommonAffineEncodingSynthesisReport = ReturnType<typeof synthesizeCommonAffineEncoding>;
/** Independent rank sandwich via nonzero original minor and exact source
 * basis factorization; evaluate primal target maps or dual annihilators. */
export function verifyCommonAffineEncodingSynthesis(
  input: CommonAffineEncodingSynthesisRequest,
  claimed: CommonAffineEncodingSynthesisReport,
  maxIndependentWork: number,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  try {
    const n = r.wordCount,
      m = r.inputEncoding[0]?.length ?? 0,
      t = r.targets[0]?.length ?? 0,
      safe = (x: number, min: number, max: number) =>
        Number.isSafeInteger(x) && x >= min && x <= max;
    if (
      !safe(n, 1, 256) ||
      !safe(m, 1, 32) ||
      !safe(t, 1, 64) ||
      r.inputEncoding.length !== n ||
      r.targets.length !== n ||
      r.inputEncoding.some((x) => x.length !== m) ||
      r.targets.some((x) => x.length !== t) ||
      !safe(r.maxWork, 1, 10000000) ||
      !safe(maxIndependentWork, 1, 10000000)
    )
      return mismatch('Invalid original complete common affine synthesis model');
    const width = m + 1,
      work = n * width * (n + width + t + 4) + n * width * width + n * t * width;
    if (
      p.requiredWork !== work ||
      !Object.is(
        p.scope,
        'finite-common-complex-field-affine-encoding-exact-span-and-target-synthesis',
      )
    )
      return mismatch('Original exact source work or scope differs');
    if (work > r.maxWork) {
      if (p.status !== 'common-affine-synthesis-work-withheld' || !Object.is(p.certificate, null))
        return mismatch('Original common synthesis work refusal differs');
      return {
        status: 'verified-original-common-affine-work-withheld' as const,
        certificate: null,
      };
    }
    if (p.status !== 'certified-common-affine-encoding-synthesis' || Object.is(p.certificate, null))
      return mismatch('Original source rank certificate withheld');
    const c = p.certificate,
      rank = c.sourceRank;
    if (
      !safe(rank, 1, Math.min(n, width)) ||
      c.pivotColumns.length !== rank ||
      c.pivotRows.length !== rank ||
      new Set(c.pivotColumns).size !== rank ||
      new Set(c.pivotRows).size !== rank ||
      c.pivotColumns.some((x) => !safe(x, 0, width - 1)) ||
      c.pivotRows.some((x) => !safe(x, 0, n - 1)) ||
      c.sourceBasisCoefficients.length !== width ||
      c.sourceBasisCoefficients.some((x) => x.length !== rank) ||
      c.targetProofs.length !== t
    )
      return mismatch('Original rank factor dimensions differ');
    const independentWork = rank ** 3 + n * width * rank + n * t * (n + width + 2);
    if (independentWork > maxIndependentWork)
      return { status: 'independent-common-affine-work-withheld' as const, certificate: null };
    const a = boundedComplexRational(r.maxRationalBits),
      nonzero = (v: GaussianRational) => v.re.n !== 0n || v.im.n !== 0n,
      eq = (x: GaussianRational, y: GaussianRational) => !nonzero(a.cadd(x, a.cscale(y, -1n)));
    const source = r.inputEncoding.map((row) => [a.one, ...row.map(a.pc)]),
      target = r.targets.map((row) => row.map(a.pc));
    const minor = c.pivotRows.map((i) => c.pivotColumns.map((j) => source[i]![j]!));
    // Use elimination without normalizing pivot rows; row replacements are
    // scaled to avoid division, preserving determinant nonzero.
    for (let j = 0; j < rank; j++) {
      const selected = minor.findIndex((row, i) => i >= j && nonzero(row[j]!));
      if (selected < 0) return mismatch('Original claimed source minor singular');
      [minor[j], minor[selected]] = [minor[selected]!, minor[j]!];
      for (let i = j + 1; i < rank; i++) {
        const pivot = minor[j]![j]!,
          factor = minor[i]![j]!;
        minor[i] = minor[i]!.map((v, k) =>
          a.cadd(a.cmul(pivot, v), a.cscale(a.cmul(factor, minor[j]![k]!), -1n)),
        );
      }
    }
    const factor = c.sourceBasisCoefficients.map((row) => row.map(a.pc));
    for (let i = 0; i < n; i++)
      for (let j = 0; j < width; j++) {
        const reconstructed = c.pivotColumns.reduce(
          (sum, col, k) => a.cadd(sum, a.cmul(source[i]![col]!, factor[j]![k]!)),
          a.zero,
        );
        if (!eq(reconstructed, source[i]![j]!))
          return mismatch('Original source basis fails exact rank upper factorization');
      }
    for (const [j, proof] of c.targetProofs.entries()) {
      if (proof.targetIndex !== j) return mismatch('Original target coordinate identity differs');
      if (proof.status === 'exact-affine-synthesis') {
        if (
          Object.is(proof.coefficients, null) ||
          proof.coefficients.length !== width ||
          !Object.is(proof.witness, null) ||
          !Object.is(proof.witnessTargetResidual, null)
        )
          return mismatch('Original primal affine synthesis proof shape differs');
        const coeff = proof.coefficients.map(a.pc);
        for (let i = 0; i < n; i++) {
          const actual = source[i]!.reduce(
            (sum, v, k) => a.cadd(sum, a.cmul(v, coeff[k]!)),
            a.zero,
          );
          if (!eq(actual, target[i]![j]!))
            return mismatch('Original target not synthesized by claimed common affine map');
        }
      } else {
        if (
          !Object.is(proof.status, 'outside-original-affine-span') ||
          !Object.is(proof.coefficients, null) ||
          Object.is(proof.witness, null) ||
          proof.witness.length !== n ||
          Object.is(proof.witnessTargetResidual, null)
        )
          return mismatch('Original dual affine obstruction proof shape differs');
        const lambda = proof.witness.map(a.pc);
        for (let k = 0; k < width; k++) {
          const dot = source.reduce(
            (sum, row, i) => a.cadd(sum, a.cmul(lambda[i]!, row[k]!)),
            a.zero,
          );
          if (nonzero(dot))
            return mismatch('Original dual witness does not annihilate source feature');
        }
        const residual = target.reduce(
          (sum, row, i) => a.cadd(sum, a.cmul(lambda[i]!, row[j]!)),
          a.zero,
        );
        if (!nonzero(residual) || !eq(residual, a.pc(proof.witnessTargetResidual)))
          return mismatch('Original dual witness does not separate target');
      }
    }
    const all = c.targetProofs.every((x) => x.coefficients !== null),
      requiredRank = Number.isInteger(Math.log2(n)) ? n : null;
    if (
      !Object.is(c.allTargetsSynthesizable, all) ||
      !Object.is(c.completeWordCubeParityFamilyRequiredAugmentedRank, requiredRank) ||
      !Object.is(c.physicalNetworkRealizabilityEstablished, false) ||
      !Object.is(c.quantumStateErrorBoundEstablished, false)
    )
      return mismatch('Original common affine rank target summary or scope differs');
    return {
      status: 'verified-common-affine-encoding-synthesis' as const,
      certificate: {
        sourceRank: rank,
        allTargetsSynthesizable: all,
        completeWordCubeParityFamilyRequiredAugmentedRank: requiredRank,
        quantumStateErrorBoundEstablished: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
