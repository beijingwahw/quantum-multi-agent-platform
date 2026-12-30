import {
  certifyMagicRotationLowering,
  type CertifiedMagicRotationLoweringRequest,
} from './certified-magic-rotation-lowering.js';

/** Common source of compiler-proven magic demand for all declared supply
 * models. Reservation gate precedes symbolic work; demand is at batch start,
 * and vanishes after exact gadget cancellation. */
export function prepareCertifiedMagicBatchDemand(
  loweringRequest: CertifiedMagicRotationLoweringRequest,
  reservedWork: number,
  maxTotalWork: number,
  demandPrefix: string,
) {
  if (
    !Number.isSafeInteger(reservedWork) ||
    reservedWork < 1 ||
    !Number.isSafeInteger(maxTotalWork) ||
    maxTotalWork < 1 ||
    typeof demandPrefix !== 'string' ||
    !demandPrefix.trim()
  )
    throw new RangeError('Invalid bounded verified magic demand reservation');
  if (reservedWork > maxTotalWork)
    return { status: 'work-budget-exhausted' as const, lowering: null };
  const lowering = certifyMagicRotationLowering(loweringRequest);
  if (lowering.status === 'no-magic-demand')
    return { status: 'no-magic-demand' as const, lowering };
  if (
    lowering.status !== 'exact-scheduled-magic-rotation-lowering' ||
    lowering.certificate.batchPlan === null
  )
    return { status: 'symbolic-magic-demand-not-certified' as const, lowering };
  const batches = lowering.certificate.batchPlan.batches;
  return {
    status: 'prepared' as const,
    lowering,
    demands: batches.map((b, i) => ({
      id: demandPrefix + i,
      releaseTick: b.startCycle,
      deadlineTick: b.startCycle,
      states: b.rotationIds.length,
    })),
    boundMagicDemandIds: batches.flatMap((b) => b.rotationIds),
  };
}
