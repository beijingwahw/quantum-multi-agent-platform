import { createHash } from 'node:crypto';
const primes = new Set([5, 7, 11, 13, 17, 19, 23, 29, 31]);
const mod = (x: number, p: number) => ((x % p) + p) % p;
export interface ExponentWeightedPrimeQuditPunctureRequest {
  readonly prime: number;
  /** Independent basis on supported columns only; exponents nonzero. */
  readonly rows: ReadonlyArray<readonly number[]>;
  readonly exponents: readonly number[];
  readonly punctures: readonly number[];
}
/** Bounded exact exponent-weighted pair/triple orthogonality and puncture
 * transformation for prime dimension >=5. Punctured gate coefficients
 * must lie in the nonzero cube class of the declared reference gate. */
export function deriveExponentWeightedPrimeQuditPuncture(
  input: ExponentWeightedPrimeQuditPunctureRequest,
) {
  const r = structuredClone(input),
    p = r.prime,
    h = r.rows.length,
    n = r.rows[0]?.length ?? 0,
    k = r.punctures.length;
  if (
    !primes.has(p) ||
    h < 2 ||
    h > 16 ||
    n < 3 ||
    n > 2048 ||
    k < 1 ||
    k >= h ||
    k >= n ||
    r.exponents.length !== n ||
    r.exponents.some((x) => !Number.isSafeInteger(x) || x < 1 || x >= p) ||
    r.rows.some(
      (row) => row.length !== n || row.some((x) => !Number.isSafeInteger(x) || x < 0 || x >= p),
    ) ||
    new Set(r.punctures).size !== k ||
    r.punctures.some((x) => !Number.isSafeInteger(x) || x < 0 || x >= n)
  )
    throw new RangeError('Invalid bounded exponent-weighted prime qudit basis');
  const cubes = [...new Set(Array.from({ length: p - 1 }, (_, i) => mod((i + 1) ** 3, p)))].sort(
    (a, b) => a - b,
  );
  if (r.punctures.some((i) => !cubes.includes(r.exponents[i]!)))
    throw new RangeError('Puncture outside reference nonzero cube output class');
  for (let i = 0; i < h; i++)
    for (let j = i; j < h; j++) {
      let pair = 0;
      for (let c = 0; c < n; c++)
        pair = mod(pair + r.exponents[c]! * r.rows[i]![c]! * r.rows[j]![c]!, p);
      if (pair !== 0) throw new RangeError('Exponent-weighted pair orthogonality fails');
      for (let z = j; z < h; z++) {
        let triple = 0;
        for (let c = 0; c < n; c++)
          triple = mod(
            triple + r.exponents[c]! * r.rows[i]![c]! * r.rows[j]![c]! * r.rows[z]![c]!,
            p,
          );
        if (triple !== 0) throw new RangeError('Exponent-weighted triple orthogonality fails');
      }
    }
  const original = r.rows.map((row) => [...row]),
    a = original.map((row) => [...row]),
    transform: number[][] = Array.from({ length: h }, (_, i) =>
      Array.from({ length: h }, (_, j) => (i === j ? 1 : 0)),
    );
  const remaining = Array.from({ length: n }, (_, i) => i).filter((i) => !r.punctures.includes(i)),
    columns = [...r.punctures, ...remaining];
  let rank = 0;
  for (const col of columns) {
    const pivot = a.findIndex((row, i) => i >= rank && row[col] !== 0);
    if (pivot < 0) {
      if (rank < k) throw new RangeError('Dependent exponent-weighted puncture columns');
      continue;
    }
    [a[rank], a[pivot]] = [a[pivot]!, a[rank]!];
    [transform[rank], transform[pivot]] = [transform[pivot]!, transform[rank]!];
    let inv = 1;
    while (mod(inv * a[rank]![col]!, p) !== 1) inv++;
    a[rank] = a[rank]!.map((x) => mod(x * inv, p));
    transform[rank] = transform[rank]!.map((x) => mod(x * inv, p));
    for (let i = 0; i < h; i++)
      if (i !== rank) {
        const factor = a[i]![col]!;
        if (factor !== 0) {
          a[i] = a[i]!.map((x, j) => mod(x - factor * a[rank]![j]!, p));
          transform[i] = transform[i]!.map((x, j) => mod(x - factor * transform[rank]![j]!, p));
        }
      }
    rank++;
    if (rank === h) break;
  }
  if (rank !== h) throw new RangeError('Dependent original exponent-weighted basis');
  const checks = a.slice(k).map((row) => remaining.map((i) => row[i]!)),
    logical = a.slice(0, k).map((row) => remaining.map((i) => row[i]!));
  const physicalInputExponents = remaining.map((i) => r.exponents[i]!),
    logicalCubicExponents = r.punctures.map((i) => mod(-r.exponents[i]!, p)),
    logicalNormalizationRoots = logicalCubicExponents.map((x) =>
      Array.from({ length: p - 1 }, (_, i) => i + 1).find((s) => mod(x * s ** 3, p) === 1)!,
    );
  const classRep = (x: number) => Math.min(...cubes.map((c) => mod(x * c, p)));
  const types = new Map<number, number>();
  for (const x of physicalInputExponents) {
    const key = classRep(x);
    types.set(key, (types.get(key) ?? 0) + 1);
  }
  const inputTypeClasses = [...types.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([representative, count]) => ({ representative, count }));
  const distanceAtLeastTwo = remaining.every(
    (_, i) => checks.some((row) => row[i] !== 0) || logical.every((row) => row[i] === 0),
  );
  const certificate = {
    prime: p,
    physicalInputs: remaining.length,
    logicalOutputs: k,
    remaining,
    canonicalRows: a,
    basisTransform: transform,
    checks,
    logical,
    physicalInputExponents,
    logicalCubicExponents,
    logicalNormalizationRoots,
    inputTypeClasses,
    distanceAtLeastTwo,
  };
  const digest = createHash('sha256')
    .update(JSON.stringify([r, certificate]))
    .digest('hex');
  return {
    ...certificate,
    digest,
    scope: 'exact-weighted-prime-qudit-puncture-algebra-not-circuit-fault-proof' as const,
  };
}
