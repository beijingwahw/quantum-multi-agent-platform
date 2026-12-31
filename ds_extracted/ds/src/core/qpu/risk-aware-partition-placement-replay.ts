import { createHash } from 'node:crypto';
import { verifyFiniteRiskAwareBlockPartitionMenu } from '../../research/finite-risk-aware-block-partition-menu-replay.js';
import { verifyRiskAwareBlockPlacement } from './risk-aware-block-placement-replay.js';
import type {
  compileRiskAwarePartitionPlacement,
  RiskAwarePartitionPlacementRequest,
} from './risk-aware-partition-placement.js';
export type RiskAwarePartitionPlacementReport = ReturnType<
  typeof compileRiskAwarePartitionPlacement
>;
/** Replay exact cover completeness and selected static placement without
 * reinvoking either core producer. Compare physical bindings, proof digest
 * and no-reservation scope before admitting the artifact. */
export function verifyRiskAwarePartitionPlacement(
  input: RiskAwarePartitionPlacementRequest,
  claimed: RiskAwarePartitionPlacementReport,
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
    replay = verifyFiniteRiskAwareBlockPartitionMenu(r.menu, c.menuProof, r.maxPartialPacks);
  if (!replay.certificate?.selected)
    return { status: 'partition-cover-replay-withheld' as const, certificate: null };
  const selected = replay.certificate.selected,
    blocks = selected.blockIds.map((id) => {
      const b = r.menu.candidateBlocks.find((x) => x.id === id);
      if (!b) throw new Error('Verified cover refers to absent candidate block');
      return b;
    }),
    combos = blocks.reduce((s, x) => s * x.options.length, 1),
    placement = verifyRiskAwareBlockPlacement(
      {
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
      },
      c.placement,
    );
  if (!placement.certificate)
    return { status: 'partition-selected-placement-replay-withheld' as const, certificate: null };
  const model =
      c.menuProof.certificate.rows[selected.rowIndex]?.allocation?.certificate?.modelDigest,
    digest = createHash('sha256')
      .update(
        JSON.stringify([
          replay.certificate.modelDigest,
          selected,
          placement.certificate.artifactDigest,
        ]),
      )
      .digest('hex');
  if (
    model !== placement.certificate.allocationModelDigest ||
    selected.physicalQubits !== placement.certificate.physicalQubits ||
    JSON.stringify([
      c.artifactDigest,
      c.partitionModelDigest,
      c.selectedBlockIds,
      c.physicalQubits,
      c.independentCoverReplay,
      c.hardwareReserved,
      c.hardwareExecuted,
    ]) !==
      JSON.stringify([
        digest,
        replay.certificate.modelDigest,
        selected.blockIds,
        selected.physicalQubits,
        replay,
        false,
        false,
      ])
  )
    return mismatch('selected partition placement identity or resource proof mismatch');
  return {
    status: 'verified-risk-aware-partition-placement-artifact' as const,
    certificate: {
      artifactDigest: digest,
      partitionModelDigest: replay.certificate.modelDigest,
      selectedBlockIds: selected.blockIds,
      physicalQubits: selected.physicalQubits,
      hardwareReserved: false as const,
      hardwareExecuted: false as const,
    },
  };
}
