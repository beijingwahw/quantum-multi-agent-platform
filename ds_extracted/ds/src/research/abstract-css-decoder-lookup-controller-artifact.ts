import { createHash } from 'node:crypto';
import {
  certifyAbstractCssRepeatedFaultDecoderEnvelope,
  type AbstractCssRepeatedFaultDecoderEnvelopeRequest,
} from './abstract-css-repeated-fault-decoder-envelope.js';
import { verifyAbstractCssRepeatedFaultDecoderEnvelope } from './abstract-css-repeated-fault-decoder-envelope-replay.js';
import type { FiniteBinaryPolicyBytecodeRequest } from './finite-binary-policy-bytecode.js';
import { compileFiniteBinaryPolicyDeadline } from './finite-binary-policy-deadline.js';
export interface AbstractCssDecoderLookupControllerArtifactRequest {
  readonly decoder: AbstractCssRepeatedFaultDecoderEnvelopeRequest;
  readonly maximumIndependentDecoderWork: number;
  readonly maximumDagNodes: number;
  readonly maximumDagWork: number;
  readonly maximumEncodedBytes: number;
  readonly completeRecordAvailableTick: number;
  readonly bitTestTicks: number;
  readonly terminalServiceTicks: number;
  readonly latestLookupCompleteTick: number;
}
/** Compile the exact independently verified declared truncated MAP table
 * into portable bytecode and derive worst-case lookup deadline from its
 * actual reduced DAG depth. Unknown detector records remain withheld. */
export function compileAbstractCssDecoderLookupControllerArtifact(
  input: AbstractCssDecoderLookupControllerArtifactRequest,
) {
  const r = structuredClone(input),
    scope =
      'finite-declared-CSS-MAP-portable-policy-bytecode-controller-deadline-artifact' as const,
    safe = (x: number, min: number, max = Number.MAX_SAFE_INTEGER) =>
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
    throw new RangeError('Invalid declared decoder lookup controller limits');
  const decoder = certifyAbstractCssRepeatedFaultDecoderEnvelope(r.decoder),
    decoderReplay = verifyAbstractCssRepeatedFaultDecoderEnvelope(
      r.decoder,
      decoder,
      r.maximumIndependentDecoderWork,
    );
  if (!decoder.certificate || !decoderReplay.certificate)
    return {
      status: 'CSS-decoder-lookup-original-model-withheld' as const,
      scope,
      certificate: null,
    };
  const d = decoder.certificate,
    inputBitCount = d.syndromeDetectorBitCount + d.heraldedLocationIds.length;
  if (inputBitCount > 1024)
    return {
      status: 'CSS-decoder-lookup-record-width-withheld' as const,
      scope,
      certificate: null,
    };
  const bytecodeRequest: FiniteBinaryPolicyBytecodeRequest = {
    policy: {
      inputBitCount,
      entries: d.rows.map((row) => ({ record: row.detector, action: row.selectedCoset })),
      maximumNodes: r.maximumDagNodes,
      maximumWork: r.maximumDagWork,
    },
    maximumEncodedBytes: r.maximumEncodedBytes,
  };
  const deadline = compileFiniteBinaryPolicyDeadline({
    bytecode: bytecodeRequest,
    completeRecordAvailableTick: r.completeRecordAvailableTick,
    bitTestTicks: r.bitTestTicks,
    terminalServiceTicks: r.terminalServiceTicks,
    latestLookupCompleteTick: r.latestLookupCompleteTick,
  });
  if (!deadline.certificate)
    return {
      status: 'CSS-decoder-lookup-bytecode-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const { bytecode, bytecodeReplay, timing } = deadline.certificate;
  const certificate = {
    decoder,
    decoderReplay,
    bytecodeRequest,
    bytecode,
    bytecodeReplay,
    timing,
    unknownDetectorRecordWithheld: true as const,
    actualPhysicalDecoderLatencyEstablished: false as const,
    actualPhysicalLogicalFailureRateEstablished: false as const,
    hardwareExecuted: false as const,
  };
  return {
    status: 'compiled-declared-CSS-decoder-lookup-controller-artifact' as const,
    scope,
    certificate: {
      ...certificate,
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([r, certificate]))
        .digest('hex'),
    },
  };
}
