import { createHash } from 'node:crypto';
import { integerPauliInertia } from './rational-pauli-inertia.js';
/** Exact sign-admissibility certificate for two declared local spin factors
 * (arXiv:2612.40167v1 Theorem 2/Lemma S7). Reversing a local bracket
 * transposes both the density matrix and local measured generators.
 * The characteristic function is invariant algebraically, but only
 * positive semidefinite transposed matrices are physical realizations. */
export interface LocalBracketSignRequest {
  readonly contextId: string;
  readonly factors: readonly [string, string];
  /** c_P = numerator/denominator in rho=(sum_P c_P P)/4. Omitted terms are declared zero. */
  readonly denominator: number;
  readonly coefficients: ReadonlyArray<{ readonly pauli: string; readonly numerator: number }>;
}
const isArray = (v: unknown): boolean => Array.isArray(v);
export function certifyLocalBracketSigns(r: LocalBracketSignRequest) {
  const { contextId, factors, denominator, coefficients } = r;
  if (
    typeof contextId !== 'string' ||
    !contextId.trim() ||
    !isArray(factors) ||
    Array.from(factors).length !== 2 ||
    !Array.from(factors).every((x) => typeof x === 'string' && !!x.trim()) ||
    factors[0] === factors[1] ||
    !Number.isSafeInteger(denominator) ||
    denominator < 1 ||
    !isArray(coefficients) ||
    coefficients.length < 1 ||
    coefficients.length > 16
  )
    throw new RangeError('Invalid complete Pauli density declaration');
  const map = new Map<string, bigint>();
  for (const c of coefficients) {
    if (
      typeof c.pauli !== 'string' ||
      !/^[IXYZ]{2}$/.test(c.pauli) ||
      map.has(c.pauli) ||
      !Number.isSafeInteger(c.numerator) ||
      Math.abs(c.numerator) > denominator
    )
      throw new RangeError('Invalid or duplicate density coefficient');
    map.set(c.pauli, BigInt(c.numerator));
  }
  if (map.get('II') !== BigInt(denominator))
    throw new RangeError('Density must have exactly unit trace');
  const gcd = (a: bigint, b: bigint) => {
    a = a < 0n ? -a : a;
    b = b < 0n ? -b : b;
    while (b !== 0n) [a, b] = [b, a % b];
    return a;
  };
  const common = [...map.values()].reduce((g, v) => gcd(g, v), BigInt(denominator));
  const densityDigest = createHash('sha256')
    .update(
      JSON.stringify([
        contextId,
        factors,
        (BigInt(denominator) / common).toString(),
        [...map.entries()]
          .filter(([, v]) => v !== 0n)
          .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
          .map(([k, v]) => [k, (v / common).toString()]),
      ]),
    )
    .digest('hex');
  function signCase(mask: number) {
    const transformedMap = new Map<string, bigint>();
    const transformed: Array<{ pauli: string; numerator: string }> = [];
    for (const [pauli, value] of [...map.entries()].sort(([a], [b]) =>
      a < b ? -1 : a > b ? 1 : 0,
    )) {
      let v = value;
      for (let q = 0; q < 2; q++) if ((mask & (1 << q)) !== 0 && pauli[q] === 'Y') v = -v;
      transformed.push({ pauli, numerator: v.toString() });
      transformedMap.set(pauli, v);
    }
    const inertia = integerPauliInertia(2, transformedMap);
    return {
      reversedFactors: factors.filter((_, i) => (mask & (1 << i)) !== 0),
      transformed,
      inertia,
      admissible: inertia.negative === 0,
      characteristicEqualityForTransposedLocalGenerators: true,
    };
  }
  const cases = Array.from({ length: 4 }, (_, mask) => signCase(mask));
  if (!cases[0]!.admissible)
    throw new RangeError('Declared original density is not positive semidefinite');
  if (
    cases[0]!.admissible !== cases[3]!.admissible ||
    cases[1]!.admissible !== cases[2]!.admissible
  )
    throw new Error('Full-transposition positivity invariant failed');
  return {
    contextId,
    densityDigest,
    factors: [...factors],
    denominator,
    admissibleCount: cases.filter((c) => c.admissible).length,
    cases,
    scope: 'exact-two-local-spin-factor-density' as const,
  };
}
