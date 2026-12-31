import { oddParity } from './binary-linear.js';
import { certifyKlPauliSpan, type KlStabilizer } from './knill-laflamme-pauli-span.js';
export interface StabilizerExtensionRequest {
  readonly originalQubits: number;
  readonly extraQubits: number;
  readonly originalStabilizers: readonly KlStabilizer[];
  /** Combined old and new Pauli errors on the enlarged register. Identity
   * is also included to certify the usual no-error branch. */
  readonly errors: readonly string[];
  readonly maxCandidates: number;
  /** Bounds dynamic candidate-compatibility and conflict-coset checks. */
  readonly maxSearchWork?: number;
}
const int = (v: number, min: number, max: number) =>
  Number.isSafeInteger(v) && v >= min && v <= max;
function rankInsert(span: Map<number, bigint>, v: bigint): boolean {
  while (v !== 0n) {
    const p = v.toString(2).length - 1,
      b = span.get(p);
    if (b === undefined) {
      span.set(p, v);
      return true;
    }
    v ^= b;
  }
  return false;
}
function reduce(span: Map<number, bigint>, v: bigint): bigint {
  for (const [p, b] of [...span.entries()].sort((a, b) => b[0] - a[0]))
    if ((v & (1n << BigInt(p))) !== 0n) v ^= b;
  return v;
}
function kernel(rows: readonly bigint[], width: number): bigint[] {
  const basis = new Map<number, bigint>();
  for (const row of rows) rankInsert(basis, row);
  const sorted = [...basis.keys()].sort((a, b) => a - b);
  for (const p of sorted)
    for (const j of sorted)
      if (j > p && (basis.get(j)! & (1n << BigInt(p))) !== 0n)
        basis.set(j, basis.get(j)! ^ basis.get(p)!);
  const result: bigint[] = [];
  for (let f = 0; f < width; f++)
    if (!basis.has(f)) {
      let v = 1n << BigInt(f);
      for (const p of sorted) if (oddParity(v & basis.get(p)!)) v |= 1n << BigInt(p);
      if (rows.some((row) => oddParity(row & v)))
        throw new Error('Stabilizer centralizer basis invariant');
      result.push(v);
    }
  return result;
}
/** Bounded exact search preserving old stabilizers on original sites.
 * Inspired by arXiv:2612.45463v1 Sec.2 and its discussion of constrained
 * stabilizer extension; not the paper's general non-Pauli adaptation.
 */
