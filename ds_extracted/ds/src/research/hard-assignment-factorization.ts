/** Exact additive hard-assignment factorization; no effective coupling cut. */
import {
  validateAssignmentProblem,
  decodeCouplingKey,
  isValidAssignment,
  type AssignmentProblem,
} from '../core/quantum-optimizer.js';
import {
  exactPartialAssignmentWelfare,
  snapshotAssignmentProblem,
} from '../core/qpu/exact-assignment-welfare.js';
import { hardQuadraticAssignmentDigest } from './hard-quadratic-assignment-bound.js';
import { exactBinary64Units } from '../utils/exact-binary64.js';

export interface HardAssignmentFactorizationOptions {
  readonly maxNodes: number;
  readonly maxWork: number;
}
export interface HardAssignmentComponentProof {
  readonly taskIds: readonly string[];
  readonly agentIds: readonly string[];
  readonly optimumUnits: string;
  readonly feasibleAssignments: number;
  readonly nodesVisited: number;
}
export interface HardAssignmentFactorizationReport {
  readonly scope: 'hard-feasible-exact-additive-factorization';
  readonly status: 'exact-factorized' | 'not-factorizable' | 'infeasible' | 'budget-exhausted';
  readonly modelDigest: string | null;
  readonly components: readonly HardAssignmentComponentProof[];
  readonly componentCount: number;
  readonly ignoredHardZeroCouplings: number;
  readonly optimumUnits: string | null;
  readonly assignment: readonly number[] | null;
  readonly feasibleAssignmentCount: string | null;
  readonly nodesVisited: number;
  readonly work: number;
}
class Exhausted extends Error {}
/** Connect tasks that share an eligible agent (hard capacity coupling), and
 * both endpoints of every nonzero potentially active objective interaction.
 * Same-task, same-agent, forbidden-cell and zero-coefficient terms vanish
 * on every legal assignment. The remaining disconnected components have
 * a Cartesian feasible set and additive exact dyadic objective. */
