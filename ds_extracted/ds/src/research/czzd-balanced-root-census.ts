import { createHash } from 'node:crypto';
import { boundedComplexRational, serializeSignedRational } from './bounded-complex-rational.js';
import {
  certifyCzzdRationalBalancedCubic,
  type CzzdRationalBalancedCubicRequest,
} from './czzd-rational-balanced-cubic.js';
import { isolateCzzdRationalProjectiveCubicRoots } from './czzd-rational-projective-cubic-roots.js';
import { verifyCzzdRationalProjectiveCubicRoots } from './czzd-rational-projective-cubic-roots-replay.js';
export interface CzzdBalancedRootCensusRequest {
  readonly cubic: CzzdRationalBalancedCubicRequest;
  readonly intervalPrecisionBits: number;
  readonly maxBisections: number;
  readonly maxRootRationalBits: number;
}
/** Construct one concrete rational balanced cubic, normalize by a nonzero
 * coefficient without altering roots, and independently certify a complete
 * finite/infinite real input-line census. Output symmetry remains separate. */
export function censusCzzdBalancedInputLines(input: CzzdBalancedRootCensusRequest) {
  const r = structuredClone(input),
    scope =
      'exact-rational-balanced-cubic-and-complete-independently-replayed-real-input-line-census' as const,
    p = certifyCzzdRationalBalancedCubic(r.cubic);
  if (p.certificate === null || p.status !== 'certified-rational-balanced-cubic')
    return {
      status: 'balanced-cubic-reference-withheld-or-degenerate' as const,
      scope,
      certificate: null,
    };
  const c = p.certificate,
    a = boundedComplexRational(r.maxRootRationalBits),
    coeff = c.coefficients.map(
      (x) =>
        a.pc({ realNumerator: x.numerator, imaginaryNumerator: '0', denominator: x.denominator })
          .re,
    ),
    leading = [...coeff].reverse().find((x) => x.n !== 0n);
  if (!leading) throw new Error('Missing nonzero balanced cubic coefficient');
  const normalized = coeff.map((x) =>
      serializeSignedRational(
        leading.n > 0n ? a.scale(x, leading.d, leading.n) : a.scale(x, -leading.d, -leading.n),
      ),
    ),
    q = {
      homogeneousCoefficients: normalized,
      intervalPrecisionBits: r.intervalPrecisionBits,
      maxBisections: r.maxBisections,
      maxRationalBits: r.maxRootRationalBits,
    },
    roots = isolateCzzdRationalProjectiveCubicRoots(q);
  if (roots.certificate === null)
    return { status: 'real-root-census-withheld' as const, scope, certificate: null };
  const replay = verifyCzzdRationalProjectiveCubicRoots(q, roots);
  if (replay.certificate === null)
    return { status: 'root-set-independent-replay-withheld' as const, scope, certificate: null };
  return {
    status: 'certified-balanced-real-input-line-census' as const,
    scope,
    certificate: {
      modelDigest: createHash('sha256')
        .update(JSON.stringify([c.modelDigest, normalized, roots.certificate.modelDigest]))
        .digest('hex'),
      targetDigest: c.targetDigest,
      cubic: p,
      normalizationCoefficient: serializeSignedRational(leading),
      normalizedCoefficients: normalized,
      rootIsolation: roots,
      rootSetReplay: replay,
      allDistinctBalancedInputLinesAccountedFor: true as const,
      outputSymmetryEstablished: false as const,
      realCompatibleAxesFound: false as const,
      universalParameterSynthesisEstablished: false as const,
    },
  };
}
