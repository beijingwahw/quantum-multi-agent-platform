import { createHash } from 'node:crypto';
/** Complete sparse declaration of two Hermitian/symmetric derivative blocks
 * in a stable quasiparticle basis. Missing entries are declared zero.
 * Does not diagonalize or certify stability of an external Hamiltonian. */
export interface BogoliubovGeometryRequest {
  readonly contextId: string;
  readonly energies: readonly number[];
  readonly energyDenominator: number;
  readonly couplingDenominator: number;
  readonly mode: number;
  readonly occupations: readonly number[];
  readonly transitions: ReadonlyArray<{
    readonly sector: 'number' | 'pair';
    readonly first: number;
    readonly second: number;
    readonly mu: readonly [number, number];
    readonly nu: readonly [number, number];
  }>;
  readonly maxIntegerBits: number;
}
type C = readonly [bigint, bigint];
type Gram = [bigint, bigint, bigint, bigint]; // xx, xy.real, yy, xy.imag
const zero = (): Gram => [0n, 0n, 0n, 0n];
const abs = (x: bigint) => (x < 0n ? -x : x);
const gcd = (a: bigint, b: bigint) => {
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
};
const isArray = (x: unknown): boolean => Array.isArray(x);
function add(a: Gram, b: Gram, k = 1n): Gram {
  return [a[0] + k * b[0], a[1] + k * b[1], a[2] + k * b[2], a[3] + k * b[3]];
}
function gram(a: C, b: C): Gram {
  return [
    a[0] ** 2n + a[1] ** 2n,
    a[0] * b[0] + a[1] * b[1],
    b[0] ** 2n + b[1] ** 2n,
    a[1] * b[0] - a[0] * b[1],
  ];
}
function det(a: Gram) {
  return a[0] * a[2] - a[1] * a[1];
}
export function evaluateBogoliubovPositiveGeometry(r: BogoliubovGeometryRequest) {
  const {
    contextId,
    energies,
    energyDenominator: ed,
    couplingDenominator: cd,
    mode,
    occupations,
    transitions,
    maxIntegerBits,
  } = r;
  const pos = (x: number) => Number.isSafeInteger(x) && x > 0,
    nonneg = (x: number) => Number.isSafeInteger(x) && x >= 0;
  if (
    typeof contextId !== 'string' ||
    !contextId.trim() ||
    !isArray(energies) ||
    energies.length < 1 ||
    energies.length > 16 ||
    !Array.from(energies).every(pos) ||
    new Set(energies).size !== energies.length ||
    !pos(ed) ||
    !pos(cd) ||
    !nonneg(mode) ||
    mode >= energies.length ||
    !isArray(occupations) ||
    occupations.length !== energies.length ||
    !Array.from(occupations).every(nonneg) ||
    !isArray(transitions) ||
    transitions.length > 256 ||
    !pos(maxIntegerBits) ||
    maxIntegerBits > 4096
  )
    throw new RangeError('Invalid stable quasiparticle declaration');
  const check = (x: bigint) => {
    if (abs(x).toString(2).length > maxIntegerBits)
      throw new RangeError('Bogoliubov integer budget exceeded');
    return x;
  };
  const n = energies.length,
    E = Array.from(energies, BigInt),
    occ = Array.from(occupations, BigInt);
  const pair = (z: readonly [number, number]) => {
    const raw: unknown = z;
    if (!Array.isArray(raw) || raw.length !== 2 || !Array.from(z).every(Number.isSafeInteger))
      throw new RangeError('Invalid complex derivative coefficient');
    return [z[0], z[1]] as const;
  };
  const entries = Array.from(transitions, (t) => {
    const raw: unknown = t;
    if (raw === null || typeof raw !== 'object')
      throw new RangeError('Invalid derivative transition');
    const sector: unknown = t.sector;
    if (
      (sector !== 'number' && sector !== 'pair') ||
      !nonneg(t.first) ||
      !nonneg(t.second) ||
      t.first >= n ||
      t.second >= n ||
      t.first > t.second ||
      (sector === 'number' && t.first === t.second)
    )
      throw new RangeError('Invalid canonical derivative transition');
    const gap = sector === 'number' ? abs(E[t.first]! - E[t.second]!) : E[t.first]! + E[t.second]!;
    return { sector, first: t.first, second: t.second, mu: pair(t.mu), nu: pair(t.nu), gap };
  }).sort((a, b) => a.sector.localeCompare(b.sector) || a.first - b.first || a.second - b.second);
  if (new Set(entries.map((t) => `${t.sector}:${t.first}:${t.second}`)).size !== entries.length)
    throw new RangeError('Duplicate derivative transition');
  let commonGap = 1n;
  for (const t of entries) commonGap = check((commonGap / gcd(commonGap, t.gap)) * t.gap);
  const denom = check(commonGap * BigInt(cd)),
    square = check(denom * denom),
    mbDen = check(4n * square);
  let plus = zero(),
    minusMagnitude = zero(),
    manyBody4 = zero(),
    vacuum4 = zero(),
    single4 = zero();
  const contribute = (a: Gram, b: Gram, k: bigint) => add(a, b, k).map(check) as Gram;
  for (const t of entries) {
    const scale = check(BigInt(ed) * (commonGap / t.gap));
    const a: C = [check(BigInt(t.mu[0]) * scale), check(BigInt(t.mu[1]) * scale)],
      b: C = [check(BigInt(t.nu[0]) * scale), check(BigInt(t.nu[1]) * scale)];
    const g = gram(a, b).map(check) as Gram;
    const real: Gram = [g[0], g[1], g[2], 0n];
    const i = t.first,
      j = t.second,
      x = occ[i]!,
      y = occ[j]!;
    const singleI = i === mode ? 1n : 0n,
      singleJ = j === mode ? 1n : 0n;
    if (t.sector === 'number') {
      if (i === mode) plus = contribute(plus, g, 1n);
      if (j === mode) plus = contribute(plus, [g[0], g[1], g[2], -g[3]], 1n);
      manyBody4 = contribute(manyBody4, real, 4n * ((x + 1n) * y + (y + 1n) * x));
      single4 = contribute(
        single4,
        real,
        4n * ((singleI + 1n) * singleJ + (singleJ + 1n) * singleI),
      );
    } else {
      if (i === mode || j === mode) minusMagnitude = contribute(minusMagnitude, g, 1n);
      const weight4 = (a: bigint, b: bigint) =>
        i === j ? (a + 1n) * (a + 2n) + a * (a - 1n) : 4n * ((a + 1n) * (b + 1n) + a * b);
      manyBody4 = contribute(manyBody4, real, weight4(x, y));
      vacuum4 = contribute(vacuum4, real, weight4(0n, 0n));
      single4 = contribute(single4, real, weight4(singleI, singleJ));
    }
  }
  const symplectic = add(plus, minusMagnitude, -1n).map(check) as Gram,
    positive = add(plus, minusMagnitude).map(check) as Gram;
  const delta4 = add(single4, vacuum4, -1n);
  if ([0, 1, 2].some((i) => delta4[i] !== 4n * positive[i]!))
    throw new Error('Vacuum-subtracted metric identity failed');
  const determinantDenominator = check(square * square);
  const dp = check(det(plus)),
    dm = check(det(minusMagnitude)),
    dpos = check(det(positive)),
    ds = check(det(symplectic));
  const curvature = -2n * symplectic[3],
    curvatureSquare = curvature * curvature;
  if (
    dp < plus[3] ** 2n ||
    dm < minusMagnitude[3] ** 2n ||
    curvatureSquare > 4n * dpos ||
    4n * dpos > (positive[0] + positive[2]) ** 2n
  )
    throw new Error('Sector curvature invariant failed');
  const metric = (g: Gram, d: bigint) => ({
    xxNumerator: g[0].toString(),
    xyNumerator: g[1].toString(),
    yyNumerator: g[2].toString(),
    denominator: d.toString(),
  });
  const sector = (g: Gram) => ({
    ...metric(g, square),
    imaginaryXYNumerator: g[3].toString(),
    determinantNumerator: det(g).toString(),
    determinantDenominator: determinantDenominator.toString(),
  });
  return {
    contextDigest: createHash('sha256')
      .update(
        JSON.stringify({
          contextId,
          energies,
          ed,
          cd,
          mode,
          occupations,
          entries: entries.map(({ gap: _, ...t }) => t),
        }),
      )
      .digest('hex'),
    positiveNormSector: sector(plus),
    negativeNormSectorMagnitude: sector(minusMagnitude),
    symplecticTensor: sector(symplectic),
    positiveMetric: metric(positive, square),
    symplecticMetricPsd: symplectic[0] >= 0n && symplectic[2] >= 0n && ds >= 0n,
    symplecticCurvature: { numerator: curvature.toString(), denominator: square.toString() },
    positiveMetricTraceBound: {
      numerator: (positive[0] + positive[2]).toString(),
      denominator: square.toString(),
    },
    vacuumMetric: metric(vacuum4, mbDen),
    singleModeMetric: metric(single4, mbDen),
    vacuumSubtractedMetric: metric(delta4, mbDen),
    manyBodyMetric: metric(manyBody4, mbDen),
  };
}
