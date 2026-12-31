import { createHash } from 'node:crypto';
import {
  projectCzzdModularSignedCayleyToSU8,
  type CzzdModularSignedCayleyProjectionRequest,
} from './czzd-modular-signed-cayley-projection.js';
import { verifyCzzdModularCayleyProjection } from './czzd-modular-cayley-projection-replay.js';
import { certifyCzzdModularBasisRegularityReference } from './czzd-modular-basis-regularity-reference.js';
export interface CzzdProjectedBasisAdmissionRequest {
  readonly projection: CzzdModularSignedCayleyProjectionRequest;
  readonly maxReferenceTransitions: number;
  readonly maxProjectionTransitions: number;
}
/** Connect an exact, independently replayed residue-preserving SU8
 * projection to the computed four fixed nonzero Lemma C.4 residues.
 * This admits the projected matrix to the lemma's modular nondegeneracy
 * premise; it does not find real axes or synthesize gate parameters. */
export function admitCzzdProjectedBasisConditions(input: CzzdProjectedBasisAdmissionRequest) {
  const r = structuredClone(input),
    scope = 'exact-projected-SU8-Lemma-C4-modular-premise-admission-not-basis-search' as const,
    p = projectCzzdModularSignedCayleyToSU8(r.projection),
    replay = verifyCzzdModularCayleyProjection(
      r.projection,
      p,
      r.maxReferenceTransitions,
      r.maxProjectionTransitions,
    );
  if (replay.certificate === null)
    return { status: 'projection-replay-withheld' as const, scope, certificate: null };
  const basis = certifyCzzdModularBasisRegularityReference(r.maxReferenceTransitions);
  if (basis.certificate === null)
    return { status: 'basis-reference-withheld' as const, scope, certificate: null };
  const b = basis.certificate,
    c = p.certificate;
  if (
    c.referenceDigest !== b.referenceDigest ||
    c.projectedMatrixDigest !== replay.certificate.projectedMatrixDigest
  )
    throw new Error('Projected matrix and modular basis reference identity mismatch');
  const residues = b.residues;
  return {
    status: 'projected-matrix-Lemma-C4-modular-premise-admitted' as const,
    scope,
    certificate: {
      modelDigest: createHash('sha256')
        .update(JSON.stringify([c.modelDigest, replay.certificate.modelDigest, b.modelDigest]))
        .digest('hex'),
      projectedMatrixDigest: c.projectedMatrixDigest,
      projectedMatrix: c.projection.certificate.matrix,
      referenceDigest: b.referenceDigest,
      residues,
      projection: p,
      projectionReplay: replay,
      basisReference: basis,
      allFourNonzeroModuloReferencePrime: true as const,
      matchingInputResiduesVerified: true as const,
      allFourUnderlyingRationalResultantsNonzeroByReduction: true as const,
      externalTargetDistanceEstablished: false as const,
      realCompatibleAxesFound: false as const,
      fullBasisSearchEstablished: false as const,
      universalParameterSynthesisEstablished: false as const,
    },
  };
}
