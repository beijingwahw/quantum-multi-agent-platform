import { createHash } from 'node:crypto';
import {
  quadratizeCubicBoolean,
  type CubicBooleanQuadratizationRequest,
} from './cubic-boolean-quadratization.js';
export interface CubicDiagonalPauliExpansionRequest {
  readonly reduction: CubicBooleanQuadratizationRequest;
  readonly reductionDigest: string;
  readonly encoding: 'native-cubic' | 'pair-auxiliary-quadratic';
}
/** Expand x=(I-Z)/2 exactly for degree <=3, using eighths of the
 * original coefficient unit. Constant global phase remains explicit.
 * A valid-auxiliary energy equivalence is not a full-unitary equivalence
 * between native and enlarged encodings. */
export function expandCubicDiagonalPauli(input: CubicDiagonalPauliExpansionRequest) {
  const r = structuredClone(input),
    a = quadratizeCubicBoolean(r.reduction);
  if (
    r.reductionDigest !== a.contextDigest ||
    !['native-cubic', 'pair-auxiliary-quadratic'].includes(r.encoding)
  )
    throw new RangeError('Invalid cubic diagonal encoding provenance');
  const native = r.encoding === 'native-cubic',
    source = native ? a.originalNormalizedTerms : a.quadraticTerms,
    variables = native ? a.logicalVariables : a.quadraticVariables,
    terms = new Map<bigint, bigint>();
  for (const t of source) {
    const coefficient = BigInt(t.coefficient) * (1n << BigInt(3 - t.variables.length));
    for (let local = 0; local < 1 << t.variables.length; local++) {
      let mask = 0n,
        count = 0;
      for (const [i, v] of t.variables.entries())
        if ((local & (1 << i)) !== 0) {
          mask |= 1n << BigInt(v);
          count++;
        }
      const z = (terms.get(mask) ?? 0n) + (count % 2 === 0 ? coefficient : -coefficient);
      if (z === 0n) terms.delete(mask);
      else terms.set(mask, z);
    }
  }
  const names = Array.from({ length: variables }, (_, i) => 'v' + i);
  const constant = terms.get(0n) ?? 0n;
  const rotations = [...terms]
    .filter(([m]) => m !== 0n)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([m, c]) => ({
      support: names.filter((_name, i) => (m & (1n << BigInt(i))) !== 0n),
      pauliCoefficientNumerator: c.toString(),
      // Rz(theta)=exp(-i theta Z/2), theta=gamma*c/4 for H coefficient c/8.
      angleUnits: c.toString(),
    }));
  return {
    contextDigest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
    originalObjectiveDigest: a.originalObjectiveDigest,
    reductionDigest: a.contextDigest,
    encoding: r.encoding,
    qubits: names,
    globalEnergyOffset: { numerator: constant.toString(), denominator: '8' },
    pauliCoefficientDenominator: '8',
    rotationAngleUnit: 'gamma-over-four' as const,
    rotations,
    phaseTermCount: rotations.length,
    maximumPhaseSupport: rotations.reduce((s, t) => Math.max(s, t.support.length), 0),
    scope: 'exact-boolean-diagonal-pauli-expansion-with-global-offset' as const,
    fullEncodingUnitaryEquivalenceClaimAllowed: false as const,
  };
}
