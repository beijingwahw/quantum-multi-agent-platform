import { createHash } from 'node:crypto';
import { boundedComplexRational, type GaussianRational } from './bounded-complex-rational.js';
import {
  evaluateCzzdRationalTemplate,
  type CzzdRationalTemplateRequest,
} from './czzd-rational-template.js';
import { verifyCzzdRationalTemplate } from './czzd-rational-template-replay.js';
export interface CzzdRationalizedTemplateRequest {
  readonly template: CzzdRationalTemplateRequest;
  readonly maxTemplateReplayProducts: number;
}
/** Eq. C.34, arXiv:2612.47042v1. Interpret q1FinalZ as the shifted angle
 * beta'=beta+pi/4. Absorb the fixed irrational local factor into beta',
 * leaving C0=diag(1,1,-i,-i,1,1,i,i). We implement this by the equivalent
 * output-side conjugated inverse rotation and exact division by two. */
export function evaluateCzzdRationalizedTemplate(input: CzzdRationalizedTemplateRequest) {
  const r = structuredClone(input),
    scope = 'exact-Gaussian-rational-CZZD-C34-shifted-final-Z-template' as const,
    p = evaluateCzzdRationalTemplate(r.template),
    replay = verifyCzzdRationalTemplate(r.template, p, r.maxTemplateReplayProducts);
  if (replay.certificate === null)
    return { status: 'base-template-replay-withheld' as const, scope, certificate: null };
  const a = boundedComplexRational(r.template.maxRationalBits),
    y = r.template.q1FinalY,
    read = (s: string) =>
      a.pc({ realNumerator: s, imaginaryNumerator: '0', denominator: y.denominator }).re,
    c = read(y.numerators[0]!),
    s = read(y.numerators[1]!),
    zero = a.f(0n),
    one = a.f(1n);
  // RY(a) Z RY(-a) = [[c²-s²,-2cs],[-2cs,s²-c²]] for exp(+i aY).
  const diag = a.sub(a.mul(c, c), a.mul(s, s)),
    off = a.scale(a.mul(c, s), -2n),
    inverseScaled: GaussianRational[][] = [
      [
        { re: one, im: a.neg(diag) },
        { re: zero, im: a.neg(off) },
      ],
      [
        { re: zero, im: a.neg(off) },
        { re: one, im: diag },
      ],
    ],
    raw = p.certificate.unscaledMatrix.map((row) => row.map(a.pc));
  const W = raw.map((row, i) =>
    row.map((_, j) => {
      const bit = (i >> 2) & 1,
        base = i & 3;
      return a.cscale(
        a.cadd(
          a.cmul(inverseScaled[bit]![0]!, raw[base]![j]!),
          a.cmul(inverseScaled[bit]![1]!, raw[base | 4]![j]!),
        ),
        1n,
        2n,
      );
    }),
  );
  for (let i = 0; i < 8; i++)
    for (let j = 0; j < 8; j++) {
      const v = a.dot(
        W.map((row) => row[i]!),
        W.map((row) => row[j]!),
      );
      if (v.re.n !== (i === j ? 1n : 0n) || v.re.d !== 1n || v.im.n !== 0n)
        throw new Error('Rationalized CZZD Gram invariant failed');
    }
  const matrix = W.map((row) => row.map(a.serialize));
  return {
    status: 'evaluated-exact-rationalized-template' as const,
    scope,
    certificate: {
      modelDigest: createHash('sha256')
        .update(JSON.stringify(['C34-shifted-Z', r.template]))
        .digest('hex'),
      baseModelDigest: p.certificate.modelDigest,
      baseMatrixDigest: p.certificate.matrixDigest,
      matrixDigest: createHash('sha256').update(JSON.stringify(matrix)).digest('hex'),
      basisOrder: 'q1-most-significant-q3-least-significant' as const,
      finalZConvention: 'betaPrime=beta+pi/4' as const,
      matrix,
      exactGramIdentity: true as const,
      globalPhaseRetained: true as const,
      universalParameterSynthesisEstablished: false as const,
      hardwareTimingEstablished: false as const,
    },
  };
}
