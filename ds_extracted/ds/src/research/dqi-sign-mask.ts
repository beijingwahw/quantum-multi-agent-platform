import { createHash } from 'node:crypto';
import { parseBinaryRow, oddParity, binaryMaskToRow } from './binary-linear.js';
import { exactWalshTransform } from './stabilizer-measurement-menu.js';
const abs = (x: bigint) => (x < 0n ? -x : x);
const arr = (x: unknown): boolean => Array.isArray(x);
const int = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
export interface DqiSignMaskRequest {
  readonly qubits: number;
  /** Labels from one declared orthonormal real basis; energies in integer units. */
  readonly labels: ReadonlyArray<{ readonly label: string; readonly diagonalEnergy: number }>;
  /** Polynomial coefficients in ascending degree order. */
  readonly polynomial: readonly number[];
  /** Each unordered off-diagonal entry appears once, in the same energy units. */
  readonly couplings: ReadonlyArray<{
    readonly left: number;
    readonly right: number;
    readonly energy: number;
  }>;
  readonly maxExactWalshWork: number;
}
function frac(n: bigint, d: bigint) {
  let a = abs(n),
    b = d;
  while (b !== 0n) [a, b] = [b, a % b];
  return { numerator: (n / a).toString(), denominator: (d / a).toString() };
}
/** arXiv:2612.40258v1 Proposition 1. Fix polynomial amplitudes and group
 * signed real off-diagonal terms by label XOR; cancellation occurs before
 * selecting signs. Exact conditional expectation guarantees the largest
 * group's negative contribution. An optional rank-reduced Walsh transform
 * proves the exact best sign mask without enumerating all n-bit masks. */
