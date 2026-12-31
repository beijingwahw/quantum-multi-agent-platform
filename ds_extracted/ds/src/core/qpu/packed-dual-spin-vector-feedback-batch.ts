import { createHash } from 'node:crypto';
import {
  compilePackedDualSpinDecoderFeedbackArtifact,
  type PackedDualSpinDecoderFeedbackArtifactRequest,
} from './packed-dual-spin-decoder-feedback-artifact.js';
import { verifyPackedDualSpinDecoderFeedbackArtifact } from './packed-dual-spin-decoder-feedback-artifact-replay.js';
import {
  compileFiniteBinaryPolicyVectorBatch,
  type FiniteBinaryPolicyVectorBatchRequest,
} from '../../research/finite-binary-policy-vector-batch.js';
import { verifyFiniteBinaryPolicyVectorBatch } from '../../research/finite-binary-policy-vector-batch-replay.js';
export interface PackedDualSpinVectorFeedbackBatchRequest {
  readonly feedback: PackedDualSpinDecoderFeedbackArtifactRequest;
  /** Original model-supplied detector records, not future guaranteed paths. */
  readonly records: ReadonlyArray<{
    readonly id: string;
    readonly detectorRecord: string;
    readonly extraDeclaredReadyTicks: number;
    readonly latestDeclaredCompleteTick: number;
  }>;
  readonly vectorWidth: number;
  readonly grouping: FiniteBinaryPolicyVectorBatchRequest['grouping'];
  readonly maximumVectorWork: number;
  readonly declaredBatchDispatchTicks: number;
  readonly declaredPacketIssueTicks: number;
  readonly declaredTerminalTicksPerRecord: number;
}
/** Same independently verified original timed CSS decoder policy, batched
 * across explicitly provided detector words. Compare exact vector packets
 * and declared aggregate deadline; no guarantee for unknown future words. */
export function compilePackedDualSpinVectorFeedbackBatch(
  input: PackedDualSpinVectorFeedbackBatchRequest,
) {
  const r = structuredClone(input),
    scope = 'finite-original-dual-spin-declared-detector-word-vector-feedback-batch' as const,
    n = r.records.length,
    safe = (x: number, min: number, max = Number.MAX_SAFE_INTEGER) =>
      Number.isSafeInteger(x) && x >= min && x <= max;
  if (
    !safe(n, 1, 10000) ||
    new Set(r.records.map((x) => x.id)).size !== n ||
    r.records.some(
      (x) =>
        typeof x.id !== 'string' ||
        !x.id.trim() ||
        !safe(x.extraDeclaredReadyTicks, 0) ||
        !safe(x.latestDeclaredCompleteTick, 0),
    ) ||
    !safe(r.vectorWidth, 1, 256) ||
    !safe(r.maximumVectorWork, 1, 100000000) ||
    !safe(r.declaredBatchDispatchTicks, 0) ||
    !safe(r.declaredPacketIssueTicks, 1) ||
    !safe(r.declaredTerminalTicksPerRecord, 0)
  )
    throw new RangeError('Invalid original declared vector feedback batch model');
  const feedback = compilePackedDualSpinDecoderFeedbackArtifact(r.feedback),
    feedbackReplay = verifyPackedDualSpinDecoderFeedbackArtifact(r.feedback, feedback);
  if (!feedback.certificate?.lookup.certificate || !feedbackReplay.certificate)
    return {
      status: 'dual-spin-vector-feedback-original-model-withheld' as const,
      scope,
      certificate: null,
    };
  const lookup = feedback.certificate.lookup.certificate,
    vectorRequest: FiniteBinaryPolicyVectorBatchRequest = {
      bytecode: lookup.bytecodeRequest,
      records: r.records.map((x) => x.detectorRecord),
      vectorWidth: r.vectorWidth,
      grouping: r.grouping,
      maximumWork: r.maximumVectorWork,
    },
    vector = compileFiniteBinaryPolicyVectorBatch(vectorRequest),
    vectorReplay = verifyFiniteBinaryPolicyVectorBatch(vectorRequest, vector);
  if (
    !vector.certificate ||
    !vectorReplay.certificate ||
    vector.certificate.bytecodeReplay.certificate.programSha256 !==
      lookup.bytecodeReplay.certificate.programSha256
  )
    return {
      status: 'dual-spin-vector-feedback-same-program-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const e = vectorReplay.certificate,
    base = BigInt(feedbackReplay.certificate.admission.recordAvailableTick),
    ready = r.records.reduce((s, x) => {
      const v = base + BigInt(x.extraDeclaredReadyTicks);
      return s > v ? s : v;
    }, base),
    deadline = r.records.reduce(
      (s, x) =>
        s < BigInt(x.latestDeclaredCompleteTick) ? s : BigInt(x.latestDeclaredCompleteTick),
      BigInt(r.feedback.latestDeclaredFeedbackCompleteTick),
    ),
    duration =
      BigInt(r.declaredBatchDispatchTicks) +
      BigInt(e.vectorPackets) * BigInt(r.declaredPacketIssueTicks) +
      BigInt(n) * BigInt(r.declaredTerminalTicksPerRecord),
    end = ready + duration,
    late = end > deadline ? end - deadline : 0n,
    allKnown = e.outcomes.every((x) => x.action !== null),
    riskCapCertified = feedbackReplay.certificate.admission.riskCapCertified;
  const admission = {
    riskCapCertified,
    allDeclaredRecordsKnown: allKnown,
    declaredBatchDeadlineMet: late === 0n,
    admittedOnDeclaredRecordsAndModels: riskCapCertified && allKnown && late === 0n,
    recordReadyTick: String(ready),
    batchServiceTicks: String(duration),
    batchCompleteTick: String(end),
    earliestDeclaredDeadlineTick: String(deadline),
    maximumLatenessTicks: String(late),
    scalarBitTests: e.scalarBitTests,
    vectorPackets: e.vectorPackets,
    actions: e.outcomes.map((x) => ({ id: r.records[x.recordIndex]!.id, action: x.action })),
  };
  const certificate = {
    feedback,
    feedbackReplay,
    vectorRequest,
    vector,
    vectorReplay,
    admission,
    declaredRecordPopulationOnly: true as const,
    actualVectorHardwareAccelerationEstablished: false as const,
    actualPhysicalDecoderLatencyEstablished: false as const,
    hardwareExecuted: false as const,
  };
  return {
    status: 'compiled-declared-dual-spin-vector-feedback-batch' as const,
    scope,
    certificate: {
      ...certificate,
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([r, certificate]))
        .digest('hex'),
    },
  };
}
