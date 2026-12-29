import { createHash } from 'node:crypto';
/** Exact finite number-conserving pure Gaussian replica expectation
 * arXiv:2612.39863v1 Eq. 10–15. Integer-complex Bareiss determinant.
 * No topological or infinite-volume inference from a finite state. */
export interface GaussianReplicaExpectationRequest {
  readonly contextId: string;
  readonly projectorRealNumerators: ReadonlyArray<readonly number[]>;
  readonly projectorImagNumerators: ReadonlyArray<readonly number[]>;
  readonly projectorDenominator: number;
  readonly siteRegions: ReadonlyArray<0 | 1 | 2 | 3>;
  readonly regionalPermutations: readonly [readonly number[], readonly number[], readonly number[]];
  readonly maxIntegerBits: number;
}
type C = readonly [bigint, bigint];
const Z: C = [0n, 0n],
  I: C = [1n, 0n];
const isArray = (x: unknown): boolean => Array.isArray(x);
const add = (a: C, b: C): C => [a[0] + b[0], a[1] + b[1]];
const neg = (a: C): C => [-a[0], -a[1]];
const sub = (a: C, b: C) => add(a, neg(b));
const mul = (a: C, b: C): C => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];
const conj = (a: C): C => [a[0], -a[1]];
const scale = (a: C, k: bigint): C => [a[0] * k, a[1] * k];
const eq = (a: C, b: C) => a[0] === b[0] && a[1] === b[1];
const norm = (a: C) => a[0] * a[0] + a[1] * a[1];
const abs = (v: bigint) => (v < 0n ? -v : v);
function gcd(a: bigint, b: bigint) {
  a = abs(a);
  b = abs(b);
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}
export function evaluateGaussianReplicaExpectation(r: GaussianReplicaExpectationRequest) {
  const {
    contextId,
    projectorRealNumerators: R,
    projectorImagNumerators: J,
    projectorDenominator: d,
    siteRegions,
    regionalPermutations,
    maxIntegerBits: bits,
  } = r;
  if (
    typeof contextId !== 'string' ||
    !contextId.trim() ||
    !Number.isSafeInteger(d) ||
    d <= 0 ||
    !Number.isSafeInteger(bits) ||
    bits < 16 ||
    bits > 65536 ||
    !isArray(R) ||
    !isArray(J) ||
    !isArray(siteRegions) ||
    !isArray(regionalPermutations) ||
    Array.from(regionalPermutations).length !== 3
  )
    throw new RangeError('Invalid bounded replica expectation');
  const sites = R.length,
    reps = regionalPermutations[0].length,
    n = sites * reps;
  if (
    sites < 1 ||
    reps < 1 ||
    n > 48 ||
    J.length !== sites ||
    siteRegions.length !== sites ||
    !Array.from(siteRegions).every((x) => Number.isSafeInteger(x) && x >= 0 && x <= 3)
  )
    throw new RangeError('Invalid replica matrix dimensions or regions');
  const D = BigInt(d),
    D2 = D * D;
  const real = Array.from(R, (row) => {
    if (!isArray(row) || row.length !== sites || !Array.from(row).every(Number.isSafeInteger))
      throw new RangeError('Malformed projector row');
    return Array.from(row, BigInt);
  });
  const imag = Array.from(J, (row) => {
    if (!isArray(row) || row.length !== sites || !Array.from(row).every(Number.isSafeInteger))
      throw new RangeError('Malformed projector row');
    return Array.from(row, BigInt);
  });
  const P = real.map((row, i) => row.map((x, j) => [x, imag[i]![j]!] as C));
  const check = (c: C) => {
    if (c.some((v) => abs(v).toString(2).length > bits))
      throw new RangeError('Replica determinant integer budget exceeded');
    return c;
  };
  for (let i = 0; i < sites; i++)
    for (let j = 0; j < sites; j++)
      if (!eq(P[i]![j]!, conj(P[j]![i]!)))
        throw new RangeError('Replica projector must be Hermitian');
  for (let i = 0; i < sites; i++)
    for (let j = 0; j < sites; j++) {
      let c = Z;
      for (let k = 0; k < sites; k++) c = check(add(c, mul(P[i]![k]!, P[k]![j]!)));
      if (!eq(c, scale(P[i]![j]!, D)))
        throw new RangeError('Replica projector must be exactly idempotent');
    }
  const perms = Array.from(regionalPermutations, (p) => {
    if (
      !isArray(p) ||
      p.length !== reps ||
      !Array.from(p).every((v) => Number.isSafeInteger(v) && v !== 0 && Math.abs(v) <= reps) ||
      new Set(p.map(Math.abs)).size !== reps
    )
      throw new RangeError('Invalid signed replica permutation');
    return Array.from(p);
  });
  perms.push(Array.from({ length: reps }, (_, i) => i + 1));
  const A: C[][] = Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) => {
      const si = Math.floor(i / reps),
        sj = Math.floor(j / reps),
        ri = i % reps,
        rj = j % reps;
      let v = i === j ? scale(I, D2) : Z;
      if (ri === rj) v = sub(v, scale(P[si]![sj]!, D));
      for (let k = 0; k < sites; k++) {
        const g = perms[siteRegions[k]!]![rj]!;
        if (Math.abs(g) - 1 === ri)
          v = check(add(v, scale(mul(P[si]![k]!, P[k]![sj]!), BigInt(Math.sign(g)))));
      }
      return check(v);
    }),
  );
  const divide = (a: C, b: C) => {
    const den = norm(b),
      q = mul(a, conj(b));
    if (den === 0n || q[0] % den !== 0n || q[1] % den !== 0n)
      throw new Error('Non-exact Gaussian Bareiss division');
    return check([q[0] / den, q[1] / den]);
  };
  let previous = I,
    sign = 1n,
    singular = false;
  for (let k = 0; k < n - 1; k++) {
    let pivot = k;
    while (pivot < n && eq(A[pivot]![k]!, Z)) pivot++;
    if (pivot === n) {
      singular = true;
      break;
    }
    if (pivot !== k) {
      [A[k], A[pivot]] = [A[pivot]!, A[k]!];
      sign = -sign;
    }
    const p = A[k]![k]!;
    for (let i = k + 1; i < n; i++) {
      for (let j = k + 1; j < n; j++)
        A[i]![j] = divide(check(sub(mul(p, A[i]![j]!), mul(A[i]![k]!, A[k]![j]!))), previous);
      A[i]![k] = Z;
    }
    previous = p;
  }
  const value = singular ? Z : scale(A[n - 1]![n - 1]!, sign),
    den = D2 ** BigInt(n);
  if (den.toString(2).length > bits)
    throw new RangeError('Replica determinant denominator budget exceeded');
  if (norm(value) > den * den) throw new Error('Replica unitary expectation magnitude exceeds one');
  const common = gcd(gcd(value[0], value[1]), den);
  const realN = value[0] / common,
    imagN = value[1] / common,
    denom = den / common;
  const modN = norm([realN, imagN]),
    modD = denom * denom,
    modG = gcd(modN, modD);
  return {
    contextDigest: createHash('sha256')
      .update(JSON.stringify({ contextId, R, J, d, siteRegions, regionalPermutations }))
      .digest('hex'),
    sites,
    replicas: reps,
    determinantDimension: n,
    expectation: {
      realNumerator: realN.toString(),
      imagNumerator: imagN.toString(),
      denominator: denom.toString(),
    },
    magnitudeSquared: {
      numerator: (modN / modG).toString(),
      denominator: (modD / modG).toString(),
    },
    phaseDefined: !eq(value, Z),
    scope: 'finite-number-conserving-pure-gaussian' as const,
  };
}
