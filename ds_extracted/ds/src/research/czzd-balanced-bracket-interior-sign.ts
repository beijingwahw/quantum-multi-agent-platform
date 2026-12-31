import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
  type GaussianRationalInput,
} from './bounded-complex-rational.js';
import {
  selectCzzdDyadicBracketRefinementPoint,
  type CzzdDyadicBracketRefinementPointRequest,
} from './czzd-dyadic-bracket-refinement-point.js';
import {
  censusCzzdBalancedOutputSigns,
  type CzzdBalancedOutputSignCensusRequest,
} from './czzd-balanced-output-sign-census.js';
export interface CzzdBalancedBracketInteriorSignRequest {
  readonly exactUnitary: ReadonlyArray<readonly GaussianRationalInput[]>;
  readonly bracket: CzzdDyadicBracketRefinementPointRequest;
  readonly census: Omit<CzzdBalancedOutputSignCensusRequest, 'cubic'>;
  readonly declaredLeftSign: -1 | 1;
  readonly declaredRightSign: -1 | 1;
}
/** Evaluate the actual algebraic sign at a certified interior modular
 * point. Any proposed retained bracket is conditional on the supplied
 * opposite endpoint signs; the new interior sign itself is fully verified. */
export function certifyCzzdBalancedBracketInteriorSign(
  input: CzzdBalancedBracketInteriorSignRequest,
) {
  const r = structuredClone(input),
    scope = 'verified-interior-algebraic-output-sign-and-conditional-bracket-contraction' as const;
  if (
    ![-1, 1].includes(r.declaredLeftSign) ||
    ![-1, 1].includes(r.declaredRightSign) ||
    r.declaredLeftSign === r.declaredRightSign
  )
    throw new RangeError('Opposite declared endpoint signs required');
  const point = selectCzzdDyadicBracketRefinementPoint(r.bracket);
  if (point.certificate === null)
    return { status: 'interior-point-withheld' as const, scope, certificate: null };
  const e = point.certificate.point.certificate.eta,
    a = boundedComplexRational(r.bracket.maxRationalBits),
    eta = a.pc({
      realNumerator: e.numerator,
      imaginaryNumerator: '0',
      denominator: e.denominator,
    }).re,
    outputBasis = {
      u: serializeSignedRational(a.sub(a.f(1n), eta)),
      v: serializeSignedRational(a.add(a.f(1n), eta)),
    },
    p = censusCzzdBalancedOutputSigns({
      ...r.census,
      cubic: {
        exactUnitary: r.exactUnitary,
        outputBasis,
        maxRationalBits: r.bracket.maxRationalBits,
      },
    });
  if (p.certificate === null)
    return {
      status: 'interior-sign-withheld' as const,
      scope,
      certificate: null,
      signCensusStatus: p.status,
    };
  const c = p.certificate,
    s = c.signProduct,
    retained =
      s === 0
        ? null
        : s === r.declaredLeftSign
          ? { left: e, right: r.bracket.right, leftSign: s, rightSign: r.declaredRightSign }
          : { left: r.bracket.left, right: e, leftSign: r.declaredLeftSign, rightSign: s };
  return {
    status:
      s === 0
        ? ('verified-interior-zero-symmetry' as const)
        : ('verified-interior-sign-and-conditional-refined-bracket' as const),
    scope,
    certificate: {
      modelDigest: createHash('sha256')
        .update(
          JSON.stringify([
            point.certificate.modelDigest,
            c.modelDigest,
            r.declaredLeftSign,
            r.declaredRightSign,
          ]),
        )
        .digest('hex'),
      targetDigest: c.targetDigest,
      point,
      signCensus: p,
      verifiedInteriorSign: s,
      conditionalRetainedBracket: retained,
      declaredEndpointSignsIndependentlyEstablished: false as const,
      globalContinuationPremisesEstablished: false as const,
      compatibleAxisCoordinatesRecovered: false as const,
    },
  };
}