export function searchStabilizerExtension(r: StabilizerExtensionRequest) {
  const workBudget = r.maxSearchWork ?? 2_000_000;
  if (
    !int(workBudget, 1, 10_000_000) ||
    !int(r.originalQubits, 1, 64) ||
    !int(r.extraQubits, 0, 2) ||
    r.originalStabilizers.length >= r.originalQubits ||
    !int(r.errors.length, 1, 64) ||
    !int(r.maxCandidates, 1, 200_000)
  )
    throw new RangeError('Invalid bounded stabilizer extension request');
  const n = r.originalQubits + r.extraQubits,
    logicalQubits = r.originalQubits - r.originalStabilizers.length,
    low = (1n << BigInt(n)) - 1n;
  const swap = (v: bigint) => (v >> BigInt(n)) | ((v & low) << BigInt(n));
  const anti = (a: bigint, b: bigint) => oddParity(swap(a) & b);
  function encode(word: string, expected: number) {
    if (word.length !== expected || /[^IXYZ]/.test(word))
      throw new RangeError('Invalid extension Pauli word');
    let v = 0n;
    for (let i = 0; i < expected; i++) {
      const ch = word[i]!;
      if (ch === 'X' || ch === 'Y') v |= 1n << BigInt(i);
      if (ch === 'Z' || ch === 'Y') v |= 1n << BigInt(n + i);
    }
    return v;
  }
  function decode(v: bigint) {
    return Array.from({ length: n }, (_, i) => {
      const x = (v & (1n << BigInt(i))) !== 0n,
        z = (v & (1n << BigInt(n + i))) !== 0n;
      return x ? (z ? 'Y' : 'X') : z ? 'Z' : 'I';
    }).join('');
  }
  const old = r.originalStabilizers.map((s) => {
    const sign: unknown = s.sign;
    if (sign !== 1 && sign !== -1) throw new RangeError('Invalid old stabilizer sign');
    return encode(s.word, r.originalQubits);
  });
  const oldSpan = new Map<number, bigint>();
  for (let i = 0; i < old.length; i++) {
    if (old.slice(0, i).some((g) => anti(g, old[i]!)) || !rankInsert(oldSpan, old[i]!))
      throw new RangeError('Old stabilizers must commute and be independent');
  }
  const errors = [...new Set(['I'.repeat(n), ...r.errors])].map((word) => encode(word, n));
  const conflicts = new Set<bigint>();
  for (let i = 0; i < errors.length; i++)
    for (let j = 0; j < i; j++) {
      const v = errors[i]! ^ errors[j]!;
      if (old.some((g) => anti(g, v))) continue;
      const coset = reduce(oldSpan, v);
      if (coset !== 0n) conflicts.add(coset);
    }
  const quotient: number = 2 * (logicalQubits + r.extraQubits);
  if (quotient > 16) throw new RangeError('Logical quotient exceeds bounded extension search');
  const quotientSpan = new Map<number, bigint>(),
    basis: bigint[] = [];
  for (const v of kernel(old.map(swap), 2 * n)) {
    const reduced = reduce(oldSpan, v);
    if (rankInsert(quotientSpan, reduced)) basis.push(reduced);
  }
  if (basis.length !== quotient) throw new Error('Stabilizer quotient dimension invariant');
  const universe = Array.from({ length: (1 << basis.length) - 1 }, (_, i) => {
    let v = 0n;
    for (let j = 0; j < basis.length; j++) if (((i + 1) >>> j) & 1) v ^= basis[j]!;
    return v;
  });
  const state: { candidates: number; work: number; exhausted: boolean; found: bigint[] | null } = {
    candidates: 0,
    work: 0,
    exhausted: false,
    found: null,
  };
  const stop = () => state.exhausted || state.found !== null;
  function spend() {
    if (state.work >= workBudget) {
      state.exhausted = true;
      return false;
    }
    state.work++;
    return true;
  }
  function visit(start: number, selected: bigint[]) {
    if (stop()) return;
    if (state.candidates >= r.maxCandidates) {
      state.exhausted = true;
      return;
    }
    state.candidates++;
    const span = new Map<number, bigint>();
    for (const g of selected) rankInsert(span, g);
    if (selected.length === r.extraQubits) {
      for (const v of conflicts) {
        if (!spend() || (!selected.some((g) => anti(g, v)) && reduce(span, v) !== 0n)) return;
      }
      state.found = selected;
      return;
    }
    for (let i = start; i < universe.length; i++) {
      if (!spend()) break;
      const g = universe[i]!;
      if (selected.some((h) => anti(g, h)) || reduce(span, g) === 0n) continue;
      visit(i + 1, [...selected, g]);
      if (stop()) break;
    }
  }
  visit(0, []);
  if (state.found === null)
    return {
      status: state.exhausted
        ? ('budget-exhausted' as const)
        : ('infeasible-preserved-check-family' as const),
      logicalQubits,
      qubits: n,
      oldConflictCosets: conflicts.size,
      examined: state.candidates,
      searchWork: state.work,
      addedStabilizers: [],
      klCertificate: null,
    };
  const addedStabilizers = state.found.map((g) => ({ word: decode(g), sign: 1 as const }));
  const originalStabilizers = r.originalStabilizers.map((g) => ({
    word: g.word + 'I'.repeat(r.extraQubits),
    sign: g.sign,
  }));
  const klCertificate = certifyKlPauliSpan({
    qubits: n,
    stabilizers: [...originalStabilizers, ...addedStabilizers],
    oldErrors: errors.map((e, i) => ({
      id: String(i),
      terms: [
        {
          word: decode(e),
          coefficient: { realNumerator: 1, imaginaryNumerator: 0, denominator: 1 },
        },
      ],
    })),
    newErrors: [],
    maxTerms: 200000,
    maxRationalBits: 512,
  });
  // An independent phase-aware KL replay is mandatory on the emitted witness.
  if (klCertificate.status !== 'correctable-on-declared-span')
    throw new Error('Pauli extension failed independent KL replay');
  return {
    status: 'found' as const,
    logicalQubits,
    qubits: n,
    oldConflictCosets: conflicts.size,
    examined: state.candidates,
    searchWork: state.work,
    addedStabilizers,
    klCertificate,
  };
}

