import {
  certifyCssLocatedErasureBlockGuarantee,
  type CssLocatedErasureBlockGuaranteeRequest,
} from '../../research/css-located-erasure-block-guarantee.js';
import { verifyCssLocatedErasureBlockGuarantee } from '../../research/css-located-erasure-block-guarantee-replay.js';
/** Exact declared block-factorized loss-aware resource admission. */
export function compileCssBlockLossResourceArtifact(input: CssLocatedErasureBlockGuaranteeRequest) {
  const r = structuredClone(input),
    proof = certifyCssLocatedErasureBlockGuarantee(r),
    replay = verifyCssLocatedErasureBlockGuarantee(r, proof);
  if (replay.status !== 'verified-css-located-erasure-block-guarantee')
    return { status: 'css-block-loss-resource-withheld' as const, proof, replay, artifact: null };
  return {
    status: 'verified-css-block-loss-resource-artifact' as const,
    proof,
    replay,
    artifact: {
      encodedQubits: replay.certificate.encodedQubits,
      blocks: r.blocks.map((b) => ({ id: b.id, qubits: [...b.qubits].sort((a, b) => a - b) })),
      locatedErasures: [...r.geometry.locatedErasures].sort((a, b) => a - b),
      maximumUnknownErrors: r.geometry.maximumUnknownErrors,
      regionsCharged: replay.certificate.regionsCharged,
      regionWorkCharged: replay.certificate.regionWorkCharged,
      hardwareExecuted: false as const,
      scope:
        'verified-direct-sum-loss-aware-code-guarantee-not-device-decoder-performance' as const,
    },
  };
}
