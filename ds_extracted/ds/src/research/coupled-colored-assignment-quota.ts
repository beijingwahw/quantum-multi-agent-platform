import {
  couplingKey,
  isValidAssignment,
  validateAssignmentProblem,
  type AssignmentProblem,
} from '../core/quantum-optimizer.js';
import {
  exactQpuWelfareModel,
  snapshotAssignmentProblem,
} from '../core/qpu/exact-assignment-welfare.js';
import { exactBinary64Units } from '../utils/exact-binary64.js';

export interface CoupledColoredAssignmentQuotaRequest {
  readonly problem: AssignmentProblem;
  readonly quotas: ReadonlyArray<{ readonly color: string; readonly minimumUnits: number }>;
  /** One explicit resource class and unit count per eligible assignment edge.
   * Ineligible and uncolored edges both use null. */
  readonly labels: ReadonlyArray<
    ReadonlyArray<null | { readonly color: string; readonly units: number }>
  >;
  readonly objective: 'strict-quotas' | 'minimum-total-deficit';
  readonly maxNodes: number;
  readonly maxWork: number;
}

/** Finite reference for the actual hard quadratic assignment objective.
 * Unlike the additive quota DP, prefixes with equal used-agent masks must
 * not be merged: future pair rewards depend on the exact selected cells. */
export function optimizeCoupledColoredAssignmentQuotas(r: CoupledColoredAssignmentQuotaRequest) {
  const m = r.problem.taskIds.length,
    n = r.problem.agentIds.length,
    k = r.quotas.length;
  const int = (x: number, lo: number, hi: number) => Number.isSafeInteger(x) && x >= lo && x <= hi;
  const objective: unknown = r.objective;
  if (
    m < 1 ||
    m > 12 ||
    n < m ||
    n > 20 ||
    k < 1 ||
    k > 8 ||
    r.problem.couplings.size > 28680 ||
    r.labels.length !== m ||
    Array.from({ length: m }, (_, i) => r.labels[i]).some((row) => row?.length !== n) ||
    !int(r.maxNodes, 1, 1000000) ||
    !int(r.maxWork, 1, 20000000) ||
    (objective !== 'strict-quotas' && objective !== 'minimum-total-deficit')
  )
    throw new RangeError('Invalid finite coupled quota census request');
  const p = snapshotAssignmentProblem(r.problem);
  validateAssignmentProblem(p);
  const quotas = r.quotas.map((q) => ({ ...q }));
  const colors = new Map<string, number>();
  for (const [i, q] of quotas.entries()) {
    if (
      typeof q.color !== 'string' ||
      !q.color ||
      q.color.length > 256 ||
      colors.has(q.color) ||
      !int(q.minimumUnits, 0, 100000)
    )
      throw new RangeError('Invalid finite declared quota');
    colors.set(q.color, i);
  }
  const labels = r.labels.map((row, t) =>
    Array.from({ length: n }, (_, a) => {
      const e = row[a];
      if (e === null) return null;
      if (e === undefined) throw new RangeError('Missing explicit coupled quota label');
      const color = colors.get(e.color);
      if (color === undefined || p.ineligible[t]![a] || !int(e.units, 0, 100000))
        throw new RangeError('Invalid coupled quota label');
      return { color, units: e.units };
    }),
  );
  const weights = p.weights.map((row) => row.map(exactBinary64Units));
  const pair = new Map([...p.couplings].map(([key, v]) => [key, exactBinary64Units(v)]));
  const assignment = Array<number>(m).fill(-1),
    count = Array<number>(k).fill(0);
  const deficit = (counts: readonly number[]) =>
    quotas.reduce((sum, q, i) => sum + Math.max(0, q.minimumUnits - counts[i]!), 0);
  type Candidate = { assignment: number[]; counts: number[]; welfare: bigint; deficit: number };
  const state: { best: Candidate | null; exhausted: boolean } = { best: null, exhausted: false };
  let nodes = 0,
    work = 0,
    feasibleAssignments = 0;
  const spend = (amount: number) => {
    if (amount > r.maxWork - work) {
      state.exhausted = true;
      return false;
    }
    work += amount;
    return true;
  };
  function visit(t: number, used: number, welfare: bigint): void {
    if (nodes === r.maxNodes) {
      state.exhausted = true;
      return;
    }
    nodes++;
    if (t === m) {
      if (!spend(k + m)) return;
      feasibleAssignments++;
      const d = deficit(count),
        old = state.best;
      if (old === null || d < old.deficit || (d === old.deficit && welfare > old.welfare))
        state.best = { assignment: [...assignment], counts: [...count], deficit: d, welfare };
      return;
    }
    for (let a = 0; a < n; a++) {
      if (!spend(1)) return;
      if (p.ineligible[t]![a] || (used & (1 << a)) !== 0) continue;
      if (!spend(t + 1)) return;
      let value = weights[t]![a]!;
      for (let u = 0; u < t; u++)
        value += pair.get(couplingKey(u * n + assignment[u]!, t * n + a, m * n)) ?? 0n;
      const label = labels[t]![a];
      if (label) count[label.color]! += label.units;
      assignment[t] = a;
      visit(t + 1, used | (1 << a), welfare + value);
      if (label) count[label.color]! -= label.units;
      if (state.exhausted) return;
    }
  }
  visit(0, 0, 0n);
  const scope = 'exact-declared-coupled-hard-injection-quota-census-not-quantum-hardware' as const;
  const report = () => ({ scope, nodes, work, feasibleAssignments });
  const withheld = () => ({
    ...report(),
    status: 'budget-exhausted' as const,
    assignment: null,
    relaxedWitness: null,
  });
  if (state.exhausted) return withheld();
  const best = state.best;
  if (best === null)
    return {
      ...report(),
      status: 'hard-injection-infeasible' as const,
      assignment: null,
      relaxedWitness: null,
    };
  if (!spend(m + k + p.couplings.size)) return withheld();
  const replay = Array<number>(k).fill(0);
  for (const [t, a] of best.assignment.entries()) {
    const e = labels[t]![a];
    if (e) replay[e.color]! += e.units;
  }
  if (
    !isValidAssignment(p, best.assignment) ||
    exactQpuWelfareModel(p).score(best.assignment) !== best.welfare ||
    replay.some((x, i) => x !== best.counts[i]) ||
    deficit(replay) !== best.deficit
  )
    throw new Error('Coupled quota witness replay mismatch');
  const witness = {
    pairs: best.assignment.map((a, t) => ({ task: p.taskIds[t]!, agent: p.agentIds[a]! })),
    welfareNumerator: best.welfare.toString(),
    exponent2: -1074 as const,
    totalDeficitUnits: best.deficit,
    quotas: quotas.map((q, i) => ({
      color: q.color,
      requiredUnits: q.minimumUnits,
      achievedUnits: replay[i]!,
      deficitUnits: Math.max(0, q.minimumUnits - replay[i]!),
    })),
  };
  if (objective === 'strict-quotas' && best.deficit > 0)
    return {
      ...report(),
      status: 'strict-quota-infeasible' as const,
      assignment: null,
      relaxedWitness: witness,
    };
  return {
    ...report(),
    status:
      objective === 'strict-quotas'
        ? ('optimal-strict-quota' as const)
        : ('optimal-minimum-total-deficit' as const),
    assignment: witness,
    relaxedWitness: null,
  };
}
