import {
  certifyExponentWeightedPrimeQuditZDistance,
  type ExponentWeightedPrimeQuditZDistanceRequest,
} from './exponent-weighted-prime-qudit-z-distance.js';
import { verifyExponentWeightedPrimeQuditZDistance } from './exponent-weighted-prime-qudit-z-distance-replay.js';
export interface ExponentWeightedPrimeQuditLeadingErrorsRequest {
  readonly distance: ExponentWeightedPrimeQuditZDistanceRequest;
  readonly maximumScalarRepresentatives: number;
  readonly maximumEnumerationWork: number;
}
const ratio = (n: bigint, d: bigint) => {
  let a = n,
    b = d;
  while (b !== 0n) [a, b] = [b, a % b];
  return { numerator: String(n / a), denominator: String(d / a) };
};
/** Exact minimum-weight logical error counts for uniform nonzero Z
 * powers under the original ideal independent noise model. Enumerate
 * one representative per nonzero scalar orbit; logical nonzeroness and
 * output error supports are invariant under scaling. */
export function certifyExponentWeightedPrimeQuditLeadingErrors(
  input: ExponentWeightedPrimeQuditLeadingErrorsRequest,
) {
  const r = structuredClone(input),
    distance = certifyExponentWeightedPrimeQuditZDistance(r.distance),
    replay = verifyExponentWeightedPrimeQuditZDistance(r.distance, distance),
    scope = 'exact-weighted-prime-qudit-minimum-Z-weight-leading-error-counts' as const;
  const safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b;
  if (
    !safe(r.maximumScalarRepresentatives, 1, 1000000) ||
    !safe(r.maximumEnumerationWork, 1, 100000000)
  )
    throw new RangeError('Invalid exact leading-error census caps');
  if (!replay.valid || distance.status !== 'weighted-Z-distance-exact')
    return {
      status: 'weighted-leading-error-distance-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const code = distance.code,
    n = code.physicalInputs,
    k = code.logicalOutputs,
    h = code.checks.length,
    p = code.prime,
    d = distance.distanceLowerBound,
    mod = (x: number) => ((x % p) + p) % p;
  let choose = 1n;
  for (let i = 1; i <= d; i++) choose = (choose * BigInt(n - i + 1)) / BigInt(i);
  const representativeCount = choose * BigInt(p - 1) ** BigInt(d - 1),
    work = representativeCount * BigInt((h + k + 1) * (d + 1));
  if (
    representativeCount > BigInt(r.maximumScalarRepresentatives) ||
    work > BigInt(r.maximumEnumerationWork)
  )
    return {
      status: 'weighted-leading-error-population-withheld' as const,
      scope,
      certificate: null,
    };
  const logical = code.logical.map((row, j) =>
    row.map((x) => mod(x * code.logicalNormalizationRoots[j]!)),
  );
  function* supports(size: number, start = 0, selected: number[] = []): Generator<number[]> {
    if (selected.length === size) {
      yield selected;
      return;
    }
    for (let i = start; i <= n - (size - selected.length); i++)
      yield* supports(size, i + 1, [...selected, i]);
  }
  function* coefficients(selected: number[] = [1]): Generator<number[]> {
    if (selected.length === d) {
      yield selected;
      return;
    }
    for (let x = 1; x < p; x++) yield* coefficients([...selected, x]);
  }
  let checked = 0n,
    accepted = 0n,
    nontrivial = 0n,
    pairs = 0n;
  const marginals = Array<bigint>(k).fill(0n);
  for (const support of supports(d))
    for (const values of coefficients()) {
      checked++;
      const dot = (row: readonly number[]) =>
        support.reduce((s, i, j) => mod(s + row[i]! * values[j]!), 0);
      if (code.checks.some((row) => dot(row) !== 0)) continue;
      accepted++;
      const out = logical.map(dot);
      let wrong = 0;
      for (let i = 0; i < k; i++)
        if (out[i] !== 0) {
          marginals[i] = marginals[i]! + 1n;
          wrong++;
        }
      if (wrong > 0) nontrivial++;
      pairs += BigInt(wrong * (wrong - 1));
    }
  if (checked !== representativeCount || nontrivial === 0n)
    throw new Error('Exact leading-error census or distance witness invariant');
  const scale = BigInt(p - 1),
    den = scale ** BigInt(d),
    totalMarginals = marginals.reduce((a, b) => a + b, 0n) * scale;
  return {
    status: 'certified-exact-weighted-leading-Z-error-counts' as const,
    scope,
    certificate: {
      distance,
      independentDistanceReplay: replay,
      minimumZDistance: d,
      scalarRepresentativePopulation: String(checked),
      work: String(work),
      acceptedErrorVectorsAtDistance: String(accepted * scale),
      nontrivialLogicalVectorsAtDistance: String(nontrivial * scale),
      perOutputLogicalErrorVectors: marginals.map((x) => String(x * scale)),
      blockLeadingCoefficient: ratio(nontrivial * scale, den),
      averageOutputLeadingCoefficient: ratio(totalMarginals, BigInt(k) * den),
      pairOutputLeadingCoefficient: k > 1 ? ratio(pairs * scale, BigInt(k * (k - 1)) * den) : null,
      uniformNonzeroZPowersRequired: true as const,
      hardwareExecuted: false as const,
    },
  };
}
