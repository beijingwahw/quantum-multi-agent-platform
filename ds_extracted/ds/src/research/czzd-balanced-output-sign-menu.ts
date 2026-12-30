import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
  type GaussianRationalInput,
} from './bounded-complex-rational.js';
import {
  censusCzzdBalancedOutputSigns,
  type CzzdBalancedOutputSignCensusRequest,
} from './czzd-balanced-output-sign-census.js';
type Fraction = { readonly numerator: string; readonly denominator: string };
export interface CzzdBalancedOutputSignMenuRequest {
  readonly exactUnitary: ReadonlyArray<readonly GaussianRationalInput[]>;
  readonly etaMenu: readonly Fraction[];
  readonly census: Omit<CzzdBalancedOutputSignCensusRequest, 'cubic'>;
  readonly maxRationalBits: number;
  readonly maxPointEvaluations: number;
  readonly maxTotalPolynomialProductReservation: number;
}
/** Evaluate a finite rational menu of output parameters eta under the
 * chart u=1−eta,v=1+eta. Retain only complete independently certified
 * sign products; identify the first adjacent opposite-sign pair. This
 * menu does not establish the continuation theorem's global premises. */
export function searchCzzdBalancedOutputSignMenu(input: CzzdBalancedOutputSignMenuRequest) {
  const r = structuredClone(input),
    scope =
      'finite-declared-rational-output-axis-sign-menu-and-observed-opposite-sign-bracket' as const,
    safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b;
  if (
    r.etaMenu.length < 2 ||
    r.etaMenu.length > 8 ||
    !safe(r.maxPointEvaluations, 2, 8) ||
    !safe(r.maxTotalPolynomialProductReservation, 1, 16_000_000) ||
    !safe(r.census.maxPolynomialProducts, 1, 2_000_000)
  )
    throw new RangeError('Invalid output sign menu budget');
  const reservation = r.etaMenu.length * r.census.maxPolynomialProducts;
  if (
    r.etaMenu.length > r.maxPointEvaluations ||
    reservation > r.maxTotalPolynomialProductReservation
  )
    return { status: 'output-sign-menu-budget-exhausted' as const, scope, certificate: null };
  const a = boundedComplexRational(r.maxRationalBits),
    read = (x: Fraction) =>
      a.pc({ realNumerator: x.numerator, imaginaryNumerator: '0', denominator: x.denominator }).re,
    eta = r.etaMenu.map(read);
  if (eta.some((x, i) => x.n > x.d || x.n < -x.d || (i > 0 && a.sub(x, eta[i - 1]!).n <= 0n)))
    throw new RangeError('Output parameter menu must be strictly increasing in [-1,1]');
  type Row = {
    eta: Fraction;
    signProduct: number;
    proofDigest: string;
    targetDigest: string;
    certificate: NonNullable<ReturnType<typeof censusCzzdBalancedOutputSigns>['certificate']>;
  };
  const rows: Row[] = [];
  let targetDigest: string | null = null;
  for (const t of eta) {
    const outputBasis = {
        u: serializeSignedRational(a.sub(a.f(1n), t)),
        v: serializeSignedRational(a.add(a.f(1n), t)),
      },
      p = censusCzzdBalancedOutputSigns({
        ...r.census,
        cubic: { exactUnitary: r.exactUnitary, outputBasis, maxRationalBits: r.maxRationalBits },
      });
    if (p.certificate === null)
      return { status: 'output-sign-menu-point-withheld' as const, scope, certificate: null };
    const c = p.certificate;
    if (targetDigest !== null && targetDigest !== c.targetDigest)
      throw new Error('Unmatched sign census target');
    targetDigest = c.targetDigest;
    rows.push({
      eta: serializeSignedRational(t),
      signProduct: c.signProduct,
      proofDigest: c.modelDigest,
      targetDigest: c.targetDigest,
      certificate: c,
    });
  }
  const zero = rows.find((x) => x.signProduct === 0),
    opposite = rows.findIndex((x, i) => i > 0 && x.signProduct * rows[i - 1]!.signProduct === -1),
    bracket =
      opposite < 1
        ? null
        : {
            left: rows[opposite - 1]!.eta,
            right: rows[opposite]!.eta,
            leftSign: rows[opposite - 1]!.signProduct,
            rightSign: rows[opposite]!.signProduct,
          };
  return {
    status: zero
      ? ('zero-symmetry-root-existence-at-declared-output-point' as const)
      : bracket
        ? ('observed-opposite-sign-bracket' as const)
        : ('complete-menu-no-opposite-sign-bracket' as const),
    scope,
    certificate: {
      modelDigest: createHash('sha256')
        .update(
          JSON.stringify([targetDigest, rows.map((x) => [x.eta, x.proofDigest, x.signProduct])]),
        )
        .digest('hex'),
      targetDigest,
      rows,
      zeroAt: zero?.eta ?? null,
      bracket,
      polynomialProductReservation: reservation,
      completeDeclaredMenu: true as const,
      globalContinuationPremisesEstablished: false as const,
      compatibleAxisCoordinatesRecovered: false as const,
      universalParameterSynthesisEstablished: false as const,
    },
  };
}
