import { createHash } from 'node:crypto';
import type { ComplexDephasingOneBitPartitionSearchRequest } from '../../research/complex-dephasing-one-bit-partition-search.js';
import { verifyComplexDephasingOneBitPartitionSearch } from '../../research/complex-dephasing-one-bit-partition-search-replay.js';
import type { compileComplexDephasingRecoveryPlanningArtifact } from './complex-dephasing-recovery-planning-artifact.js';
export type ComplexDephasingRecoveryPlanningArtifactReport = ReturnType<
  typeof compileComplexDephasingRecoveryPlanningArtifact
>;
/** Reconstruct the selected label assignment and bind the exact mathematical
 * recovery correlation and global envelope to independently replayed SDP
 * witnesses. A mathematical plan never attests to circuit execution. */
export function verifyComplexDephasingRecoveryPlanningArtifact(
  input: ComplexDephasingOneBitPartitionSearchRequest,
  claimed: ComplexDephasingRecoveryPlanningArtifactReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed);
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    v = verifyComplexDephasingOneBitPartitionSearch(r, c.searchProof),
    s = c.searchProof.certificate;
  if (!v.certificate || Object.is(s, null) || !s.partitionProof.certificate)
    return { status: 'complex-dephasing-core-search-replay-withheld' as const, certificate: null };
  const part = s.partitionProof.certificate,
    mask = v.certificate.selectedMask,
    row = s.partitionRequest.candidates.find((x) => x.mask === mask);
  if (!row) return { status: 'proof-mismatch' as const, certificate: null };
  const cells = row.cells.map((x, g) => ({
    labelIds: r.labels
      .map((l, i) => ({ id: l.id, cell: (mask >> i) & 1 }))
      .filter((l) => l.cell === g)
      .map((l) => l.id),
    primalCorrelation: x.primalCorrelation,
  }));
  const plan = {
      selectedMask: mask,
      cells,
      fidelityLowerBound: part.bestFidelityLowerBound,
      globalFidelityUpperBound: part.globalFidelityUpperBound,
      exactGlobalOptimum: v.certificate.exactGlobalOptimum,
    },
    digest = createHash('sha256')
      .update(JSON.stringify([r, part.modelDigest, plan]))
      .digest('hex');
  if (
    JSON.stringify([
      c.artifactDigest,
      c.independentSearchReplay,
      c.plan,
      c.recoveryCircuitConstructed,
      c.hardwareRecoveryExecuted,
    ]) !== JSON.stringify([digest, v, plan, false, false])
  )
    return { status: 'proof-mismatch' as const, certificate: null };
  return {
    status: 'verified-complex-dephasing-core-recovery-plan' as const,
    certificate: { artifactDigest: digest, plan, hardwareRecoveryExecuted: false as const },
  };
}
