import { createHash } from 'node:crypto';
import {
  optimizeFiniteRiskAwareBlockPartitionMenu,
  type FiniteRiskAwareBlockPartitionMenuRequest,
} from '../../research/finite-risk-aware-block-partition-menu.js';
import { verifyFiniteRiskAwareBlockPartitionMenu } from '../../research/finite-risk-aware-block-partition-menu-replay.js';
import { compileRiskAwareBlockPlacement } from './risk-aware-block-placement.js';
export interface RiskAwarePartitionPlacementRequest {
  readonly menu: FiniteRiskAwareBlockPartitionMenuRequest;
  readonly maxPartialPacks: number;
}
/** Core QPU partition-placement planning admission. Require independent
 * complete candidate cover proof, then recompile selected cover through
 * the independently checked static placement artifact API. */
export function compileRiskAwarePartitionPlacement(input: RiskAwarePartitionPlacementRequest) {
  const r = structuredClone(input),
    scope = 'verified-risk-aware-partition-placement-artifact-no-hardware-execution' as const,
    menu = optimizeFiniteRiskAwareBlockPartitionMenu(r.menu);
  if (!menu.certificate)
    return { status: 'partition-placement-menu-withheld' as const, scope, certificate: null };
  const replay = verifyFiniteRiskAwareBlockPartitionMenu(r.menu, menu, r.maxPartialPacks);
  if (!replay.certificate)
    return {
      status: 'partition-placement-cover-replay-withheld' as const,
      scope,
      certificate: null,
    };
  const selected = replay.certificate.selected;
  if (!selected)
    return { status: 'partition-placement-no-admitted-cover' as const, scope, certificate: null };
  const row = menu.certificate.rows[selected.rowIndex]!,
    blocks = selected.blockIds.map((id) => {
      const block = r.menu.candidateBlocks.find((x) => x.id === id);
      if (!block) throw new Error('Certified partition block absent');
      return block;
    });
  const combos = blocks.reduce((z, x) => z * x.options.length, 1),
    placement = compileRiskAwareBlockPlacement({
      allocation: {
        logicalQubits: r.menu.logicalQubits,
        processors: r.menu.processors,
        blocks,
        circuitCollapseThreshold: r.menu.circuitCollapseThreshold,
        circuitRiskBudget: r.menu.circuitRiskBudget,
        aggregateErrorBudget: r.menu.aggregateErrorBudget,
        maxIntegerBits: r.menu.maxIntegerBits,
        maxCombinations: combos,
      },
      maxReplayCombinations: combos,
      maxSubsetsPerOption: r.menu.maxSubsetsPerOption,
    });
  if (!placement.certificate)
    return {
      status: 'partition-placement-selected-artifact-withheld' as const,
      scope,
      certificate: null,
    };
  if (
    placement.certificate.physicalQubits !== selected.physicalQubits ||
    placement.certificate.allocationModelDigest !== row.allocation?.certificate?.modelDigest
  )
    throw new Error('Selected cover and core allocation artifact differ');
  return {
    status: 'compiled-verified-risk-aware-partition-placement' as const,
    scope,
    certificate: {
      artifactDigest: createHash('sha256')
        .update(
          JSON.stringify([
            replay.certificate.modelDigest,
            selected,
            placement.certificate.artifactDigest,
          ]),
        )
        .digest('hex'),
      partitionModelDigest: replay.certificate.modelDigest,
      selectedBlockIds: selected.blockIds,
      physicalQubits: selected.physicalQubits,
      menuProof: menu,
      independentCoverReplay: replay,
      placement,
      hardwareReserved: false as const,
      hardwareExecuted: false as const,
    },
  };
}
