import { selectEquivalentCliffordTCircuit } from './clifford-t-equivalent-selection.js';
import type { ExactCliffordTCompositeRequest } from './exact-clifford-t-composite.js';
type Op = ExactCliffordTCompositeRequest['operations'][number];
export interface BoundedCliffordTSynthesisRequest {
  readonly logicalQubits: number;
  readonly target: ExactCliffordTCompositeRequest['operations'];
  readonly alphabet: ReadonlyArray<Omit<Op, 'id'>>;
  readonly weights: { readonly t: number; readonly ccz: number; readonly clifford: number };
  readonly maxWordLength: number;
  readonly maxVisitedWords: number;
  readonly maxQueueWords: number;
  readonly maxRationalBits: number;
  readonly maxWorkPerCircuit: number;
  readonly maxTotalWork: number;
}
/** Exact finite symbolic word search, ordered by nonnegative declared
 * symbolic resource cost. The first proven match is minimum cost only
 * when no unresolved smaller-cost candidate was skipped. */
export function synthesizeBoundedCliffordT(r: BoundedCliffordTSynthesisRequest) {
  const q = r.logicalQubits,
    k = 2 ** q,
    int = (x: number, lo: number, hi: number) => Number.isSafeInteger(x) && x >= lo && x <= hi;
  if (
    !int(q, 1, 2) ||
    !int(r.alphabet.length, 1, 16) ||
    !int(r.maxWordLength, 0, 8) ||
    !int(r.maxVisitedWords, 1, 2048) ||
    !int(r.maxQueueWords, 1, 32768) ||
    ![r.weights.t, r.weights.ccz, r.weights.clifford].every((x) => int(x, 0, 1000000)) ||
    !int(r.maxWorkPerCircuit, 1, 10000000) ||
    !int(r.maxTotalWork, 1, 100000000)
  )
    throw new RangeError('Invalid bounded Clifford+T word search');
  const seen = new Set<string>();
  for (const g of r.alphabet) {
    const arity = ['cx', 'cz'].includes(g.gate) ? 2 : g.gate === 'ccz' ? 3 : 1;
    const key = g.gate + ':' + g.qubits.join(',');
    if (
      !['h', 'x', 'y', 'z', 's', 'sdg', 't', 'tdg', 'cx', 'cz', 'ccz'].includes(g.gate) ||
      seen.has(key) ||
      g.qubits.length !== arity ||
      new Set(g.qubits).size !== arity ||
      g.qubits.some((i) => !int(i, 0, q - 1))
    )
      throw new RangeError('Invalid synthesis alphabet');
    seen.add(key);
  }
  const cost = (g: Omit<Op, 'id'>) =>
    g.gate === 't' || g.gate === 'tdg'
      ? r.weights.t
      : g.gate === 'ccz'
        ? r.weights.ccz
        : r.weights.clifford;
  type Word = { indices: number[]; cost: number };
  const compare = (a: Word, b: Word) =>
    a.cost - b.cost ||
    a.indices.length - b.indices.length ||
    a.indices.join(',').localeCompare(b.indices.join(','));
  const heap: Word[] = [];
  const push = (w: Word) => {
    heap.push(w);
    let i = heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (compare(heap[p]!, heap[i]!) <= 0) break;
      [heap[p], heap[i]] = [heap[i]!, heap[p]!];
      i = p;
    }
  };
  const pop = () => {
    const result = heap[0]!,
      last = heap.pop()!;
    if (heap.length > 0) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1,
          r1 = l + 1;
        let j = i;
        if (l < heap.length && compare(heap[l]!, heap[j]!) < 0) j = l;
        if (r1 < heap.length && compare(heap[r1]!, heap[j]!) < 0) j = r1;
        if (j === i) break;
        [heap[i], heap[j]] = [heap[j]!, heap[i]!];
        i = j;
      }
    }
    return result;
  };
  let visited = 0,
    reservedWork = 0,
    unresolvedMin: number | null = null;
  const perWord = 2 * r.maxWorkPerCircuit + k * k;
  const result = (
    status: 'search-budget-exhausted' | 'no-equivalent-word' | 'reference-not-certified',
  ) => ({
    status,
    visited,
    reservedWork,
    selected: null,
    scope: 'bounded-exact-symbolic-word-family-not-global-circuit-optimality-or-hardware' as const,
  });
  push({ indices: [], cost: 0 });
  while (heap.length > 0) {
    if (visited >= r.maxVisitedWords || reservedWork + perWord > r.maxTotalWork)
      return result('search-budget-exhausted');
    const word = pop(),
      operations = word.indices.map((index, i) => ({ ...r.alphabet[index]!, id: 'word:' + i }));
    visited++;
    reservedWork += perWord;
    const verification = selectEquivalentCliffordTCircuit({
      logicalQubits: q,
      reference: r.target,
      candidates: [{ id: 'word', operations }],
      weights: r.weights,
      maxRationalBits: r.maxRationalBits,
      maxWorkPerCircuit: r.maxWorkPerCircuit,
      maxTotalWork: perWord,
    });
    if (verification.status === 'reference-not-certified') return result('reference-not-certified');
    const checked = verification.candidates.at(0);
    if (checked?.equivalent === true) {
      if (checked.symbolicCost !== word.cost)
        throw new Error('Synthesis word cost replay mismatch');
      const optimal = unresolvedMin === null || unresolvedMin >= word.cost;
      return {
        status: optimal
          ? ('minimum-cost-word-in-bounded-alphabet' as const)
          : ('certified-word-minimality-unresolved' as const),
        visited,
        reservedWork,
        selected: { operations, cost: word.cost, verification },
        scope:
          'bounded-exact-symbolic-word-family-not-global-circuit-optimality-or-hardware' as const,
      };
    }
    if (verification.status === 'incomplete-candidate-census')
      unresolvedMin = unresolvedMin === null ? word.cost : Math.min(unresolvedMin, word.cost);
    if (word.indices.length < r.maxWordLength) {
      if (heap.length + r.alphabet.length > r.maxQueueWords)
        return result('search-budget-exhausted');
      for (const [i, g] of r.alphabet.entries())
        push({ indices: [...word.indices, i], cost: word.cost + cost(g) });
    }
  }
  return result(unresolvedMin === null ? 'no-equivalent-word' : 'search-budget-exhausted');
}
