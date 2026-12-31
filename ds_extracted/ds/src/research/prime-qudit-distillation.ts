/** Bounded unweighted prime-qudit specialization of arXiv:2612.47101v1,
 * Eqs. (2)-(3). Exact classical categorical errors, ideal Clifford
 * and measurements. No claim about a large published code's threshold. */
import { createHash } from 'node:crypto';
const primes = new Set([5, 7, 11, 13, 17, 19, 23, 29, 31]);
const mod = (a: number, p: number) => ((a % p) + p) % p;
function gcd(a: bigint, b: bigint) {
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}
function ratio(n: bigint, d: bigint) {
  if (d === 0n) return null;
  const g = gcd(n, d);
  return { numerator: (n / g).toString(), denominator: (d / g).toString() };
}
export interface PrimeQuditPunctureRequest {
  readonly prime: number;
  /** Independent unpunctured triorthogonal basis. */
  readonly rows: ReadonlyArray<readonly number[]>;
  readonly punctures: readonly number[];
}
export function derivePrimeQuditPuncture(r: PrimeQuditPunctureRequest) {
  const p = r.prime,
    k = r.punctures.length,
    h = r.rows.length,
    n0 = r.rows[0]?.length ?? 0;
  if (
    !primes.has(p) ||
    h < 2 ||
    h > 16 ||
    n0 < 3 ||
    n0 > 2048 ||
    k < 1 ||
    k >= h ||
    k >= n0 ||
    r.rows.some(
      (row) =>
        row.length !== n0 || Array.from(row).some((x) => !Number.isInteger(x) || x < 0 || x >= p),
    ) ||
    new Set(r.punctures).size !== k ||
    Array.from(r.punctures).some((x) => !Number.isInteger(x) || x < 0 || x >= n0)
  )
    throw new RangeError('Invalid bounded prime qudit basis or punctures');
  // Pair/triple tests on a spanning basis certify all linear combinations.
  for (let a = 0; a < h; a++)
    for (let b = a; b < h; b++) {
      let pair = 0;
      for (let i = 0; i < n0; i++) pair = (pair + r.rows[a]![i]! * r.rows[b]![i]!) % p;
      if (pair !== 0) throw new RangeError('Basis is not pair orthogonal');
      for (let c = b; c < h; c++) {
        let triple = 0;
        for (let i = 0; i < n0; i++)
          triple = (triple + r.rows[a]![i]! * r.rows[b]![i]! * r.rows[c]![i]!) % p;
        if (triple !== 0) throw new RangeError('Basis is not triple orthogonal');
      }
    }
  const a = r.rows.map((row) => [...row]);
  const columns = [
    ...r.punctures,
    ...Array.from({ length: n0 }, (_, i) => i).filter((i) => !r.punctures.includes(i)),
  ];
  let rank = 0;
  for (const col of columns) {
    const pivot = a.findIndex((row, i) => i >= rank && row[col] !== 0);
    if (pivot < 0) {
      if (rank < k) throw new RangeError('Punctured columns are not independent');
      continue;
    }
    [a[rank], a[pivot]] = [a[pivot]!, a[rank]!];
    let inv = 1;
    while ((inv * a[rank]![col]!) % p !== 1) inv++;
    a[rank] = a[rank]!.map((v) => mod(v * inv, p));
    for (let j = 0; j < h; j++) {
      if (j === rank) continue;
      const f = a[j]![col]!;
      if (f !== 0) a[j] = a[j]!.map((v, i) => mod(v - f * a[rank]![i]!, p));
    }
    rank++;
    if (rank === h) break;
  }
  if (rank !== h) throw new RangeError('Basis rows are not independent');
  const remaining = columns.slice(k);
  const logical = a.slice(0, k).map((row) => remaining.map((i) => row[i]!));
  const checks = a.slice(k).map((row) => remaining.map((i) => row[i]!));
  // Every single-site error must be rejected or have zero logical effect
  // before labeling the construction as distance-at-least-two for Z noise.
  const distanceAtLeastTwo = remaining.every(
    (_, i) => checks.some((row) => row[i] !== 0) || logical.every((row) => row[i] === 0),
  );
  return {
    prime: p,
    logicalOutputs: k,
    physicalInputs: remaining.length,
    checks,
    logical,
    distanceAtLeastTwo,
    digest: createHash('sha256')
      .update(JSON.stringify({ p, checks, logical, remaining }))
      .digest('hex'),
    scope: 'unweighted-punctured-prime-qudit-algebra-not-circuit-fault-proof' as const,
  };
}
export interface PrimeQuditDistillationRequest {
  readonly code: PrimeQuditPunctureRequest;
  /** In each row, weights for Z^0,...,Z^(p-1), independent across sites. */
  readonly siteWeights: ReadonlyArray<readonly number[]>;
  readonly maxStates: number;
  readonly maxTransitions: number;
}
export function evaluatePrimeQuditDistillation(r: PrimeQuditDistillationRequest) {
  const c = derivePrimeQuditPuncture(r.code),
    p = c.prime,
    k = c.logicalOutputs,
    h = c.checks.length;
  if (!c.distanceAtLeastTwo) throw new RangeError('Code fails single-site Z error detection');
  if (
    c.physicalInputs > 128 ||
    r.siteWeights.length !== c.physicalInputs ||
    !Number.isSafeInteger(r.maxStates) ||
    r.maxStates < 1 ||
    r.maxStates > 262144 ||
    !Number.isSafeInteger(r.maxTransitions) ||
    r.maxTransitions < 1 ||
    r.maxTransitions > 10000000
  )
    throw new RangeError('Invalid bounded prime qudit convolution');
  const size = p ** (h + k);
  if (!Number.isSafeInteger(size) || size > r.maxStates)
    throw new RangeError('Prime qudit state budget exceeded');
  const rows = [...c.checks, ...c.logical],
    powers = Array.from({ length: h + k }, (_, i) => p ** i);
  const response = Array.from({ length: c.physicalInputs }, (_, i) =>
    Array.from({ length: p }, (_, e) => rows.map((row) => (row[i]! * e) % p)),
  );
  let masses = new Map<number, bigint>([[0, 1n]]),
    total = 1n,
    transitions = 0;
  for (const [i, raw] of r.siteWeights.entries()) {
    if (
      raw.length !== p ||
      Array.from(raw).some((x) => !Number.isSafeInteger(x) || x < 0 || x > 1_000_000)
    )
      throw new RangeError('Invalid qudit categorical mass');
    const weights = Array.from(raw, BigInt),
      den = weights.reduce((a, b) => a + b, 0n);
    if (den === 0n) throw new RangeError('Zero qudit categorical mass');
    total *= den;
    const next = new Map<number, bigint>();
    for (const [state, mass] of masses) {
      for (const [e, w] of weights.entries()) {
        if (w === 0n) continue;
        if (++transitions > r.maxTransitions)
          throw new RangeError('Prime qudit transition budget exceeded');
        let key = 0;
        for (const [j, m] of powers.entries())
          key += (((Math.floor(state / m) % p) + response[i]![e]![j]!) % p) * m;
        next.set(key, (next.get(key) ?? 0n) + mass * w);
      }
    }
    masses = next;
  }
  const synMod = p ** h,
    logicalMass = new Map<number, bigint>();
  let accepted = 0n,
    any = 0n,
    sumErrors = 0n,
    secondFactorial = 0n;
  const marginals = new Array<bigint>(k).fill(0n);
  for (const [key, m] of masses) {
    if (key % synMod !== 0) continue;
    accepted += m;
    const logicalKey = key / synMod;
    logicalMass.set(logicalKey, m);
    if (logicalKey !== 0) any += m;
    let wrong = 0;
    for (let j = 0; j < k; j++)
      if (Math.floor(logicalKey / p ** j) % p !== 0) {
        marginals[j]! += m;
        wrong++;
      }
    sumErrors += BigInt(wrong) * m;
    secondFactorial += BigInt(wrong * (wrong - 1)) * m;
  }
  if ([...masses.values()].reduce((a, b) => a + b, 0n) !== total)
    throw new Error('Prime qudit mass not conserved');
  return {
    codeDigest: c.digest,
    transitions,
    acceptance: ratio(accepted, total),
    conditionalAnyLogicalError: ratio(any, accepted),
    conditionalAverageLogicalError: ratio(sumErrors, accepted * BigInt(k)),
    conditionalMarginals: marginals.map((m) => ratio(m, accepted)),
    conditionalPairError: k > 1 ? ratio(secondFactorial, accepted * BigInt(k * (k - 1))) : null,
    acceptedLogicalMass: [...logicalMass.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([key, m]) => ({ key, mass: ratio(m, total) })),
    scope: 'exact-independent-prime-qudit-z-noise-ideal-acceptance' as const,
  };
}
