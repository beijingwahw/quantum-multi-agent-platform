import { createHash } from 'node:crypto';
import { boundedComplexRational } from './bounded-complex-rational.js';
import { verifyAbstractCssPosteriorBoxRobustDecoder } from './abstract-css-posterior-box-robust-decoder-replay.js';
import {
  verifyFiniteBinaryPolicyDeadline,
  resolveVerifiedBinaryPolicyDeadlineRecord,
} from './finite-binary-policy-deadline-replay.js';
import type {
  AbstractCssPosteriorBoxFeedbackArtifactRequest,
  compileAbstractCssPosteriorBoxFeedbackArtifact,
} from './abstract-css-posterior-box-feedback-artifact.js';
export type AbstractCssPosteriorBoxFeedbackArtifactReport = ReturnType<
  typeof compileAbstractCssPosteriorBoxFeedbackArtifact
>;
export function verifyAbstractCssPosteriorBoxFeedbackArtifact(
  input: AbstractCssPosteriorBoxFeedbackArtifactRequest,
  claimed: AbstractCssPosteriorBoxFeedbackArtifactReport,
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
    const a = boundedComplexRational(
        r.posteriorPolicy.posterior.scenarioTable.common.maxRationalBits,
      ),
      f = (x: { numerator: number | string; denominator: number | string }) =>
        a.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
      cap = f(r.maximumDeclaredRelaxedPosteriorFailure);
    if (cap.n < 0n || cap.n > cap.d)
      return mismatch('Original declared relaxed posterior risk cap invalid');
    const policy = verifyAbstractCssPosteriorBoxRobustDecoder(r.posteriorPolicy, c.posteriorPolicy),
      q = c.posteriorPolicy.certificate.posterior.certificate.table.certificate;
    if (
      !policy.certificate ||
      Object.is(q, null) ||
      Object.is(q, undefined) ||
      JSON.stringify(policy) !== JSON.stringify(c.policyReplay)
    )
      return mismatch('Original posterior box recovery policy proof differs');
    const v = policy.certificate,
      d = q.proofs[0]!.decoder.certificate!,
      bits = d.syndromeDetectorBitCount + d.heraldedLocationIds.length;
    if (bits > 1024) return mismatch('Original posterior box detector record width exceeded');
    const lookupRequest = {
      bytecode: {
        policy: {
          inputBitCount: bits,
          entries: v.selected.policy.map((x) => ({ record: x.detector, action: x.coset })),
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
      return mismatch('Original posterior box portable policy source differs');
    const lookup = verifyFiniteBinaryPolicyDeadline(lookupRequest, c.lookup);
    if (!lookup.certificate || JSON.stringify(lookup) !== JSON.stringify(c.lookupReplay))
      return mismatch('Original verified posterior box lookup deadline differs');
    const lo = f(v.optimalRelaxedPosteriorBoxWorstFailureLower),
      hi = f(v.optimalRelaxedPosteriorBoxWorstFailureUpper),
      classification =
        hi.n * cap.d <= cap.n * hi.d
          ? ('declared-relaxed-posterior-risk-cap-certified' as const)
          : lo.n * cap.d > cap.n * lo.d
            ? ('declared-relaxed-posterior-risk-cap-excluded' as const)
            : ('declared-relaxed-posterior-risk-cap-undecided' as const),
      admission = {
        classification,
        riskLower: v.optimalRelaxedPosteriorBoxWorstFailureLower,
        riskUpper: v.optimalRelaxedPosteriorBoxWorstFailureUpper,
        declaredDeadlineMet: lookup.certificate.timing.declaredDeadlineMet,
        admittedOnDeclaredModels:
          classification === 'declared-relaxed-posterior-risk-cap-certified' &&
          lookup.certificate.timing.declaredDeadlineMet,
        timing: lookup.certificate.timing,
      },
      expected = {
        posteriorPolicy: c.posteriorPolicy,
        policyReplay: policy,
        lookupRequest,
        lookup: c.lookup,
        lookupReplay: lookup,
        admission,
        posteriorBoxRelaxationOnly: true as const,
        actualHardwareNoiseCalibrationEstablished: false as const,
        actualPhysicalLogicalFailureRateEstablished: false as const,
        hardwareExecuted: false as const,
      },
      digest = createHash('sha256')
        .update(JSON.stringify([r, expected]))
        .digest('hex');
    if (
      !Object.is(p.status, 'compiled-declared-posterior-box-feedback-artifact') ||
      !Object.is(
        p.scope,
        'finite-declared-CSS-posterior-box-robust-policy-portable-feedback-artifact',
      ) ||
      JSON.stringify(c) !== JSON.stringify({ ...expected, artifactDigest: digest })
    )
      return mismatch('Original posterior box feedback risk/deadline admission or scope differs');
    return {
      status: 'verified-declared-posterior-box-feedback-artifact' as const,
      certificate: {
        artifactDigest: digest,
        admission,
        posteriorBoxRelaxationOnly: true as const,
        actualHardwareNoiseCalibrationEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
export function resolveVerifiedCssPosteriorBoxFeedbackRecord(
  input: AbstractCssPosteriorBoxFeedbackArtifactRequest,
  claimed: AbstractCssPosteriorBoxFeedbackArtifactReport,
  record: string,
) {
  const v = verifyAbstractCssPosteriorBoxFeedbackArtifact(input, claimed);
  if (!v.certificate?.admission.admittedOnDeclaredModels || !claimed.certificate)
    return {
      status: 'declared-posterior-box-feedback-admission-withheld' as const,
      action: null,
      bitTests: null,
    };
  return resolveVerifiedBinaryPolicyDeadlineRecord(
    claimed.certificate.lookupRequest,
    claimed.certificate.lookup,
    record,
  );
}
