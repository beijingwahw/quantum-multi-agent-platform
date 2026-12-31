import { verifyExponentWeightedPrimeQuditZDistance } from './exponent-weighted-prime-qudit-z-distance-replay.js';
import type {
  ExponentWeightedPrimeQuditLeadingErrorsRequest,
  certifyExponentWeightedPrimeQuditLeadingErrors,
} from './exponent-weighted-prime-qudit-leading-errors.js';
export type ExponentWeightedPrimeQuditLeadingErrorsReport = ReturnType<
  typeof certifyExponentWeightedPrimeQuditLeadingErrors
>;
/** Independent direct complete coefficient-vector census (no scalar
 * normalization), verifying all minimum-weight leading error metrics. */
export function verifyExponentWeightedPrimeQuditLeadingErrors(
  input: ExponentWeightedPrimeQuditLeadingErrorsRequest,
  claimed: ExponentWeightedPrimeQuditLeadingErrorsReport,
  maxIndependentVectors: number,
  maxIndependentWork: number,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    c = p.certificate;
  const mismatch = (reason: string) => ({
    status: 'proof-mismatch' as const,
    reason,
    certificate: null,
  });
  if (!c) return { status: 'producer-withheld' as const, certificate: null };
  const safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b;
  if (
    !safe(r.maximumScalarRepresentatives, 1, 1000000) ||
    !safe(r.maximumEnumerationWork, 1, 100000000) ||
    !safe(maxIndependentVectors, 1, 10000000) ||
    !safe(maxIndependentWork, 1, 100000000)
  )
    return mismatch('Invalid original leading-error work bounds');
  const replay = verifyExponentWeightedPrimeQuditZDistance(r.distance, c.distance);
  if (
    !replay.valid ||
    !Object.is(c.distance.status, 'weighted-Z-distance-exact') ||
    JSON.stringify(replay) !== JSON.stringify(c.independentDistanceReplay)
  )
    return mismatch('Original exact Z distance proof withheld');
  const code = c.distance.code,
    prime = code.prime,
    n = code.physicalInputs,
    k = code.logicalOutputs,
    h = code.checks.length,
    d = c.distance.distanceLowerBound;
  const mod = (x: number) => ((x % prime) + prime) % prime;
  let choose = 1n;
  for (let i = 0; i < d; i++) choose = (choose * BigInt(n - i)) / BigInt(i + 1);
  const scale = BigInt(prime - 1),
    perSupport = scale ** BigInt(d),
    fullPopulation = choose * perSupport,
    representatives = fullPopulation / scale,
    primaryWork = representatives * BigInt((h + k + 1) * (d + 1)),
    independentWork = fullPopulation * BigInt((h + k + 1) * (d + 1));
  if (
    representatives > BigInt(r.maximumScalarRepresentatives) ||
    primaryWork > BigInt(r.maximumEnumerationWork)
  )
    return mismatch('Claim exceeds original scalar census cap');
  if (
    fullPopulation > BigInt(maxIndependentVectors) ||
    independentWork > BigInt(maxIndependentWork)
  )
    return { status: 'independent-leading-error-population-withheld' as const, certificate: null };
  const logical = code.logical.map((row, i) =>
    row.map((x) => mod(x * code.logicalNormalizationRoots[i]!)),
  );
  const indices = Array.from({ length: d }, (_, i) => i),
    marginals = Array<bigint>(k).fill(0n);
  let checked = 0n,
    accepted = 0n,
    nontrivial = 0n,
    pairs = 0n;
  for (;;) {
    for (let index = 0; index < Number(perSupport); index++) {
      let remaining = index;
      const values = Array.from({ length: d }, () => {
        const z = (remaining % (prime - 1)) + 1;
        remaining = Math.floor(remaining / (prime - 1));
        return z;
      });
      checked++;
      const dot = (row: readonly number[]) =>
        indices.reduce((s, site, j) => mod(s + row[site]! * values[j]!), 0);
      if (code.checks.some((row) => dot(row) !== 0)) continue;
      accepted++;
      const out = logical.map(dot);
      if (out.some((x) => x !== 0)) nontrivial++;
      for (let i = 0; i < k; i++)
        if (out[i] !== 0) {
          marginals[i] = marginals[i]! + 1n;
          for (let j = 0; j < k; j++) if (j !== i && out[j] !== 0) pairs++;
        }
    }
    let j = d - 1;
    while (j >= 0 && indices[j] === n - d + j) j--;
    if (j < 0) break;
    indices[j] = indices[j]! + 1;
    for (let i = j + 1; i < d; i++) indices[i] = indices[i - 1]! + 1;
  }
  const ratio = (n: bigint, d: bigint) => {
    let a = d,
      b = n;
    while (b !== 0n) {
      const z = a % b;
      a = b;
      b = z;
    }
    return { numerator: String(n / a), denominator: String(d / a) };
  };
  const total = marginals.reduce((a, b) => a + b, 0n),
    expected = {
      distance: c.distance,
      independentDistanceReplay: replay,
      minimumZDistance: d,
      scalarRepresentativePopulation: String(representatives),
      work: String(primaryWork),
      acceptedErrorVectorsAtDistance: String(accepted),
      nontrivialLogicalVectorsAtDistance: String(nontrivial),
      perOutputLogicalErrorVectors: marginals.map(String),
      blockLeadingCoefficient: ratio(nontrivial, perSupport),
      averageOutputLeadingCoefficient: ratio(total, BigInt(k) * perSupport),
      pairOutputLeadingCoefficient: k > 1 ? ratio(pairs, BigInt(k * (k - 1)) * perSupport) : null,
      uniformNonzeroZPowersRequired: true,
      hardwareExecuted: false,
    };
  if (
    checked !== fullPopulation ||
    nontrivial === 0n ||
    !Object.is(p.status, 'certified-exact-weighted-leading-Z-error-counts') ||
    !Object.is(p.scope, 'exact-weighted-prime-qudit-minimum-Z-weight-leading-error-counts') ||
    JSON.stringify(c) !== JSON.stringify(expected)
  )
    return mismatch('Independent direct leading-error counts, coefficient or scope differ');
  return {
    status: 'verified-exact-weighted-leading-Z-error-counts' as const,
    certificate: {
      minimumZDistance: d,
      nontrivialLogicalVectorsAtDistance: String(nontrivial),
      blockLeadingCoefficient: expected.blockLeadingCoefficient,
      averageOutputLeadingCoefficient: expected.averageOutputLeadingCoefficient,
      hardwareExecuted: false as const,
    },
  };
}
