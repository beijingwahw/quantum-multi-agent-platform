import { createHash } from 'node:crypto';
import { boundedComplexRational, serializeSignedRational } from './bounded-complex-rational.js';
import { certifyCzzdDyadicModularTestPoint } from './czzd-dyadic-modular-test-point.js';
type Fraction = { readonly numerator: string; readonly denominator: string };
export interface CzzdDyadicBracketRefinementPointRequest {
  readonly left: Fraction;
  readonly right: Fraction;
  readonly minimumGridBits: number;
  readonly maximumGridBits: number;
  readonly maxRationalBits: number;
}
/** Choose a congruent rational test point near the midpoint of a declared
 * output-axis bracket. Increase precision until the certified point is
 * inside the middle half, so either retained half shrinks by at least 1/4.
 * No sign evaluation or root-existence assertion is made by this planner. */
export function selectCzzdDyadicBracketRefinementPoint(
  input: CzzdDyadicBracketRefinementPointRequest,
) {
  const r = structuredClone(input),
    scope = 'exact-congruence-constrained-CZZD-bracket-refinement-point-planner' as const,
    safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b;
  if (
    !safe(r.minimumGridBits, 1, 2048) ||
    !safe(r.maximumGridBits, r.minimumGridBits, 2048) ||
    !safe(r.maxRationalBits, r.maximumGridBits + 2, 4096)
  )
    throw new RangeError('Invalid CZZD dyadic bracket refinement budget');
  const a = boundedComplexRational(r.maxRationalBits),
    read = (x: Fraction) =>
      a.pc({ realNumerator: x.numerator, imaginaryNumerator: '0', denominator: x.denominator }).re,
    L = read(r.left),
    R = read(r.right),
    width = a.sub(R, L);
  if (L.n < -L.d || R.n > R.d || width.n <= 0n)
    throw new RangeError('Invalid nonempty output bracket in [-1,1]');
  const mid = a.scale(a.add(L, R), 1n, 2n),
    margin = a.scale(width, 1n, 4n),
    limit = a.scale(width, 3n, 4n);
  let attempts = 0;
  for (let bits = r.minimumGridBits; bits <= r.maximumGridBits; bits++) {
    attempts++;
    const p = certifyCzzdDyadicModularTestPoint({
      proposed: serializeSignedRational(mid),
      fractionalBits: bits,
      maxRationalBits: r.maxRationalBits,
    });
    if (p.status !== 'certified-in-domain-modular-test-point') continue;
    const x = read(p.certificate.eta),
      leftWidth = a.sub(x, L),
      rightWidth = a.sub(R, x);
    if (a.sub(leftWidth, margin).n < 0n || a.sub(rightWidth, margin).n < 0n) continue;
    if (a.sub(leftWidth, limit).n > 0n || a.sub(rightWidth, limit).n > 0n)
      throw new Error('Dyadic bracket contraction invariant failed');
    return {
      status: 'selected-certified-middle-half-modular-test-point' as const,
      scope,
      certificate: {
        modelDigest: createHash('sha256')
          .update(JSON.stringify([r, p.certificate.modelDigest]))
          .digest('hex'),
        bracket: { left: serializeSignedRational(L), right: serializeSignedRational(R) },
        midpoint: serializeSignedRational(mid),
        point: p,
        attempts,
        gridBits: bits,
        leftRetainedWidth: serializeSignedRational(leftWidth),
        rightRetainedWidth: serializeSignedRational(rightWidth),
        maximumRetainedWidth: serializeSignedRational(limit),
        signEvaluationEstablished: false as const,
        compatibleAxisExistenceEstablished: false as const,
      },
    };
  }
  return { status: 'modular-grid-refinement-budget-exhausted' as const, scope, certificate: null };
}
