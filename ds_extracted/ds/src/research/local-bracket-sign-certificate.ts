import { createHash } from 'node:crypto';
import { integerSymmetricInertia } from '../utils/rational-inertia.js';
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
    const re = Array.from({ length: 4 }, () => Array<bigint>(4).fill(0n)),
      im = re.map((row) => row.slice());
    const transformed: Array<{ pauli: string; numerator: string }> = [];
    for (const [pauli, value] of [...map.entries()].sort(([a], [b]) =>
      a < b ? -1 : a > b ? 1 : 0,
    )) {
      let v = value;
      for (let q = 0; q < 2; q++) if ((mask & (1 << q)) !== 0 && pauli[q] === 'Y') v = -v;
      transformed.push({ pauli, numerator: v.toString() });
      for (let word = 0; word < 4; word++) {
        let target = word,
          phase = 0;
        for (let q = 0; q < 2; q++) {
          const b = 1 << (1 - q),
            x = (word & b) !== 0,
            axis = pauli[q]!;
          if (axis === 'X' || axis === 'Y') target ^= b;
          if (axis === 'Y') phase += x ? 3 : 1;
          if (axis === 'Z' && x) phase += 2;
        }
        phase %= 4;
        if (phase % 2 === 0) re[target]![word]! += phase === 0 ? v : -v;
        else im[target]![word]! += phase === 1 ? v : -v;
      }
    }
    // Realification of a Hermitian 4x4 matrix is real symmetric 8x8;
    // it duplicates every eigenvalue, with positive common scale 4*denominator.
    const real = Array.from({ length: 8 }, (_, i) =>
      Array.from({ length: 8 }, (_, j) =>
        i < 4
          ? j < 4
            ? re[i]![j]!
            : -im[i]![j - 4]!
          : j < 4
            ? im[i - 4]![j]!
            : re[i - 4]![j - 4]!,
      ),
    );
    const inertia = integerSymmetricInertia(real);
    if (inertia.negative % 2 || inertia.zero % 2 || inertia.positive % 2)
      throw new Error('Broken Hermitian inertia duplication');
    return {
      reversedFactors: factors.filter((_, i) => (mask & (1 << i)) !== 0),
      transformed,
      inertia: {
        negative: inertia.negative / 2,
        zero: inertia.zero / 2,
        positive: inertia.positive / 2,
      },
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
