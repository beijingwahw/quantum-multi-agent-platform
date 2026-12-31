import { createHash } from 'node:crypto';
import type { FiniteFrohlichOperatorResourceArtifactRequest } from './finite-frohlich-operator-resource-artifact.js';
import { verifyFiniteFrohlichOperatorResourceArtifact } from './finite-frohlich-operator-resource-artifact-replay.js';
import { verifyFiniteFrohlichPolaronLlpExactCompression } from '../../research/finite-frohlich-polaron-llp-exact-compression-replay.js';
import type { compileFiniteFrohlichOperatorSelectionArtifact } from './finite-frohlich-operator-selection-artifact.js';
export type FiniteFrohlichOperatorSelectionArtifactReport = ReturnType<
  typeof compileFiniteFrohlichOperatorSelectionArtifact
>;
/** Replay both admission gates, verify the concrete compressed operator
 * if used, and reject fabricated materialization or digest claims.
 * Withholding is not a proof that no other implementation can fit. */
export function verifyFiniteFrohlichOperatorSelectionArtifact(
  input: FiniteFrohlichOperatorResourceArtifactRequest,
  claimed: FiniteFrohlichOperatorSelectionArtifactReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed);
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    v = verifyFiniteFrohlichOperatorResourceArtifact(r, c.originalResourceProof);
  if (!v.certificate) return mismatch('original resource replay withheld');
  const attempt = v.certificate.decision === 'withhold-unmaterialized-exact-compression';
  if (attempt !== Boolean(c.compressionProof))
    return mismatch('compression attempt differs from original admission');
  const compressionRequest = {
      rankRequest: r.rankRequest,
      rankProof: r.rankProof,
      maximumDenseScalarSlots: Math.min(r.maximumDenseOperatorScalarSlots, 1000000),
      maximumSparseEntries: Math.min(r.maximumSparseLocalEntries, 1000000),
    },
    replay = c.compressionProof
      ? verifyFiniteFrohlichPolaronLlpExactCompression(compressionRequest, c.compressionProof)
      : null;
  let decision = 'withhold-no-verified-materialization-within-caps';
  if (v.certificate.decision === 'admit-concrete-audited-sparse-MPO')
    decision = 'admit-original-audited-MPO';
  else if (
    replay?.certificate &&
    replay.certificate.ranks.every((n) => n <= r.maximumVirtualBond) &&
    replay.certificate.denseOperatorScalarSlots <= r.maximumDenseOperatorScalarSlots &&
    replay.certificate.totalNonzeroLocalEntries <= r.maximumSparseLocalEntries
  )
    decision = 'admit-materialized-exact-compressed-MPO';
  const artifactDigest = createHash('sha256')
    .update(JSON.stringify([r, decision, v.certificate, c.compressionProof, replay]))
    .digest('hex');
  if (
    !Object.is(p.status, 'compiled-verified-finite-Frohlich-operator-selection') ||
    !Object.is(p.scope, 'verified-finite-Frohlich-operator-selection') ||
    JSON.stringify([
      c.decision,
      c.independentOriginalResourceReplay,
      c.independentCompressionReplay,
      c.artifactDigest,
      c.stateMpsMemoryEstablished,
      c.hardwareExecuted,
    ]) !== JSON.stringify([decision, v, replay, artifactDigest, false, false])
  )
    return mismatch('selection or independent proof digest differs');
  return {
    status: 'verified-finite-Frohlich-operator-selection' as const,
    certificate: { decision, artifactDigest, hardwareExecuted: false as const },
  };
}
