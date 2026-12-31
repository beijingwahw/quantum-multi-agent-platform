import { parseBinaryRow } from './binary-linear.js';

/** Exact bounded full joint Z-error partial transpose for a graph state.
 * Unlike independent dephasing, crossing components cannot be factored if
 * the errors correlate them. Related to arXiv:2612.40278v1 supplement Eq. S1.
 */
export interface GraphCorrelatedNegativityRequest {
  readonly adjacency: readonly string[];
  readonly region: readonly number[];
  readonly denominator: string;
  readonly categories: ReadonlyArray<{ readonly mask: string; readonly weight: string }>;
  readonly maxWork: number;
  readonly includeSpectrum?: boolean;
}
const isArray = (v: unknown): boolean => Array.isArray(v);
const gcd = (a: bigint, b: bigint) => {
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
};
const fraction = (a: bigint, b: bigint) => {
  const d = gcd(a, b);
  return { numerator: String(a / d), denominator: String(b / d) };
};
const integer = (s: string) => {
  if (typeof s !== 'string' || s.length > 308 || !/^(0|[1-9][0-9]*)$/.test(s))
    throw new RangeError('Invalid bounded joint error weight');
  return BigInt(s);
};
const popParity = (x: number) => {
  let v = x;
  v ^= v >>> 16;
  v ^= v >>> 8;
  v ^= v >>> 4;
  v &= 15;
  return (0x6996 >>> v) & 1;
};
const logBig = (x: bigint) => {
  const shift = Math.max(0, x.toString(2).length - 53);
  return Math.log(Number(x >> BigInt(shift))) + shift * Math.LN2;
};
export function certifyGraphCorrelatedNegativity(r: GraphCorrelatedNegativityRequest) {
  const { adjacency, region, categories, maxWork } = r;
  if (
    !isArray(adjacency) ||
    adjacency.length < 1 ||
    adjacency.length > 16 ||
    !isArray(region) ||
    !isArray(categories) ||
    categories.length < 1 ||
    categories.length > 65536 ||
    !Number.isSafeInteger(maxWork) ||
    maxWork < 1 ||
    maxWork > 5_000_000
  )
    throw new RangeError('Invalid joint graph-state domain');
  const n = adjacency.length,
    N = 1 << n,
    D = integer(r.denominator),
    side = new Set(region);
  if (
    D === 0n ||
    side.size !== region.length ||
    Array.from(region).some((q) => !Number.isSafeInteger(q) || q < 0 || q >= n)
  )
    throw new RangeError('Invalid joint graph denominator or cut');
  const g = Array.from(adjacency, (a) => Number(parseBinaryRow(a, n, 'adjacency')));
  for (let i = 0; i < n; i++) {
    if ((g[i]! & (1 << i)) !== 0) throw new RangeError('Graph self-loop');
    for (let j = 0; j < i; j++)
      if (((g[i]! & (1 << j)) !== 0) !== ((g[j]! & (1 << i)) !== 0))
        throw new RangeError('Asymmetric graph adjacency');
  }
  if (N * (3 * n + 4) + categories.length * n > maxWork)
    return {
      status: 'budget-exceeded' as const,
      traceNorm: null,
      logNegativity: null,
      ppt: null,
      siteMarginals: null,
      spectrum: null,
    };
  const mass = new Array<bigint>(N).fill(0n),
    marg = new Array<bigint>(n).fill(0n),
    seen = new Set<number>();
  let sum = 0n;
  for (const c of categories) {
    const mask = Number(parseBinaryRow(c.mask, n, 'joint error')),
      w = integer(c.weight);
    if (seen.has(mask)) throw new RangeError('Duplicate joint error label');
    seen.add(mask);
    mass[mask] = w;
    sum += w;
    for (let j = 0; j < n; j++) if ((mask & (1 << j)) !== 0) marg[j]! += w;
  }
  if (sum !== D) throw new RangeError('Joint error probabilities do not normalize exactly');
  function walsh(a: bigint[]) {
    for (let k = 1; k < N; k *= 2)
      for (let i = 0; i < N; i += 2 * k)
        for (let j = i; j < i + k; j++) {
          const x = a[j]!,
            y = a[j + k]!;
          a[j] = x + y;
          a[j + k] = x - y;
        }
  }
  walsh(mass);
  const right = Array.from({ length: n }, (_, i) => i)
    .filter((i) => !side.has(i))
    .reduce((mask, i) => mask | (1 << i), 0);
  const cross = Array.from(side, (i) => ({ bit: 1 << i, neighbors: g[i]! & right }));
  for (let x = 0; x < N; x++) {
    let p = 0;
    for (const c of cross) if ((x & c.bit) !== 0) p ^= popParity(x & c.neighbors);
    if (p === 1) mass[x] = -mass[x]!;
  }
  walsh(mass);
  const denominator = D * BigInt(N),
    trace = mass.reduce((s, v) => s + v, 0n);
  if (trace !== denominator) throw new Error('Joint graph partial transpose trace invariant');
  const numerator = mass.reduce((s, v) => s + (v < 0n ? -v : v), 0n);
  if (numerator < denominator) throw new Error('Joint graph trace norm invariant');
  const diff = numerator - denominator,
    logNegativity =
      diff === 0n
        ? 0
        : diff < denominator
          ? Math.log1p(Math.exp(logBig(diff) - logBig(denominator)))
          : logBig(numerator) - logBig(denominator);
  return {
    status: 'certified' as const,
    traceNorm: fraction(numerator, denominator),
    logNegativity,
    ppt: diff === 0n,
    siteMarginals: marg.map((x) => fraction(x, D)),
    spectrum:
      r.includeSpectrum === true
        ? { numerators: mass.map(String), denominator: String(denominator) }
        : null,
    evidenceScope: 'full-joint-Z-dephased-graph-state-partial-transpose' as const,
  };
}

