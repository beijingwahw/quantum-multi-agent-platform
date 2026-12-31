import { createHash } from 'node:crypto';
import {
  validateAssignmentProblem,
  decodeCouplingKey,
  isValidAssignment,
  type AssignmentProblem,
} from '../core/quantum-optimizer.js';
import {
  snapshotAssignmentProblem,
  exactQpuWelfareModel,
  roundedQpuWelfare,
} from '../core/qpu/exact-assignment-welfare.js';
import { exactBinary64Units as units } from '../utils/exact-binary64.js';
/** Exact bounded branch and bound for the hard feasible, coupled
 * assignment objective. Per-node doubled pair-max relaxation is solved
 * by an exact rectangular Hungarian primal/dual certificate. */
export interface HardQuadraticAssignmentOptions {
  readonly maxNodes: number;
  readonly maxWork: number;
}
class Exhausted extends Error {}
type W = bigint | null;
function matching(matrix: W[][], tick: () => void) {
  const m = matrix.length,
    n = matrix[0]?.length ?? 0;
  if (m === 0) return { assignment: [] as number[], value: 0n };
  if (m > n) return null;
  const u = Array<bigint>(m + 1).fill(0n),
    v = Array<bigint>(n + 1).fill(0n);
  const p = Array<number>(n + 1).fill(0),
    way = Array<number>(n + 1).fill(0);
  for (let i = 1; i <= m; i++) {
    p[0] = i;
    let j0 = 0;
    const minv = Array<W>(n + 1).fill(null),
      used = Array<boolean>(n + 1).fill(false);
    do {
      used[j0] = true;
      const i0 = p[j0]!;
      let delta: W = null,
        j1 = -1;
      for (let j = 1; j <= n; j++) {
        tick();
        if (used[j]) continue;
        const w = matrix[i0 - 1]![j - 1] ?? null;
        if (w !== null) {
          const cur = -w - u[i0]! - v[j]!;
          const old = minv[j] ?? null;
          if (old === null || cur < old) {
            minv[j] = cur;
            way[j] = j0;
          }
        }
        const slack = minv[j] ?? null;
        if (slack !== null && (delta === null || slack < delta)) {
          delta = slack;
          j1 = j;
        }
      }
      if (delta === null || j1 < 0) return null;
      for (let j = 0; j <= n; j++) {
        tick();
        if (used[j]) {
          u[p[j]!]! += delta;
          v[j]! -= delta;
        } else {
          const z = minv[j] ?? null;
          if (z !== null) minv[j] = z - delta;
        }
      }
      j0 = j1;
    } while (p[j0] !== 0);
    do {
      const j1 = way[j0]!;
      p[j0] = p[j1]!;
      j0 = j1;
    } while (j0 !== 0);
  }
  const assignment = Array<number>(m).fill(-1);
  for (let j = 1; j <= n; j++) if (p[j] !== 0) assignment[p[j]! - 1] = j - 1;
  let value = 0n;
  for (let i = 0; i < m; i++) {
    const j = assignment[i]!,
      w = matrix[i]![j];
    if (j < 0 || w === null || w === undefined) throw new Error('Invalid exact matching witness');
    value += w;
    for (let c = 0; c < n; c++) {
      tick();
      const w = matrix[i]![c] ?? null;
      if (w !== null && -w - u[i + 1]! - v[c + 1]! < 0n)
        throw new Error('Exact matching dual infeasible');
    }
  }
  if (
    v.slice(1).some((x) => x > 0n) ||
    u.slice(1).reduce((s, x) => s + x, 0n) + v.slice(1).reduce((s, x) => s + x, 0n) !== -value
  )
    throw new Error('Exact matching primal and dual objectives differ');
  return { assignment, value };
}
/** Hard objective digest excludes penalty coefficients not used by this model. */
export function hardQuadraticAssignmentDigest(p: AssignmentProblem): string {
  validateAssignmentProblem(p);
  return createHash('sha256')
    .update(
      JSON.stringify({
        taskIds: p.taskIds,
        agentIds: p.agentIds,
        weights: p.weights.map((row) => row.map((x) => String(units(x)))),
        ineligible: p.ineligible,
        couplings: [...p.couplings]
          .sort((a, b) => a[0] - b[0])
          .map(([k, v]) => [k, String(units(v))]),
      }),
    )
    .digest('hex');
}
export function solveHardQuadraticAssignmentBound(
  input: AssignmentProblem,
  o: HardQuadraticAssignmentOptions,
) {
  const p = snapshotAssignmentProblem(input);
  validateAssignmentProblem(p);
  const m = p.taskIds.length,
    n = p.agentIds.length,
    N = m * n;
  if (
    m < 1 ||
    m > 20 ||
    n < 1 ||
    n > 32 ||
    !Number.isSafeInteger(o.maxNodes) ||
    o.maxNodes < 1 ||
    o.maxNodes > 100000 ||
    !Number.isSafeInteger(o.maxWork) ||
    o.maxWork < 1 ||
    o.maxWork > 20000000
  )
    throw new RangeError('Invalid bounded hard quadratic assignment reference');
  const W = p.weights.map((row) => row.map(units)),
    Q = new Map<number, bigint>();
  for (const [key, x] of p.couplings) {
    const { q1, q2 } = decodeCouplingKey(key, N);
    Q.set(q1 * N + q2, units(x));
  }
  const pair = (t: number, a: number, u: number, b: number) => {
    const x = t * n + a,
      y = u * n + b;
    return Q.get(Math.min(x, y) * N + Math.max(x, y)) ?? 0n;
  };
  const modelDigest = hardQuadraticAssignmentDigest(p);

  const order = Array.from({ length: m }, (_, i) => i).sort(
    (a, b) =>
      p.ineligible[a]!.filter((x) => !x).length - p.ineligible[b]!.filter((x) => !x).length ||
      a - b,
  );
  const model = exactQpuWelfareModel(p);
  let work = 0,
    nodes = 0,
    pruned = 0,
    feasibleRelaxations = 0,
    best: bigint | null = null,
    bestAssignment: number[] | null = null;
  const tick = () => {
    if (work === o.maxWork) throw new Exhausted();
    work++;
  };
  // Independent simple initial bound; all positive pair terms may be
  // counted even if incompatible. All signed assigned weights are included.
  let initial = 0n;
  for (let t = 0; t < m; t++) {
    const row = W[t]!.filter((_, a) => !p.ineligible[t]![a]);
    if (row.length === 0)
      return {
        status: 'infeasible' as const,
        assignment: null,
        objective: null,
        upperBound: null,
        absoluteGap: null,
        nodesVisited: 0,
        work: 0,
        pruned: 0,
        feasibleRelaxations: 0,
        modelDigest,
      };
    initial += row.reduce((a, b) => (a > b ? a : b));
  }
  for (const v of Q.values()) if (v > 0n) initial += v;
  interface Node {
    prefix: number[];
    used: bigint;
    current: bigint;
    upper2: bigint;
  }
  const stack: Node[] = [{ prefix: [], used: 0n, current: 0n, upper2: 2n * initial }];
  function candidate(a: number[]) {
    if (!isValidAssignment(p, a)) throw new Error('Relaxation produced illegal hard candidate');
    const score = model.score(a);
    if (best === null || score > best) {
      best = score;
      bestAssignment = Array.from(a);
    }
  }
  function evaluate(node: Node): { upper2: bigint; firstAgent: number } | null {
    const k = node.prefix.length,
      remaining = order.slice(k),
      available = Array.from({ length: n }, (_, i) => i).filter(
        (a) => (node.used & (1n << BigInt(a))) === 0n,
      );
    const weights: W[][] = remaining.map((t) =>
      available.map((a) => {
        if (p.ineligible[t]![a]) return null;
        let base = W[t]![a]!;
        for (let j = 0; j < k; j++) {
          tick();
          base += pair(t, a, order[j]!, node.prefix[j]!);
        }
        let relaxed = 2n * base;
        for (const u of remaining)
          if (t !== u) {
            let max: W = null;
            for (const b of available) {
              tick();
              if (b === a || p.ineligible[u]![b]) continue;
              const v = pair(t, a, u, b);
              if (max === null || v > max) max = v;
            }
            if (max === null) return null;
            relaxed += max;
          }
        return relaxed;
      }),
    );
    const match = matching(weights, tick);
    if (match === null) return null;
    feasibleRelaxations++;
    const a = Array<number>(m).fill(-1);
    for (let j = 0; j < k; j++) a[order[j]!] = node.prefix[j]!;
    for (let j = 0; j < remaining.length; j++) a[remaining[j]!] = available[match.assignment[j]!]!;
    candidate(a);
    const ub = 2n * node.current + match.value,
      upper2 = ub < node.upper2 ? ub : node.upper2;
    if (2n * model.score(a) > upper2)
      throw new Error('Relaxation bound contradicted by feasible assignment');
    return { upper2, firstAgent: a[remaining[0]!]! };
  }
  while (stack.length && nodes < o.maxNodes) {
    const node = stack.pop()!;
    const currentBest = (): bigint | null => best;
    const incumbent = currentBest();
    if (incumbent !== null && node.upper2 <= 2n * incumbent) {
      pruned++;
      continue;
    }
    nodes++;
    if (node.prefix.length === m) {
      const a = Array<number>(m).fill(-1);
      order.forEach((t, j) => {
        a[t] = node.prefix[j]!;
      });
      candidate(a);
      continue;
    }
    let ev: ReturnType<typeof evaluate>;
    try {
      ev = evaluate(node);
    } catch (e) {
      if (e instanceof Exhausted) {
        stack.push(node);
        break;
      }
      throw e;
    }
    if (ev === null) {
      pruned++;
      continue;
    }
    const updated = currentBest();
    if (updated !== null && ev.upper2 <= 2n * updated) {
      pruned++;
      continue;
    }
    const k = node.prefix.length,
      t = order[k]!;
    const children: Node[] = [];
    for (let a = 0; a < n; a++) {
      if (p.ineligible[t]![a] || (node.used & (1n << BigInt(a))) !== 0n) continue;
      let current = node.current + W[t]![a]!;
      for (let j = 0; j < k; j++) current += pair(t, a, order[j]!, node.prefix[j]!);
      children.push({
        prefix: [...node.prefix, a],
        used: node.used | (1n << BigInt(a)),
        current,
        upper2: ev.upper2,
      });
    }
    children.sort((a, b) =>
      a.prefix[k] === b.prefix[k]
        ? 0
        : a.prefix[k] === ev.firstAgent
          ? -1
          : b.prefix[k] === ev.firstAgent
            ? 1
            : a.current > b.current
              ? -1
              : a.current < b.current
                ? 1
                : a.prefix[k]! - b.prefix[k]!,
    );
    for (let i = children.length - 1; i >= 0; i--) stack.push(children[i]!);
  }
  const final = (): { score: bigint | null; assignment: number[] | null } => ({
    score: best,
    assignment: bestAssignment,
  });
  const incumbent = final();
  const score = incumbent.score,
    assignment = incumbent.assignment;
  const bound2 = stack.reduce<bigint | null>(
    (a, x) => (a === null || x.upper2 > a ? x.upper2 : a),
    score === null ? null : 2n * score,
  );
  const optimal = score !== null && bound2 !== null && bound2 <= 2n * score;
  const to = (v: bigint | null) =>
    v === null ? null : { numerator: v.toString(), exponent2: -1074 as const };
  // ceil division of doubled upper bound, including negative signed welfare.
  const upper = bound2 === null ? null : bound2 >= 0n ? (bound2 + 1n) / 2n : bound2 / 2n;
  const status = optimal
    ? ('optimal' as const)
    : stack.length === 0 && score === null
      ? ('infeasible' as const)
      : ('budget-exhausted' as const);

  return {
    status,
    assignment,
    objective: to(score),
    upperBound: status === 'infeasible' ? null : to(upper),
    absoluteGap: score === null || upper === null ? null : to(upper - score),
    roundedObjective: score === null ? null : roundedQpuWelfare(score),
    nodesVisited: nodes,
    work,
    pruned,
    feasibleRelaxations,
    modelDigest,
    scope: 'hard-feasible-exact-dyadic-bound' as const,
  };
}
