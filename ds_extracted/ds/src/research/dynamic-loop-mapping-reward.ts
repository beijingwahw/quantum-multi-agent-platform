import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import { parseExactProbabilityFraction } from './exact-probability.js';

type Edge = readonly [number, number];
type Layout = readonly number[];
type Probability = { readonly numerator: string; readonly denominator: string };
export interface DynamicLoopMappingRewardRequest {
  readonly qubits: number;
  readonly edges: readonly Edge[];
  readonly exitLayout: Layout;
  readonly initial: ReadonlyArray<{
    readonly representativeId: string;
    readonly probability: Probability;
  }>;
  readonly representatives: ReadonlyArray<{
    readonly id: string;
    readonly layout: Layout;
    readonly bodySwaps: number;
    readonly outcomes: ReadonlyArray<{
      readonly id: string;
      readonly probability: Probability;
      readonly bodyOutputLayout: Layout;
      /** null means the loop terminates at the common declared exit layout. */
      readonly nextRepresentativeId: string | null;
      readonly repair: readonly Edge[];
    }>;
  }>;
  readonly maxRationalBits: number;
}

/** Verify every actual layout repair, including probability-zero outcomes;
 * then evaluate an explicitly declared stationary finite Markov reward model.
 * No assumption about iteration counts is made before checking absorption. */