/** A graph-state stabilizer maps each Pauli X mask to Z on its neighbor
 * parity. Global Pauli phases disappear in a classical mixture; distinct
 * physical Pauli errors may yield the same effective graph-basis error.
 */
export function certifyGraphPauliNegativity(
  r: Omit<GraphCorrelatedNegativityRequest, 'categories'> & {
    readonly pauliCategories: ReadonlyArray<{
      readonly x: string;
      readonly z: string;
      readonly weight: string;
    }>;
  },
) {
  const { adjacency, pauliCategories } = r,
    n = adjacency.length;
  if (
    !isArray(adjacency) ||
    n < 1 ||
    n > 16 ||
    !isArray(pauliCategories) ||
    pauliCategories.length < 1 ||
    pauliCategories.length > 65536
  )
    throw new RangeError('Invalid graph Pauli mixture');
  const g = adjacency.map((a) => parseBinaryRow(a, n, 'adjacency')),
    group = new Map<bigint, bigint>();
  let used = 0;
  for (const c of pauliCategories) {
    const x = parseBinaryRow(c.x, n, 'Pauli X'),
      z = parseBinaryRow(c.z, n, 'Pauli Z'),
      w = integer(c.weight);
    used += n;
    if (used >= r.maxWork)
      return {
        physicalCategories: pauliCategories.length,
        effectiveCategories: null,
        certificate: {
          status: 'budget-exceeded' as const,
          traceNorm: null,
          logNegativity: null,
          ppt: null,
          siteMarginals: null,
          spectrum: null,
        },
      };
    let error = z;
    for (let i = 0; i < n; i++) if ((x & (1n << BigInt(i))) !== 0n) error ^= g[i]!;
    group.set(error, (group.get(error) ?? 0n) + w);
  }
  const categories = [...group].map(([mask, w]) => ({
    mask: Array.from({ length: n }, (_, i) => String((mask >> BigInt(i)) & 1n)).join(''),
    weight: String(w),
  }));
  return {
    physicalCategories: pauliCategories.length,
    effectiveCategories: categories.length,
    certificate: certifyGraphCorrelatedNegativity({ ...r, categories, maxWork: r.maxWork - used }),
  };
}
