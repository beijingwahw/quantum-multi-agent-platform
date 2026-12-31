import { createHash } from 'node:crypto';
import {
  optimizeFiniteRiskAwareBlockAllocation,
  type FiniteRiskAwareBlockAllocationRequest,
} from '../../research/finite-risk-aware-block-allocation.js';
import { verifyFiniteRiskAwareBlockAllocation } from '../../research/finite-risk-aware-block-allocation-replay.js';
export interface RiskAwareBlockPlacementRequest {
  readonly allocation: FiniteRiskAwareBlockAllocationRequest;
  readonly maxReplayCombinations: number;
  readonly maxSubsetsPerOption: number;
}
/** Core planning admission: no placement artifact is returned without an
 * independently verified complete option census and feasible optimum.
 * This creates no reservation and does not launch physical hardware. */
export function compileRiskAwareBlockPlacement(input: RiskAwareBlockPlacementRequest) {
  const r = structuredClone(input),
    plan = optimizeFiniteRiskAwareBlockAllocation(r.allocation),
    scope =
      'verified-risk-aware-finite-block-placement-planning-artifact-not-hardware-execution' as const;
  if (!plan.certificate)
    return {
      status: 'risk-aware-placement-optimization-withheld' as const,
      scope,
      certificate: null,
    };
  const replay = verifyFiniteRiskAwareBlockAllocation(
    r.allocation,
    plan,
    r.maxReplayCombinations,
    r.maxSubsetsPerOption,
  );
  if (!replay.certificate)
    return {
      status: 'risk-aware-placement-independent-replay-withheld' as const,
      scope,
      certificate: null,
    };
  const c = replay.certificate;
  if (!c.selected)
    return {
      status: 'risk-aware-placement-no-feasible-menu-option' as const,
      scope,
      certificate: null,
    };
  const selected = c.selected,
    blocks = r.allocation.blocks.map((b, i) => {
      const id = selected.optionIds[i]!,
        option = b.options.find((x) => x.id === id);
      if (option === undefined) throw new Error('Selected block option missing');
      return {
        blockId: b.id,
        logicalQubitIds: [...b.qubits],
        optionId: id,
        processorId: option.processorId,
        distance: option.distance,
        physicalQubits: (b.qubits.length + 1) * option.distance ** 2,
        collapseThreshold: b.collapseThreshold,
      };
    });
  if (blocks.reduce((s, x) => s + x.physicalQubits, 0) !== selected.physicalQubits)
    throw new Error('Placement physical resource mismatch');
  return {
    status: 'compiled-verified-risk-aware-block-placement' as const,
    scope,
    certificate: {
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([c.modelDigest, blocks, selected]))
        .digest('hex'),
      allocationModelDigest: c.modelDigest,
      blocks,
      physicalQubits: selected.physicalQubits,
      processorLoads: selected.loads,
      collapseRiskUpperBound: selected.collapseUnionBound,
      aggregateErrorUpperBound: selected.aggregateError,
      allocationProof: plan,
      independentReplay: replay,
      hardwareReserved: false as const,
      hardwareExecuted: false as const,
    },
  };
}
