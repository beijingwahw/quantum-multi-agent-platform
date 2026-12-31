import { createHash } from 'node:crypto';
import { verifyPackedDualSpinDecoderFeedbackArtifact } from './packed-dual-spin-decoder-feedback-artifact-replay.js';
import { verifyFiniteBinaryPolicyVectorBatch } from '../../research/finite-binary-policy-vector-batch-replay.js';
import type {
  PackedDualSpinVectorFeedbackBatchRequest,
  compilePackedDualSpinVectorFeedbackBatch,
} from './packed-dual-spin-vector-feedback-batch.js';
export type PackedDualSpinVectorFeedbackBatchReport = ReturnType<
  typeof compilePackedDualSpinVectorFeedbackBatch
>;
export function verifyPackedDualSpinVectorFeedbackBatch(
  input: PackedDualSpinVectorFeedbackBatchRequest,
  claimed: PackedDualSpinVectorFeedbackBatchReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (!c) return { status: 'producer-withheld' as const, certificate: null };
  try {
    const n = r.records.length,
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
      return mismatch('Original declared vector feedback batch model invalid');
    const feedbackReplay = verifyPackedDualSpinDecoderFeedbackArtifact(r.feedback, c.feedback),
      lookup = c.feedback.certificate.lookup.certificate;
    if (
      Object.is(lookup, null) ||
      Object.is(lookup, undefined) ||
      !feedbackReplay.certificate ||
      JSON.stringify(feedbackReplay) !== JSON.stringify(c.feedbackReplay)
    )
      return mismatch('Original exact timing/risk decoder feedback proof differs');
    const vectorRequest = {
      bytecode: lookup.bytecodeRequest,
      records: r.records.map((x) => x.detectorRecord),
      vectorWidth: r.vectorWidth,
      grouping: r.grouping,
      maximumWork: r.maximumVectorWork,
    };
    if (JSON.stringify(vectorRequest) !== JSON.stringify(c.vectorRequest))
      return mismatch('Original vector batch detector/bytecode input differs');
    const vectorReplay = verifyFiniteBinaryPolicyVectorBatch(vectorRequest, c.vector);
    if (
      !vectorReplay.certificate ||
      Object.is(c.vector.certificate, null) ||
      JSON.stringify(vectorReplay) !== JSON.stringify(c.vectorReplay) ||
      c.vector.certificate.bytecodeReplay.certificate.programSha256 !==
        lookup.bytecodeReplay.certificate.programSha256
    )
      return mismatch('Original independent same bytecode vector traversal differs');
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
      end =
        ready +
        BigInt(r.declaredBatchDispatchTicks) +
        BigInt(e.vectorPackets) * BigInt(r.declaredPacketIssueTicks) +
        BigInt(n) * BigInt(r.declaredTerminalTicksPerRecord),
      late = end > deadline ? end - deadline : 0n,
      allKnown = e.outcomes.every((x) => x.action !== null),
      riskCapCertified = feedbackReplay.certificate.admission.riskCapCertified;
    const admission = {
        riskCapCertified,
        allDeclaredRecordsKnown: allKnown,
        declaredBatchDeadlineMet: late === 0n,
        admittedOnDeclaredRecordsAndModels: riskCapCertified && allKnown && late === 0n,
        recordReadyTick: String(ready),
        batchServiceTicks: String(end - ready),
        batchCompleteTick: String(end),
        earliestDeclaredDeadlineTick: String(deadline),
        maximumLatenessTicks: String(late),
        scalarBitTests: e.scalarBitTests,
        vectorPackets: e.vectorPackets,
        actions: e.outcomes.map((x) => ({ id: r.records[x.recordIndex]!.id, action: x.action })),
      },
      expected = {
        feedback: c.feedback,
        feedbackReplay,
        vectorRequest,
        vector: c.vector,
        vectorReplay,
        admission,
        declaredRecordPopulationOnly: true as const,
        actualVectorHardwareAccelerationEstablished: false as const,
        actualPhysicalDecoderLatencyEstablished: false as const,
        hardwareExecuted: false as const,
      },
      digest = createHash('sha256')
        .update(JSON.stringify([r, expected]))
        .digest('hex');
    if (
      !Object.is(p.status, 'compiled-declared-dual-spin-vector-feedback-batch') ||
      !Object.is(
        p.scope,
        'finite-original-dual-spin-declared-detector-word-vector-feedback-batch',
      ) ||
      JSON.stringify(c) !== JSON.stringify({ ...expected, artifactDigest: digest })
    )
      return mismatch('Original vector feedback batch deadline, action or model scope differs');
    return {
      status: 'verified-declared-dual-spin-vector-feedback-batch' as const,
      certificate: {
        artifactDigest: digest,
        admission,
        declaredRecordPopulationOnly: true as const,
        actualVectorHardwareAccelerationEstablished: false as const,
        actualPhysicalDecoderLatencyEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
