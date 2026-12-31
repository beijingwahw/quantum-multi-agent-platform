import { createHash } from 'node:crypto';
import {
  certifyCzzdPositiveSignRemainder,
  type CzzdPositiveSignRemainderRequest,
} from './czzd-positive-sign-remainder.js';
import { verifyCzzdPositiveSignRemainder } from './czzd-positive-sign-remainder-replay.js';
import { certifyCzzdSturmTarskiQuery } from './czzd-exact-sturm-tarski-query.js';
import { verifyCzzdSingleRootTarskiQuery } from './czzd-single-root-sign-replay.js';
type Fraction = { readonly numerator: string; readonly denominator: string };
export interface CzzdBalancedAlgebraicQuerySignRequest {
  readonly reduction: CzzdPositiveSignRemainderRequest;
  readonly isolatedRootInterval: { readonly left: Fraction; readonly right: Fraction };
  readonly maxIndependentRefinements: number;
}
/** A reusable exact high-degree sign query at a single balanced cubic root.
 * The signed primitive reduction and its independent replay ensure the
 * low-degree query has the original sign, then exact Tarski and independent
 * root segregation agree on the isolated real root. */
export function certifyCzzdBalancedAlgebraicQuerySign(
  input: CzzdBalancedAlgebraicQuerySignRequest,
) {
  const r = structuredClone(input),
    scope =
      'exact-high-degree-algebraic-root-sign-via-positive-remainder-and-independent-replays' as const,
    p = certifyCzzdPositiveSignRemainder(r.reduction);
  if (p.certificate === null)
    return { status: 'positive-reduction-withheld' as const, scope, certificate: null };
  const rr = verifyCzzdPositiveSignRemainder(r.reduction, p);
  if (rr.certificate === null)
    return { status: 'positive-reduction-replay-withheld' as const, scope, certificate: null };
  const req = {
    squareFreePolynomial: r.reduction.balancedCubic,
    queryPolynomial: p.certificate.signRemainder.map((numerator) => ({
      numerator,
      denominator: '1',
    })),
    queryEncoding: 'primitive-integer' as const,
    interval: r.isolatedRootInterval,
    maxRationalBits: r.reduction.maxRationalBits,
  };
  try {
    const q = certifyCzzdSturmTarskiQuery(req);
    if (q.certificate.distinctRealRoots !== 1)
      return { status: 'single-balanced-root-not-established' as const, scope, certificate: null };
    const replay = verifyCzzdSingleRootTarskiQuery(req, q, r.maxIndependentRefinements);
    if (replay.certificate === null)
      return { status: 'algebraic-root-sign-replay-withheld' as const, scope, certificate: null };
    return {
      status: 'certified-original-polynomial-sign-at-single-balanced-root' as const,
      scope,
      certificate: {
        modelDigest: createHash('sha256')
          .update(
            JSON.stringify([
              p.certificate.modelDigest,
              q.certificate.modelDigest,
              replay.certificate.sign,
            ]),
          )
          .digest('hex'),
        sign: replay.certificate.sign,
        positiveRemainder: p,
        positiveRemainderReplay: rr,
        query: q,
        queryReplay: replay,
        signOfOriginalHighDegreePolynomial: true as const,
        numericEqualityToReducedPolynomialAsserted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'algebraic-query-integer-budget-exhausted' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
