import { createHash } from 'node:crypto';
import { verifyMonitoredSurfaceLayoutCommunicationCost } from '../../research/monitored-surface-layout-communication-cost-replay.js';
import type {
  MonitoredSurfaceCommunicationPlanningArtifactRequest,
  compileMonitoredSurfaceCommunicationPlanningArtifact,
} from './monitored-surface-communication-planning-artifact.js';
export type MonitoredSurfaceCommunicationPlanningArtifactReport = ReturnType<
  typeof compileMonitoredSurfaceCommunicationPlanningArtifact
>;
/** Reconstruct the selected public-layout parity and phase recovery lookup
 * tables from the entire replayed complete finite linear protocol census. */
export function verifyMonitoredSurfaceCommunicationPlanningArtifact(
  input: MonitoredSurfaceCommunicationPlanningArtifactRequest,
  claimed: MonitoredSurfaceCommunicationPlanningArtifactReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed);
  if (
    !Number.isSafeInteger(r.maximumDecoderRows) ||
    r.maximumDecoderRows < 1 ||
    r.maximumDecoderRows > 1000000
  )
    throw new RangeError('Invalid monitored communication table replay cap');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    v = verifyMonitoredSurfaceLayoutCommunicationCost(r.model, c.costProof),
    cost = c.costProof.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (
    !v.certificate ||
    Object.is(cost, null) ||
    JSON.stringify(v) !== JSON.stringify(c.independentCostReplay)
  )
    return mismatch('complete finite communication cost proof differs');
  const b = v.certificate.minimumBits,
    layouts = [];
  let count = 0;
  if (b !== null) {
    for (const [i, x] of cost.curve[b]!.selected.entries()) {
      const row = cost.layouts[i]!.proof.certificate.rows.find(
        (y) => JSON.stringify(y.basis) === JSON.stringify(x.basis),
      );
      if (!row) return mismatch('selected public layout row space absent');
      const decoderRows = row.proof.certificate.rows.map((y) => ({
        observationKey: y.key,
        optimalTargetBit: y.optimalTargetBit,
      }));
      count += decoderRows.length;
      if (count > r.maximumDecoderRows) return mismatch('complete decoder table cap exceeded');
      layouts.push({
        layoutId: x.id,
        aliceParityMasks: x.parityMasks,
        bobObservedEdgeIndices: r.model.layouts[i]!.model.edges.map((e, j) => ({ e, j }))
          .filter((x) => x.e.observer === 'bob')
          .map((x) => x.j),
        decoderRows,
        conditionalModelBellFidelity: x.conditionalModelBellFidelity,
      });
    }
  }
  const plan =
      b === null
        ? null
        : {
            maximumBits: b,
            layouts,
            layoutAveragedFidelity: cost.curve[b]!.layoutAveragedFidelity,
          },
    digest = createHash('sha256')
      .update(JSON.stringify([r, v.certificate, plan]))
      .digest('hex');
  if (
    JSON.stringify([
      p.status,
      p.scope,
      c.artifactDigest,
      c.minimumBits,
      c.plan,
      c.targetAttainableWithinDeclaredBudget,
      c.arbitraryCommunicationOptimalityEstablished,
      c.hardwareExecuted,
    ]) !==
    JSON.stringify([
      'compiled-verified-monitored-communication-planning-artifact',
      'verified-public-layout-linear-phase-communication-planning',
      digest,
      b,
      plan,
      b !== null,
      false,
      false,
    ])
  )
    return mismatch('public layout communication plan, decoder or scope differs');
  return {
    status: 'verified-monitored-communication-planning-artifact' as const,
    certificate: {
      artifactDigest: digest,
      minimumBits: b,
      decoderRows: count,
      hardwareExecuted: false as const,
    },
  };
}
