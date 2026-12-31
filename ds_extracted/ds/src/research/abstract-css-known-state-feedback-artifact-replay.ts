import { createHash } from 'node:crypto';
import { boundedComplexRational, serializeSignedRational } from './bounded-complex-rational.js';
import { verifyAbstractCssKnownStabilizerStateDecoderEnvelope } from './abstract-css-known-stabilizer-state-decoder-envelope-replay.js';
import {
  verifyFiniteBinaryPolicyDeadline,
  resolveVerifiedBinaryPolicyDeadlineRecord,
} from './finite-binary-policy-deadline-replay.js';
import type {
  AbstractCssKnownStateFeedbackArtifactRequest,
  compileAbstractCssKnownStateFeedbackArtifact,
} from './abstract-css-known-state-feedback-artifact.js';
export type AbstractCssKnownStateFeedbackArtifactReport = ReturnType<
  typeof compileAbstractCssKnownStateFeedbackArtifact
>;
/** Replay original known-state grouping and independently authenticate
 * the portable representative policy, risk class and declared deadline. */
export function verifyAbstractCssKnownStateFeedbackArtifact(
  input: AbstractCssKnownStateFeedbackArtifactRequest,
  claimed: AbstractCssKnownStateFeedbackArtifactReport,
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
    const a = boundedComplexRational(r.knownState.decoder.maxRationalBits),
      f = (x: { numerator: number | string; denominator: number | string }) =>
        a.pc({
          realNumerator: x.numerator,
          imaginaryNumerator: 0,
          denominator: x.denominator,
        }).re,
      cap = f(r.maximumDeclaredKnownStateFailure);
    if (cap.n < 0n || cap.n > cap.d)
      return mismatch('Original declared known-state risk cap invalid');
    const state = verifyAbstractCssKnownStabilizerStateDecoderEnvelope(r.knownState, c.knownState),
      v = c.knownState.certificate,
      d = v.decoder.certificate;
    if (
      !state.certificate ||
      Object.is(v, null) ||
      Object.is(v, undefined) ||
      Object.is(d, null) ||
      Object.is(d, undefined) ||
      JSON.stringify(state) !== JSON.stringify(c.stateReplay)
    )
      return mismatch('Original declared known-state coset proof differs');
    const bits = d.syndromeDetectorBitCount + d.heraldedLocationIds.length;
    if (bits > 1024) return mismatch('Original known-state detector record width exceeded');
    const lookupRequest = {
      bytecode: {
        policy: {
          inputBitCount: bits,
          entries: v.rows.map((x) => ({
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
    if (JSON.stringify(lookupRequest) !== JSON.stringify(c.lookupRequest))
      return mismatch('Original known-state representative recovery source differs');
    const lookup = verifyFiniteBinaryPolicyDeadline(lookupRequest, c.lookup);
    if (!lookup.certificate || JSON.stringify(lookup) !== JSON.stringify(c.lookupReplay))
      return mismatch('Original verified representative lookup deadline differs');
    const s = state.certificate,
      lo = f(s.knownStateFailureLower),
      hi = f(s.knownStateFailureUpper),
      classification =
        hi.n * cap.d <= cap.n * hi.d
          ? ('declared-known-state-risk-cap-certified' as const)
          : lo.n * cap.d > cap.n * lo.d
            ? ('declared-known-state-risk-cap-excluded' as const)
            : ('declared-known-state-risk-cap-undecided' as const);
    const admission = {
      classification,
      cap: serializeSignedRational(cap),
      knownStateLower: s.knownStateFailureLower,
      knownStateUpper: s.knownStateFailureUpper,
      unknownLogicalLower: s.unknownLogicalFailureLower,
      unknownLogicalUpper: s.unknownLogicalFailureUpper,
      declaredDeadlineMet: lookup.certificate.timing.declaredDeadlineMet,
      admittedForDeclaredKnownStateOnly:
        classification === 'declared-known-state-risk-cap-certified' &&
        lookup.certificate.timing.declaredDeadlineMet,
      timing: lookup.certificate.timing,
    };
    const expected = {
        knownState: c.knownState,
        stateReplay: state,
        lookupRequest,
        lookup: c.lookup,
        lookupReplay: lookup,
        admission,
        knownPureStabilizerStateOnly: true as const,
        generalUnknownLogicalStateAdmissionEstablished: false as const,
        actualPhysicalLogicalFailureRateEstablished: false as const,
        hardwareExecuted: false as const,
      },
      digest = createHash('sha256')
        .update(JSON.stringify([r, expected]))
        .digest('hex');
    if (
      !Object.is(p.status, 'compiled-declared-known-state-feedback-artifact') ||
      !Object.is(
        p.scope,
        'finite-declared-CSS-known-pure-stabilizer-state-portable-feedback-not-unknown-logical-admission',
      ) ||
      JSON.stringify(c) !== JSON.stringify({ ...expected, artifactDigest: digest })
    )
      return mismatch('Original known-state risk/deadline admission or scope differs');
    return {
      status: 'verified-declared-known-state-feedback-artifact' as const,
      certificate: {
        artifactDigest: digest,
        admission,
        knownPureStabilizerStateOnly: true as const,
        generalUnknownLogicalStateAdmissionEstablished: false as const,
        actualPhysicalLogicalFailureRateEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
export function resolveVerifiedCssKnownStateFeedbackRecord(
  input: AbstractCssKnownStateFeedbackArtifactRequest,
  claimed: AbstractCssKnownStateFeedbackArtifactReport,
  record: string,
) {
  const v = verifyAbstractCssKnownStateFeedbackArtifact(input, claimed);
  if (!v.certificate?.admission.admittedForDeclaredKnownStateOnly || !claimed.certificate)
    return {
      status: 'declared-known-state-feedback-admission-withheld' as const,
      action: null,
      bitTests: null,
    };
  return resolveVerifiedBinaryPolicyDeadlineRecord(
    claimed.certificate.lookupRequest,
    claimed.certificate.lookup,
    record,
  );
}
