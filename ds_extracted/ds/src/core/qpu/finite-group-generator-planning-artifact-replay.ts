import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
} from '../../research/bounded-complex-rational.js';
import { verifyFiniteGroupGeneratorTwirl } from '../../research/finite-group-generator-twirl-replay.js';
import type {
  FiniteGroupGeneratorPlanningArtifactRequest,
  compileFiniteGroupGeneratorPlanningArtifact,
} from './finite-group-generator-planning-artifact.js';
export type FiniteGroupGeneratorPlanningArtifactReport = ReturnType<
  typeof compileFiniteGroupGeneratorPlanningArtifact
>;
/** Replay the full exact projection and independently apply original model
 * selection, positivity and deviation budgets. */
export function verifyFiniteGroupGeneratorPlanningArtifact(
  input: FiniteGroupGeneratorPlanningArtifactRequest,
  claimed: FiniteGroupGeneratorPlanningArtifactReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    c = p.certificate;
  const mismatch = (reason: string) => ({
    status: 'proof-mismatch' as const,
    reason,
    certificate: null,
  });
  if (!c) return { status: 'producer-withheld' as const, certificate: null };
  try {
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
      return mismatch('invalid declared resource cap');
    const replay = verifyFiniteGroupGeneratorTwirl(r.model, c.proof);
    if (!replay.valid) return mismatch(replay.error ?? 'projection replay failed');
    const unchanged = c.proof.original.canonical.covariantUnderDeclaredGenerators,
      chosen = unchanged ? c.proof.original : c.proof.projected;
    // Independent direct norm of the original-to-selected mathematical map.
    const diff = r.model.generatorImages.flatMap((m, k) =>
      m.flatMap((row, i) =>
        row.map((x, j) => a.cadd(a.pc(x), a.cscale(a.pc(c.proof.twirledImages[k]![i]![j]!), -1n))),
      ),
    );
    const change = a.normV(diff);
    const metrics = {
      mode: unchanged ? 'original-covariant' : 'finite-group-projection',
      squaredHilbertSchmidtChange: serializeSignedRational(change),
      conditionalChoiRank: chosen.rank,
      instantaneousGksl: chosen.status === 'gksl-at-declared-time',
    };
    const rejections = [
      ...(!unchanged && !r.allowSymmetryProjection ? ['symmetry-projection-not-authorized'] : []),
      ...(change.n * cap.d > cap.n * change.d ? ['projection-change-budget'] : []),
      ...(r.requireInstantaneousGksl && !metrics.instantaneousGksl ? ['instantaneous-gksl'] : []),
    ];
    const admitted = rejections.length === 0,
      selectedImages = admitted
        ? unchanged
          ? r.model.generatorImages
          : c.proof.twirledImages
        : null;
    const artifactDigest = createHash('sha256')
      .update(JSON.stringify([r, c.proof, replay, metrics, rejections, selectedImages]))
      .digest('hex');
    if (
      !Object.is(
        p.scope,
        'verified-finite-group-generator-representation-not-physical-evolution',
      ) ||
      !Object.is(p.status, 'compiled-verified-finite-group-generator-planning') ||
      JSON.stringify([
        c.admitted,
        c.rejections,
        c.metrics,
        c.replay,
        c.selectedImages,
        c.artifactDigest,
        c.hardwareExecuted,
        c.globalDynamicalFamilyEstablished,
      ]) !==
        JSON.stringify([
          admitted,
          rejections,
          metrics,
          replay,
          selectedImages,
          artifactDigest,
          false,
          false,
        ])
    )
      return mismatch('representation selection, scope, resource limits or digest differs');
    return {
      status: 'verified-finite-group-generator-planning' as const,
      certificate: {
        admitted,
        rejections,
        metrics,
        artifactDigest,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