export function solveFactorizedHardAssignment(
  input: AssignmentProblem,
  o: HardAssignmentFactorizationOptions,
): HardAssignmentFactorizationReport {
  if (
    !Number.isSafeInteger(o.maxNodes) ||
    o.maxNodes < 1 ||
    o.maxNodes > 1_000_000 ||
    !Number.isSafeInteger(o.maxWork) ||
    o.maxWork < 1 ||
    o.maxWork > 20_000_000
  )
    throw new RangeError('Invalid factorized assignment proof budget');
  const m = input.taskIds.length,
    n = input.agentIds.length;
  let work = 0,
    nodesVisited = 0,
    ignored = 0,
    componentCount = 0,
    modelDigest: string | null = null;
  const proofs: HardAssignmentComponentProof[] = [];
  const base = (
    status: HardAssignmentFactorizationReport['status'],
  ): HardAssignmentFactorizationReport => ({
    scope: 'hard-feasible-exact-additive-factorization',
    status,
    modelDigest,
    components: proofs,
    componentCount,
    ignoredHardZeroCouplings: ignored,
    optimumUnits: null,
    assignment: null,
    feasibleAssignmentCount: null,
    nodesVisited,
    work,
  });
  const charge = (k = 1) => {
    if (k > o.maxWork - work) throw new Exhausted();
    work += k;
  };
  if (m < 1 || n < 1 || m * n > 1_000_000 || input.couplings.size > 1_000_000)
    return base('budget-exhausted');
  try {
    // Bound each whole preprocessing pass of the original representation.
    charge(3 * (m * n + input.couplings.size) + m + n);
    validateAssignmentProblem(input);
    const p = snapshotAssignmentProblem(input);
    if (m > n) return base('infeasible');
    const parent = Array.from({ length: m }, (_, i) => i),
      ranks = new Uint8Array(m);
    function find(a: number): number {
      let root = a;
      while (parent[root] !== root) root = parent[root]!;
      while (parent[a] !== a) {
        const next = parent[a]!;
        parent[a] = root;
        a = next;
      }
      return root;
    }
    function join(a: number, b: number) {
      let x = find(a),
        y = find(b);
      if (x === y) return;
      if (ranks[x]! < ranks[y]!) [x, y] = [y, x];
      parent[y] = x;
      if (ranks[x] === ranks[y]) ranks[x]!++;
    }
    const firstTask = new Int32Array(n).fill(-1),
      edges: number[][] = [];
    for (let t = 0; t < m; t++) {
      const row: number[] = [];
      for (let a = 0; a < n; a++)
        if (!p.ineligible[t]![a]) {
          charge();
          row.push(a);
          const first = firstTask[a]!;
          if (first === -1) firstTask[a] = t;
          else join(t, first);
        }
      if (row.length === 0) return base('infeasible');
      edges.push(row);
    }
    type Coupling = { t1: number; a1: number; t2: number; a2: number; value: bigint };
    const effective: Coupling[] = [];
    for (const [key, value] of p.couplings) {
      charge();
      const { q1, q2 } = decodeCouplingKey(key, m * n),
        t1 = Math.floor(q1 / n),
        t2 = Math.floor(q2 / n),
        a1 = q1 % n,
        a2 = q2 % n;
      if (value === 0 || t1 === t2 || a1 === a2 || p.ineligible[t1]![a1] || p.ineligible[t2]![a2]) {
        ignored++;
        continue;
      }
      join(t1, t2);
      effective.push({ t1, a1, t2, a2, value: exactBinary64Units(value) });
    }
    const groups = new Map<
      number,
      { tasks: number[]; agents: Set<number>; couplings: Coupling[] }
    >();
    for (let t = 0; t < m; t++) {
      const root = find(t);
      let g = groups.get(root);
      if (g === undefined) {
        g = { tasks: [], agents: new Set(), couplings: [] };
        groups.set(root, g);
      }
      g.tasks.push(t);
      for (const a of edges[t]!) g.agents.add(a);
    }
    componentCount = groups.size;
    if (componentCount < 2) return base('not-factorizable');
    modelDigest = hardQuadraticAssignmentDigest(p);
    for (const c of effective) {
      if (find(c.t1) !== find(c.t2)) throw new Error('Effective interaction crosses a factor');
      groups.get(find(c.t1))!.couplings.push(c);
    }
    const global = Array<number>(m).fill(-1),
      chosen = Array<number>(m).fill(-1);
    let total = 0n,
      cardinality = 1n;
    for (const g of [...groups.values()].sort((a, b) => a.tasks[0]! - b.tasks[0]!)) {
      if (g.tasks.length > 128) throw new Exhausted();
      if (g.tasks.length > g.agents.size) return base('infeasible');
      const tasks = g.tasks,
        used = new Set<number>();
      // Store only eligible coefficients; their dyadics are exact, including
      // subnormals and signed cancellation.
      const weights = tasks.map((t) => edges[t]!.map((a) => exactBinary64Units(p.weights[t]![a]!)));
      let optimum: bigint | null = null,
        witness: number[] | null = null,
        count = 0;
      const before = nodesVisited;
      function visit(k: number, linear: bigint) {
        if (nodesVisited >= o.maxNodes) throw new Exhausted();
        nodesVisited++;
        charge();
        if (k === tasks.length) {
          let value = linear;
          for (const c of g.couplings) {
            charge();
            if (chosen[c.t1] === c.a1 && chosen[c.t2] === c.a2) value += c.value;
          }
          count++;
          if (optimum === null || value > optimum) {
            optimum = value;
            witness = tasks.map((t) => chosen[t]!);
          }
          return;
        }
        const t = tasks[k]!,
          row = edges[t]!;
        for (let i = 0; i < row.length; i++) {
          charge();
          const a = row[i]!;
          if (used.has(a)) continue;
          used.add(a);
          chosen[t] = a;
          visit(k + 1, linear + weights[k]![i]!);
          chosen[t] = -1;
          used.delete(a);
        }
      }
      visit(0, 0n);
      const done = (): { value: bigint | null; witness: number[] | null } => ({
        value: optimum,
        witness,
      });
      const result = done();
      if (result.value === null || result.witness === null) return base('infeasible');
      total += result.value;
      cardinality *= BigInt(count);
      for (let i = 0; i < tasks.length; i++) global[tasks[i]!] = result.witness[i]!;
      proofs.push({
        taskIds: tasks.map((t) => p.taskIds[t]!),
        agentIds: [...g.agents].sort((a, b) => a - b).map((a) => p.agentIds[a]!),
        optimumUnits: result.value.toString(),
        feasibleAssignments: count,
        nodesVisited: nodesVisited - before,
      });
    }
    charge(m + p.couplings.size);
    if (!isValidAssignment(p, global) || exactPartialAssignmentWelfare(p, global) !== total)
      throw new Error('Factorized hard assignment witness contradicts original objective');
    return {
      ...base('exact-factorized'),
      optimumUnits: total.toString(),
      assignment: global,
      feasibleAssignmentCount: cardinality.toString(),
    };
  } catch (e) {
    if (e instanceof Exhausted) return base('budget-exhausted');
    throw e;
  }
}