export interface MinimalStabilizerExtensionRequest extends Omit<
  StabilizerExtensionRequest,
  'extraQubits'
> {
  readonly maxExtraQubits: number;
}
/** Minimum added qubits within the preserved-check family, for an error set
 * acting only on the original data register (new ancillas assumed error-free
 * in this declared model). Every smaller size must be completely excluded;
 * a bounded incomplete size prevents a minimality claim.
 */
export function findMinimalStabilizerExtension(r: MinimalStabilizerExtensionRequest) {
  const workBudget = r.maxSearchWork ?? 2_000_000;
  if (
    !int(workBudget, 1, 10_000_000) ||
    !int(r.maxExtraQubits, 0, 2) ||
    !int(r.maxCandidates, 1, 200_000) ||
    2 * (r.originalQubits - r.originalStabilizers.length + r.maxExtraQubits) > 16 ||
    r.errors.some((word) => word.length !== r.originalQubits || /[^IXYZ]/.test(word))
  )
    throw new RangeError('Invalid minimal preserved-check extension request');
  let examined = 0,
    searchWork = 0;
  const completedSizes: number[] = [];
  for (let added = 0; added <= r.maxExtraQubits; added++) {
    if (examined >= r.maxCandidates || searchWork >= workBudget)
      return {
        status: 'budget-exhausted' as const,
        minimumExtraQubits: null,
        examined,
        searchWork,
        completedInfeasibleSizes: completedSizes,
        witness: null,
      };
    const result = searchStabilizerExtension({
      ...r,
      extraQubits: added,
      errors: r.errors.map((word) => word + 'I'.repeat(added)),
      maxCandidates: r.maxCandidates - examined,
      maxSearchWork: workBudget - searchWork,
    });
    examined += result.examined;
    searchWork += result.searchWork;
    if (result.status === 'found')
      return {
        status: 'minimal-in-family' as const,
        minimumExtraQubits: added,
        examined,
        searchWork,
        completedInfeasibleSizes: completedSizes,
        witness: result,
      };
    if (result.status === 'budget-exhausted')
      return {
        status: 'budget-exhausted' as const,
        minimumExtraQubits: null,
        examined,
        searchWork,
        completedInfeasibleSizes: completedSizes,
        witness: null,
      };
    completedSizes.push(added);
  }
  return {
    status: 'infeasible-through-cap' as const,
    minimumExtraQubits: null,
    examined,
    searchWork,
    completedInfeasibleSizes: completedSizes,
    witness: null,
  };
}

export interface StabilizerCheckWeightRequest {
  readonly qubits: number;
  readonly preservedStabilizers: readonly KlStabilizer[];
  readonly addedStabilizers: readonly KlStabilizer[];
  /** Declared measurement support cost, default one per physical site. */
  readonly siteWeights?: readonly number[];
  readonly maxCombinationsPerCheck: number;
}
/** Multiply each added signed check by preserved stabilizers to reduce its
 * physical support cost without changing the generated signed group.
 * Complete coset enumeration proves a minimum within that coset, not a
 * global minimum over all generator bases or recovery circuits.
 */
