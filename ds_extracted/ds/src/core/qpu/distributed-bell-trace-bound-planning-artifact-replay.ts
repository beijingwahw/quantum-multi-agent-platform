import { createHash } from 'node:crypto';
import { verifyStagedBellServiceWindowCensus } from '../../research/staged-bell-service-window-census-replay.js';
import type { DistributedBellSupplyWindow } from '../../research/distributed-bell-demand-schedule.js';
import { verifyDistributedBellDemandPlanningArtifact } from './distributed-bell-demand-planning-artifact-replay.js';
import type {
  DistributedBellTraceBoundPlanningArtifactRequest,
  compileDistributedBellTraceBoundPlanningArtifact,
} from './distributed-bell-trace-bound-planning-artifact.js';
export type DistributedBellTraceBoundPlanningArtifactReport = ReturnType<
  typeof compileDistributedBellTraceBoundPlanningArtifact
>;
/** Independently replay each service window census and reconstruct the
 * exact supply population, then verify causal dispatch and planning
 * cap admission against that population. */
export function verifyDistributedBellTraceBoundPlanningArtifact(
  input: DistributedBellTraceBoundPlanningArtifactRequest,
  claimed: DistributedBellTraceBoundPlanningArtifactReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed);
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (c.traceWindowCensuses.length !== r.channelTraces.length)
    return mismatch('incomplete channel trace census');
  const channels = new Set<string>(),
    ids = new Set<string>(),
    supply: DistributedBellSupplyWindow[] = [];
  for (const [i, x] of r.channelTraces.entries()) {
    const census = c.traceWindowCensuses[i]!;
    if (census.communicationQubit !== x.communicationQubit || channels.has(x.communicationQubit))
      return mismatch('channel trace identity differs');
    channels.add(x.communicationQubit);
    const replay = verifyStagedBellServiceWindowCensus(
      {
        communicationQubit: x.communicationQubit,
        trace: x.trace.replay,
        horizonTicks: r.timing.horizonTicks,
      },
      census.proof,
    );
    if (!replay.certificate || JSON.stringify(replay) !== JSON.stringify(census.replay))
      return mismatch('service window census replay differs');
    for (const w of replay.certificate.windows) {
      if (ids.has(w.id)) return mismatch('duplicate service pair identity');
      ids.add(w.id);
      supply.push({
        id: w.id,
        communicationQubit: w.communicationQubit,
        availableAt: w.availableAt,
        expiresAt: w.expiresAt,
      });
    }
  }
  if (supply.length > 10000 || JSON.stringify(supply) !== JSON.stringify(c.derivedSupply))
    return mismatch('derived service population differs');
  const req = {
      ...r.caps,
      model: {
        timing: { ...r.timing, supply },
        channelTraces: r.channelTraces,
        minimumConsumedPairFidelity: r.minimumConsumedPairFidelity,
        maximumIntegerBits: r.maximumIntegerBits,
      },
    },
    replay = verifyDistributedBellDemandPlanningArtifact(req, c.planningProof);
  if (!replay.certificate) return mismatch('derived-supply causal planning replay withheld');
  const artifactDigest = createHash('sha256')
    .update(JSON.stringify([r, supply, c.traceWindowCensuses, replay.certificate]))
    .digest('hex');
  if (
    !Object.is(p.status, 'compiled-trace-bound-distributed-Bell-demand-planning') ||
    !Object.is(p.scope, 'trace-bound-distributed-Bell-demand-planning') ||
    JSON.stringify([
      c.independentPlanningReplay,
      c.admitted,
      c.artifactDigest,
      c.completeDeclaredTickProjectedSupplyEstablished,
      c.counterfactualNetworkSimulationEstablished,
      c.hardwareExecuted,
    ]) !== JSON.stringify([replay, replay.certificate.admitted, artifactDigest, true, false, false])
  )
    return mismatch('trace-bound planning admission or digest differs');
  return {
    status: 'verified-trace-bound-distributed-Bell-demand-planning' as const,
    certificate: {
      admitted: replay.certificate.admitted,
      artifactDigest,
      derivedSupply: supply,
      hardwareExecuted: false as const,
    },
  };
}
