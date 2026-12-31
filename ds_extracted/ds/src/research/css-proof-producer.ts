/** Bounded CSS branch-and-bound producer; the replay checker does not share
 * pruning or linear algebra code with this search. */
import { createHash } from 'node:crypto';
import { parseBinaryRow, oddParity, gf2Rank, binaryMaskToRow } from './binary-linear.js';
import {
  verifyCssLowerBoundProof,
  type CssSectorProofModel,
  type CssProofRecord,
} from './css-proof-checker.js';
const pop = (v: bigint) => {
  let c = 0;
  for (; v; v &= v - 1n) c++;
  return c;
};
export function produceCssLowerBoundProof(
  m: CssSectorProofModel,
  maxNodes: number,
  options: {
    readonly halfPacking?: boolean;
    readonly maximumDerivedCheckPairs?: number;
    readonly minimumSupportClosure?: boolean;
    readonly maximumUniformPackingDenominator?: number;
    readonly maximumCompletionBits?: number;
    readonly maximumCompletionStates?: number;
  } = {},
) {
  const n = m.qubits,
    W = m.weightCutoff;
  if (
    !Number.isSafeInteger(n) ||
    n < 1 ||
    n > 128 ||
    !Number.isSafeInteger(W) ||
    W < 0 ||
    W > Math.min(n, 20) ||
    m.checks.length > 128 ||
    m.stabilizers.length > 128 ||
    !Number.isSafeInteger(maxNodes) ||
    maxNodes < 0 ||
    maxNodes > 20000 ||
    (options.maximumCompletionBits !== undefined &&
      (!Number.isSafeInteger(options.maximumCompletionBits) ||
        options.maximumCompletionBits < 0 ||
        options.maximumCompletionBits > 12)) ||
    (options.maximumCompletionStates !== undefined &&
      (!Number.isSafeInteger(options.maximumCompletionStates) ||
        options.maximumCompletionStates < 0 ||
        options.maximumCompletionStates > 100000)) ||
    (options.maximumUniformPackingDenominator !== undefined &&
      (!Number.isSafeInteger(options.maximumUniformPackingDenominator) ||
        options.maximumUniformPackingDenominator < 0 ||
        options.maximumUniformPackingDenominator > 8)) ||
    (options.maximumDerivedCheckPairs !== undefined &&
      (!Number.isSafeInteger(options.maximumDerivedCheckPairs) ||
        options.maximumDerivedCheckPairs < 0 ||
        options.maximumDerivedCheckPairs > 128))
  )
    throw new RangeError('Invalid bounded CSS proof search');
  const H = m.checks.map((row) => parseBinaryRow(row, n, 'proof')),
    G = m.stabilizers.map((row) => parseBinaryRow(row, n, 'stabilizer'));
  if (H.some((h) => G.some((g) => oddParity(h & g))))
    throw new RangeError('Noncommuting CSS proof model');
  const derivedCheckPairs: Array<readonly [number, number]> = [];
  if (options.maximumDerivedCheckPairs !== undefined && options.maximumDerivedCheckPairs > 0) {
    const candidates: Array<{ a: number; b: number; mask: bigint; weight: number }> = [];
    const original = H.length;
    for (let a = 0; a < original; a++)
      for (let b = a + 1; b < original; b++) {
        const mask = H[a]! ^ H[b]!;
        const weight = pop(mask);
        if (weight > 0 && weight < Math.max(pop(H[a]!), pop(H[b]!)))
          candidates.push({ a, b, mask, weight });
      }
    candidates.sort((a, b) => a.weight - b.weight || a.a - b.a || a.b - b.b);
    const seen = new Set(H);
    for (const candidate of candidates) {
      if (seen.has(candidate.mask)) continue;
      if (derivedCheckPairs.length === options.maximumDerivedCheckPairs) break;
      seen.add(candidate.mask);
      H.push(candidate.mask);
      derivedCheckPairs.push([candidate.a, candidate.b]);
    }
  }
  const rank = gf2Rank(G),
    all = (1n << BigInt(n)) - 1n;
  const records: CssProofRecord[] = [];
  let witness: bigint | undefined;
  let enumeratedStates = 0;
  type Status = 'complete' | 'witness' | 'budget-exhausted';
  function visit(inside: bigint, outside: bigint): Status {
    if (records.length === maxNodes) return 'budget-exhausted';
    const w = pop(inside),
      free = all & ~(inside | outside);
    if (w > W) {
      records.push({ kind: 'overweight' });
      return 'complete';
    }
    if (options.minimumSupportClosure === true) {
      const subset = G.find((g) => g !== 0n && g !== inside && (g & inside) === g);
      if (subset !== undefined) {
        const qubits = Array.from({ length: n }, (_, i) => i).filter(
          (i) => (subset & (1n << BigInt(i))) !== 0n,
        );
        records.push({ kind: 'proper-kernel-subset', qubits });
        return 'complete';
      }
    }
    const freeCount = pop(free),
      states = 2 ** freeCount;
    if (
      freeCount <= (options.maximumCompletionBits ?? 0) &&
      freeCount <= 12 &&
      enumeratedStates + states <= (options.maximumCompletionStates ?? 0)
    ) {
      enumeratedStates += states;
      for (let subset = free; ; subset = (subset - 1n) & free) {
        const v = inside | subset;
        if (pop(v) <= W && H.every((h) => !oddParity(h & v)) && gf2Rank([...G, v]) > rank) {
          witness = v;
          return 'witness';
        }
        if (subset === 0n) break;
      }
      records.push({ kind: 'enumerated-completions', freeCount, statesVisited: states });
      return 'complete';
    }
    const odd = H.flatMap((h, i) => (oddParity(h & inside) ? [{ i, free: h & free }] : []));
    if (odd.length === 0) {
      if (gf2Rank([...G, inside]) > rank) {
        witness = inside;
        return 'witness';
      }
      if (w === W || free === 0n) {
        records.push({ kind: 'only-trivial' });
        return 'complete';
      }
      const bit = (free & -free).toString(2).length - 1;
      records.push({ kind: 'split-bit', qubit: bit });
      const a = visit(inside | (1n << BigInt(bit)), outside);
      return a === 'complete' ? visit(inside, outside | (1n << BigInt(bit))) : a;
    }
    const empty = odd.find((q) => q.free === 0n);
    if (empty) {
      records.push({ kind: 'odd-empty', check: empty.i });
      return 'complete';
    }
    odd.sort((a, b) => pop(a.free) - pop(b.free) || a.i - b.i);
    const packed: number[] = [];
    let used = 0n;
    for (const x of odd)
      if ((x.free & used) === 0n) {
        packed.push(x.i);
        used |= x.free;
        if (w + packed.length > W) {
          records.push({ kind: 'odd-packing', checks: packed });
          return 'complete';
        }
      }
    if (options.halfPacking === true) {
      const halfPacked: number[] = [];
      let once = 0n;
      let twice = 0n;
      for (const x of odd) {
        if ((x.free & twice) !== 0n) continue;
        halfPacked.push(x.i);
        twice |= x.free & once;
        once |= x.free;
        if (2 * w + halfPacked.length > 2 * W) {
          records.push({ kind: 'odd-half-packing', checks: halfPacked });
          return 'complete';
        }
      }
    }
    for (let d = 3; d <= (options.maximumUniformPackingDenominator ?? 0); d++) {
      const counts = Array<number>(n).fill(0),
        selected: number[] = [];
      for (const x of odd) {
        const support: number[] = [];
        for (let left = x.free; left; left &= left - 1n)
          support.push((left & -left).toString(2).length - 1);
        if (support.some((q) => counts[q] === d)) continue;
        selected.push(x.i);
        for (const q of support) counts[q] = counts[q]! + 1;
        if (d * w + selected.length > d * W) {
          records.push({ kind: 'odd-uniform-packing', denominator: d, checks: selected });
          return 'complete';
        }
      }
    }
    const check = odd[0]!;
    records.push({ kind: 'split-odd', check: check.i });
    let excluded = outside;
    for (let support = check.free; support; support &= support - 1n) {
      const bit = support & -support;
      const result = visit(inside | bit, excluded);
      if (result !== 'complete') return result;
      excluded |= bit;
    }
    return 'complete';
  }
  const status = visit(0n, 0n);
  if (status === 'witness' && witness !== undefined)
    return {
      status: 'witness' as const,
      witness: binaryMaskToRow(witness, n),
      weight: pop(witness),
      nodes: records.length,
      ...(enumeratedStates ? { completionStatesVisited: enumeratedStates } : {}),
    };
  if (status !== 'complete')
    return {
      status: 'budget-exhausted' as const,
      nodes: records.length,
      ...(enumeratedStates ? { completionStatesVisited: enumeratedStates } : {}),
    };
  const proof = {
    modelDigest: createHash('sha256')
      .update(JSON.stringify([n, m.checks, m.stabilizers, W]))
      .digest('hex'),
    records,
    ...(derivedCheckPairs.length ? { derivedCheckPairs } : {}),
    ...(enumeratedStates ? { completionStateCap: options.maximumCompletionStates ?? 0 } : {}),
  };
  const verified = verifyCssLowerBoundProof(m, proof);
  return {
    status: 'proved' as const,
    proof,
    verified,
    ...(enumeratedStates ? { completionStatesVisited: enumeratedStates } : {}),
  };
}
