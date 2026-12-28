import { gf2Rank, oddParity, parseBinaryRow } from './binary-linear.js';

/** Exact specialization of arXiv:2612.40278v1 Theorem B to a known graph
 * state and an arbitrary CPTP channel on a maximally mixed driven block.
 * Each support denotes independent access to all spectator Pauli operators
 * within it, individually for the specified output Pauli row. Different
 * supports are unioned as coordinate sets, never as a binary linear span.
 */
export interface RegionalPurityGeometry {
  readonly adjacency: readonly string[];
  readonly driven: readonly number[];
  readonly target: readonly number[];
  readonly rows: ReadonlyArray<{
    readonly output: string;
    readonly spectatorSupports: ReadonlyArray<readonly number[]>;
  }>;
}
const isArray = (v: unknown): boolean => Array.isArray(v);
const bit = (i: number) => 1n << BigInt(i);
function sites(v: readonly number[], n: number, label: string): bigint {
  if (!isArray(v)) throw new RangeError('Invalid ' + label);
  let mask = 0n;
  for (const i of v) {
    if (!Number.isSafeInteger(i) || i < 0 || i >= n || (mask & bit(i)) !== 0n)
      throw new RangeError('Invalid or duplicate ' + label + ' site');
    mask |= bit(i);
  }
  return mask;
}
const paulis = ['I', 'X', 'Z', 'Y'] as const;
function labelOf(value: number, b: number): string {
  return Array.from({ length: b }, (_, i) => paulis[(value >> (2 * i)) & 3]).join('');
}
function nullBasis(rows: bigint[], n: number): bigint[] {
  const pivots: number[] = [];
  for (let col = 0; col < n; col++) {
    const pos = rows.findIndex((r, i) => i >= pivots.length && (r & bit(col)) !== 0n);
    if (pos < 0) continue;
    const row = pivots.length;
    [rows[row], rows[pos]] = [rows[pos]!, rows[row]!];
    for (let i = 0; i < rows.length; i++)
      if (i !== row && (rows[i]! & bit(col)) !== 0n) rows[i] = rows[i]! ^ rows[row];
    pivots.push(col);
  }
  const result: bigint[] = [];
  for (let col = 0; col < n; col++) {
    if (pivots.includes(col)) continue;
    let x = bit(col);
    pivots.forEach((p, i) => {
      if ((rows[i]! & bit(col)) !== 0n) x |= bit(p);
    });
    result.push(x);
  }
  return result;
}

export function certifyGraphRegionalPurity(input: RegionalPurityGeometry) {
  const { adjacency, driven, target, rows } = input;
  if (
    !isArray(adjacency) ||
    adjacency.length < 1 ||
    adjacency.length > 128 ||
    !isArray(driven) ||
    driven.length > 4 ||
    !isArray(rows) ||
    rows.length > 255
  )
    throw new RangeError('Invalid bounded graph-purity geometry');
  const n = adjacency.length,
    b = driven.length;
  const graph = Array.from(adjacency, (r) => parseBinaryRow(r, n, 'adjacency'));
  for (let i = 0; i < n; i++) {
    if ((graph[i]! & bit(i)) !== 0n) throw new RangeError('Graph self-loop');
    for (let j = 0; j < i; j++)
      if (((graph[i]! & bit(j)) !== 0n) !== ((graph[j]! & bit(i)) !== 0n))
        throw new RangeError('Graph adjacency must be symmetric');
  }
  const drivenMask = sites(driven, n, 'driven'),
    targetMask = sites(target, n, 'target');
  const full = bit(n) - 1n;
  function project(s: bigint): number {
    let y = 0;
    driven.forEach((q, i) => {
      if ((s & bit(q)) !== 0n) y |= 1 << (2 * i);
      if (oddParity(s & graph[q]!)) y |= 2 << (2 * i);
    });
    return y;
  }
  const cache = new Map<bigint, { labels: Set<number>; fiber: bigint }>();
  function directions(spectators: bigint) {
    const known = cache.get(spectators);
    if (known !== undefined) return known;
    if (cache.size >= 1024) throw new RangeError('Graph-purity support work budget exceeded');
    const forbidden = full ^ (drivenMask | spectators),
      equations: bigint[] = [];
    for (let i = 0; i < n; i++) if ((forbidden & bit(i)) !== 0n) equations.push(bit(i), graph[i]!);
    const basis = nullBasis(equations, n),
      images = basis.map(project);
    const rank = gf2Rank(images.map(BigInt));
    const labels = new Set<number>([0]);
    for (const vector of images) for (const old of [...labels]) labels.add(old ^ vector);
    const result = { labels, fiber: bit(basis.length - rank) };
    cache.set(spectators, result);
    return result;
  }
  // No nonidentity graph stabilizer may live on B alone. Otherwise a spectator
  // Pauli can have several nonzero input coordinates and the axis specialization fails.
  if (directions(0n).labels.size !== 1) throw new RangeError('Driven block is not maximally mixed');
  const goal = directions(targetMask & ~drivenMask);
  const required = Array.from(goal.labels).sort((a, c) => a - c);
  const outputRows = Array.from({ length: (1 << (2 * b)) - 1 }, (_, i) => i + 1)
    .map((v) => labelOf(v, b))
    .filter((p) => [...p].every((a, i) => a === 'I' || (targetMask & bit(driven[i]!)) !== 0n));
  const used = new Set<string>();
  const menus = new Map<string, Set<number>>();
  let supportCount = 0;
  for (const row of rows) {
    if (!outputRows.includes(row.output) || used.has(row.output) || !isArray(row.spectatorSupports))
      throw new RangeError('Invalid or duplicate target-output Pauli row');
    used.add(row.output);
    const labels = new Set<number>();
    for (const support of row.spectatorSupports) {
      if (++supportCount > 4096) throw new RangeError('Graph-purity menu work budget exceeded');
      const mask = sites(support, n, 'spectator');
      if ((mask & drivenMask) !== 0n)
        throw new RangeError('Spectator support overlaps driven block');
      for (const a of directions(mask).labels) labels.add(a);
    }
    menus.set(row.output, labels);
  }
  const certificates = outputRows.map((output) => {
    const available = menus.get(output) ?? new Set<number>();
    const missing = required.filter((v) => !available.has(v));
    return {
      output,
      available: [...available].sort((a, c) => a - c).map((v) => labelOf(v, b)),
      missing: missing.map((v) => labelOf(v, b)),
    };
  });
  const witness = certificates.find((c) => c.missing.length > 0);
  // Compare completely depolarizing to a single-row rank-one PTM perturbation
  // with epsilon=1/2. The Choi perturbation norm is <= half the base
  // eigenvalue, including the identity input coordinate. Exact purity gap:
  // (# spectator stabilizers per input direction)/(4 * 2^|target|).
  return {
    identifiable: witness === undefined,
    requiredInputPaulis: outputRows.length === 0 ? [] : required.map((v) => labelOf(v, b)),
    targetFiberMultiplicity: goal.fiber.toString(),
    rows: certificates,
    missingDirectionWitness:
      witness === undefined
        ? null
        : {
            outputPauli: witness.output,
            inputPauli: witness.missing[0]!,
            channelPerturbation: '1/2',
            purityGapNumerator: goal.fiber.toString(),
            purityGapDenominator: bit(target.length + 2).toString(),
          },
    supportGeometriesChecked: cache.size,
  };
}
