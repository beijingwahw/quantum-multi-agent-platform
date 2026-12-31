/** Exact small-instance dynamic-control-flow layout repair. Motivated by DynaMAP
 * (arXiv:2612.46248v1, §4.1), not a reproduction of its heuristic router. */
type Edge = readonly [number, number];
type Layout = readonly number[]; // logical index -> physical index; include explicit dummy tokens
interface WeightedLayout {
  readonly id: string;
  readonly layout: Layout;
  readonly weight: number;
  readonly maxRepairSwaps?: number;
}
interface Representative {
  readonly id: string;
  readonly layout: Layout;
  /** Declared common continuation cost in SWAP-equivalent integer units. */
  readonly continuationCost?: number;
}
export interface BoundedMappingRequest {
  readonly qubits: number;
  readonly edges: readonly Edge[];
  readonly incoming: readonly WeightedLayout[];
  readonly candidates: readonly Representative[];
  readonly budget: number;
}
interface LoopRepresentative extends Representative {
  /** Every possible backedge outcome of its precompiled body, including weight-zero outcomes. */
  readonly backedges: readonly WeightedLayout[];
}
export interface BoundedLoopMappingRequest extends Omit<BoundedMappingRequest, 'candidates'> {
  readonly candidates: readonly LoopRepresentative[];
}
export interface BoundedMappingRepairWitness {
  readonly incomingId: string;
  readonly representativeId: string;
  readonly swaps: readonly Edge[];
  readonly weightedCost: number;
}
interface TreeNode {
  readonly distance: number;
  readonly next?: string;
  readonly swap?: Edge;
}
interface PreparedCandidate {
  readonly id: string;
  readonly layout: Layout;
  readonly continuationCost: number;
  readonly tree: ReadonlyMap<string, TreeNode>;
}
interface Choice {
  readonly row: WeightedLayout;
  readonly candidate: PreparedCandidate;
  readonly distance: number;
  readonly weightedCost: number;
}
const MAX_COST = 1_000_000;
function integer(value: number, minimum: number, maximum: number, label: string): void {
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) {
    throw new RangeError(`${label} must be an integer in [${minimum}, ${maximum}]`);
  }
}
function key(layout: Layout): string {
  return layout.join(',');
}
function validateLayout(layout: Layout, qubits: number): void {
  if (layout.length !== qubits || new Set(layout).size !== qubits) {
    throw new RangeError('Layouts must be full permutations of labeled tokens');
  }
  layout.forEach((site) => {
    integer(site, 0, qubits - 1, 'physical site');
  });
}
function validateRows(rows: readonly WeightedLayout[], qubits: number): void {
  if (rows.length === 0 || rows.length > 32) throw new RangeError('Expected 1–32 outcomes');
  const seen = new Set<string>();
  for (const r of rows) {
    if (!r.id || seen.has(r.id)) throw new RangeError('Outcome IDs must be nonempty and unique');
    seen.add(r.id);
    validateLayout(r.layout, qubits);
    integer(r.weight, 0, MAX_COST, 'weight');
    if (r.maxRepairSwaps !== undefined) integer(r.maxRepairSwaps, 0, MAX_COST, 'repair cap');
  }
}
/** Apply a physical edge SWAP to a logical-to-physical permutation. */
function exchange(layout: Layout, edge: Edge): number[] {
  return layout.map((site) => (site === edge[0] ? edge[1] : site === edge[1] ? edge[0] : site));
}
function repairTree(target: Layout, edges: readonly Edge[]): Map<string, TreeNode> {
  const tree = new Map<string, TreeNode>([[key(target), { distance: 0 }]]);
  const queue: Layout[] = [target];
  for (const current of queue) {
    const currentKey = key(current);
    const distance = tree.get(currentKey)!.distance;
    for (const edge of edges) {
      const predecessor = exchange(current, edge);
      const predecessorKey = key(predecessor);
      if (tree.has(predecessorKey)) continue;
      tree.set(predecessorKey, { distance: distance + 1, next: currentKey, swap: edge });
      queue.push(predecessor);
    }
  }
  return tree;
}
function prepare(request: BoundedMappingRequest): PreparedCandidate[] {
  integer(request.qubits, 1, 7, 'qubits');
  integer(request.candidates.length, 1, 12, 'candidate count');
  integer(request.budget, 1, request.candidates.length, 'mapping budget');
  validateRows(request.incoming, request.qubits);
  const edgeKeys = new Set<string>();
  const edges = request.edges
    .map(([a, b]): Edge => {
      integer(a, 0, request.qubits - 1, 'edge endpoint');
      integer(b, 0, request.qubits - 1, 'edge endpoint');
      const normalized: Edge = a < b ? [a, b] : [b, a];
      if (a === b || edgeKeys.has(key(normalized)))
        throw new RangeError('Edges must be unique and non-self');
      edgeKeys.add(key(normalized));
      return normalized;
    })
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const ids = new Set<string>();
  const layouts = new Set<string>();
  return request.candidates
    .map((candidate): PreparedCandidate => {
      validateLayout(candidate.layout, request.qubits);
      if (!candidate.id || ids.has(candidate.id) || layouts.has(key(candidate.layout))) {
        throw new RangeError('Representative IDs and layouts must be distinct');
      }
      ids.add(candidate.id);
      layouts.add(key(candidate.layout));
      const continuationCost = candidate.continuationCost ?? 0;
      integer(continuationCost, 0, MAX_COST, 'continuation cost');
      return { ...candidate, continuationCost, tree: repairTree(candidate.layout, edges) };
    })
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}
function choose(
  rows: readonly WeightedLayout[],
  selected: readonly PreparedCandidate[],
): Choice[] | undefined {
  const choices: Choice[] = [];
  for (const row of rows) {
    let best: Choice | undefined;
    for (const candidate of selected) {
      const distance = candidate.tree.get(key(row.layout))?.distance;
      if (distance === undefined || distance > (row.maxRepairSwaps ?? Infinity)) continue;
      const weightedCost = row.weight * (distance + candidate.continuationCost);
      if (
        best === undefined ||
        weightedCost < best.weightedCost ||
        (weightedCost === best.weightedCost && distance < best.distance)
      ) {
        best = { row, candidate, distance, weightedCost };
      }
    }
    if (best === undefined) return undefined;
    choices.push(best);
  }
  return choices;
}
function materialize(choice: Choice): BoundedMappingRepairWitness {
  const swaps: Edge[] = [];
  let state = key(choice.row.layout);
  let node = choice.candidate.tree.get(state)!;
  while (node.swap !== undefined && node.next !== undefined) {
    swaps.push(node.swap);
    state = node.next;
    node = choice.candidate.tree.get(state)!;
  }
  if (swaps.length !== choice.distance || state !== key(choice.candidate.layout))
    throw new Error('Repair witness invariant violated');
  return {
    incomingId: choice.row.id,
    representativeId: choice.candidate.id,
    swaps,
    weightedCost: choice.weightedCost,
  };
}
interface SetEvaluation {
  readonly selected: readonly PreparedCandidate[];
  readonly initial: readonly Choice[];
  readonly loop: ReadonlyArray<{ readonly from: string; readonly choices: readonly Choice[] }>;
  readonly cost: number;
}
function total(choices: readonly Choice[]): number {
  return choices.reduce((sum, choice) => sum + choice.weightedCost, 0);
}
function solve(
  request: BoundedMappingRequest,
  loops?: ReadonlyMap<string, readonly WeightedLayout[]>,
) {
  const candidates = prepare(request);
  let best: SetEvaluation | undefined;
  let examined = 0;
  let feasible = 0;
  for (let mask = 1; mask < 1 << candidates.length; mask++) {
    const selected = candidates.filter((_, i) => ((mask >>> i) & 1) !== 0);
    if (selected.length > request.budget) continue;
    examined++;
    const initial = choose(request.incoming, selected);
    if (initial === undefined) continue;
    const loop: Array<SetEvaluation['loop'][number]> = [];
    let valid = true;
    let cost = total(initial);
    for (const candidate of selected) {
      if (loops === undefined) break;
      const choices = choose(loops.get(candidate.id)!, selected);
      if (choices === undefined) {
        valid = false;
        break;
      }
      loop.push({ from: candidate.id, choices });
      cost += total(choices);
    }
    if (!valid) continue;
    feasible++;
    if (
      best === undefined ||
      cost < best.cost ||
      (cost === best.cost && selected.length < best.selected.length)
    ) {
      best = { selected, initial, loop, cost };
    }
  }
  if (best === undefined) {
    return {
      status: 'infeasible' as const,
      examined,
      feasible,
      representativeIds: [],
      repairs: [],
      backedges: [],
      weightedCost: null,
    };
  }
  return {
    status: 'optimal-in-declared-candidates' as const,
    examined,
    feasible,
    representativeIds: best.selected.map((candidate) => candidate.id),
    repairs: best.initial.map(materialize),
    backedges: best.loop.map((entry) => ({
      from: entry.from,
      repairs: entry.choices.map(materialize),
    })),
    weightedCost: best.cost,
  };
}
/** Exact graph-distance facility selection for one compatible continuation.
 * Candidate set is supplied, not inferred; each branch has a concrete edge-SWAP witness.
 * Zero weight affects objective, never reachability or the repair budget.
 */
