import { parseBinaryRow } from './binary-linear.js';
/** Exact rational partial-transpose spectrum for independently Z-dephased
 * graph states. Local CZ removal leaves the bipartite crossing graph; its
 * connected components factor only under the declared independent noise.
 * Formula: arXiv:2612.40278v1 supplement Eq. (S1).
 */
export interface GraphDephasingNegativityRequest {
  readonly adjacency: readonly string[];
  readonly region: readonly number[];
  readonly independentZ: ReadonlyArray<{
    readonly numerator: number;
    readonly denominator: number;
  }>;
  readonly maxComponentQubits: number;
  readonly maxWork: number;
  readonly includeSpectrum?: boolean;
}
const isArray = (v: unknown): boolean => Array.isArray(v);
const bit = (i: number) => 1n << BigInt(i);
const gcd = (x: bigint, y: bigint) => {
  while (y !== 0n) [x, y] = [y, x % y];
  return x;
};
const abs = (v: bigint) => (v < 0n ? -v : v);
const fraction = (a: bigint, b: bigint) => {
  const d = gcd(a, b);
  return { numerator: (a / d).toString(), denominator: (b / d).toString() };
};
function logBig(v: bigint) {
  const sh = Math.max(0, v.toString(2).length - 53);
  return Math.log(Number(v >> BigInt(sh))) + sh * Math.LN2;
}
export function certifyGraphDephasingNegativity(r: GraphDephasingNegativityRequest) {
  const { adjacency, region, independentZ, maxComponentQubits, maxWork } = r;
  if (
    !isArray(adjacency) ||
    adjacency.length < 1 ||
    adjacency.length > 128 ||
    !isArray(region) ||
    !isArray(independentZ) ||
    independentZ.length !== adjacency.length ||
    !Number.isSafeInteger(maxComponentQubits) ||
    maxComponentQubits < 1 ||
    maxComponentQubits > 16 ||
    !Number.isSafeInteger(maxWork) ||
    maxWork < 1 ||
    maxWork > 5_000_000
  )
    throw new RangeError('Invalid bounded graph dephasing model');
  const n = adjacency.length,
    g = Array.from(adjacency, (a) => parseBinaryRow(a, n, 'adjacency'));
  const side = new Set(region);
  if (
    side.size !== region.length ||
    Array.from(region).some((i) => !Number.isSafeInteger(i) || i < 0 || i >= n)
  )
    throw new RangeError('Invalid graph cut');
  for (let i = 0; i < n; i++) {
    if ((g[i]! & bit(i)) !== 0n) throw new RangeError('Graph self-loop');
    for (let j = 0; j < i; j++)
      if (((g[i]! & bit(j)) !== 0n) !== ((g[j]! & bit(i)) !== 0n))
        throw new RangeError('Asymmetric graph adjacency');
  }
  const rates = Array.from(independentZ, (p) => {
    if (
      !Number.isSafeInteger(p.numerator) ||
      !Number.isSafeInteger(p.denominator) ||
      p.denominator < 1 ||
      p.denominator > 1_000_000 ||
      p.numerator < 0 ||
      p.numerator > p.denominator
    )
      throw new RangeError('Invalid independent Z error rate');
    return { p: BigInt(p.numerator), q: BigInt(p.denominator) };
  });
  const neighbors = Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) => j).filter(
      (j) => side.has(i) !== side.has(j) && (g[i]! & bit(j)) !== 0n,
    ),
  );
  const seen = new Set<number>(),
    components: number[][] = [];
  for (let i = 0; i < n; i++)
    if (!seen.has(i)) {
      const visit = [i];
      seen.add(i);
      for (const v of visit)
        for (const j of neighbors[v]!)
          if (!seen.has(j)) {
            seen.add(j);
            visit.push(j);
          }
      components.push(visit.sort((a, b) => a - b));
    }
  let work = 0;
  const sizes = components.map((c) => c.length);
  for (const c of components) {
    if (c.length > maxComponentQubits)
      return {
        status: 'budget-exceeded' as const,
        componentSizes: sizes,
        traceNorm: null,
        logNegativity: null,
        ppt: null,
        components: null,
      };
    // Bound Walsh additions and polynomial preparation.
    work += (1 << c.length) * (c.length * c.length + c.length + 1);
    if (work > maxWork)
      return {
        status: 'budget-exceeded' as const,
        componentSizes: sizes,
        traceNorm: null,
        logNegativity: null,
        ppt: null,
        components: null,
      };
  }
  let overallN = 1n,
    overallD = 1n;
  const reports = components.map((c) => {
    const k = c.length,
      N = 1 << k,
      edges: Array<[number, number]> = [];
    for (let i = 0; i < k; i++)
      for (let j = i + 1; j < k; j++) if (neighbors[c[i]!]!.includes(c[j]!)) edges.push([i, j]);
    const q = c.map((i) => rates[i]!.q),
      w = c.map((i) => rates[i]!.q - 2n * rates[i]!.p);
    const denominator = BigInt(N) * q.reduce((a, b) => a * b, 1n);
    const a = Array.from({ length: N }, (_, mask) => {
      let weight = 1n;
      for (let i = 0; i < k; i++) weight *= (mask & (1 << i)) !== 0 ? w[i]! : q[i]!;
      let parity = 0;
      for (const [i, j] of edges)
        if ((mask & (1 << i)) !== 0 && (mask & (1 << j)) !== 0) parity ^= 1;
      return parity === 0 ? weight : -weight;
    });
    for (let gap = 1; gap < N; gap *= 2)
      for (let i = 0; i < N; i += 2 * gap)
        for (let j = i; j < i + gap; j++) {
          const x = a[j]!,
            y = a[j + gap]!;
          a[j] = x + y;
          a[j + gap] = x - y;
        }
    if (a.reduce((s, x) => s + x, 0n) !== denominator)
      throw new Error('Partial transpose trace invariant');
    const numerator = a.reduce((s, x) => s + abs(x), 0n);
    if (numerator < denominator) throw new Error('Partial transpose trace norm invariant');
    overallN *= numerator;
    overallD *= denominator;
    const d = gcd(overallN, overallD);
    overallN /= d;
    overallD /= d;
    return {
      qubits: c,
      traceNorm: fraction(numerator, denominator),
      negativeEigenvalues: a.filter((x) => x < 0n).length,
      scaledSpectrumNumerators: r.includeSpectrum === true ? a.map(String) : null,
      spectrumDenominator: String(denominator),
    };
  });
  const diff = overallN - overallD;
  const logNegativity =
    diff === 0n
      ? 0
      : diff < overallD
        ? Math.log1p(Math.exp(logBig(diff) - logBig(overallD)))
        : logBig(overallN) - logBig(overallD);
  return {
    status: 'certified' as const,
    componentSizes: sizes,
    traceNorm: fraction(overallN, overallD),
    logNegativity,
    ppt: overallN === overallD,
    components: reports,
    evidenceScope: 'independent-Z-dephased-graph-state-partial-transpose' as const,
  };
}
