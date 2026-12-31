import { createHash } from 'node:crypto';
import {
  certifyMonitoredSurfaceLayoutCommunicationCost,
  type MonitoredSurfaceLayoutCommunicationCostRequest,
} from '../../research/monitored-surface-layout-communication-cost.js';
import { verifyMonitoredSurfaceLayoutCommunicationCost } from '../../research/monitored-surface-layout-communication-cost-replay.js';
export interface MonitoredSurfaceCommunicationPlanningArtifactRequest {
  readonly model: MonitoredSurfaceLayoutCommunicationCostRequest;
  readonly maximumDecoderRows: number;
}
/** Bind minimum declared finite linear communication budget and per-public-layout
 * parity/optimal phase-sign decoder tables. Unattainable targets produce no plan. */
export function compileMonitoredSurfaceCommunicationPlanningArtifact(
  input: MonitoredSurfaceCommunicationPlanningArtifactRequest,
) {
  const r = structuredClone(input),
    scope = 'verified-public-layout-linear-phase-communication-planning' as const;
  if (
    !Number.isSafeInteger(r.maximumDecoderRows) ||
    r.maximumDecoderRows < 1 ||
    r.maximumDecoderRows > 1000000
  )
    throw new RangeError('Invalid monitored decoder table row cap');
  const proof = certifyMonitoredSurfaceLayoutCommunicationCost(r.model),
    replay = verifyMonitoredSurfaceLayoutCommunicationCost(r.model, proof);
  if (!proof.certificate || !replay.certificate)
    return {
      status: 'monitored-communication-core-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const c = proof.certificate,
    b = replay.certificate.minimumBits,
    plans = [];
  if (b !== null) {
    const choice = c.curve[b]!;
    let rows = 0;
    for (const [i, x] of choice.selected.entries()) {
      const selected = c.layouts[i]!.proof.certificate.rows.find(
          (y) => JSON.stringify(y.basis) === JSON.stringify(x.basis),
        )!,
        observations = selected.proof.certificate.rows;
      rows += observations.length;
      if (rows > r.maximumDecoderRows)
        return {
          status: 'monitored-communication-core-table-cap-withheld' as const,
          scope,
          certificate: null,
        };
      plans.push({
        layoutId: x.id,
        aliceParityMasks: x.parityMasks,
        bobObservedEdgeIndices: r.model.layouts[i]!.model.edges.flatMap((e, j) =>
          e.observer === 'bob' ? [j] : [],
        ),
        decoderRows: observations.map((row) => ({
          observationKey: row.key,
          optimalTargetBit: row.optimalTargetBit,
        })),
        conditionalModelBellFidelity: x.conditionalModelBellFidelity,
      });
    }
  }
  const plan =
      b === null
        ? null
        : {
            maximumBits: b,
            layouts: plans,
            layoutAveragedFidelity: c.curve[b]!.layoutAveragedFidelity,
          },
    digest = createHash('sha256')
      .update(JSON.stringify([r, replay.certificate, plan]))
      .digest('hex');
  return {
    status: 'compiled-verified-monitored-communication-planning-artifact' as const,
    scope,
    certificate: {
      artifactDigest: digest,
      costProof: proof,
      independentCostReplay: replay,
      minimumBits: b,
      plan,
      targetAttainableWithinDeclaredBudget: b !== null,
      arbitraryCommunicationOptimalityEstablished: false as const,
      hardwareExecuted: false as const,
    },
  };
}
