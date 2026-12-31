import { createHash } from 'node:crypto';
import { certifyStagedBellServiceWindowCensus } from '../../research/staged-bell-service-window-census.js';
import { verifyStagedBellServiceWindowCensus } from '../../research/staged-bell-service-window-census-replay.js';
import type { DistributedBellDemandOutcomeGateRequest } from '../../research/distributed-bell-demand-outcome-gate.js';
import type {
  DistributedBellDemandScheduleRequest,
  DistributedBellSupplyWindow,
} from '../../research/distributed-bell-demand-schedule.js';
import {
  compileDistributedBellDemandPlanningArtifact,
  type DistributedBellDemandPlanningArtifactRequest,
} from './distributed-bell-demand-planning-artifact.js';
import { verifyDistributedBellDemandPlanningArtifact } from './distributed-bell-demand-planning-artifact-replay.js';
export interface DistributedBellTraceBoundPlanningArtifactRequest {
  readonly timing: Omit<DistributedBellDemandScheduleRequest, 'supply'>;
  readonly channelTraces: DistributedBellDemandOutcomeGateRequest['channelTraces'];
  readonly minimumConsumedPairFidelity: DistributedBellDemandOutcomeGateRequest['minimumConsumedPairFidelity'];
  readonly maximumIntegerBits: number;
  readonly caps: Omit<DistributedBellDemandPlanningArtifactRequest, 'model'>;
}
/** Derive the complete tick-projected supply from each staged trace.
 * Then require dependency-driven computed dispatch to match exactly
 * the trace's actual consume events and modeled fidelity. The declared
 * trace is a fixed execution history, not a simulator of alternatives. */
export function compileDistributedBellTraceBoundPlanningArtifact(
  input: DistributedBellTraceBoundPlanningArtifactRequest,
) {
  const r = structuredClone(input),
    scope = 'trace-bound-distributed-Bell-demand-planning' as const,
    channels = new Set<string>(),
    ids = new Set<string>(),
    supply: DistributedBellSupplyWindow[] = [],
    censuses = [];
  for (const x of r.channelTraces) {
    if (channels.has(x.communicationQubit))
      throw new RangeError('Duplicate communication channel trace');
    channels.add(x.communicationQubit);
    const request = {
        communicationQubit: x.communicationQubit,
        trace: x.trace.replay,
        horizonTicks: r.timing.horizonTicks,
      },
      proof = certifyStagedBellServiceWindowCensus(request),
      replay = verifyStagedBellServiceWindowCensus(request, proof);
    if (!replay.certificate)
      return {
        status: 'distributed-Bell-trace-window-proof-withheld' as const,
        scope,
        certificate: null,
      };
    for (const w of replay.certificate.windows) {
      if (ids.has(w.id))
        throw new RangeError('Duplicate service pair identity across communication channels');
      ids.add(w.id);
      supply.push({
        id: w.id,
        communicationQubit: w.communicationQubit,
        availableAt: w.availableAt,
        expiresAt: w.expiresAt,
      });
    }
    censuses.push({ communicationQubit: x.communicationQubit, proof, replay });
  }
  if (supply.length > 10000)
    return {
      status: 'distributed-Bell-trace-supply-cap-withheld' as const,
      scope,
      certificate: null,
    };
  const req = {
      ...r.caps,
      model: {
        timing: { ...r.timing, supply },
        channelTraces: r.channelTraces,
        minimumConsumedPairFidelity: r.minimumConsumedPairFidelity,
        maximumIntegerBits: r.maximumIntegerBits,
      },
    },
    planning = compileDistributedBellDemandPlanningArtifact(req),
    replay = verifyDistributedBellDemandPlanningArtifact(req, planning);
  if (!replay.certificate)
    return {
      status: 'distributed-Bell-trace-causal-match-withheld' as const,
      scope,
      certificate: null,
    };
  const artifactDigest = createHash('sha256')
    .update(JSON.stringify([r, supply, censuses, replay.certificate]))
    .digest('hex');
  return {
    status: 'compiled-trace-bound-distributed-Bell-demand-planning' as const,
    scope,
    certificate: {
      derivedSupply: supply,
      traceWindowCensuses: censuses,
      planningProof: planning,
      independentPlanningReplay: replay,
      admitted: replay.certificate.admitted,
      artifactDigest,
      completeDeclaredTickProjectedSupplyEstablished: true as const,
      counterfactualNetworkSimulationEstablished: false as const,
      hardwareExecuted: false as const,
    },
  };
}
