import { createHash } from 'node:crypto';
import { verifyAbstractCssRepeatedFaultDecoderEnvelope } from './abstract-css-repeated-fault-decoder-envelope-replay.js';
import {
  verifyFiniteBinaryPolicyBytecode,
  resolveVerifiedBinaryPolicyBytecode,
} from './finite-binary-policy-bytecode-replay.js';
import type {
  AbstractCssDecoderLookupControllerArtifactRequest,
  compileAbstractCssDecoderLookupControllerArtifact,
} from './abstract-css-decoder-lookup-controller-artifact.js';
export type AbstractCssDecoderLookupControllerArtifactReport = ReturnType<
  typeof compileAbstractCssDecoderLookupControllerArtifact
>;
export function verifyAbstractCssDecoderLookupControllerArtifact(
  input: AbstractCssDecoderLookupControllerArtifactRequest,
  claimed: AbstractCssDecoderLookupControllerArtifactReport,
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
    const safe = (x: number, min: number, max = Number.MAX_SAFE_INTEGER) =>
      Number.isSafeInteger(x) && x >= min && x <= max;
    if (
      !safe(r.maximumIndependentDecoderWork, 1, 100000000) ||
      !safe(r.maximumDagNodes, 1, 100000) ||
      !safe(r.maximumDagWork, 1, 100000000) ||
      !safe(r.maximumEncodedBytes, 14, 100000000) ||
      !safe(r.completeRecordAvailableTick, 0) ||
      !safe(r.bitTestTicks, 1) ||
      !safe(r.terminalServiceTicks, 0) ||
      !safe(r.latestLookupCompleteTick, 0)
    )
      return mismatch('Original declared lookup controller limits invalid');
    const decoderReplay = verifyAbstractCssRepeatedFaultDecoderEnvelope(
      r.decoder,
      c.decoder,
      r.maximumIndependentDecoderWork,
    );
    if (
      !decoderReplay.certificate ||
      Object.is(c.decoder.certificate, null) ||
      JSON.stringify(decoderReplay) !== JSON.stringify(c.decoderReplay)
    )
      return mismatch('Original exact decoder model replay differs');
    const d = c.decoder.certificate,
      inputBitCount = d.syndromeDetectorBitCount + d.heraldedLocationIds.length;
    if (inputBitCount > 1024) return mismatch('Original decoder record width outside lookup cap');
    const bytecodeRequest = {
      policy: {
        inputBitCount,
        entries: d.rows.map((row) => ({ record: row.detector, action: row.selectedCoset })),
        maximumNodes: r.maximumDagNodes,
        maximumWork: r.maximumDagWork,
      },
      maximumEncodedBytes: r.maximumEncodedBytes,
    };
    if (JSON.stringify(bytecodeRequest) !== JSON.stringify(c.bytecodeRequest))
      return mismatch('Original exact decoder policy record map differs');
    const replay = verifyFiniteBinaryPolicyBytecode(bytecodeRequest, c.bytecode);
    if (!replay.certificate || JSON.stringify(replay) !== JSON.stringify(c.bytecodeReplay))
      return mismatch('Original portable lookup bytecode replay differs');
    const q = replay.certificate,
      start = BigInt(r.completeRecordAvailableTick),
      deadline = BigInt(r.latestLookupCompleteTick),
      end =
        start + BigInt(r.terminalServiceTicks) + BigInt(r.bitTestTicks) * BigInt(q.maximumBitTests),
      late = end > deadline ? end - deadline : 0n;
    const timing = {
        completeRecordAvailableTick: String(start),
        worstCaseBitTests: q.maximumBitTests,
        worstCaseLookupTicks: String(end - start),
        worstCaseLookupCompleteTick: String(end),
        latestLookupCompleteTick: String(deadline),
        maximumLatenessTicks: String(late),
        declaredDeadlineMet: late === 0n,
        encodedStorageBytes: q.encodedBytes,
      },
      expected = {
        decoder: c.decoder,
        decoderReplay,
        bytecodeRequest,
        bytecode: c.bytecode,
        bytecodeReplay: replay,
        timing,
        unknownDetectorRecordWithheld: true as const,
        actualPhysicalDecoderLatencyEstablished: false as const,
        actualPhysicalLogicalFailureRateEstablished: false as const,
        hardwareExecuted: false as const,
      },
      digest = createHash('sha256')
        .update(JSON.stringify([r, expected]))
        .digest('hex');
    if (
      !Object.is(p.status, 'compiled-declared-CSS-decoder-lookup-controller-artifact') ||
      !Object.is(
        p.scope,
        'finite-declared-CSS-MAP-portable-policy-bytecode-controller-deadline-artifact',
      ) ||
      JSON.stringify(c) !== JSON.stringify({ ...expected, artifactDigest: digest })
    )
      return mismatch('Original decoded policy storage/deadline certificate differs');
    return {
      status: 'verified-declared-CSS-decoder-lookup-controller-artifact' as const,
      certificate: {
        artifactDigest: digest,
        timing,
        unknownDetectorRecordWithheld: true as const,
        actualPhysicalDecoderLatencyEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
export function resolveVerifiedCssDecoderLookupControllerRecord(
  input: AbstractCssDecoderLookupControllerArtifactRequest,
  claimed: AbstractCssDecoderLookupControllerArtifactReport,
  record: string,
) {
  const verified = verifyAbstractCssDecoderLookupControllerArtifact(input, claimed);
  if (!verified.certificate || !claimed.certificate)
    return {
      status: 'unverified-CSS-decoder-lookup-controller-artifact' as const,
      action: null,
      bitTests: null,
    };
  if (!verified.certificate.timing.declaredDeadlineMet)
    return {
      status: 'declared-worst-case-lookup-deadline-withheld' as const,
      action: null,
      bitTests: null,
    };
  return resolveVerifiedBinaryPolicyBytecode(
    claimed.certificate.bytecodeRequest,
    claimed.certificate.bytecode,
    record,
  );
}
