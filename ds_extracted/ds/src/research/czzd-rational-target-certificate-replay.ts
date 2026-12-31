import { createHash } from 'node:crypto';
import { boundedComplexRational, serializeSignedRational } from './bounded-complex-rational.js';
import { evaluateCzzdRationalizedTemplate } from './czzd-rationalized-template.js';
import { verifyCzzdRationalizedTemplate } from './czzd-rationalized-template-replay.js';
import type {
  certifyCzzdRationalTarget,
  CzzdRationalTargetCertificateRequest,
} from './czzd-rational-target-certificate.js';
export type CzzdRationalTargetReport = ReturnType<typeof certifyCzzdRationalTarget>;
/** Independent certificate check: re-evaluate and replay the rationalized
 * circuit, sum scalar real and imaginary squared residuals, and prove the
 * transmitted directed grid root by its two adjacent integer inequalities. */
export function verifyCzzdRationalTarget(
  input: CzzdRationalTargetCertificateRequest,
  claimed: CzzdRationalTargetReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    scope = 'independent-exact-CZZD-rational-target-error-and-directed-grid-root-replay' as const,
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
    throw new RangeError('Invalid target replay precision');
  if (p.certificate === null)
    return { status: 'producer-withheld' as const, scope, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      scope,
      reason,
      certificate: null,
    });
  const a = boundedComplexRational(bits),
    delta = a.pc({
      realNumerator: r.externalTargetOperatorErrorUpper.numerator,
      imaginaryNumerator: '0',
      denominator: r.externalTargetOperatorErrorUpper.denominator,
    }).re;
  if (delta.n < 0n || delta.n > delta.d) throw new RangeError('Invalid external bound');
  const w = evaluateCzzdRationalizedTemplate(r.circuit);
  if (
    w.certificate === null ||
    verifyCzzdRationalizedTemplate(r.circuit, w, r.maxRationalizedReplayProducts).certificate ===
      null
  )
    return { status: 'circuit-replay-withheld' as const, scope, certificate: null };
  const W = w.certificate.matrix.flat().map(a.pc),
    R = r.targetApproximation.flat().map(a.pc);
  const squares = W.flatMap((z, i) => {
    const t = R[i]!,
      dx = a.sub(z.re, t.re),
      dy = a.sub(z.im, t.im);
    return [a.mul(dx, dx), a.mul(dy, dy)];
  });
  let E = a.f(0n);
  for (const x of squares.reverse()) E = a.add(E, x);
  const scale = 1n << BigInt(r.roundingBits);
  if (
    typeof c.roundingGridNumerator !== 'string' ||
    c.roundingGridNumerator.length > Math.ceil(bits / 3) + 2 ||
    !/^(0|[1-9][0-9]*)$/.test(c.roundingGridNumerator) ||
    c.roundingGridDenominator !== scale.toString()
  )
    return mismatch('invalid transmitted directed square root grid');
  const k = BigInt(c.roundingGridNumerator),
    N = E.n * scale * scale;
  if (k * k * E.d < N || (k > 0n && (k - 1n) * (k - 1n) * E.d >= N))
    return mismatch('grid root is not the smallest upward square root');
  const d = a.f(k, scale),
    bound = a.add(d, delta),
    tol = a.f(1n, 1n << BigInt(r.precisionBits)),
    admitted = a.sub(tol, bound).n > 0n,
    digest = (x: unknown) => createHash('sha256').update(JSON.stringify(x)).digest('hex'),
    expected = {
      modelDigest: digest([
        w.certificate.modelDigest,
        r.targetApproximation,
        r.externalTargetOperatorErrorUpper,
        r.precisionBits,
        r.roundingBits,
      ]),
      circuitMatrixDigest: w.certificate.matrixDigest,
      targetApproximationDigest: digest(r.targetApproximation),
      frobeniusSquared: serializeSignedRational(E),
      roundedFrobeniusUpper: serializeSignedRational(d),
      externalTargetOperatorErrorUpper: serializeSignedRational(delta),
      conditionalOperatorErrorUpper: serializeSignedRational(bound),
      strictTolerance: serializeSignedRational(tol),
      roundingGridNumerator: k.toString(),
      roundingGridDenominator: scale.toString(),
      externalTargetErrorIndependentlyEstablished: false,
      universalParameterSynthesisEstablished: false,
      globalPhaseCompared: true,
    };
  if (
    p.status !== (admitted ? 'strict-target-error-admitted' : 'target-error-bound-not-admitted') ||
    JSON.stringify(c) !== JSON.stringify(expected)
  )
    return mismatch('exact target distance, uncertainty or admission differs');
  return {
    status: 'verified-rational-target-error-certificate' as const,
    scope,
    certificate: {
      modelDigest: expected.modelDigest,
      conditionalOperatorErrorUpper: expected.conditionalOperatorErrorUpper,
      strictlyAdmitted: admitted,
      externalTargetErrorIndependentlyEstablished: false as const,
    },
  };
}
