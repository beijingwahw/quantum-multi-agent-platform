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
export function produceCssLowerBoundProof(m: CssSectorProofModel, maxNodes: number) {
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
    maxNodes > 20000
  )
    throw new RangeError('Invalid bounded CSS proof search');
  const H = m.checks.map((row) => parseBinaryRow(row, n, 'proof')),
    G = m.stabilizers.map((row) => parseBinaryRow(row, n, 'stabilizer'));
  if (H.some((h) => G.some((g) => oddParity(h & g))))
    throw new RangeError('Noncommuting CSS proof model');
  const rank = gf2Rank(G),
    all = (1n << BigInt(n)) - 1n;
  const records: CssProofRecord[] = [];
  let witness: bigint | undefined;
  type Status = 'complete' | 'witness' | 'budget-exhausted';
  function visit(inside: bigint, outside: bigint): Status {
    if (records.length === maxNodes) return 'budget-exhausted';
    const w = pop(inside),
      free = all & ~(inside | outside);
    if (w > W) {
      records.push({ kind: 'overweight' });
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
    };
  if (status !== 'complete') return { status: 'budget-exhausted' as const, nodes: records.length };
  const proof = {
    modelDigest: createHash('sha256')
      .update(JSON.stringify([n, m.checks, m.stabilizers, W]))
      .digest('hex'),
    records,
  };
  const verified = verifyCssLowerBoundProof(m, proof);
  return { status: 'proved' as const, proof, verified };
}
