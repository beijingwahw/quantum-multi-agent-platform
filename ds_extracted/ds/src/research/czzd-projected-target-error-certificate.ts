import { createHash } from 'node:crypto';
import { boundedComplexRational, serializeSignedRational } from './bounded-complex-rational.js';
import {
  projectCzzdModularSignedCayleyToSU8,
  type CzzdModularSignedCayleyProjectionRequest,
} from './czzd-modular-signed-cayley-projection.js';
import { verifyCzzdModularCayleyProjection } from './czzd-modular-cayley-projection-replay.js';
type Fraction = { readonly numerator: string; readonly denominator: string };
export interface CzzdProjectedTargetErrorCertificateRequest {
  readonly projection: CzzdModularSignedCayleyProjectionRequest;
  readonly maxReferenceTransitions: number;
  readonly maxProjectionTransitions: number;
  readonly externalOriginalTargetOperatorErrorUpper: Fraction;
  readonly precisionBits: number;
  readonly roundingBits: number;
}
/** Bind the exact modular projection displacement to a conditional error
 * budget relative to an externally declared original target. The computed
 * Frobenius norm upper bound is directed upward; the external premise is
 * separate and is never inferred from approximation data. */
export function certifyCzzdProjectedTargetError(input: CzzdProjectedTargetErrorCertificateRequest) {
  const r = structuredClone(input),
    scope = 'conditional-original-target-error-bound-for-exact-modular-SU8-projection' as const,
    safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b;
  if (
    !safe(r.precisionBits, 1, 512) ||
    !safe(r.roundingBits, r.precisionBits + 1, 1024) ||
    !safe(r.projection.maxRationalBits, r.roundingBits + 2, 4096)
  )
    throw new RangeError('Invalid projected-target error precision');
  const a = boundedComplexRational(r.projection.maxRationalBits),
    read = (x: Fraction) =>
      a.pc({ realNumerator: x.numerator, imaginaryNumerator: '0', denominator: x.denominator }).re,
    delta = read(r.externalOriginalTargetOperatorErrorUpper);
  if (delta.n < 0n || delta.n > delta.d)
    throw new RangeError('Invalid original target uncertainty');
  const p = projectCzzdModularSignedCayleyToSU8(r.projection),
    replay = verifyCzzdModularCayleyProjection(
      r.projection,
      p,
      r.maxReferenceTransitions,
      r.maxProjectionTransitions,
    );
  if (replay.certificate === null)
    return { status: 'projection-replay-withheld' as const, scope, certificate: null };
  const E = read(p.certificate.projectedFrobeniusSquaredToInput),
    D = 1n << BigInt(r.roundingBits),
    N = E.n * D * D,
    d = E.d;
  function sqrtFloor(x: bigint) {
    if (x < 2n) return x;
    let y = 1n << BigInt(Math.ceil(x.toString(2).length / 2));
    for (;;) {
      const z = (y + x / y) >> 1n;
      if (z >= y) return y;
      y = z;
    }
  }
  const k = sqrtFloor(N / d),
    ceil = k * k * d === N ? k : k + 1n,
    dist = a.f(ceil, D),
    bound = a.add(dist, delta),
    tol = a.f(1n, 1n << BigInt(r.precisionBits));
  if (ceil * ceil * d < N || (ceil > 0n && (ceil - 1n) * (ceil - 1n) * d >= N))
    throw new Error('Projected target directed sqrt invariant');
  return {
    status:
      a.sub(tol, bound).n > 0n
        ? ('strict-projected-target-error-admitted' as const)
        : ('projected-target-error-not-admitted' as const),
    scope,
    certificate: {
      modelDigest: createHash('sha256')
        .update(
          JSON.stringify([
            p.certificate.modelDigest,
            r.externalOriginalTargetOperatorErrorUpper,
            r.precisionBits,
            r.roundingBits,
          ]),
        )
        .digest('hex'),
      projectedMatrixDigest: p.certificate.projectedMatrixDigest,
      projectedMatrix: p.certificate.projection.certificate.matrix,
      projection: p,
      projectionReplay: replay,
      projectedFrobeniusSquaredToInput: serializeSignedRational(E),
      directedProjectionOperatorUpper: serializeSignedRational(dist),
      externalOriginalTargetOperatorErrorUpper: serializeSignedRational(delta),
      conditionalOriginalTargetOperatorErrorUpper: serializeSignedRational(bound),
      strictTolerance: serializeSignedRational(tol),
      roundingGridNumerator: ceil.toString(),
      roundingGridDenominator: D.toString(),
      externalOriginalTargetDistanceEstablished: false as const,
      universalParameterSynthesisEstablished: false as const,
    },
  };
}
