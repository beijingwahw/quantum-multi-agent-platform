import { createHash } from 'node:crypto';
import { boundedComplexRational, serializeSignedRational } from './bounded-complex-rational.js';
import { verifyCzzdProjectedTargetError } from './czzd-projected-target-error-replay.js';
import { auditCzzdExactRationalSU8 } from './czzd-exact-rational-target.js';
import { verifyCzzdRationalTarget } from './czzd-rational-target-certificate-replay.js';
import type {
  certifyCzzdProjectionSynthesisErrorPipeline,
  CzzdProjectionSynthesisErrorPipelineRequest,
} from './czzd-projection-synthesis-error-pipeline.js';
export type CzzdProjectionSynthesisErrorPipelineReport = ReturnType<
  typeof certifyCzzdProjectionSynthesisErrorPipeline
>;
/** Independently bind the projected exact target to the CZZD error proof,
 * then verify the combined original-target budget without charging the
 * external uncertainty twice. */
export function verifyCzzdProjectionSynthesisErrorPipeline(
  input: CzzdProjectionSynthesisErrorPipelineRequest,
  claimed: CzzdProjectionSynthesisErrorPipelineReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    scope = 'independent-projection-and-synthesis-error-ledger-replay' as const,
    bits = r.circuit.template.maxRationalBits;
  if (
    !Number.isSafeInteger(r.overallPrecisionBits) ||
    r.overallPrecisionBits < 1 ||
    r.overallPrecisionBits > 512 ||
    r.overallPrecisionBits + 2 > bits ||
    r.projection.projection.maxRationalBits !== bits
  )
    throw new RangeError('Invalid matched error ledger replay');
  if (p.certificate === null)
    return { status: 'producer-withheld' as const, scope, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      scope,
      reason,
      certificate: null,
    });
  const prep = verifyCzzdProjectedTargetError(r.projection, c.preprocessing);
  if (prep.certificate === null)
    return { status: 'preprocessing-replay-withheld' as const, scope, certificate: null };
  const z = c.preprocessing.certificate,
    target = auditCzzdExactRationalSU8(z.projectedMatrix, bits);
  if (
    target.status !== 'certified-exact-SU8' ||
    target.certificate.targetDigest !== z.projectedMatrixDigest
  )
    return mismatch('projected exact target identity differs');
  const s = c.synthesis.certificate,
    req = {
      circuit: r.circuit,
      targetApproximation: z.projectedMatrix,
      externalTargetOperatorErrorUpper: { numerator: '0', denominator: '1' },
      precisionBits: r.synthesisPrecisionBits,
      roundingBits: r.synthesisRoundingBits,
      maxRationalizedReplayProducts: r.maxRationalizedReplayProducts,
    },
    replay = verifyCzzdRationalTarget(req, s.targetProof);
  if (replay.certificate === null)
    return { status: 'synthesis-error-replay-withheld' as const, scope, certificate: null };
  if (
    JSON.stringify(target) !== JSON.stringify(s.targetAudit) ||
    JSON.stringify(replay) !== JSON.stringify(s.independentErrorReplay) ||
    s.targetProof.certificate.targetApproximationDigest !== z.projectedMatrixDigest
  )
    return mismatch('synthesis target or replay differs');
  const a = boundedComplexRational(bits),
    read = (x: { readonly numerator: string; readonly denominator: string }) =>
      a.pc({ realNumerator: x.numerator, imaginaryNumerator: '0', denominator: x.denominator }).re,
    x = read(prep.certificate.conditionalOriginalTargetOperatorErrorUpper),
    y = read(replay.certificate.conditionalOperatorErrorUpper),
    sum = a.add(x, y),
    tol = a.f(1n, 1n << BigInt(r.overallPrecisionBits)),
    admitted = a.sub(tol, sum).n > 0n,
    digest = createHash('sha256')
      .update(
        JSON.stringify([
          z.modelDigest,
          s.targetProof.certificate.modelDigest,
          r.overallPrecisionBits,
        ]),
      )
      .digest('hex'),
    expected = [
      digest,
      z.projectedMatrixDigest,
      s.targetProof.certificate.circuitMatrixDigest,
      serializeSignedRational(x),
      serializeSignedRational(y),
      serializeSignedRational(sum),
      serializeSignedRational(tol),
      false,
      true,
      false,
    ],
    actual = [
      c.modelDigest,
      c.projectedMatrixDigest,
      c.circuitMatrixDigest,
      c.conditionalPreprocessingOperatorUpper,
      c.exactProjectedTargetSynthesisOperatorUpper,
      c.combinedConditionalOriginalTargetOperatorUpper,
      c.strictOverallTolerance,
      c.externalOriginalTargetDistanceEstablished,
      c.externalOriginalTargetUncertaintyChargedOnce,
      c.universalParameterSynthesisEstablished,
    ];
  if (
    p.status !==
      (admitted
        ? 'strict-combined-original-target-error-admitted'
        : 'combined-original-target-error-not-admitted') ||
    JSON.stringify(expected) !== JSON.stringify(actual)
  )
    return mismatch('combined conditional error accounting differs');
  return {
    status: 'verified-projection-synthesis-error-ledger' as const,
    scope,
    certificate: {
      modelDigest: digest,
      combinedConditionalOriginalTargetOperatorUpper: serializeSignedRational(sum),
      strictlyAdmitted: admitted,
      externalOriginalTargetUncertaintyChargedOnce: true as const,
    },
  };
}
