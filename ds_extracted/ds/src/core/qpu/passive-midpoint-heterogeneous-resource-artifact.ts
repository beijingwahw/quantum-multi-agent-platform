import { createHash } from 'node:crypto';
import {
  allocateHeterogeneousPassiveMidpointSteps,
  type PassiveMidpointHeterogeneousAllocationRequest,
} from '../../research/exact-passive-midpoint-heterogeneous-allocation.js';
import { verifyHeterogeneousPassiveMidpointAllocation } from '../../research/exact-passive-midpoint-heterogeneous-allocation-replay.js';
export interface PassiveMidpointHeterogeneousResourceArtifactRequest {
  readonly allocation: PassiveMidpointHeterogeneousAllocationRequest;
  readonly maximumIndependentTransitions: number;
}
export function compilePassiveMidpointHeterogeneousResourceArtifact(
  input: PassiveMidpointHeterogeneousResourceArtifactRequest,
) {
  const r = structuredClone(input),
    scope = 'finite-declared-heterogeneous-optimum-serial-midpoint-resource-artifact' as const;
  const proof = allocateHeterogeneousPassiveMidpointSteps(r.allocation),
    replay = verifyHeterogeneousPassiveMidpointAllocation(
      r.allocation,
      proof,
      r.maximumIndependentTransitions,
    );
  if (!replay.certificate || !proof.certificate)
    return {
      status: 'heterogeneous-passive-midpoint-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const counts = replay.certificate.counts,
    rows = [];
  let tick = 0n,
    volume = 0n;
  for (const [interval, n] of counts.entries()) {
    const cost = r.allocation.intervalCosts[interval]!,
      s = r.allocation.steps[interval]!;
    for (let substep = 0; substep < n; substep++) {
      const start = tick;
      tick += BigInt(cost.ticks);
      volume += BigInt(cost.ticks) * BigInt(cost.physicalQubits);
      rows.push({
        interval,
        substep,
        startTick: String(start),
        endTick: String(tick),
        cumulativeQubitTicks: String(volume),
        physicalQubits: cost.physicalQubits,
        stepNumerator: s.stepNumerator,
        stepDenominator: s.stepDenominator * n,
      });
    }
  }
  const ledger = {
    totalTicks: String(tick),
    qubitTicks: String(volume),
    peakPhysicalQubits: replay.certificate.peakPhysicalQubits,
  };
  if (
    ledger.totalTicks !== replay.certificate.totalTicks ||
    ledger.qubitTicks !== replay.certificate.qubitTicks
  )
    throw new Error('Original heterogeneous serialized ledger disagrees with verified optimum');
  const digest = createHash('sha256')
    .update(JSON.stringify([r, rows, ledger, replay.certificate]))
    .digest('hex');
  return {
    status: 'compiled-verified-heterogeneous-midpoint-resource-artifact' as const,
    scope,
    certificate: {
      proof,
      independentReplay: replay,
      rows,
      ledger,
      artifactDigest: digest,
      hardwareExecuted: false as const,
      quantumSpeedupEstablished: false as const,
    },
  };
}
