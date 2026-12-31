import { createHash } from 'node:crypto';
import { boundedComplexRational } from './bounded-complex-rational.js';
import { reconstructCzzdDenseMatrix } from './czzd-rational-template-replay.js';
import type {
  evaluateCzzdRationalizedTemplate,
  CzzdRationalizedTemplateRequest,
} from './czzd-rationalized-template.js';
export type CzzdRationalizedTemplateReport = ReturnType<typeof evaluateCzzdRationalizedTemplate>;
/** Independently reconstruct Eq. C.34 using C0 directly in the sixth
 * parallel layer, not output-side conjugation and division by two. */
export function verifyCzzdRationalizedTemplate(
  input: CzzdRationalizedTemplateRequest,
  claimed: CzzdRationalizedTemplateReport,
  maxReplayProducts: number,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    scope = 'independent-direct-C34-diagonal-rationalized-CZZD-replay' as const;
  if (p.certificate === null)
    return { status: 'producer-withheld' as const, scope, certificate: null };
  const base = reconstructCzzdDenseMatrix(r.template, r.maxTemplateReplayProducts, 'scaled-base'),
    q = reconstructCzzdDenseMatrix(r.template, maxReplayProducts, 'rationalized-C34');
  if (base === null || q === null)
    return { status: 'replay-product-budget-exhausted' as const, scope, certificate: null };
  const digest = (x: unknown) => createHash('sha256').update(JSON.stringify(x)).digest('hex'),
    a = boundedComplexRational(r.template.maxRationalBits),
    M = q.matrixRows.map((row) => row.map(a.pc));
  for (let i = 0; i < 8; i++)
    for (let j = 0; j < 8; j++) {
      const v = a.dot(
        M.map((row) => row[i]!),
        M.map((row) => row[j]!),
      );
      if (v.re.n !== (i === j ? 1n : 0n) || v.re.d !== 1n || v.im.n !== 0n)
        throw new Error('Direct C34 Gram invariant failed');
    }
  const expected = {
    modelDigest: digest(['C34-shifted-Z', r.template]),
    baseModelDigest: digest(r.template),
    baseMatrixDigest: digest(base.matrixRows),
    matrixDigest: digest(q.matrixRows),
    basisOrder: 'q1-most-significant-q3-least-significant',
    finalZConvention: 'betaPrime=beta+pi/4',
    matrix: q.matrixRows,
    exactGramIdentity: true,
    globalPhaseRetained: true,
    universalParameterSynthesisEstablished: false,
    hardwareTimingEstablished: false,
  };
  if (JSON.stringify(p.certificate) !== JSON.stringify(expected))
    return {
      status: 'proof-mismatch' as const,
      scope,
      reason:
        'claimed rationalized matrix or declared shifted convention differs from direct C0 replay',
      certificate: null,
    };
  return {
    status: 'verified-exact-rationalized-template' as const,
    scope,
    certificate: {
      modelDigest: expected.modelDigest,
      matrixDigest: expected.matrixDigest,
      baseProducts: base.products,
      rationalizedProducts: q.products,
      universalParameterSynthesisEstablished: false as const,
      hardwareTimingEstablished: false as const,
    },
  };
}
