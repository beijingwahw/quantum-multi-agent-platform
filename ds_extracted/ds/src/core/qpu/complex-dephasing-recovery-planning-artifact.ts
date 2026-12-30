import { createHash } from 'node:crypto';
import {
  searchComplexDephasingOneBitPartition,
  type ComplexDephasingOneBitPartitionSearchRequest,
} from '../../research/complex-dephasing-one-bit-partition-search.js';
import { verifyComplexDephasingOneBitPartitionSearch } from '../../research/complex-dephasing-one-bit-partition-search-replay.js';
/** Core admission of a complete finite one-bit dephasing recovery plan.
 * Expose the selected label assignment and exact correlation-matrix witness
 * plus the global fidelity bracket. This is not actuator/circuit synthesis,
 * hardware execution or a physical noise characterization. */
export function compileComplexDephasingRecoveryPlanningArtifact(
  input: ComplexDephasingOneBitPartitionSearchRequest,
) {
  const r = structuredClone(input),
    scope = 'verified-finite-one-bit-dephasing-recovery-planning-no-hardware' as const,
    p = searchComplexDephasingOneBitPartition(r),
    v = verifyComplexDephasingOneBitPartitionSearch(r, p);
  if (!p.certificate || !v.certificate)
    return { status: 'complex-dephasing-core-search-withheld' as const, scope, certificate: null };
  const c = p.certificate,
    part = c.partitionProof.certificate;
  if (!part)
    return {
      status: 'complex-dephasing-core-partition-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const mask = v.certificate.selectedMask,
    row = c.partitionRequest.candidates[mask / 2]!;
  const plan = {
      selectedMask: mask,
      cells: row.cells.map((cell, g) => ({
        labelIds: r.labels.filter((_, i) => ((mask >> i) & 1) === g).map((x) => x.id),
        primalCorrelation: cell.primalCorrelation,
      })),
      fidelityLowerBound: part.bestFidelityLowerBound,
      globalFidelityUpperBound: part.globalFidelityUpperBound,
      exactGlobalOptimum: v.certificate.exactGlobalOptimum,
    },
    digest = createHash('sha256')
      .update(JSON.stringify([r, part.modelDigest, plan]))
      .digest('hex');
  return {
    status: 'compiled-verified-complex-dephasing-recovery-plan' as const,
    scope,
    certificate: {
      artifactDigest: digest,
      searchProof: p,
      independentSearchReplay: v,
      plan: structuredClone(plan),
      recoveryCircuitConstructed: false as const,
      hardwareRecoveryExecuted: false as const,
    },
  };
}
