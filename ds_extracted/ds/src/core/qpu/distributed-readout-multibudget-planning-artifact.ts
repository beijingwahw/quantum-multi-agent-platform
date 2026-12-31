import { createHash } from 'node:crypto';
import {
  optimizeDistributedReadoutExactMultibudget,
  type DistributedReadoutExactMultibudgetRequest,
} from '../../research/distributed-readout-exact-multibudget.js';
import { verifyDistributedReadoutExactMultibudget } from '../../research/distributed-readout-exact-multibudget-replay.js';
export interface DistributedReadoutMultibudgetPlanningArtifactRequest {
  readonly optimization: DistributedReadoutExactMultibudgetRequest;
  readonly directQubitTicks: number;
  readonly controlledCallTicks: number;
  readonly classicalReplyBitTicks: number;
  readonly maximumDeadlineTicks: number;
}
/** Materialize the verified selected multibudget plan into a declared serial
 * batch schedule. A missed deadline withholds this selected plan only, not
 * claiming the complete time-constrained family is infeasible. */
export function compileDistributedReadoutMultibudgetPlanningArtifact(
  input: DistributedReadoutMultibudgetPlanningArtifactRequest,
) {
  const r = structuredClone(input),
    scope = 'verified-distributed-readout-multibudget-selected-plan-serial-schedule' as const,
    safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b;
  if (
    !safe(r.directQubitTicks, 1, 1000000) ||
    !safe(r.controlledCallTicks, 1, 1000000) ||
    !safe(r.classicalReplyBitTicks, 0, 1000000) ||
    !safe(r.maximumDeadlineTicks, 1, Number.MAX_SAFE_INTEGER)
  )
    throw new RangeError('Invalid distributed readout declared serial timing');
  const proof = optimizeDistributedReadoutExactMultibudget(r.optimization),
    replay = verifyDistributedReadoutExactMultibudget(r.optimization, proof);
  if (!proof.certificate || !replay.certificate)
    return {
      status: 'distributed-readout-core-multibudget-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const c = proof.certificate,
    rows = [];
  let cursor = 0,
    pairCursor = 0;
  for (const [i, batch] of c.batches.entries()) {
    const ticks =
        batch.queries === 0
          ? batch.transmittedQubits * r.directQubitTicks
          : batch.queries * r.controlledCallTicks +
            batch.classicalReplyBits * r.classicalReplyBitTicks,
      end = cursor + ticks;
    if (!Number.isSafeInteger(ticks) || !Number.isSafeInteger(end))
      return {
        status: 'distributed-readout-core-timing-overflow-withheld' as const,
        scope,
        certificate: null,
      };
    rows.push({
      index: i,
      pairStart: pairCursor,
      pairEndExclusive: pairCursor + batch.pairs,
      startTick: cursor,
      endTick: end,
      method: batch.queries === 0 ? ('one-way-direct' as const) : ('feedback-clock' as const),
      controlledCalls: batch.queries,
      transmittedQubits: batch.transmittedQubits,
      classicalReplyBits: batch.classicalReplyBits,
    });
    pairCursor += batch.pairs;
    cursor = end;
  }
  const deadlineMet = cursor <= r.maximumDeadlineTicks,
    admitted = deadlineMet && c.meetsDeclaredFailureTarget,
    digest = createHash('sha256')
      .update(JSON.stringify([r, replay.certificate, rows, cursor, deadlineMet, admitted]))
      .digest('hex');
  return {
    status: 'compiled-verified-distributed-readout-multibudget-serial-plan' as const,
    scope,
    certificate: {
      artifactDigest: digest,
      optimizationProof: proof,
      independentOptimizationReplay: replay,
      rows,
      totalDeclaredTicks: cursor,
      selectedPlanDeadlineMet: deadlineMet,
      selectedPlanFailureTargetMet: c.meetsDeclaredFailureTarget,
      admission: admitted
        ? ('admitted-selected-declared-plan' as const)
        : ('withhold-selected-declared-plan' as const),
      completeTimeConstrainedOptimalityEstablished: false as const,
      hardwareExecuted: false as const,
    },
  };
}