export function minimizePreservedStabilizerCheckWeight(r: StabilizerCheckWeightRequest) {
  const n = r.qubits,
    weights = r.siteWeights ?? Array<number>(n).fill(1);
  if (
    !int(n, 1, 128) ||
    weights.length !== n ||
    weights.some((w) => !int(w, 0, 1_000_000)) ||
    r.preservedStabilizers.length + r.addedStabilizers.length > n ||
    r.addedStabilizers.length === 0 ||
    !int(r.maxCombinationsPerCheck, 1, 100_000)
  )
    throw new RangeError('Invalid bounded stabilizer weight request');
  function mask(word: string) {
    if (word.length !== n || /[^IXYZ]/.test(word))
      throw new RangeError('Invalid signed check word');
    let x = 0n,
      z = 0n;
    for (let i = 0; i < n; i++) {
      const b = 1n << BigInt(i),
        c = word[i]!;
      if (c === 'X' || c === 'Y') x |= b;
      if (c === 'Z' || c === 'Y') z |= b;
    }
    return { x, z, packed: x | (z << BigInt(n)) };
  }
  const basis = new Map<number, bigint>(),
    all = [...r.preservedStabilizers, ...r.addedStabilizers];
  const masks = all.map((s) => {
    const sign: unknown = s.sign;
    if (sign !== 1 && sign !== -1) throw new RangeError('Invalid signed check phase');
    return mask(s.word);
  });
  for (let i = 0; i < masks.length; i++) {
    const a = masks[i]!;
    if (
      masks.slice(0, i).some((b) => oddParity((a.x & b.z) ^ (a.z & b.x))) ||
      !rankInsert(basis, a.packed)
    )
      throw new RangeError('Checks must be commuting and independent');
  }
  // Local order I,X,Y,Z; product phase in powers of i.
  const words = ['I', 'X', 'Y', 'Z'];
  const table = [
    ['I', 'X', 'Y', 'Z'],
    ['X', 'I', 'Z', 'Y'],
    ['Y', 'Z', 'I', 'X'],
    ['Z', 'Y', 'X', 'I'],
  ];
  const phase = [
    [0, 0, 0, 0],
    [0, 0, 1, 3],
    [0, 3, 0, 1],
    [0, 1, 3, 0],
  ];
  function multiply(a: KlStabilizer, b: KlStabilizer): KlStabilizer {
    let p = (a.sign === 1 ? 0 : 2) + (b.sign === 1 ? 0 : 2),
      word = '';
    for (let i = 0; i < n; i++) {
      const x = words.indexOf(a.word[i]!),
        y = words.indexOf(b.word[i]!);
      p += phase[x]![y]!;
      word += table[x]![y]!;
    }
    p %= 4;
    if (p !== 0 && p !== 2) throw new Error('Unexpected non-Hermitian commuting check product');
    return { word, sign: p === 0 ? 1 : -1 };
  }
  const cost = (s: KlStabilizer) =>
    [...s.word].reduce((v, c, i) => v + (c === 'I' ? 0 : weights[i]!), 0);
  const total = 1n << BigInt(r.preservedStabilizers.length);
  const limit = Number(
    total < BigInt(r.maxCombinationsPerCheck) ? total : BigInt(r.maxCombinationsPerCheck),
  );
  const checks = r.addedStabilizers.map((original) => {
    let current = original,
      best = original,
      bestCost = cost(original),
      previous = 0n,
      bestSubset = 0n;
    for (let i = 1; i < limit; i++) {
      const value = BigInt(i) ^ (BigInt(i) >> 1n),
        changed = value ^ previous;
      const bit = changed.toString(2).length - 1;
      current = multiply(current, r.preservedStabilizers[bit]!);
      previous = value;
      const c = cost(current);
      if (c < bestCost) {
        best = current;
        bestCost = c;
        bestSubset = value;
      }
    }
    const multipliers = r.preservedStabilizers.flatMap((_, i) =>
      (bestSubset & (1n << BigInt(i))) !== 0n ? [i] : [],
    );
    const replay = multipliers.reduce((s, i) => multiply(s, r.preservedStabilizers[i]!), original);
    if (replay.word !== best.word || replay.sign !== best.sign)
      throw new Error('Signed stabilizer coset replay failed');
    return {
      original,
      optimized: best,
      originalCost: cost(original),
      optimizedCost: bestCost,
      multipliers,
      examined: limit,
      optimalInCoset: BigInt(limit) === total,
    };
  });
  return {
    checks,
    totalOriginalCost: checks.reduce((s, c) => s + c.originalCost, 0),
    totalOptimizedCost: checks.reduce((s, c) => s + c.optimizedCost, 0),
    complete: checks.every((c) => c.optimalInCoset),
    scope: 'signed-preserved-stabilizer-coset-cost' as const,
  };
}
