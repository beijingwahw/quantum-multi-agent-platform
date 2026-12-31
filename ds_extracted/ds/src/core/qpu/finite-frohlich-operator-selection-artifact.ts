import { createHash } from 'node:crypto';
import {
  compileFiniteFrohlichOperatorResourceArtifact,
  type FiniteFrohlichOperatorResourceArtifactRequest,
} from './finite-frohlich-operator-resource-artifact.js';
import { verifyFiniteFrohlichOperatorResourceArtifact } from './finite-frohlich-operator-resource-artifact-replay.js';
import { compileFiniteFrohlichPolaronLlpExactCompression } from '../../research/finite-frohlich-polaron-llp-exact-compression.js';
import { verifyFiniteFrohlichPolaronLlpExactCompression } from '../../research/finite-frohlich-polaron-llp-exact-compression-replay.js';
/** Admit the concrete original if it fits; otherwise materialize and
 * independently replay the exact compression before admitting it.
 * A hypothetical operator rank alone can never trigger admission. */
export function compileFiniteFrohlichOperatorSelectionArtifact(
  input: FiniteFrohlichOperatorResourceArtifactRequest,
) {
  const r = structuredClone(input),
    scope = 'verified-finite-Frohlich-operator-selection' as const,
    original = compileFiniteFrohlichOperatorResourceArtifact(r),
    v = verifyFiniteFrohlichOperatorResourceArtifact(r, original);
  if (!original.certificate || !v.certificate)
    return {
      status: 'Frohlich-operator-selection-original-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const compressionRequest = {
    rankRequest: r.rankRequest,
    rankProof: r.rankProof,
    maximumDenseScalarSlots: Math.min(r.maximumDenseOperatorScalarSlots, 1000000),
    maximumSparseEntries: Math.min(r.maximumSparseLocalEntries, 1000000),
  };
  const canCompress = original.certificate.decision === 'withhold-unmaterialized-exact-compression';
  const compression = canCompress
      ? compileFiniteFrohlichPolaronLlpExactCompression(compressionRequest)
      : null,
    replay = compression
      ? verifyFiniteFrohlichPolaronLlpExactCompression(compressionRequest, compression)
      : null;
  const fits = Boolean(
    replay?.certificate &&
    Math.max(...replay.certificate.ranks) <= r.maximumVirtualBond &&
    replay.certificate.denseOperatorScalarSlots <= r.maximumDenseOperatorScalarSlots &&
    replay.certificate.totalNonzeroLocalEntries <= r.maximumSparseLocalEntries,
  );
  const decision =
    original.certificate.decision === 'admit-concrete-audited-sparse-MPO'
      ? ('admit-original-audited-MPO' as const)
      : fits
        ? ('admit-materialized-exact-compressed-MPO' as const)
        : ('withhold-no-verified-materialization-within-caps' as const);
  const artifactDigest = createHash('sha256')
    .update(JSON.stringify([r, decision, v.certificate, compression, replay]))
    .digest('hex');
  return {
    status: 'compiled-verified-finite-Frohlich-operator-selection' as const,
    scope,
    certificate: {
      decision,
      originalResourceProof: original,
      independentOriginalResourceReplay: v,
      compressionProof: compression,
      independentCompressionReplay: replay,
      artifactDigest,
      stateMpsMemoryEstablished: false as const,
      hardwareExecuted: false as const,
    },
  };
}
