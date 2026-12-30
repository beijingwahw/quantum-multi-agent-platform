import { createHash } from 'node:crypto';
import { verifyFiniteRiskAwareBlockAllocation } from '../../research/finite-risk-aware-block-allocation-replay.js';
import type {
  compileRiskAwareBlockPlacement,
  RiskAwareBlockPlacementRequest,
} from './risk-aware-block-placement.js';
export type RiskAwareBlockPlacementReport = ReturnType<typeof compileRiskAwareBlockPlacement>;
/** Independent artifact admission replay binds exact selected resource menu,
 * canonical logical/processor placement, budgets and no-execution flags. */
export function verifyRiskAwareBlockPlacement(
  input: RiskAwareBlockPlacementRequest,
  claimed: RiskAwareBlockPlacementReport,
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
    v = verifyFiniteRiskAwareBlockAllocation(
      r.allocation,
      c.allocationProof,
      r.maxReplayCombinations,
      r.maxSubsetsPerOption,
    );
  if (!v.certificate?.selected)
    return { status: 'allocation-proof-replay-withheld' as const, certificate: null };
  const selected = v.certificate.selected,
    rows = r.allocation.blocks.map((b, i) => {
      const o = b.options.find((x) => x.id === selected.optionIds[i]);
      if (!o) throw new Error('Certified option absent from menu');
      return {
        blockId: b.id,
        logicalQubitIds: [...b.qubits],
        optionId: o.id,
        processorId: o.processorId,
        distance: o.distance,
        physicalQubits: (b.qubits.length + 1) * o.distance ** 2,
        collapseThreshold: b.collapseThreshold,
      };
    }),
    digest = createHash('sha256')
      .update(JSON.stringify([v.certificate.modelDigest, rows, selected]))
      .digest('hex');
  if (
    JSON.stringify([
      c.artifactDigest,
      c.allocationModelDigest,
      c.blocks,
      c.physicalQubits,
      c.processorLoads,
      c.collapseRiskUpperBound,
      c.aggregateErrorUpperBound,
      c.independentReplay,
      c.hardwareReserved,
      c.hardwareExecuted,
    ]) !==
    JSON.stringify([
      digest,
      v.certificate.modelDigest,
      rows,
      selected.physicalQubits,
      selected.loads,
      selected.collapseUnionBound,
      selected.aggregateError,
      v,
      false,
      false,
    ])
  )
    return mismatch('placement identity, proof or resource ledger mismatch');
  return {
    status: 'verified-risk-aware-block-placement-artifact' as const,
    certificate: {
      artifactDigest: digest,
      allocationModelDigest: v.certificate.modelDigest,
      physicalQubits: selected.physicalQubits,
      blocks: rows,
      hardwareReserved: false as const,
      hardwareExecuted: false as const,
    },
  };
}
