import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
  type GaussianRationalInput,
} from './bounded-complex-rational.js';
import {
  evaluateCzzdRationalizedTemplate,
  type CzzdRationalizedTemplateRequest,
} from './czzd-rationalized-template.js';
import { verifyCzzdRationalizedTemplate } from './czzd-rationalized-template-replay.js';
export interface CzzdRationalTargetCertificateRequest {
  readonly circuit: CzzdRationalizedTemplateRequest;
  readonly targetApproximation: ReadonlyArray<readonly GaussianRationalInput[]>;
  readonly externalTargetOperatorErrorUpper: {
    readonly numerator: string;
    readonly denominator: string;
  };
  readonly precisionBits: number;
  readonly roundingBits: number;
  readonly maxRationalizedReplayProducts: number;
}
/** Eq. (4.1) / (C.38) analogue for a supplied exact rational encoding.
 * Sum exact squared entry errors; round the Frobenius norm upwards by an
 * integer square root. The external target uncertainty is a premise, not
 * inferred from the approximate matrix. Strict admission uses b<2^-p. */
export function certifyCzzdRationalTarget(input: CzzdRationalTargetCertificateRequest) {
  const r = structuredClone(input),
    scope =
      'exact-rational-CZZD-target-error-certificate-conditional-on-external-target-approximation-bound' as const,
    bits = r.circuit.template.maxRationalBits,
    safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b;
  if (
    r.targetApproximation.length !== 8 ||
    r.targetApproximation.some((x) => x.length !== 8) ||
    !safe(r.precisionBits, 1, 512) ||
    !safe(r.roundingBits, r.precisionBits + 1, 1024) ||
    !safe(bits, 1, 4096) ||
    r.roundingBits + 2 > bits
  )
    throw new RangeError('Invalid bounded CZZD target precision');
  const a = boundedComplexRational(bits),
    delta = a.pc({
      realNumerator: r.externalTargetOperatorErrorUpper.numerator,
      imaginaryNumerator: '0',
      denominator: r.externalTargetOperatorErrorUpper.denominator,
    }).re;
  if (delta.n < 0n || delta.n > delta.d)
    throw new RangeError('Invalid external target error upper bound');
  const p = evaluateCzzdRationalizedTemplate(r.circuit);
  if (p.certificate === null)
    return { status: 'circuit-reference-withheld' as const, scope, certificate: null };
  const replay = verifyCzzdRationalizedTemplate(r.circuit, p, r.maxRationalizedReplayProducts);
  if (replay.certificate === null)
    return { status: 'circuit-replay-withheld' as const, scope, certificate: null };
  const W = p.certificate.matrix.map((row) => row.map(a.pc)),
    R = r.targetApproximation.map((row) => row.map(a.pc));
  let E = a.f(0n);
  for (let i = 0; i < 8; i++)
    for (let j = 0; j < 8; j++) {
      const x = W[i]![j]!,
        y = R[i]![j]!;
      E = a.add(E, a.norm({ re: a.sub(x.re, y.re), im: a.sub(x.im, y.im) }));
    }
  const scale = 1n << BigInt(r.roundingBits),
    N = E.n * scale * scale,
    D = E.d,
    floor = N / D;
  function sqrtFloor(x: bigint) {
    if (x < 2n) return x;
    let y = 1n << BigInt(Math.ceil(x.toString(2).length / 2));
    for (;;) {
      const next = (y + x / y) >> 1n;
      if (next >= y) return y;
      y = next;
    }
  }
  const k = sqrtFloor(floor),
    ceil = k * k * D === N ? k : k + 1n,
    d = a.f(ceil, scale),
    bound = a.add(d, delta),
    tol = a.f(1n, 1n << BigInt(r.precisionBits));
  if (ceil * ceil * D < N || (ceil > 0n && (ceil - 1n) * (ceil - 1n) * D >= N))
    throw new Error('Directed square-root certificate invariant failed');
  const admitted = a.sub(tol, bound).n > 0n;
  return {
    status: admitted
      ? ('strict-target-error-admitted' as const)
      : ('target-error-bound-not-admitted' as const),
    scope,
    certificate: {
      modelDigest: createHash('sha256')
        .update(
          JSON.stringify([
            p.certificate.modelDigest,
            r.targetApproximation,
            r.externalTargetOperatorErrorUpper,
            r.precisionBits,
            r.roundingBits,
          ]),
        )
        .digest('hex'),
      circuitMatrixDigest: p.certificate.matrixDigest,
      targetApproximationDigest: createHash('sha256')
        .update(JSON.stringify(r.targetApproximation))
        .digest('hex'),
      frobeniusSquared: serializeSignedRational(E),
      roundedFrobeniusUpper: serializeSignedRational(d),
      externalTargetOperatorErrorUpper: serializeSignedRational(delta),
      conditionalOperatorErrorUpper: serializeSignedRational(bound),
      strictTolerance: serializeSignedRational(tol),
      roundingGridNumerator: ceil.toString(),
      roundingGridDenominator: scale.toString(),
      externalTargetErrorIndependentlyEstablished: false as const,
      universalParameterSynthesisEstablished: false as const,
      globalPhaseCompared: true as const,
    },
  };
}
