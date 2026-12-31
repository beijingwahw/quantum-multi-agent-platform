/** Replay-only checker for a small explicit CSS distance tree certificate.
 * Distcert-inspired subset of arXiv:2612.45820v1 §2.2 rules. Uses independent
 * explicit bit arrays/sets, not the producer's BigInt pruning routines. */
import { createHash } from 'node:crypto';
export interface CssSectorProofModel {
  readonly qubits: number;
  readonly checks: readonly string[];
  readonly stabilizers: readonly string[];
  readonly weightCutoff: number;
}
export type CssProofRecord =
  | { readonly kind: 'overweight' }
  | { readonly kind: 'odd-empty'; readonly check: number }
  | { readonly kind: 'odd-packing'; readonly checks: readonly number[] }
  | { readonly kind: 'odd-half-packing'; readonly checks: readonly number[] }
  | {
      readonly kind: 'odd-uniform-packing';
      readonly denominator: number;
      readonly checks: readonly number[];
    }
  | { readonly kind: 'proper-kernel-subset'; readonly qubits: readonly number[] }
  | {
      readonly kind: 'enumerated-completions';
      readonly freeCount: number;
      readonly statesVisited: number;
    }
  | { readonly kind: 'only-trivial' }
  | { readonly kind: 'split-bit'; readonly qubit: number }
  | { readonly kind: 'split-odd'; readonly check: number };
