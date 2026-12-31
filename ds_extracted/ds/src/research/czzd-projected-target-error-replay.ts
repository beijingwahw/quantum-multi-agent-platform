import { createHash } from 'node:crypto';
import { boundedComplexRational, serializeSignedRational } from './bounded-complex-rational.js';
import { verifyCzzdModularCayleyProjection } from './czzd-modular-cayley-projection-replay.js';
import type {
  certifyCzzdProjectedTargetError,
  CzzdProjectedTargetErrorCertificateRequest,
} from './czzd-projected-target-error-certificate.js';
export type CzzdProjectedTargetErrorReport = ReturnType<typeof certifyCzzdProjectedTargetError>;
/** Independently validate the exact projected matrix and the smallest upward
 * dyadic square-root witness, then recompute the conditional original-target
 * error sum and strict admission without trusting producer sqrt logic. */
export function verifyCzzdProjectedTargetError(
  input: CzzdProjectedTargetErrorCertificateRequest,
  claimed: CzzdProjectedTargetErrorReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    scope =
      'independent-projected-original-target-error-and-directed-grid-root-verification' as const,
    safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b;
  if (
    !safe(r.precisionBits, 1, 512) ||
    !safe(r.roundingBits, r.precisionBits + 1, 1024) ||
    !safe(r.projection.maxRationalBits, r.roundingBits + 2, 4096)
  )
    throw new RangeError('Invalid projected-target replay precision');
  if (p.certificate === null)
    return { status: 'producer-withheld' as const, scope, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      scope,
      reason,
      certificate: null,
    }),
    a = boundedComplexRational(r.projection.maxRationalBits),
    read = (x: { readonly numerator: string; readonly denominator: string }) =>
      a.pc({ realNumerator: x.numerator, imaginaryNumerator: '0', denominator: x.denominator }).re,
    delta = read(r.externalOriginalTargetOperatorErrorUpper);
  if (delta.n < 0n || delta.n > delta.d)
    throw new RangeError('Invalid external target uncertainty');
  const replay = verifyCzzdModularCayleyProjection(
    r.projection,
    c.projection,
    r.maxReferenceTransitions,
    r.maxProjectionTransitions,
  );
  if (replay.certificate === null)
    return { status: 'projection-replay-withheld' as const, scope, certificate: null };
  const z = c.projection.certificate,
    E = read(z.projectedFrobeniusSquaredToInput),
    D = 1n << BigInt(r.roundingBits),
    N = E.n * D * D;
  if (
    c.roundingGridDenominator !== D.toString() ||
    typeof c.roundingGridNumerator !== 'string' ||
    c.roundingGridNumerator.length > Math.ceil(r.projection.maxRationalBits / 3) + 2 ||
    !/^(0|[1-9][0-9]*)$/.test(c.roundingGridNumerator)
  )
    return mismatch('invalid directed projection square root grid');
  const k = BigInt(c.roundingGridNumerator);
  if (k * k * E.d < N || (k > 0n && (k - 1n) * (k - 1n) * E.d >= N))
    return mismatch('directed grid root is not minimal upward');
  const bound = a.f(k, D),
    total = a.add(bound, delta),
    tol = a.f(1n, 1n << BigInt(r.precisionBits)),
    admitted = a.sub(tol, total).n > 0n,
    digest = createHash('sha256')
      .update(
        JSON.stringify([
          z.modelDigest,
          r.externalOriginalTargetOperatorErrorUpper,
          r.precisionBits,
          r.roundingBits,
        ]),
      )
      .digest('hex');
  const expected = [
      digest,
      z.projectedMatrixDigest,
      z.projection.certificate.matrix,
      replay,
      serializeSignedRational(E),
      serializeSignedRational(bound),
      serializeSignedRational(delta),
      serializeSignedRational(total),
      serializeSignedRational(tol),
      false,
      false,
    ],
    actual = [
      c.modelDigest,
      c.projectedMatrixDigest,
      c.projectedMatrix,
      c.projectionReplay,
      c.projectedFrobeniusSquaredToInput,
      c.directedProjectionOperatorUpper,
      c.externalOriginalTargetOperatorErrorUpper,
      c.conditionalOriginalTargetOperatorErrorUpper,
      c.strictTolerance,
      c.externalOriginalTargetDistanceEstablished,
      c.universalParameterSynthesisEstablished,
    ];
  if (
    p.status !==
      (admitted
        ? 'strict-projected-target-error-admitted'
        : 'projected-target-error-not-admitted') ||
    JSON.stringify(expected) !== JSON.stringify(actual)
  )
    return mismatch('projection target distance, context or admission differs');
  return {
    status: 'verified-conditional-projected-target-error' as const,
    scope,
    certificate: {
      modelDigest: digest,
      projectedMatrixDigest: z.projectedMatrixDigest,
      conditionalOriginalTargetOperatorErrorUpper: serializeSignedRational(total),
      strictlyAdmitted: admitted,
      externalOriginalTargetDistanceEstablished: false as const,
    },
  };
}
