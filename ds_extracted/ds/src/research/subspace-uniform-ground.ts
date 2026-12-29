import type { SubspaceModel } from '../core/subspace-optimizer.js';
export interface UniformMixerGroundCertificate {
  readonly dimension: number;
  readonly mixerGroups: number;
  readonly commonAdjacencyUniformEigenstate: boolean;
  readonly adjacencyUniformGroundState: boolean;
  readonly uniqueAdjacencyUniformGroundState: boolean;
  readonly connectedComponents: number;
  readonly minWeightedDegree: number;
  readonly maxWeightedDegree: number;
  /** Exact ||(A - <A>)u||² = numerator / dimension² for normalized uniform u. */
  readonly residualSquaredNumerator: string;
  readonly residualSquaredDenominator: string;
  readonly irregularDegreeWitness: readonly [number, number] | null;
  readonly totalAdjacencyGroundEnergy: number | null;
  readonly laplacianUniformGroundState: true;
  readonly laplacianGroundMultiplicity: number;
  /** Connected graphs with at least two vertices; bound is not the exact gap. */
  readonly laplacianGapLowerBound: { readonly numerator: '2'; readonly denominator: string } | null;
  readonly exactSpectralGapCertified: false;
}
/** Certifies when uniform is actually a ground state of the negative sum
 * of the declared clique adjacency mixers. Each fiber contributes k-1 to
 * every member degree; overlapping groups contribute additively. The row
 * sum criterion and Perron-Frobenius are exact without forming a dense A.
 * The certificate is about the supplied fiber census, not its compilation. */
export function certifySubspaceUniformGround(
  model: SubspaceModel,
  maxWork = 10_000_000,
): UniformMixerGroundCertificate {
  const d = model.dimension,
    g = model.mixers.length;
  if (
    !Number.isSafeInteger(d) ||
    d < 1 ||
    d > 1_000_000 ||
    !Number.isSafeInteger(maxWork) ||
    maxWork < 1 ||
    maxWork > 10_000_000 ||
    d * (g + 1) > maxWork
  )
    throw new RangeError('Invalid mixer certificate dimension/work budget');
  const degree = new Float64Array(d),
    parent = Int32Array.from({ length: d }, (_, i) => i),
    rank = new Uint8Array(d);
  const root = (i: number) => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]!]!;
      i = parent[i]!;
    }
    return i;
  };
  const union = (a: number, b: number) => {
    a = root(a);
    b = root(b);
    if (a === b) return;
    if (rank[a]! < rank[b]!) [a, b] = [b, a];
    parent[b] = a;
    if (rank[a] === rank[b]) rank[a]!++;
  };
  let common = true;
  for (const group of model.mixers) {
    if (group.order.length !== d || group.runs.length % 2 !== 0 || group.runs.length > d)
      throw new RangeError('Malformed compact mixer census');
    const seen = new Uint8Array(d),
      local = new Int32Array(d);
    for (const s of group.order) {
      if (!Number.isSafeInteger(s) || s < 0 || s >= d || seen[s])
        throw new RangeError('Malformed mixer permutation');
      seen[s] = 1;
    }
    let previous = 0;
    for (let r = 0; r < group.runs.length; r += 2) {
      const lo = group.runs[r]!,
        hi = group.runs[r + 1]!;
      if (
        !Number.isSafeInteger(lo) ||
        !Number.isSafeInteger(hi) ||
        lo < previous ||
        hi - lo < 2 ||
        hi > d
      )
        throw new RangeError('Malformed mixer interval');
      previous = hi;
      const first = group.order[lo]!;
      for (let j = lo; j < hi; j++) {
        const s = group.order[j]!;
        local[s] = hi - lo - 1;
        degree[s]! += hi - lo - 1;
        union(first, s);
      }
    }
    const first = local[0]!;
    for (const k of local) if (k !== first) common = false;
  }
  let min = Infinity,
    max = -Infinity,
    minAt = 0,
    maxAt = 0,
    total = 0n,
    squares = 0n,
    components = 0;
  for (let s = 0; s < d; s++) {
    const v = degree[s]!;
    if (!Number.isSafeInteger(v)) throw new RangeError('Mixer degree overflow');
    if (v < min) {
      min = v;
      minAt = s;
    }
    if (v > max) {
      max = v;
      maxAt = s;
    }
    const exact = BigInt(v);
    total += exact;
    squares += exact * exact;
    if (root(s) === s) components++;
  }
  const n = BigInt(d),
    residual = squares * n - total * total,
    regular = residual === 0n;
  return {
    dimension: d,
    mixerGroups: g,
    commonAdjacencyUniformEigenstate: common,
    adjacencyUniformGroundState: regular,
    uniqueAdjacencyUniformGroundState: regular && components === 1,
    connectedComponents: components,
    minWeightedDegree: min,
    maxWeightedDegree: max,
    residualSquaredNumerator: residual.toString(),
    residualSquaredDenominator: (n * n).toString(),
    irregularDegreeWitness: regular ? null : [minAt, maxAt],
    totalAdjacencyGroundEnergy: regular ? 0 - min : null,
    laplacianUniformGroundState: true,
    laplacianGroundMultiplicity: components,
    // For u orthogonal to uniform, sum_{i<j}|u_i-u_j|²=d||u||².
    // Each pair has a simple path of length <=d-1, so Cauchy-Schwarz yields
    // d||u||² <= d(d-1)^2/2 * u*Lu. All edge weights are >=1.
    laplacianGapLowerBound:
      components === 1 && d > 1
        ? { numerator: '2', denominator: ((n - 1n) * (n - 1n)).toString() }
        : null,
    exactSpectralGapCertified: false,
  };
}
