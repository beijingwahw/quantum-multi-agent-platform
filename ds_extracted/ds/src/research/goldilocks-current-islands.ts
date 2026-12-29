import { createHash } from 'node:crypto';
/** Exact odd-prime-power current-island certificate, arXiv:2612.40850v1
 * Eqs. 26–29. Symmetry premise is two-site translation, not an inferred
 * property of an arbitrary circuit. */
export interface GoldilocksIslandRequest {
  readonly contextId: string;
  readonly ringQubits: number;
  readonly currentDistance: number;
}
export interface GoldilocksFockState {
  readonly grid: 'integer-odd-parity' | 'half-integer-even-parity';
  readonly occupiedModes: readonly number[];
}
function gcd(a: number, b: number) {
  while (b !== 0) [a, b] = [b, a % b];
  return a;
}
const mod = (a: number, b: number) => ((a % b) + b) % b;
function parameters(r: GoldilocksIslandRequest) {
  const n = r.ringQubits,
    d = r.currentDistance;
  if (
    typeof r.contextId !== 'string' ||
    !r.contextId.trim() ||
    !Number.isSafeInteger(n) ||
    n < 4 ||
    n > 4096 ||
    n % 2 !== 0 ||
    !Number.isSafeInteger(d) ||
    d < 2 ||
    d >= n ||
    d % 2 !== 0
  )
    throw new RangeError('Invalid bounded even-current ring');
  const g = gcd(n, d),
    m = n / g,
    k = d / g;
  let prime: number | null = null,
    exponent = 0;
  for (let p = 2; p <= m; p++)
    if (m % p === 0) {
      prime = p;
      let a = m;
      while (a % p === 0) {
        a /= p;
        exponent++;
      }
      if (a !== 1 || p === 2) prime = null;
      break;
    }
  return { n, d, g, m, k, prime, exponent };
}
export function certifyGoldilocksCurrentIslands(r: GoldilocksIslandRequest) {
  const { n, g, m, k, prime, exponent } = parameters(r);
  const common = {
    contextDigest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
    gcd: g,
    reducedRing: m,
    reducedDistance: k,
    scope: 'two-site-translation-conditional-current-island' as const,
    hardwareAdvantageClaimAllowed: false as const,
  };
  if (prime === null)
    return {
      ...common,
      status: 'odd-prime-power-criterion-unavailable' as const,
      prime: null,
      primeExponent: null,
      translationPower: null,
      islands: null,
    };
  const p = BigInt(prime),
    full = 1n << BigInt(n),
    fixed = 1n << BigInt(n / prime),
    zero = (full + (p - 1n) * fixed) / p,
    nonzero = (full - fixed) / p,
    fold = k % 2 !== 0,
    h = k * (n / prime);
  if (h % 2 !== 0 || gcd(n, h) !== n / prime || zero + (p - 1n) * nonzero !== full)
    throw new Error('Island translation dimension identity failed');
  const islands = Array.from({ length: fold ? (prime + 1) / 2 : prime }, (_, i) => ({
    label: i,
    residues: fold && i !== 0 ? [i, prime - i] : [i],
    dimension: (i === 0 ? zero : fold ? 2n * nonzero : nonzero).toString(),
  }));
  if (islands.reduce((s, x) => s + BigInt(x.dimension), 0n) !== full)
    throw new Error('Island dimension conservation failed');
  return {
    ...common,
    status: 'translation-islands-certified' as const,
    prime,
    primeExponent: exponent,
    translationPower: h,
    islands,
    fullDimension: full.toString(),
    parityChangingFold: fold,
  };
}
/** Exact current eigenvalue signature in the cyclotomic quotient, avoiding
 * floating-point collisions in sums of sine values. */
export function classifyGoldilocksCurrentState(r: GoldilocksIslandRequest, s: GoldilocksFockState) {
  const { n, m, k, prime } = parameters(r);
  if (prime === null) throw new RangeError('Current island criterion unavailable');
  const grid: unknown = s.grid;
  if (
    (grid !== 'integer-odd-parity' && grid !== 'half-integer-even-parity') ||
    !Array.isArray(s.occupiedModes) ||
    s.occupiedModes.length > n ||
    !Array.from(s.occupiedModes).every((v) => Number.isSafeInteger(v) && v >= 0 && v < n) ||
    new Set(s.occupiedModes).size !== s.occupiedModes.length ||
    s.occupiedModes.length % 2 !== (grid === 'integer-odd-parity' ? 1 : 0)
  )
    throw new RangeError('Invalid parity-sector Fock occupation');
  const coefficients = Array<number>(m).fill(0);
  let checksum = 0;
  for (const j of s.occupiedModes) {
    const rho =
      grid === 'integer-odd-parity'
        ? mod(j * k, m)
        : k % 2 === 0
          ? mod(((2 * j + 1) * k) / 2, m)
          : mod((m - (2 * j + 1) * k) / 2, m);
    coefficients[rho]!++;
    coefficients[mod(-rho, m)]!--;
    checksum = mod(checksum + rho, prime);
  }
  // Phi_{p^b}(x)=1+x^{p^(b-1)}+...+x^{(p-1)p^(b-1)}.
  const stride = m / prime,
    degree = m - stride;
  for (let i = m - 1; i >= degree; i--) {
    const v = coefficients[i]!;
    if (v === 0) continue;
    for (let j = 0; j < prime; j++) coefficients[i - degree + j * stride]! -= v;
  }
  const signature = coefficients.slice(0, degree);
  // Derivative at one modulo p is unchanged by the cyclotomic relation.
  const residue = mod((signature.reduce((s, v, i) => s + v * i, 0) * (prime + 1)) / 2, prime);
  if (residue !== checksum) throw new Error('Cyclotomic current label mismatch');
  const label = k % 2 === 0 ? checksum : Math.min(checksum, prime - checksum);
  return {
    currentSignature: signature,
    checksum,
    islandLabel: label,
    grid: s.grid,
    scope: 'exact-declared-cyclotomic-current-signature' as const,
  };
}