export function evaluateDynamicLoopMappingReward(r: DynamicLoopMappingRewardRequest) {
  const n = r.representatives.length,
    q = r.qubits;
  if (
    !Number.isSafeInteger(q) ||
    q < 1 ||
    q > 32 ||
    n < 1 ||
    n > 24 ||
    r.initial.length < 1 ||
    r.initial.length > n ||
    r.edges.length > (q * (q - 1)) / 2
  )
    throw new RangeError('Invalid bounded dynamic mapping reward');
  const a = boundedComplexRational(r.maxRationalBits),
    zero = a.f(0n),
    one = a.f(1n);
  const p = (x: Probability) => {
    const v = parseExactProbabilityFraction(x.numerator, x.denominator, r.maxRationalBits);
    return a.f(v.p, v.q);
  };
  const integer = (x: number, lo: number, hi: number) =>
    Number.isSafeInteger(x) && x >= lo && x <= hi;
  const validLayout = (x: Layout) =>
    x.length === q && new Set(x).size === q && x.every((v) => integer(v, 0, q - 1));
  const same = (x: Layout, y: Layout) => x.every((v, i) => v === y[i]);
  const label = (s: string) => typeof s === 'string' && s.length > 0 && s.length <= 256;
  const edgeKey = ([x, y]: Edge) => Math.min(x, y) + ':' + Math.max(x, y);
  const validEdge = ([x, y]: Edge) => integer(x, 0, q - 1) && integer(y, 0, q - 1) && x !== y;
  const edges = new Set<string>();
  for (const e of r.edges) {
    if (!validEdge(e) || edges.has(edgeKey(e)))
      throw new RangeError('Invalid/duplicate mapping edge');
    edges.add(edgeKey(e));
  }
  if (!validLayout(r.exitLayout)) throw new RangeError('Invalid exit layout');
  const ids = new Map<string, number>();
  for (const [i, rep] of r.representatives.entries()) {
    if (
      !label(rep.id) ||
      ids.has(rep.id) ||
      !validLayout(rep.layout) ||
      !integer(rep.bodySwaps, 0, 1_000_000) ||
      rep.outcomes.length < 1 ||
      rep.outcomes.length > 32
    )
      throw new RangeError('Invalid mapping representative');
    ids.set(rep.id, i);
  }
  const start = Array<SignedRational>(n).fill(zero),
    initialSeen = new Set<string>();
  for (const entry of r.initial) {
    const i = ids.get(entry.representativeId);
    if (i === undefined || initialSeen.has(entry.representativeId))
      throw new RangeError('Invalid initial representative population');
    initialSeen.add(entry.representativeId);
    start[i] = p(entry.probability);
  }
  const sum = (xs: readonly SignedRational[]) => xs.reduce(a.add, zero);
  if (a.sub(sum(start), one).n !== 0n)
    throw new RangeError('Initial representative population must sum to one');
  const transition = Array.from({ length: n }, () => Array<SignedRational>(n).fill(zero));
  const exit = Array<SignedRational>(n).fill(zero);
  const reward = Array<SignedRational>(n).fill(zero);
  let witnessedOutcomes = 0;
  for (const [i, rep] of r.representatives.entries()) {
    const names = new Set<string>();
    let rowTotal = zero;
    reward[i] = a.f(BigInt(rep.bodySwaps));
    for (const outcome of rep.outcomes) {
      if (
        !label(outcome.id) ||
        names.has(outcome.id) ||
        !validLayout(outcome.bodyOutputLayout) ||
        outcome.repair.length > 2048
      )
        throw new RangeError('Invalid mapping outcome');
      names.add(outcome.id);
      const next =
        outcome.nextRepresentativeId === null ? null : ids.get(outcome.nextRepresentativeId);
      if (next === undefined) throw new RangeError('Unknown next representative');
      let layout = [...outcome.bodyOutputLayout];
      for (const e of outcome.repair) {
        if (!validEdge(e) || !edges.has(edgeKey(e))) throw new RangeError('Non-edge repair SWAP');
        layout = layout.map((x) => (x === e[0] ? e[1] : x === e[1] ? e[0] : x));
      }
      if (!same(layout, next === null ? r.exitLayout : r.representatives[next]!.layout))
        throw new RangeError('Repair does not reach declared representative or exit');
      witnessedOutcomes++;
      const mass = p(outcome.probability);
      rowTotal = a.add(rowTotal, mass);
      reward[i] = a.add(reward[i], a.scale(mass, BigInt(outcome.repair.length)));
      if (next === null) exit[i] = a.add(exit[i]!, mass);
      else transition[i]![next] = a.add(transition[i]![next]!, mass);
    }
    if (a.sub(rowTotal, one).n !== 0n) throw new RangeError('Outcome row must sum to one');
  }
  const reachable = new Set(start.flatMap((v, i) => (v.n > 0n ? [i] : [])));
  for (const i of reachable)
    for (let j = 0; j < n; j++) if (transition[i]![j]!.n > 0n) reachable.add(j);
  const canExit = new Set(exit.flatMap((v, i) => (v.n > 0n ? [i] : [])));
  for (const j of canExit)
    for (let i = 0; i < n; i++) if (transition[i]![j]!.n > 0n) canExit.add(i);
  const trapped = [...reachable].filter((i) => !canExit.has(i));
  const common = {
    witnessedOutcomes,
    reachableRepresentatives: [...reachable].map((i) => r.representatives[i]!.id),
    scope: 'declared-stationary-layout-repair-markov-model-not-device' as const,
  };
  if (trapped.length > 0)
    return {
      ...common,
      status: 'positive-probability-nontermination' as const,
      trappedRepresentatives: trapped.map((i) => r.representatives[i]!.id),
      expected: null,
    };
  // Only reachable states participate; unreachable closed classes cannot make the solve singular.
  const active = [...reachable],
    m = active.length;
  const matrix = active.map((i, ii) => [
    ...active.map((j, jj) => a.sub(ii === jj ? one : zero, transition[j]![i]!)),
    start[i]!,
  ]);
  const divide = (x: SignedRational, y: SignedRational) =>
    a.mul(x, a.f(y.n < 0n ? -y.d : y.d, y.n < 0n ? -y.n : y.n));
  for (let k = 0; k < m; k++) {
    const pivot = matrix.findIndex((row, i) => i >= k && row[k]!.n !== 0n);
    if (pivot < 0) throw new Error('Absorbing mapping reward system is singular');
    [matrix[k], matrix[pivot]] = [matrix[pivot]!, matrix[k]!];
    const d = matrix[k]![k]!;
    matrix[k] = matrix[k]!.map((v) => divide(v, d));
    for (let i = 0; i < m; i++)
      if (i !== k) {
        const c = matrix[i]![k]!;
        matrix[i] = matrix[i]!.map((v, j) => a.sub(v, a.mul(c, matrix[k]![j]!)));
      }
  }
  const visits = matrix.map((row) => row[m]!);
  for (const [k, i] of active.entries()) {
    const predicted = a.add(
      start[i]!,
      sum(active.map((j, l) => a.mul(visits[l]!, transition[j]![i]!))),
    );
    if (visits[k]!.n < 0n || a.sub(predicted, visits[k]!).n !== 0n)
      throw new Error('Mapping visit residual mismatch');
  }
  const totalExit = sum(active.map((i, k) => a.mul(visits[k]!, exit[i]!)));
  if (a.sub(totalExit, one).n !== 0n) throw new Error('Mapping absorption mass mismatch');
  const totalSwaps = sum(active.map((i, k) => a.mul(visits[k]!, reward[i]!)));
  return {
    ...common,
    status: 'exact-absorbing-reward' as const,
    trappedRepresentatives: [],
    expected: {
      iterations: serializeSignedRational(sum(visits)),
      swaps: serializeSignedRational(totalSwaps),
      exitMass: serializeSignedRational(totalExit),
      visits: active.map((i, k) => ({
        representativeId: r.representatives[i]!.id,
        expectedVisits: serializeSignedRational(visits[k]!),
      })),
    },
  };
}