export function optimizeBoundedMappingMerge(request: BoundedMappingRequest) {
  return solve(request);
}
/** Exact entry/backedge closure under a declared loop-body exit table. We minimize
 * the sum of declared weighted initial and one-per-body backedge costs, NOT an
 * expected cost across an unknown number of iterations. Every selected body can
 * return to the selected set, independently of measurement probabilities.
 */
export function optimizeBoundedLoopMappings(request: BoundedLoopMappingRequest) {
  const loops = new Map<string, readonly WeightedLayout[]>();
  for (const representative of request.candidates) {
    validateRows(representative.backedges, request.qubits);
    loops.set(representative.id, representative.backedges);
  }
  return solve(request, loops);
}

export interface BinaryMappingPredictionRequest {
  /** A declared interval for P(outcome=1), using one common denominator. */
  readonly probability: {
    readonly lowerNumerator: number;
    readonly upperNumerator: number;
    readonly denominator: number;
  };
  readonly alternatives: ReadonlyArray<{
    readonly id: string;
    /** Compiled complete path costs for both actual outcomes, including repairs. */
    readonly actualOutcomeCosts: readonly number[];
  }>;
}

/** Robust binary branch prediction over declared probability uncertainty. The
 * endpoints suffice for affine expected cost, and for maximum regret against
 * the best fixed precompiled prediction at any probability in the interval.
 * This does not infer a confidence interval or choose a branch before measurement.
 */