export interface CssLowerBoundProof {
  readonly modelDigest: string;
  readonly records: readonly CssProofRecord[];
  /** Each additional check is the XOR of two distinct original check rows. */
  readonly derivedCheckPairs?: ReadonlyArray<readonly [number, number]>;
  readonly completionStateCap?: number;
}
function checkModel(m: CssSectorProofModel) {
  const n = m.qubits;
  if (
    !Number.isSafeInteger(n) ||
    n < 1 ||
    n > 128 ||
    !Number.isSafeInteger(m.weightCutoff) ||
    m.weightCutoff < 0 ||
    m.weightCutoff > Math.min(n, 20) ||
    m.checks.length > 128 ||
    m.stabilizers.length > 128
  )
    throw new RangeError('Invalid bounded CSS proof model');
  const parse = (row: string) => {
    if (typeof row !== 'string' || row.length !== n || /[^01]/.test(row))
      throw new RangeError('Invalid CSS proof check row');
    return [...row].map((b, i) => (b === '1' ? i : -1)).filter((i) => i >= 0);
  };
  const H = m.checks.map(parse),
    G = m.stabilizers.map(parse);
  for (const g of G)
    for (const h of H)
      if (h.filter((i) => g.includes(i)).length % 2 !== 0)
        throw new RangeError('Noncommuting CSS proof model');
  return { H, G, n };
}
// Explicit Gaussian elimination with mutable boolean vectors, independent of
// BigInt row operations in the producer.
function contains(
  G: ReadonlyArray<readonly number[]>,
  inside: ReadonlySet<number>,
  n: number,
): boolean {
  const rows = G.map((g) => Array.from({ length: n }, (_, i) => g.includes(i)));
  const candidate = Array.from({ length: n }, (_, i) => inside.has(i));
  let row = 0;
  for (let col = 0; col < n; col++) {
    const found = rows.findIndex((r, i) => i >= row && r[col]);
    if (found < 0) continue;
    [rows[found], rows[row]] = [rows[row]!, rows[found]!];
    const pivot = rows[row]!;
    if (candidate[col]) for (let j = col; j < n; j++) candidate[j] = candidate[j] !== pivot[j];
    for (let i = row + 1; i < rows.length; i++)
      if (rows[i]![col]) for (let j = col; j < n; j++) rows[i]![j] = rows[i]![j] !== pivot[j];
    row++;
  }
  return !candidate.some(Boolean);
}
export function verifyCssLowerBoundProof(m: CssSectorProofModel, proof: CssLowerBoundProof) {
  const { H, G, n } = checkModel(m);
  const digest = createHash('sha256')
    .update(JSON.stringify([m.qubits, m.checks, m.stabilizers, m.weightCutoff]))
    .digest('hex');
  if (proof.modelDigest !== digest || proof.records.length < 1 || proof.records.length > 20000)
    throw new RangeError('Invalid CSS proof digest or record budget');
  if (proof.derivedCheckPairs !== undefined) {
    const pairs = proof.derivedCheckPairs;
    const original = H.length;
    const array = (value: unknown): boolean => Array.isArray(value);
    if (!array(pairs) || pairs.length > 128)
      throw new RangeError('Invalid derived CSS check budget');
    const seen = new Set<string>();
    for (const [a, b] of pairs) {
      if (!Number.isSafeInteger(a) || !Number.isSafeInteger(b) || a < 0 || a >= b || b >= original)
        throw new RangeError('Invalid derived CSS check pair');
      const key = `${a}:${b}`;
      if (seen.has(key)) throw new RangeError('Duplicate derived CSS check pair');
      seen.add(key);
      const left = new Set(H[a]);
      for (const q of H[b]!) {
        if (left.has(q)) left.delete(q);
        else left.add(q);
      }
      if (left.size === 0) throw new RangeError('Empty derived CSS check');
      H.push([...left].sort((x, y) => x - y));
    }
  }
  let cursor = 0,
    enumeratedStates = 0;
  const completionCap = proof.completionStateCap ?? 0;
  if (!Number.isSafeInteger(completionCap) || completionCap < 0 || completionCap > 100000)
    throw new RangeError('Invalid CSS completion state budget');
  function visit(inside: ReadonlySet<number>, outside: ReadonlySet<number>): void {
    const record = proof.records[cursor++];
    if (!record) throw new RangeError('Incomplete CSS proof tree');
    const free = (q: number) => !inside.has(q) && !outside.has(q);
    const odd = (i: number) => H[i]!.filter((q) => inside.has(q)).length % 2 !== 0;
    const freeCheck = (i: number) => {
      if (!Number.isSafeInteger(i) || i < 0 || i >= H.length || !odd(i))
        throw new RangeError('CSS proof check is not odd');
      return H[i]!.filter(free);
    };
    switch (record.kind) {
      case 'overweight':
        if (inside.size <= m.weightCutoff) throw new RangeError('False overweight closure');
        return;
      case 'odd-empty':
        if (freeCheck(record.check).length !== 0)
          throw new RangeError('False empty odd-check closure');
        return;
      case 'odd-packing': {
        const used = new Set<number>();
        if (record.checks.length < 1 || new Set(record.checks).size !== record.checks.length)
          throw new RangeError('Invalid odd-check packing');
        for (const i of record.checks) {
          const left = freeCheck(i);
          if (left.length === 0 || left.some((q) => used.has(q)))
            throw new RangeError('Invalid disjoint odd-check packing');
          left.forEach((q) => used.add(q));
        }
        if (inside.size + record.checks.length <= m.weightCutoff)
          throw new RangeError('Packing cannot close the requested weight');
        return;
      }
      case 'odd-half-packing': {
        const degree = new Map<number, number>();
        if (record.checks.length < 1 || new Set(record.checks).size !== record.checks.length)
          throw new RangeError('Invalid half-weight odd-check packing');
        for (const i of record.checks) {
          const left = freeCheck(i);
          if (left.length === 0) throw new RangeError('Empty half-weight odd-check support');
          for (const q of left) {
            const count = (degree.get(q) ?? 0) + 1;
            if (count > 2) throw new RangeError('Half-weight packing exceeds qubit capacity');
            degree.set(q, count);
          }
        }
        if (2 * inside.size + record.checks.length <= 2 * m.weightCutoff)
          throw new RangeError('Half-weight packing cannot close the requested weight');
        return;
      }
      case 'odd-uniform-packing': {
        const d = record.denominator;
        if (
          !Number.isSafeInteger(d) ||
          d < 3 ||
          d > 8 ||
          record.checks.length < 1 ||
          new Set(record.checks).size !== record.checks.length
        )
          throw new RangeError('Invalid uniform fractional odd-check packing');
        const degree = new Map<number, number>();
        for (const i of record.checks) {
          const left = freeCheck(i);
          if (!left.length) throw new RangeError('Empty uniform packing support');
          for (const q of left) {
            const count = (degree.get(q) ?? 0) + 1;
            if (count > d) throw new RangeError('Uniform packing exceeds free-qubit capacity');
            degree.set(q, count);
          }
        }
        if (d * inside.size + record.checks.length <= d * m.weightCutoff)
          throw new RangeError('Uniform packing cannot close requested weight');
        return;
      }
      case 'proper-kernel-subset': {
        const subset = new Set(record.qubits);
        if (
          subset.size === 0 ||
          subset.size !== record.qubits.length ||
          subset.size >= inside.size ||
          [...subset].some((q) => !Number.isSafeInteger(q) || !inside.has(q)) ||
          H.some((h) => h.filter((q) => subset.has(q)).length % 2 !== 0)
        )
          throw new RangeError('Invalid proper kernel subset closure');
        // Any globally minimum nontrivial kernel vector v containing this
        // proper nonempty kernel subset u decomposes as u+(v+u). Both are
        // lighter kernel vectors, and at least one is nontrivial modulo G.
        // Thus no minimum-weight nontrivial logical lies in this branch.
        return;
      }
      case 'enumerated-completions': {
        const candidates = Array.from({ length: n }, (_, i) => i).filter(free);
        if (
          candidates.length > 12 ||
          record.freeCount !== candidates.length ||
          record.statesVisited !== 2 ** candidates.length
        )
          throw new RangeError('Invalid finite CSS completion population');
        enumeratedStates += record.statesVisited;
        if (enumeratedStates > completionCap)
          throw new RangeError('CSS completion enumeration exceeds declared budget');
        for (let code = 0; code < record.statesVisited; code++) {
          const support = new Set(inside);
          for (const [j, q] of candidates.entries()) if ((code & (1 << j)) !== 0) support.add(q);
          if (support.size > m.weightCutoff) continue;
          if (
            H.every((h) => h.filter((q) => support.has(q)).length % 2 === 0) &&
            !contains(G, support, n)
          )
            throw new RangeError('Enumerated CSS completion contains nontrivial logical witness');
        }
        return;
      }
      case 'only-trivial':
        if (
          (inside.size < m.weightCutoff && inside.size + outside.size !== n) ||
          H.some((_, i) => odd(i)) ||
          !contains(G, inside, n)
        )
          throw new RangeError('Unproved trivial-only closure');
        return;
      case 'split-bit': {
        const q = record.qubit;
        if (!Number.isSafeInteger(q) || q < 0 || q >= n || !free(q))
          throw new RangeError('Invalid free-bit split');
        visit(new Set([...inside, q]), outside);
        visit(inside, new Set([...outside, q]));
        return;
      }
      case 'split-odd': {
        const candidates = freeCheck(record.check);
        if (candidates.length === 0) throw new RangeError('Empty odd split must be a closure');
        const excluded = new Set(outside);
        for (const q of candidates) {
          visit(new Set([...inside, q]), new Set(excluded));
          excluded.add(q);
        }
        return;
      }
      default:
        throw new RangeError('Unknown CSS proof record');
    }
  }
  visit(new Set(), new Set());
  if (cursor !== proof.records.length) throw new RangeError('Trailing CSS proof records');
  return {
    modelDigest: digest,
    verifiedRecords: cursor,
    lowerBound: m.weightCutoff + 1,
    scope: 'verified-css-sector-weight-tree' as const,
  };
}
