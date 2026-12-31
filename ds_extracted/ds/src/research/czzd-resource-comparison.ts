/** arXiv:2612.47042v1 Eq. D.1, D.4, D.5. Exact matched-scope
 * sufficient worst-case conditions, not a compiler synthesis or measurement. */
import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import { parseExactProbabilityFraction } from './exact-probability.js';
type Fraction = { readonly numerator: string; readonly denominator: string };
export interface CzzdComparisonRequest {
  readonly contextId: string;
  readonly targetFamilyDigest: string;
  readonly nativePrimitiveDigest: string;
  readonly independentParallelZz: boolean;
  readonly serialGateCountLowerBound: number;
  readonly layerDurationUpper: number;
  readonly localLayerDurationUpper: number;
  readonly serialGateDurationLower: number;
  /** Certified operator norm upper bound, strictly less than one. */
  readonly compilationErrorUpper: Fraction;
  readonly parallelRegisterInfidelityUpper: Fraction;
  /** Exact declared pair-channel infidelity, not already full-register. */
  readonly serialPairInfidelity: Fraction;
  readonly localInfidelityUpper: Fraction;
  readonly noiseModel:
    'memoryless-full-register-depolarization' | 'memoryless-correlated-within-layer-pauli';
  readonly maxRationalBits: number;
}
export function compareCzzdResourceBounds(r: CzzdComparisonRequest) {
  const model: unknown = r.noiseModel;
  const label = (x: string) => typeof x === 'string' && !!x.trim();
  const nn = (x: number) => Number.isSafeInteger(x) && x >= 0;
  if (
    ![r.contextId, r.targetFamilyDigest, r.nativePrimitiveDigest].every(label) ||
    typeof r.independentParallelZz !== 'boolean' ||
    !nn(r.serialGateCountLowerBound) ||
    r.serialGateCountLowerBound < 1 ||
    r.serialGateCountLowerBound > 128 ||
    ![r.layerDurationUpper, r.localLayerDurationUpper, r.serialGateDurationLower].every(nn) ||
    r.serialGateDurationLower === 0 ||
    (model !== 'memoryless-full-register-depolarization' &&
      model !== 'memoryless-correlated-within-layer-pauli')
  )
    throw new RangeError('Invalid CZZD matched comparison scope');
  const a = boundedComplexRational(r.maxRationalBits),
    one = a.f(1n);
  const p = (v: Fraction) => {
    const f = parseExactProbabilityFraction(v.numerator, v.denominator, r.maxRationalBits);
    return a.f(f.p, f.q);
  };
  const power = (x: SignedRational, n: number) => {
    let result = one;
    for (let i = 0; i < n; i++) result = a.mul(result, x);
    return result;
  };
  const delta = p(r.compilationErrorUpper),
    rA = p(r.parallelRegisterInfidelityUpper),
    rC = p(r.serialPairInfidelity),
    rK = p(r.localInfidelityUpper);
  if (a.sub(one, delta).n <= 0n) throw new RangeError('CZZD compilation error must be <1');
  const domain = (x: SignedRational, n: bigint, d: bigint) => a.sub(a.f(n, d), x).n >= 0n;
  const h = power(a.sub(one, a.scale(a.mul(delta, delta), 1n, 2n)), 2);
  const m = r.serialGateCountLowerBound;
  let L: SignedRational, B: SignedRational;
  if (model === 'memoryless-full-register-depolarization') {
    if (!domain(rA, 7n, 8n) || !domain(rK, 7n, 8n) || !domain(rC, 3n, 4n))
      throw new RangeError('Depolarization infidelity outside domain');
    const c = a.sub(one, a.scale(rC, 4n, 3n));
    L = a.add(
      a.f(1n, 8n),
      a.mul(
        a.mul(power(a.sub(one, a.scale(rA, 8n, 7n)), 8), power(a.sub(one, a.scale(rK, 8n, 7n)), 9)),
        a.sub(h, a.f(1n, 8n)),
      ),
    );
    B = a.scale(a.add(a.f(12n), a.scale(power(c, m), 60n)), 1n, 72n);
  } else {
    if (!domain(rA, 8n, 9n) || !domain(rK, 2n, 3n) || !domain(rC, 4n, 5n))
      throw new RangeError('Pauli infidelity outside domain');
    let c = a.sub(one, a.scale(rC, 5n, 2n));
    if (c.n < 0n) c = a.neg(c);
    L = a.mul(
      h,
      a.mul(power(a.sub(one, a.scale(rA, 9n, 8n)), 8), power(a.sub(one, a.scale(rK, 3n, 2n)), 27)),
    );
    B = a.scale(a.add(a.f(40n), a.scale(power(c, m), 32n)), 1n, 72n);
  }
  const upper = 8n * BigInt(r.layerDurationUpper) + 9n * BigInt(r.localLayerDurationUpper);
  const lower = BigInt(m) * BigInt(r.serialGateDurationLower);
  return {
    digest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
    parallelTimeUpper: upper.toString(),
    serialWorstCaseTimeLower: lower.toString(),
    registerSerialInfidelity: serializeSignedRational(a.scale(rC, 10n, 9n)),
    parallelWorstCaseFidelityLower: serializeSignedRational(L),
    serialWorstCaseFidelityUpper: serializeSignedRational(B),
    strictTimeCondition: r.independentParallelZz && upper < lower,
    strictFidelityCondition: r.independentParallelZz && a.sub(L, B).n > 0n,
    scope: 'declared-matched-universal-compiler-noise-and-timing-sufficient-condition' as const,
  };
}
