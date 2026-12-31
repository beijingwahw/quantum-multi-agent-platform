import { createHash } from 'node:crypto';
import { boundedComplexRational } from './bounded-complex-rational.js';
import {
  optimizeAbstractCssPosteriorBoxRobustDecoder,
  type AbstractCssPosteriorBoxRobustDecoderRequest,
} from './abstract-css-posterior-box-robust-decoder.js';
import { verifyAbstractCssPosteriorBoxRobustDecoder } from './abstract-css-posterior-box-robust-decoder-replay.js';
import {
  compileFiniteBinaryPolicyDeadline,
  type FiniteBinaryPolicyDeadlineRequest,
} from './finite-binary-policy-deadline.js';
import { verifyFiniteBinaryPolicyDeadline } from './finite-binary-policy-deadline-replay.js';
export interface AbstractCssPosteriorBoxFeedbackArtifactRequest {
  readonly posteriorPolicy: AbstractCssPosteriorBoxRobustDecoderRequest;
  readonly maximumDeclaredRelaxedPosteriorFailure: {
    readonly numerator: number | string;
    readonly denominator: number | string;
  };
  readonly lookup: Omit<FiniteBinaryPolicyDeadlineRequest, 'bytecode'> & {
    readonly maximumDagNodes: number;
    readonly maximumDagWork: number;
    readonly maximumEncodedBytes: number;
  };
}
/** Portable lookup of exact relaxed posterior-box robust fixed policy.
 * Admit only when declared risk upper and complete-record deadline are
 * both independently certified, not actual hardware estimates. */
export function compileAbstractCssPosteriorBoxFeedbackArtifact(
  input: AbstractCssPosteriorBoxFeedbackArtifactRequest,
) {
  const r = structuredClone(input),
    scope = 'finite-declared-CSS-posterior-box-robust-policy-portable-feedback-artifact' as const,
    a = boundedComplexRational(r.posteriorPolicy.posterior.scenarioTable.common.maxRationalBits),
    f = (x: { numerator: number | string; denominator: number | string }) =>
      a.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    cap = f(r.maximumDeclaredRelaxedPosteriorFailure);
  if (cap.n < 0n || cap.n > cap.d)
    throw new RangeError('Original relaxed posterior risk cap invalid');
  const posteriorPolicy = optimizeAbstractCssPosteriorBoxRobustDecoder(r.posteriorPolicy),
    policyReplay = verifyAbstractCssPosteriorBoxRobustDecoder(r.posteriorPolicy, posteriorPolicy);
  if (
    !posteriorPolicy.certificate?.posterior.certificate.table.certificate ||
    !policyReplay.certificate
  )
    return {
      status: 'posterior-box-feedback-original-policy-withheld' as const,
      scope,
      certificate: null,
    };
  const p = policyReplay.certificate,
    d =
      posteriorPolicy.certificate.posterior.certificate.table.certificate.proofs[0]!.decoder
        .certificate!,
    bits = d.syndromeDetectorBitCount + d.heraldedLocationIds.length;
  if (bits > 1024)
    return {
      status: 'posterior-box-feedback-record-width-withheld' as const,
      scope,
      certificate: null,
    };
  const lookupRequest: FiniteBinaryPolicyDeadlineRequest = {
    bytecode: {
      policy: {
        inputBitCount: bits,
        entries: p.selected.policy.map((x) => ({ record: x.detector, action: x.coset })),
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
    return { status: 'posterior-box-feedback-lookup-withheld' as const, scope, certificate: null };
  const lower = f(p.optimalRelaxedPosteriorBoxWorstFailureLower),
    upper = f(p.optimalRelaxedPosteriorBoxWorstFailureUpper),
    classification =
      a.sub(upper, cap).n <= 0n
        ? ('declared-relaxed-posterior-risk-cap-certified' as const)
        : a.sub(lower, cap).n > 0n
          ? ('declared-relaxed-posterior-risk-cap-excluded' as const)
          : ('declared-relaxed-posterior-risk-cap-undecided' as const),
    admission = {
      classification,
      riskLower: p.optimalRelaxedPosteriorBoxWorstFailureLower,
      riskUpper: p.optimalRelaxedPosteriorBoxWorstFailureUpper,
      declaredDeadlineMet: lookupReplay.certificate.timing.declaredDeadlineMet,
      admittedOnDeclaredModels:
        classification === 'declared-relaxed-posterior-risk-cap-certified' &&
        lookupReplay.certificate.timing.declaredDeadlineMet,
      timing: lookupReplay.certificate.timing,
    };
  const certificate = {
    posteriorPolicy,
    policyReplay,
    lookupRequest,
    lookup,
    lookupReplay,
    admission,
    posteriorBoxRelaxationOnly: true as const,
    actualHardwareNoiseCalibrationEstablished: false as const,
    actualPhysicalLogicalFailureRateEstablished: false as const,
    hardwareExecuted: false as const,
  };
  return {
    status: 'compiled-declared-posterior-box-feedback-artifact' as const,
    scope,
    certificate: {
      ...certificate,
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([r, certificate]))
        .digest('hex'),
    },
  };
}