export function selectRobustMappingPrediction(request: BinaryMappingPredictionRequest) {
  const { lowerNumerator: lo, upperNumerator: hi, denominator: den } = request.probability;
  integer(den, 1, MAX_COST, 'probability denominator');
  integer(lo, 0, den, 'lower probability numerator');
  integer(hi, lo, den, 'upper probability numerator');
  integer(request.alternatives.length, 1, 32, 'prediction count');
  const ids = new Set<string>();
  const rows = request.alternatives.map(({ id, actualOutcomeCosts: costs }) => {
    if (!id || ids.has(id)) throw new RangeError('Prediction IDs must be nonempty and unique');
    ids.add(id);
    if (costs.length !== 2) throw new RangeError('Both outcome costs are required');
    costs.forEach((cost) => {
      integer(cost, 0, MAX_COST, 'outcome cost');
    });
    const numerator = (p: number) => (den - p) * costs[0]! + p * costs[1]!;
    return {
      id,
      lowerProbabilityCostNumerator: numerator(lo),
      upperProbabilityCostNumerator: numerator(hi),
    };
  });
  const minimumAtLower = Math.min(...rows.map((row) => row.lowerProbabilityCostNumerator));
  const minimumAtUpper = Math.min(...rows.map((row) => row.upperProbabilityCostNumerator));
  const alternatives = rows.map((row) => ({
    ...row,
    worstCostNumerator: Math.max(
      row.lowerProbabilityCostNumerator,
      row.upperProbabilityCostNumerator,
    ),
    worstRegretNumerator: Math.max(
      row.lowerProbabilityCostNumerator - minimumAtLower,
      row.upperProbabilityCostNumerator - minimumAtUpper,
    ),
  }));
  const compareId = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  const minimaxCost = [...alternatives].sort(
    (a, b) => a.worstCostNumerator - b.worstCostNumerator || compareId(a.id, b.id),
  )[0]!;
  const minimaxRegret = [...alternatives].sort(
    (a, b) => a.worstRegretNumerator - b.worstRegretNumerator || compareId(a.id, b.id),
  )[0]!;
  return {
    denominator: den,
    alternatives,
    minimaxCostId: minimaxCost.id,
    minimaxRegretId: minimaxRegret.id,
  };
}

/** A pair of actual measurement outcomes that are jointly defined on every
 * modeled execution. Conditional branches not visited on all executions need
 * an explicit additional outcome, and are outside this binary-pair model. */
