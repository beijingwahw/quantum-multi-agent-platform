import { createHash } from 'node:crypto';
import { compilePackedDualSpinWeightedFaultRefinementArtifact } from './packed-dual-spin-weighted-fault-refinement-artifact.js';
import { verifyPackedDualSpinWeightedFaultRefinementArtifact } from './packed-dual-spin-weighted-fault-refinement-artifact-replay.js';
import type { PackedDualSpinWeightedFaultProfileArtifactRequest } from './packed-dual-spin-weighted-fault-profile-artifact.js';
export interface PackedDualSpinWeightedSafeRewriteMenuRequest {
  readonly specification: PackedDualSpinWeightedFaultProfileArtifactRequest;
  readonly candidates: ReadonlyArray<{
    readonly id: string;
    readonly model: PackedDualSpinWeightedFaultProfileArtifactRequest;
  }>;
  readonly exclusiveWeightThreshold: number | string | null;
  readonly maximumDeclaredPackedDots: number;
  readonly maximumDeclaredRepeatedCycleTicks: number;
}
/** Finite declared compiler menu includes original specification as a
 * candidate. Safe direction is candidate <= original specification.
 * Require every supplied model proof before claiming complete menu
 * classification; rank candidates by verified timing then dot count. */
export function selectPackedDualSpinWeightedSafeRewriteMenu(
  input: PackedDualSpinWeightedSafeRewriteMenuRequest,
) {
  const r = structuredClone(input),
    scope =
      'finite-original-timed-dual-spin-weighted-refinement-qualified-rewrite-resource-menu' as const,
    safe = (x: number, min: number) => Number.isSafeInteger(x) && x >= min;
  if (
    !safe(r.maximumDeclaredPackedDots, 1) ||
    !safe(r.maximumDeclaredRepeatedCycleTicks, 1) ||
    r.candidates.length > 8 ||
    new Set(r.candidates.map((x) => x.id)).size !== r.candidates.length ||
    r.candidates.some((x) => typeof x.id !== 'string' || !x.id.trim() || x.id === 'specification')
  )
    throw new RangeError('Invalid declared weighted safe rewrite menu or resource cap');
  const models = [{ id: 'specification', model: r.specification }, ...r.candidates],
    rows = [];
  for (const option of models) {
    const request = {
        candidate: option.model,
        specification: r.specification,
        exclusiveWeightThreshold: r.exclusiveWeightThreshold,
      },
      proof = compilePackedDualSpinWeightedFaultRefinementArtifact(request),
      replay = verifyPackedDualSpinWeightedFaultRefinementArtifact(request, proof);
    if (!proof.certificate || !replay.certificate)
      return {
        status: 'dual-spin-weighted-safe-rewrite-source-proof-withheld' as const,
        scope,
        certificate: null,
      };
    const resources =
        proof.certificate.candidate.certificate.repeated.certificate.repeatedResources,
      timing = {
        packedDotCount: resources.packedDotCount,
        totalRepeatedCycleTicks: resources.totalRepeatedCycleTicks,
      },
      safeRefinement = replay.certificate.candidateFaultBoundedBySpecification.holds,
      resourceCapsMet =
        timing.packedDotCount <= r.maximumDeclaredPackedDots &&
        timing.totalRepeatedCycleTicks <= r.maximumDeclaredRepeatedCycleTicks;
    rows.push({
      id: option.id,
      request,
      proof,
      replay,
      timing,
      safeRefinement,
      resourceCapsMet,
      eligible: safeRefinement && resourceCapsMet,
    });
  }
  const eligible = rows
      .filter((x) => x.eligible)
      .sort(
        (a, b) =>
          a.timing.totalRepeatedCycleTicks - b.timing.totalRepeatedCycleTicks ||
          a.timing.packedDotCount - b.timing.packedDotCount ||
          (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
      ),
    selectedId = eligible[0]?.id ?? null,
    certificate = {
      rows,
      selectedId,
      completeDeclaredMenuClassificationEstablished: true as const,
      globalCircuitRewriteOptimumEstablished: false as const,
      fullZXEquivalenceEstablished: false as const,
      physicalNoiseProbabilityEstablished: false as const,
      hardwareExecuted: false as const,
    };
  return {
    status: 'certified-declared-dual-spin-weighted-safe-rewrite-menu' as const,
    scope,
    certificate: {
      ...certificate,
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([r, certificate]))
        .digest('hex'),
    },
  };
}
