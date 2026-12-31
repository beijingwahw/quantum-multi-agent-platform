interface GrayFeatureEdge {
  readonly left: number;
  readonly right: number;
  readonly coefficient: bigint;
  readonly cutWeight: bigint;
}
interface IsingGrayPrecomputeRequest {
  readonly linear: readonly bigint[];
  readonly linearCutWeights: readonly bigint[];
  readonly edges: readonly GrayFeatureEdge[];
  readonly maxWork: number;
}
/** Internal exact Gray-code energy and weighted feature-cut cache.
 * Adjacent Gray masks differ in one bit, so only its incident terms
 * need updates. The state-keyed arrays preserve normal binary indexing. */
export function precomputeIsingGrayFeatures(
  r: IsingGrayPrecomputeRequest,
  checkpoint?: () => void,
) {
  const n = r.linear.length;
  if (
    n < 1 ||
    n > 16 ||
    r.linearCutWeights.length !== n ||
    !Number.isSafeInteger(r.maxWork) ||
    r.maxWork < 0 ||
    r.maxWork > 20_000_000 ||
    r.linear.some((v) => typeof v !== 'bigint') ||
    r.linearCutWeights.some((v) => typeof v !== 'bigint' || v < 0n)
  )
    throw new RangeError('Invalid bounded Ising Gray precomputation');
  const adjacency = Array.from(
    { length: n },
    () => [] as Array<{ other: number; coefficient: bigint; cutWeight: bigint }>,
  );
  const seen = new Set<string>();
  let energy = r.linear.reduce((sum, x) => sum + x, 0n);
  for (const e of r.edges) {
    if (
      !Number.isSafeInteger(e.left) ||
      !Number.isSafeInteger(e.right) ||
      e.left < 0 ||
      e.left >= e.right ||
      e.right >= n ||
      typeof e.coefficient !== 'bigint' ||
      typeof e.cutWeight !== 'bigint' ||
      e.cutWeight < 0n
    )
      throw new RangeError('Invalid Gray precomputation feature edge');
    const key = e.left + ':' + e.right;
    if (seen.has(key)) throw new RangeError('Duplicate Gray precomputation feature edge');
    seen.add(key);
    energy += e.coefficient;
    adjacency[e.left]!.push({ other: e.right, coefficient: e.coefficient, cutWeight: e.cutWeight });
    adjacency[e.right]!.push({ other: e.left, coefficient: e.coefficient, cutWeight: e.cutWeight });
  }
  const states = 1 << n;
  // Gray bit i flips exactly 2^(n-i-1) times. Charge initialization,
  // state writes and the energy/cut updates of each encountered incidence.
  const requiredWork =
    1 +
    n +
    r.edges.length +
    adjacency.reduce((sum, row, i) => sum + (1 << (n - i - 1)) * (3 + 2 * row.length), 0);
  if (requiredWork > r.maxWork)
    return {
      status: 'budget-exhausted' as const,
      requiredWork,
      work: 0,
      energies: null,
      cuts: null,
    };
  checkpoint?.();
  const energies = Array<bigint>(states).fill(0n),
    cuts = Array<bigint>(states).fill(0n);
  let previous = 0,
    cut = 0n;
  energies[0] = energy;
  const sign = (mask: number, i: number) => (mask & (1 << i) ? -1n : 1n);
  for (let i = 1; i < states; i++) {
    if ((i & 255) === 0) checkpoint?.();
    const bit = 31 - Math.clz32(i & -i),
      next = previous ^ (1 << bit),
      s = sign(previous, bit);
    let local = r.linear[bit]!;
    cut += s * r.linearCutWeights[bit]!;
    for (const e of adjacency[bit]!) {
      const other = sign(previous, e.other);
      local += e.coefficient * other;
      cut += s * other * e.cutWeight;
    }
    energy -= 2n * s * local;
    if (cut < 0n) throw new Error('Negative Gray-code feature-cut invariant');
    energies[next] = energy;
    cuts[next] = cut;
    previous = next;
  }
  checkpoint?.();
  return { status: 'complete' as const, requiredWork, work: requiredWork, energies, cuts };
}