export interface JointMappingPredictionRequest {
  readonly marginals: {
    readonly firstOneNumerator: number;
    readonly secondOneNumerator: number;
    readonly denominator: number;
  };
  /** Optional observed/declaration of joint masses 00,01,10,11 over the same
   * denominator and same paired execution population as the marginals. */
  readonly jointNumerators?: readonly number[];
  readonly alternatives: ReadonlyArray<{
    readonly id: string;
    readonly actualPathCosts: readonly number[];
  }>;
}
/** Unlike multiplying marginal prediction probabilities, Fréchet endpoints
 * cover all joint laws compatible with the declared exact binary marginals.
 * Joint counts, if provided, must replay both marginals. The independent law
 * is reported only as a hypothetical comparison, never as a default.
 */
export function selectJointMappingPrediction(request: JointMappingPredictionRequest) {
  const { firstOneNumerator: p, secondOneNumerator: q, denominator: d } = request.marginals;
  integer(d, 1, MAX_COST, 'joint denominator');
  integer(p, 0, d, 'first marginal');
  integer(q, 0, d, 'second marginal');
  const frechetLower = Math.max(0, p + q - d),
    frechetUpper = Math.min(p, q);
  let low = frechetLower,
    high = frechetUpper;
  if (request.jointNumerators !== undefined) {
    const joint = request.jointNumerators;
    if (joint.length !== 4) throw new RangeError('Four joint outcomes are required');
    joint.forEach((count) => {
      integer(count, 0, d, 'joint mass');
    });
    if (
      joint.reduce((a, b) => a + b, 0) !== d ||
      joint[2]! + joint[3]! !== p ||
      joint[1]! + joint[3]! !== q
    )
      throw new RangeError('Joint counts do not replay the paired marginals');
    low = joint[3]!;
    high = low;
  }
  integer(request.alternatives.length, 1, 32, 'prediction count');
  const ids = new Set<string>();
  const rows = request.alternatives.map(({ id, actualPathCosts: costs }) => {
    if (!id || ids.has(id)) throw new RangeError('Prediction IDs must be nonempty and unique');
    ids.add(id);
    if (costs.length !== 4) throw new RangeError('All four actual path costs are required');
    costs.forEach((cost) => {
      integer(cost, 0, MAX_COST, 'path cost');
    });
    const cost = (t: number) =>
      (d - p - q + t) * costs[0]! + (q - t) * costs[1]! + (p - t) * costs[2]! + t * costs[3]!;
    const hypotheticalIndependentNumerator = (
      BigInt(d - p) * BigInt(d - q) * BigInt(costs[0]!) +
      BigInt(d - p) * BigInt(q) * BigInt(costs[1]!) +
      BigInt(p) * BigInt(d - q) * BigInt(costs[2]!) +
      BigInt(p) * BigInt(q) * BigInt(costs[3]!)
    ).toString();
    return {
      id,
      atLowerJointOneCostNumerator: cost(low),
      atUpperJointOneCostNumerator: cost(high),
      hypotheticalIndependentNumerator,
    };
  });
  const minLow = Math.min(...rows.map((r) => r.atLowerJointOneCostNumerator));
  const minHigh = Math.min(...rows.map((r) => r.atUpperJointOneCostNumerator));
  const alternatives = rows.map((r) => ({
    ...r,
    bestCostNumerator: Math.min(r.atLowerJointOneCostNumerator, r.atUpperJointOneCostNumerator),
    worstCostNumerator: Math.max(r.atLowerJointOneCostNumerator, r.atUpperJointOneCostNumerator),
    worstRegretNumerator: Math.max(
      r.atLowerJointOneCostNumerator - minLow,
      r.atUpperJointOneCostNumerator - minHigh,
    ),
  }));
  const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  const minimaxCost = [...alternatives].sort(
    (a, b) => a.worstCostNumerator - b.worstCostNumerator || cmp(a.id, b.id),
  )[0]!;
  const minimaxRegret = [...alternatives].sort(
    (a, b) => a.worstRegretNumerator - b.worstRegretNumerator || cmp(a.id, b.id),
  )[0]!;
  return {
    denominator: d,
    frechetLower,
    frechetUpper,
    usedLowerJointOne: low,
    usedUpperJointOne: high,
    evidence:
      request.jointNumerators === undefined
        ? ('marginals-only' as const)
        : ('declared-paired-joint' as const),
    hypotheticalIndependentDenominator: (BigInt(d) ** 2n).toString(),
    alternatives,
    minimaxCostId: minimaxCost.id,
    minimaxRegretId: minimaxRegret.id,
  };
}
