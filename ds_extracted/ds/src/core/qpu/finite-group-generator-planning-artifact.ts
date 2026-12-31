import { createHash } from 'node:crypto';
import { boundedComplexRational } from '../../research/bounded-complex-rational.js';
import type { CanonicalGeneratorCovarianceRequest } from '../../research/canonical-generator-covariance.js';
import { twirlFiniteGroupGenerator } from '../../research/finite-group-generator-twirl.js';
import { verifyFiniteGroupGeneratorTwirl } from '../../research/finite-group-generator-twirl-replay.js';

export interface FiniteGroupGeneratorPlanningArtifactRequest {
  readonly model: CanonicalGeneratorCovarianceRequest;
  readonly allowSymmetryProjection: boolean;
  readonly requireInstantaneousGksl: boolean;
  readonly maximumSquaredHilbertSchmidtChange: {
    readonly numerator: number | string;
    readonly denominator: number | string;
  };
}
/** Select a verified exact finite generator representation only. Any
 * symmetry projection is explicit and bounded, never a hardware claim. */
export function compileFiniteGroupGeneratorPlanningArtifact(
  input: FiniteGroupGeneratorPlanningArtifactRequest,
) {
  const r = structuredClone(input);
  const a = boundedComplexRational(r.model.maxRationalBits);
  const cap = a.pc({
    realNumerator: r.maximumSquaredHilbertSchmidtChange.numerator,
    imaginaryNumerator: 0,
    denominator: r.maximumSquaredHilbertSchmidtChange.denominator,
  }).re;
  if (
    cap.n < 0n ||
    typeof r.allowSymmetryProjection !== 'boolean' ||
    typeof r.requireInstantaneousGksl !== 'boolean'
  )
    throw new RangeError('Invalid finite group generator planning budget');
  const proof = twirlFiniteGroupGenerator(r.model);
  const replay = verifyFiniteGroupGeneratorTwirl(r.model, proof);
  const scope = 'verified-finite-group-generator-representation-not-physical-evolution' as const;
  if (!replay.valid)
    return { status: 'finite-group-generator-proof-withheld' as const, scope, certificate: null };
  const unchanged = proof.original.canonical.covariantUnderDeclaredGenerators;
  const mode = unchanged ? ('original-covariant' as const) : ('finite-group-projection' as const);
  const chosen = unchanged ? proof.original : proof.projected;
  const change = a.pc({
    realNumerator: proof.squaredHilbertSchmidtChange.numerator,
    imaginaryNumerator: 0,
    denominator: proof.squaredHilbertSchmidtChange.denominator,
  }).re;
  const rejections = [];
  if (!unchanged && !r.allowSymmetryProjection)
    rejections.push('symmetry-projection-not-authorized');
  if (a.sub(change, cap).n > 0n) rejections.push('projection-change-budget');
  if (r.requireInstantaneousGksl && chosen.status !== 'gksl-at-declared-time')
    rejections.push('instantaneous-gksl');
  const admitted = rejections.length === 0;
  const selectedImages = admitted
    ? unchanged
      ? r.model.generatorImages
      : proof.twirledImages
    : null;
  const metrics = {
    mode,
    squaredHilbertSchmidtChange: proof.squaredHilbertSchmidtChange,
    conditionalChoiRank: chosen.rank,
    instantaneousGksl: chosen.status === 'gksl-at-declared-time',
  };
  const artifactDigest = createHash('sha256')
    .update(JSON.stringify([r, proof, replay, metrics, rejections, selectedImages]))
    .digest('hex');
  return {
    status: 'compiled-verified-finite-group-generator-planning' as const,
    scope,
    certificate: {
      admitted,
      rejections,
      metrics,
      proof,
      replay,
      selectedImages,
      artifactDigest,
      hardwareExecuted: false as const,
      globalDynamicalFamilyEstablished: false as const,
    },
  };
}
