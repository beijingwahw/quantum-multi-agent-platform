import { createHash } from 'node:crypto';
import {
  integerSymmetricEigenvalueIntervals,
  SPECTRAL_INTERVAL_SCALE as S,
} from '../utils/rational-inertia.js';
/** Bounded exact-rational expectation and directed spectral interval
 * reference for paired fermions, arXiv:2612.41374v1 Eq. 40–49.
 * Particle 1|1 RDM negativity, not a mode bipartition or a Slater-rank
 * inference from a single nonzero negative eigenvalue. */
export interface PairedFermionComponent {
  readonly id: string;
  readonly probabilityNumerator: number;
  readonly probabilityDenominator: number;
  /** Pair occupation mask in adjacent ordered modes, Gaussian integer amplitude. */
  readonly amplitudes: ReadonlyArray<{
    readonly mask: number;
    readonly real: number;
    readonly imaginary: number;
  }>;
}
export interface PairedFermionNegativityRequest {
  readonly contextId: string;
  readonly pairModes: number;
  readonly occupiedPairs: number;
  readonly components: readonly PairedFermionComponent[];
  readonly maxIntegerBits: number;
}
type C = readonly [bigint, bigint];
const isArray = (v: unknown): boolean => Array.isArray(v);
const abs = (v: bigint) => (v < 0n ? -v : v);
const gcd = (a: bigint, b: bigint) => {
  a = abs(a);
  b = abs(b);
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
};
const pop = (x: number) => {
  let n = 0;
  for (let v = x; v; v &= v - 1) n++;
  return n;
};
const sqrtFloor = (x: bigint) => {
  if (x < 2n) return x;
  let y = 1n << BigInt(Math.ceil(x.toString(2).length / 2));
  for (;;) {
    const z = (y + x / y) >> 1n;
    if (z >= y) return y;
    y = z;
  }
};
export function evaluatePairedFermionNegativity(r: PairedFermionNegativityRequest) {
  const { contextId, pairModes: d, occupiedPairs: D, components, maxIntegerBits } = r,
    N = 2 * D;
  if (
    typeof contextId !== 'string' ||
    !contextId.trim() ||
    !Number.isSafeInteger(d) ||
    d < 1 ||
    d > 8 ||
    !Number.isSafeInteger(D) ||
    D < 1 ||
    D > d ||
    !isArray(components) ||
    components.length < 1 ||
    components.length > 128 ||
    !Number.isSafeInteger(maxIntegerBits) ||
    maxIntegerBits < 1 ||
    maxIntegerBits > 64
  )
    throw new RangeError('Invalid bounded paired-fermion state model');
  const check = (x: bigint) => {
    if (abs(x).toString(2).length > maxIntegerBits)
      throw new RangeError('Paired-fermion integer expectation budget exceeded');
    return x;
  };
  const ids = new Set<string>();
  let sumP = 0n,
    sumQ = 1n;
  const input = components
    .map((c) => {
      if (
        typeof c.id !== 'string' ||
        !c.id.trim() ||
        ids.has(c.id) ||
        !Number.isSafeInteger(c.probabilityNumerator) ||
        !Number.isSafeInteger(c.probabilityDenominator) ||
        c.probabilityNumerator < 0 ||
        c.probabilityDenominator < 1 ||
        c.probabilityNumerator > c.probabilityDenominator ||
        !isArray(c.amplitudes) ||
        c.amplitudes.length < 1 ||
        c.amplitudes.length > 1 << d
      )
        throw new RangeError('Invalid or duplicate paired-state component');
      ids.add(c.id);
      const p0 = BigInt(c.probabilityNumerator),
        q0 = BigInt(c.probabilityDenominator),
        g = gcd(p0, q0),
        p = p0 / g,
        q = q0 / g;
      const aliases = new Map<number, C>();
      let norm = 0n;
      for (const a of c.amplitudes) {
        if (
          !Number.isSafeInteger(a.mask) ||
          a.mask < 0 ||
          a.mask >= 1 << d ||
          pop(a.mask) !== D ||
          aliases.has(a.mask) ||
          !Number.isSafeInteger(a.real) ||
          !Number.isSafeInteger(a.imaginary) ||
          Math.abs(a.real) > 1_000_000 ||
          Math.abs(a.imaginary) > 1_000_000
        )
          throw new RangeError('Invalid paired occupation or amplitude');
        const v: C = [BigInt(a.real), BigInt(a.imaginary)];
        aliases.set(a.mask, v);
        norm += v[0] ** 2n + v[1] ** 2n;
      }
      if (norm === 0n) throw new RangeError('Zero paired-state amplitude norm');
      return { id: c.id, p, q, aliases, norm };
    })
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (const c of input) {
    const a = sumP * c.q + c.p * sumQ,
      b = sumQ * c.q,
      g = gcd(a, b);
    sumP = a / g;
    sumQ = check(b / g);
  }
  if (sumP !== sumQ) throw new RangeError('Paired-state mixture must normalize exactly');
  let den = 1n;
  for (const c of input)
    if (c.p !== 0n) {
      const b = c.q * c.norm;
      den = check((den / gcd(den, b)) * b);
    }
  const occupation = Array.from({ length: d }, () => Array<bigint>(d).fill(0n)),
    transferR = occupation.map((a) => a.slice()),
    transferI = occupation.map((a) => a.slice());
  for (const c of input) {
    if (c.p === 0n) continue;
    const scale = c.p * (den / (c.q * c.norm));
    for (const [mask, a] of c.aliases) {
      const mass = scale * (a[0] ** 2n + a[1] ** 2n);
      for (let i = 0; i < d; i++)
        if (mask & (1 << i)) {
          for (let j = 0; j < d; j++) {
            if (mask & (1 << j)) occupation[i]![j]! += mass;
            if (i === j) {
              transferR[i]![j]! += mass;
              continue;
            }
            if (mask & (1 << j)) continue;
            const b = c.aliases.get(mask ^ (1 << i) ^ (1 << j)) ?? [0n, 0n];
            // <S_j^+ S_i^-> = conjugate(target) * source in the paired basis.
            transferR[i]![j]! += scale * (b[0] * a[0] + b[1] * a[1]);
            transferI[i]![j]! += scale * (b[0] * a[1] - b[1] * a[0]);
          }
        }
    }
  }
  let total = 0n;
  for (let i = 0; i < d; i++) {
    total += occupation[i]![i]!;
    for (let j = 0; j < d; j++)
      if (
        occupation[i]![j] !== occupation[j]![i] ||
        transferR[i]![j] !== transferR[j]![i] ||
        transferI[i]![j] !== -transferI[j]![i]!
      )
        throw new Error('Paired RDM Hermiticity invariant');
  }
  if (total !== BigInt(D) * den) throw new Error('Paired occupation normalization failed');
  const collective = occupation.map((row, i) =>
    row.map((x, j) => 2n * x - (i === j ? occupation[i]![i]! : 0n)),
  );
  const intervals = integerSymmetricEigenvalueIntervals(collective);
  let collectiveLo = 0n,
    collectiveHi = 0n,
    transferLo = 0n,
    transferHi = 0n;
  for (const e of intervals) {
    if (e.upper < 0n) collectiveLo -= e.upper;
    if (e.lower < 0n) collectiveHi -= e.lower;
  }
  for (let i = 0; i < d; i++)
    for (let j = i + 1; j < d; j++) {
      const square = transferR[i]![j]! ** 2n + transferI[i]![j]! ** 2n,
        z = square * S * S,
        lo = sqrtFloor(z),
        hi = lo * lo === z ? lo : lo + 1n,
        occ = occupation[i]![j]! * S;
      if (lo > occ) transferLo += lo - occ;
      if (hi > occ) transferHi += hi - occ;
    }
  const binom = BigInt((N * (N - 1)) / 2),
    denom = 2n * den * S * binom,
    base = BigInt(D) * den * S;
  const lower = base + collectiveLo + 4n * transferLo,
    upper = base + collectiveHi + 4n * transferHi;
  const pairedBoundDen = 2n * BigInt(Math.min(d + 1, N) - 1);
  if (upper * pairedBoundDen < denom || lower > upper)
    throw new Error('Paired negativity spectral bound invariant');
  // For a declared pure paired state the one-body particle RDM is diagonal:
  // each occupation weight occurs twice and is normalized by N. This
  // is the *full* 1|(N-1) negativity of Theorem 2, not the 2-RDM quantity.
  let pureFullParticleNegativity: null | {
    lowerNumerator: string;
    upperNumerator: string;
    denominator: string;
    slaterBeyondMinimum: boolean;
  } = null;
  if (input.filter((c) => c.p !== 0n).length === 1) {
    let rootsLo = 0n,
      rootsHi = 0n;
    const q = den * BigInt(N);
    for (let i = 0; i < d; i++) {
      const z = occupation[i]![i]! * S * S,
        floor = sqrtFloor(z / q),
        ceil = floor * floor * q === z ? floor : floor + 1n;
      rootsLo += 2n * floor;
      rootsHi += 2n * ceil;
    }
    const pLo = rootsLo * rootsLo - S * S,
      pHi = rootsHi * rootsHi - S * S,
      pDen = 2n * S * S;
    pureFullParticleNegativity = {
      lowerNumerator: pLo.toString(),
      upperNumerator: pHi.toString(),
      denominator: pDen.toString(),
      slaterBeyondMinimum: pLo * 2n > BigInt(N - 1) * pDen,
    };
  }
  const contextDigest = createHash('sha256')
    .update(
      JSON.stringify([
        contextId,
        d,
        D,
        input.map((c) => [
          c.id,
          c.p.toString(),
          c.q.toString(),
          [...c.aliases.entries()].sort(([a], [b]) => a - b).map(([k, v]) => [k, ...v.map(String)]),
        ]),
      ]),
    )
    .digest('hex');
  return {
    contextDigest,
    particles: N,
    pairModes: d,
    expectationDenominator: den.toString(),
    occupationNumerators: occupation.map((a) => a.map(String)),
    pairTransferRealNumerators: transferR.map((a) => a.map(String)),
    pairTransferImaginaryNumerators: transferI.map((a) => a.map(String)),
    negativityInterval: {
      lowerNumerator: lower.toString(),
      upperNumerator: upper.toString(),
      denominator: denom.toString(),
    },
    pureFullParticleNegativity,
    slaterMixturesExcluded: lower * BigInt(N) > denom,
    slaterMixtureNegativityUpper: { numerator: '1', denominator: String(N) },
    scope: 'paired-fermion-particle-1-plus-1-RDM-directed-interval' as const,
  };
}
