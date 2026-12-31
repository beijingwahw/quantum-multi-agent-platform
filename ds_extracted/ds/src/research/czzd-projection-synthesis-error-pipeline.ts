import { createHash } from 'node:crypto';
import { boundedComplexRational, serializeSignedRational } from './bounded-complex-rational.js';
import {
  certifyCzzdProjectedTargetError,
  type CzzdProjectedTargetErrorCertificateRequest,
} from './czzd-projected-target-error-certificate.js';
import { certifyCzzdExactRationalTarget } from './czzd-exact-rational-target.js';
import type { CzzdRationalizedTemplateRequest } from './czzd-rationalized-template.js';
export interface CzzdProjectionSynthesisErrorPipelineRequest {
  readonly projection: CzzdProjectedTargetErrorCertificateRequest;
  readonly circuit: CzzdRationalizedTemplateRequest;
  readonly synthesisPrecisionBits: number;
  readonly synthesisRoundingBits: number;
  readonly maxRationalizedReplayProducts: number;
  readonly overallPrecisionBits: number;
}
/** End-to-end conditional original-target error ledger for a supplied
 * CZZD circuit. The independently replayed exact projection defines the
 * synthesis target; its conditional original-target bound is charged once.
 * This is not a universal parameter-finding algorithm. */
export function certifyCzzdProjectionSynthesisErrorPipeline(
  input: CzzdProjectionSynthesisErrorPipelineRequest,
) {
  const r = structuredClone(input),
    scope =
      'conditional-original-target-projection-plus-exact-CZZD-synthesis-operator-error-ledger' as const,
    bits = r.circuit.template.maxRationalBits;
  if (
    !Number.isSafeInteger(r.overallPrecisionBits) ||
    r.overallPrecisionBits < 1 ||
    r.overallPrecisionBits > 512 ||
    r.overallPrecisionBits + 2 > bits ||
    r.projection.projection.maxRationalBits !== bits
  )
    throw new RangeError('Invalid matched CZZD error ledger precision');
  const prep = certifyCzzdProjectedTargetError(r.projection);
  if (prep.certificate === null)
    return { status: 'projected-target-proof-withheld' as const, scope, certificate: null };
  const z = prep.certificate,
    compile = certifyCzzdExactRationalTarget({
      circuit: r.circuit,
      exactTarget: z.projectedMatrix,
      precisionBits: r.synthesisPrecisionBits,
      roundingBits: r.synthesisRoundingBits,
      maxRationalizedReplayProducts: r.maxRationalizedReplayProducts,
    });
  if (compile.certificate === null)
    return {
      status: 'exact-projected-target-synthesis-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const c = compile.certificate.targetProof.certificate;
  if (c.targetApproximationDigest !== z.projectedMatrixDigest)
    throw new Error('Projected target and synthesis target digests differ');
  const a = boundedComplexRational(bits),
    read = (x: { readonly numerator: string; readonly denominator: string }) =>
      a.pc({ realNumerator: x.numerator, imaginaryNumerator: '0', denominator: x.denominator }).re,
    prepError = read(z.conditionalOriginalTargetOperatorErrorUpper),
    synthesisError = read(c.conditionalOperatorErrorUpper),
    total = a.add(prepError, synthesisError),
    tolerance = a.f(1n, 1n << BigInt(r.overallPrecisionBits));
  return {
    status:
      a.sub(tolerance, total).n > 0n
        ? ('strict-combined-original-target-error-admitted' as const)
        : ('combined-original-target-error-not-admitted' as const),
    scope,
    certificate: {
      modelDigest: createHash('sha256')
        .update(JSON.stringify([z.modelDigest, c.modelDigest, r.overallPrecisionBits]))
        .digest('hex'),
      projectedMatrixDigest: z.projectedMatrixDigest,
      circuitMatrixDigest: c.circuitMatrixDigest,
      preprocessing: prep,
      synthesis: compile,
      conditionalPreprocessingOperatorUpper: serializeSignedRational(prepError),
      exactProjectedTargetSynthesisOperatorUpper: serializeSignedRational(synthesisError),
      combinedConditionalOriginalTargetOperatorUpper: serializeSignedRational(total),
      strictOverallTolerance: serializeSignedRational(tolerance),
      externalOriginalTargetDistanceEstablished: false as const,
      externalOriginalTargetUncertaintyChargedOnce: true as const,
      universalParameterSynthesisEstablished: false as const,
    },
  };
}
