import {
  certifyGraphStateBroadcastFidelity,
  type GraphStateBroadcastWitnessRequest,
} from './graph-state-broadcast-fidelity.js';
export interface GraphBroadcastAllocationRequest {
  readonly tasks: ReadonlyArray<{
    readonly id: string;
    readonly weight: number;
    readonly witness: Omit<GraphStateBroadcastWitnessRequest, 'ghzDimension' | 'outgoingRecords'>;
  }>;
  readonly totalQubitGhzStates: number;
  readonly totalOutgoingBits: number;
  readonly maxTransitions: number;
}
const int = (x: number, lo: number, hi: number) => Number.isSafeInteger(x) && x >= lo && x <= hi;
interface Node {
  readonly ghz: number;
  readonly bits: number;
  readonly benefit: bigint;
  readonly unweighted: number;
  readonly previous: Node | null;
  readonly assignedGhz: number;
  readonly assignedBits: number;
}
/** Exact finite scheduling over independent per-target common-GHZ
 * protocols from arXiv:2612.46843v1 Theorem 3. Resource dimensions and
 * message-record cardinalities are powers of two. The product of target
 * squared fidelities is dyadic; minimize weighted negative log2 fidelity,
 * then unweighted negative log2 fidelity, within declared total resources.
 * This is not an optimum over arbitrary joint multi-target LOCC protocols.
 */
export function optimizeGraphBroadcastBudgetAllocation(r: GraphBroadcastAllocationRequest) {
  const G = r.totalQubitGhzStates,
    B = r.totalOutgoingBits;
  if (
    !int(r.tasks.length, 1, 64) ||
    !int(G, 0, 256) ||
    !int(B, 0, 256) ||
    !int(r.maxTransitions, 1, 2_000_000)
  )
    throw new RangeError('Invalid bounded graph broadcast allocation');
  const ids = new Set<string>();
  const requirements = r.tasks.map((t) => {
    if (!t.id || ids.has(t.id) || !int(t.weight, 1, 10000))
      throw new RangeError('Invalid graph broadcast task identity or weight');
    ids.add(t.id);
    const result = certifyGraphStateBroadcastFidelity({
      ...t.witness,
      ghzDimension: '1',
      outgoingRecords: '1',
    });
    if (result.status !== 'exact-certified') return null;
    return {
      id: t.id,
      weight: t.weight,
      ghz: result.perfectRequirements.qubitGhzStates,
      bits: result.perfectRequirements.outgoingBits,
    };
  });
  if (requirements.some((x) => x === null))
    return { status: 'uncertified-graph-task' as const, transitions: 0, allocations: null };
  const taskList = requirements.filter((x) => x !== null);
  const key = (g: number, b: number) => g * (B + 1) + b;
  const better = (a: Node, b: Node) =>
    a.benefit > b.benefit || (a.benefit === b.benefit && a.unweighted > b.unweighted);
  let states = new Map<number, Node>([
      [
        0,
        {
          ghz: 0,
          bits: 0,
          benefit: 0n,
          unweighted: 0,
          previous: null,
          assignedGhz: 0,
          assignedBits: 0,
        },
      ],
    ]),
    transitions = 0;
  for (const task of taskList) {
    const next = new Map<number, Node>();
    for (const state of states.values()) {
      // Each achievable deficit d requires at least R-d GHZ and C-d
      // outgoing bits. Excess on only one side never improves fidelity.
      for (let k = 0; k <= Math.min(task.ghz, G - state.ghz); k++) {
        if (transitions >= r.maxTransitions)
          return { status: 'budget-exhausted' as const, transitions, allocations: null };
        transitions++;
        const d = task.ghz - k,
          b = Math.max(0, task.bits - d);
        if (state.bits + b > B) continue;
        const candidate: Node = {
          ghz: state.ghz + k,
          bits: state.bits + b,
          benefit: state.benefit + BigInt(task.weight) * BigInt(k),
          unweighted: state.unweighted + k,
          previous: state,
          assignedGhz: k,
          assignedBits: b,
        };
        const code = key(candidate.ghz, candidate.bits),
          prior = next.get(code);
        if (prior === undefined || better(candidate, prior)) next.set(code, candidate);
      }
    }
    states = next;
  }
  let winner: Node | null = null;
  for (const state of states.values())
    if (
      winner === null ||
      better(state, winner) ||
      (state.benefit === winner.benefit &&
        state.unweighted === winner.unweighted &&
        state.ghz + state.bits < winner.ghz + winner.bits)
    )
      winner = state;
  if (winner === null) throw new Error('Graph broadcast zero-allocation invariant');
  const allocations: Array<{
    id: string;
    qubitGhzStates: number;
    outgoingBits: number;
    squaredFidelityDyadicExponent: number;
    weight: number;
  }> = [];
  let cursor: Node = winner;
  for (let i = taskList.length - 1; i >= 0; i--) {
    const t = taskList[i]!,
      deficit = Math.max(0, t.ghz - cursor.assignedGhz, t.bits - cursor.assignedBits);
    allocations.push({
      id: t.id,
      qubitGhzStates: cursor.assignedGhz,
      outgoingBits: cursor.assignedBits,
      squaredFidelityDyadicExponent: -deficit,
      weight: t.weight,
    });
    if (cursor.previous === null) throw new Error('Missing graph budget witness');
    cursor = cursor.previous;
  }
  allocations.reverse();
  const weighted = allocations.reduce(
      (s, a) => s - BigInt(a.squaredFidelityDyadicExponent) * BigInt(a.weight),
      0n,
    ),
    unweighted = allocations.reduce((s, a) => s + a.squaredFidelityDyadicExponent, 0);
  if (
    winner.benefit !==
    taskList.reduce((s, t) => s + BigInt(t.weight) * BigInt(t.ghz), 0n) - weighted
  )
    throw new Error('Graph budget score replay mismatch');
  return {
    status: 'optimal' as const,
    transitions,
    allocations,
    weightedNegativeLog2SquaredFidelity: weighted.toString(),
    productSquaredFidelityDyadicExponent: unweighted,
    usedQubitGhzStates: winner.ghz,
    usedOutgoingBits: winner.bits,
    scope:
      'independent-common-ghz-product-protocol-allocation-not-global-multitarget-locc' as const,
  };
}