export function optimizeDqiSignMask(r: DqiSignMaskRequest) {
  if (
    !int(r.qubits, 1, 128) ||
    !arr(r.labels) ||
    r.labels.length < 1 ||
    r.labels.length > 4096 ||
    !arr(r.polynomial) ||
    r.polynomial.length < 1 ||
    r.polynomial.length > 9 ||
    Array.from(r.polynomial).some((x) => !int(x, -1000000, 1000000)) ||
    !arr(r.couplings) ||
    r.couplings.length > 1000000 ||
    !int(r.maxExactWalshWork, 1, 5000000)
  )
    throw new RangeError('Invalid bounded DQI sign-mask model');
  const labels = Array.from(r.labels, (x) => parseBinaryRow(x.label, r.qubits, 'DQI label'));
  if (
    new Set(labels).size !== labels.length ||
    r.labels.some((x) => !int(x.diagonalEnergy, -1000000, 1000000))
  )
    throw new RangeError('Invalid DQI diagonal labels/energy');
  const raw = r.labels.map((x) => {
    let p = 0n;
    for (let i = r.polynomial.length - 1; i >= 0; i--)
      p = p * BigInt(x.diagonalEnergy) + BigInt(r.polynomial[i]!);
    return p;
  });
  const norm = raw.reduce((s, x) => s + x * x, 0n);
  if (norm === 0n) throw new RangeError('Polynomial trial state has zero norm');
  const dstar = Math.min(...r.labels.map((x) => x.diagonalEnergy)),
    delta = raw.reduce((v, x, i) => v + x * x * BigInt(r.labels[i]!.diagonalEnergy - dstar), 0n);
  const groups = new Map<bigint, bigint>(),
    seen = new Set<string>();
  for (const c of Array.from(r.couplings)) {
    if (
      !int(c.left, 0, labels.length - 1) ||
      !int(c.right, 0, labels.length - 1) ||
      c.left >= c.right ||
      !int(c.energy, -1000000, 1000000)
    )
      throw new RangeError('Invalid canonical DQI off-diagonal energy');
    const key = c.left + ':' + c.right;
    if (seen.has(key)) throw new RangeError('Duplicate off-diagonal entry');
    seen.add(key);
    const g = labels[c.left]! ^ labels[c.right]!,
      v = (groups.get(g) ?? 0n) + 2n * raw[c.left]! * raw[c.right]! * BigInt(c.energy);
    if (v === 0n) groups.delete(g);
    else groups.set(g, v);
  }
  const rows = [...groups],
    b1 = rows.reduce((s, x) => s + abs(x[1]), 0n);
  let strongest: readonly [bigint, bigint] | null = null;
  for (const row of rows)
    if (strongest === null || abs(row[1]) > abs(strongest[1])) strongest = row;
  const peak = strongest === null ? 0n : abs(strongest[1]);
  const relative = (s: bigint) =>
    delta + rows.reduce((v, [g, b]) => v + (oddParity(s & g) ? -b : b), 0n);
  let greedy = 0n;
  if (strongest !== null) {
    const [g, b] = strongest,
      pivot = g.toString(2).length - 1,
      bit = 1n << BigInt(pivot),
      negative = b > 0n;
    const byLast = new Map<number, Array<readonly [bigint, bigint]>>();
    for (const [u, coefficient] of rows) {
      const anchored = (u & bit) !== 0n,
        free = anchored ? u ^ g : u;
      if (free === 0n) continue;
      const c = anchored && negative ? -coefficient : coefficient,
        last = free.toString(2).length - 1;
      const list = byLast.get(last) ?? [];
      list.push([free, c]);
      byLast.set(last, list);
    }
    for (let j = 0; j < r.qubits; j++) {
      if (j === pivot) continue;
      const sum = (byLast.get(j) ?? []).reduce(
        (v, [m, c]) => v + (oddParity(greedy & m) ? -c : c),
        0n,
      );
      if (sum > 0n) greedy |= 1n << BigInt(j);
    }
    if (oddParity(greedy & g) !== negative) greedy |= bit;
  }
  const greedyEnergy = relative(greedy);
  if (greedyEnergy > delta - peak || greedyEnergy < delta - b1)
    throw new Error('DQI conditional expectation invariant failed');
  // Pivot columns give an injective coordinate restriction on the row span,
  // hence all character patterns are represented by masks supported there.
  const piv = new Map<number, bigint>();
  for (const [word] of rows) {
    let v = word;
    while (v !== 0n) {
      const p = v.toString(2).length - 1,
        a = piv.get(p);
      if (a === undefined) {
        piv.set(p, v);
        break;
      }
      v ^= a;
    }
  }
  const rank = piv.size,
    positions = [...piv.keys()].sort((a, b) => a - b);
  let exact: bigint | null = null,
    bestMask = greedy;
  if (rank <= 12 && 2 ** rank * Math.max(1, rank) <= r.maxExactWalshWork) {
    const table = new Array<bigint>(2 ** rank).fill(0n);
    for (const [g, b] of rows) {
      let m = 0;
      positions.forEach((p, j) => {
        if (((g >> BigInt(p)) & 1n) !== 0n) m |= 1 << j;
      });
      if (m === 0) throw new Error('DQI pivot restriction lost nonzero character');
      table[m]! += b;
    }
    const spectrum = exactWalshTransform(table);
    let at = 0;
    for (let i = 1; i < spectrum.length; i++) if (spectrum[i]! < spectrum[at]!) at = i;
    const mask = positions.reduce((m, p, j) => ((at >> j) & 1 ? m | (1n << BigInt(p)) : m), 0n);
    exact = relative(mask);
    if (exact !== delta + spectrum[at]! || exact > greedyEnergy)
      throw new Error('DQI exact reduced Walsh invariant');
    bestMask = mask;
  }
  const selected = exact ?? greedyEnergy;
  return {
    modelDigest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
    minimumDiagonal: dstar,
    normSquared: norm.toString(),
    nonzeroXorGroups: rows.length,
    characterRank: rank,
    diagonalPenalty: frac(delta, norm),
    groupL1: frac(b1, norm),
    groupLInfinity: frac(peak, norm),
    analyticLowerRelativeEnergy: frac(delta - b1, norm),
    analyticUpperRelativeEnergy: frac(delta - peak, norm),
    conditionalMask: binaryMaskToRow(greedy, r.qubits),
    conditionalRelativeEnergy: frac(greedyEnergy, norm),
    selectedMask: binaryMaskToRow(bestMask, r.qubits),
    selectedRelativeEnergy: frac(selected, norm),
    selectedAbsoluteEnergy: frac(selected + BigInt(dstar) * norm, norm),
    exactMinimumRelativeEnergy: exact === null ? null : frac(exact, norm),
    verdict:
      selected < 0n
        ? ('gain-witnessed' as const)
        : delta - b1 >= 0n || exact !== null
          ? ('strict-gain-excluded' as const)
          : ('unresolved' as const),
    scope: 'fixed-label-probabilities-declared-real-hamiltonian-not-hardware-advantage' as const,
  };
}
