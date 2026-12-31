import { createHash } from 'node:crypto';
import { boundedComplexRational, serializeSignedRational } from './bounded-complex-rational.js';
import {
  certifyAbstractCssKnownStabilizerStateDecoderEnvelope,
  type AbstractCssKnownStabilizerStateDecoderEnvelopeRequest,
} from './abstract-css-known-stabilizer-state-decoder-envelope.js';
import { verifyAbstractCssKnownStabilizerStateDecoderEnvelope } from './abstract-css-known-stabilizer-state-decoder-envelope-replay.js';
import {
  compileFiniteBinaryPolicyDeadline,
  type FiniteBinaryPolicyDeadlineRequest,
} from './finite-binary-policy-deadline.js';
import { verifyFiniteBinaryPolicyDeadline } from './finite-binary-policy-deadline-replay.js';
export interface AbstractCssKnownStateFeedbackArtifactRequest {
  readonly knownState: AbstractCssKnownStabilizerStateDecoderEnvelopeRequest;
  readonly maximumDeclaredKnownStateFailure: {
    readonly numerator: number | string;
    readonly denominator: number | string;
  };
  readonly lookup: Omit<FiniteBinaryPolicyDeadlineRequest, 'bytecode'> & {
    readonly maximumDagNodes: number;
    readonly maximumDagWork: number;
    readonly maximumEncodedBytes: number;
  };
}
/** Compile the verified known-pure-state coset representative action,
 * not the unknown-logical MAP policy. Its model-specific allowance can
 * never be used as generic unknown-state or hardware admission. */
export function compileAbstractCssKnownStateFeedbackArtifact(
  input: AbstractCssKnownStateFeedbackArtifactRequest,
) {
  const r = structuredClone(input),
    scope =
      'finite-declared-CSS-known-pure-stabilizer-state-portable-feedback-not-unknown-logical-admission' as const,
    a = boundedComplexRational(r.knownState.decoder.maxRationalBits),
    f = (x: { numerator: number | string; denominator: number | string }) =>
      a.pc({
        realNumerator: x.numerator,
        imaginaryNumerator: 0,
        denominator: x.denominator,
      }).re,
    cap = f(r.maximumDeclaredKnownStateFailure);
  if (cap.n < 0n || cap.n > cap.d)
    throw new RangeError('Original declared known-state risk cap invalid');
  const knownState = certifyAbstractCssKnownStabilizerStateDecoderEnvelope(r.knownState),
    stateReplay = verifyAbstractCssKnownStabilizerStateDecoderEnvelope(r.knownState, knownState);
  if (!knownState.certificate?.decoder.certificate || !stateReplay.certificate)
    return {
      status: 'known-state-feedback-original-model-withheld' as const,
      scope,
      certificate: null,
    };
  const d = knownState.certificate.decoder.certificate,
    bits = d.syndromeDetectorBitCount + d.heraldedLocationIds.length;
  if (bits > 1024)
    return {
      status: 'known-state-feedback-record-width-withheld' as const,
      scope,
      certificate: null,
    };
  const lookupRequest: FiniteBinaryPolicyDeadlineRequest = {
    bytecode: {
      policy: {
        inputBitCount: bits,
        entries: knownState.certificate.rows.map((x) => ({
          record: x.detector,
          action: x.selectedRepresentativeLogicalCoset,
        })),
        maximumNodes: r.lookup.maximumDagNodes,
        maximumWork: r.lookup.maximumDagWork,
      },
      maximumEncodedBytes: r.lookup.maximumEncodedBytes,
    },
    completeRecordAvailableTick: r.lookup.completeRecordAvailableTick,
    bitTestTicks: r.lookup.bitTestTicks,
    terminalServiceTicks: r.lookup.terminalServiceTicks,
    latestLookupCompleteTick: r.lookup.latestLookupCompleteTick,
  };
  const lookup = compileFiniteBinaryPolicyDeadline(lookupRequest),
    lookupReplay = verifyFiniteBinaryPolicyDeadline(lookupRequest, lookup);
  if (!lookupReplay.certificate)
    return {
      status: 'known-state-feedback-lookup-withheld' as const,
      scope,
      certificate: null,
    };
  const s = stateReplay.certificate,
    lo = f(s.knownStateFailureLower),
    hi = f(s.knownStateFailureUpper),
    classification =
      a.sub(hi, cap).n <= 0n
        ? ('declared-known-state-risk-cap-certified' as const)
        : a.sub(lo, cap).n > 0n
          ? ('declared-known-state-risk-cap-excluded' as const)
          : ('declared-known-state-risk-cap-undecided' as const);
  const admission = {
    classification,
    cap: serializeSignedRational(cap),
    knownStateLower: s.knownStateFailureLower,
    knownStateUpper: s.knownStateFailureUpper,
    unknownLogicalLower: s.unknownLogicalFailureLower,
    unknownLogicalUpper: s.unknownLogicalFailureUpper,
    declaredDeadlineMet: lookupReplay.certificate.timing.declaredDeadlineMet,
    admittedForDeclaredKnownStateOnly:
      classification === 'declared-known-state-risk-cap-certified' &&
      lookupReplay.certificate.timing.declaredDeadlineMet,
    timing: lookupReplay.certificate.timing,
  };
  const certificate = {
    knownState,
    stateReplay,
    lookupRequest,
    lookup,
    lookupReplay,
    admission,
    knownPureStabilizerStateOnly: true as const,
    generalUnknownLogicalStateAdmissionEstablished: false as const,
    actualPhysicalLogicalFailureRateEstablished: false as const,
    hardwareExecuted: false as const,
  };
  return {
    status: 'compiled-declared-known-state-feedback-artifact' as const,
    scope,
    certificate: {
      ...certificate,
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([r, certificate]))
        .digest('hex'),
    },
  };
}
