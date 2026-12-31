import { propagateJobShopWindows, validateJobShopSchedule } from '../core/job-shop-windows.js';
import type {
  JobShopDisjunctiveProofRequest,
  certifyJobShopDisjunctiveProof,
} from './job-shop-disjunctive-proof.js';
export type JobShopDisjunctiveProofReport = ReturnType<typeof certifyJobShopDisjunctiveProof>;
/** Verify the explicit proof tree without running a scheduler: branches
 * partition all feasible resource orders and each leaf independently
 * contradicts precedence, duration horizon or resource load. */
export function verifyJobShopDisjunctiveProof(
  input: JobShopDisjunctiveProofRequest,
  claimed: JobShopDisjunctiveProofReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    ops = r.operations,
    n = ops.length,
    safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (
    !safe(n, 1, 64) ||
    !safe(r.horizon, 0, Number.MAX_SAFE_INTEGER) ||
    !safe(r.maximumNodes, 1, 100000) ||
    !safe(r.maximumWork, 1, 100000000) ||
    (r.maximumEnergyChecks !== undefined && !safe(r.maximumEnergyChecks, 0, 10000000))
  )
    throw new RangeError('Invalid bounded disjunctive replay request');
  propagateJobShopWindows(ops, r.horizon);
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  if (
    !Object.is(p.scope, 'bounded-classical-job-shop-disjunctive-infeasibility-tree') ||
    p.certificate.horizon !== r.horizon ||
    !Object.is(p.certificate.hardwareExecuted, false)
  )
    return mismatch('proof scope or horizon differs');
  if (p.status === 'certified-feasible-job-shop-disjunctive-schedule') {
    const starts = new Map(p.certificate.starts.map((x) => [x.id, x.start]));
    if (
      p.certificate.starts.length !== n ||
      validateJobShopSchedule(ops, starts, r.horizon) === null
    )
      return mismatch('invalid complete feasible schedule');
    return {
      status: 'verified-feasible-job-shop-disjunctive-schedule' as const,
      certificate: { starts: p.certificate.starts, hardwareExecuted: false as const },
    };
  }
  if (!Object.is(p.status, 'certified-infeasible-job-shop-disjunctive-tree'))
    return mismatch('invalid proof status');
  const nodes = p.certificate.nodes;
  if (!nodes.length || nodes.length > r.maximumNodes)
    return mismatch('infeasibility tree population exceeds cap');
  const ids = new Map(ops.map((x, i) => [x.id, i])),
    edge = (a: number, b: number) => a * n + b,
    base = new Set(ops.flatMap((x, i) => (x.after ?? []).map((id) => edge(ids.get(id)!, i)))),
    stack = [{ index: 0, edges: base }],
    seen = new Set<number>();
  let work = 0,
    energyLeaves = 0;
  while (stack.length) {
    const { index, edges } = stack.pop()!;
    if (!safe(index, 0, nodes.length - 1) || seen.has(index))
      return mismatch('invalid repeated proof-tree node');
    seen.add(index);
    const node = nodes[index]!;
    work += edges.size + n;
    if (work > r.maximumWork)
      return { status: 'job-shop-disjunctive-replay-work-withheld' as const, certificate: null };
    switch (node.kind) {
      case 'branch': {
        const { first: i, second: j, forwardChild: forward, reverseChild: reverse } = node;
        if (
          !safe(i, 0, n - 1) ||
          !safe(j, 0, n - 1) ||
          i === j ||
          ops[i]!.resource !== ops[j]!.resource ||
          !safe(forward, 0, nodes.length - 1) ||
          !safe(reverse, 0, nodes.length - 1) ||
          forward === reverse
        )
          return mismatch('invalid unary-resource split');
        const a = new Set(edges),
          b = new Set(edges);
        a.add(edge(i, j));
        b.add(edge(j, i));
        stack.push({ index: reverse, edges: b }, { index: forward, edges: a });
        break;
      }
      case 'critical-path': {
        const vertices = node.vertices;
        if (
          !vertices.length ||
          vertices.length > n ||
          new Set(vertices).size !== vertices.length ||
          vertices.some((i) => !safe(i, 0, n - 1))
        )
          return mismatch('invalid critical path vertices');
        for (let i = 1; i < vertices.length; i++)
          if (!edges.has(edge(vertices[i - 1]!, vertices[i]!)))
            return mismatch('critical path edge not implied by branch');
        if (vertices.reduce((sum, i) => sum + BigInt(ops[i]!.duration), 0n) <= BigInt(r.horizon))
          return mismatch('critical path does not contradict horizon');
        break;
      }
      case 'precedence-cycle': {
        const vertices = node.vertices;
        if (
          vertices.length < 2 ||
          vertices.length > n ||
          new Set(vertices).size !== vertices.length ||
          vertices.some((i) => !safe(i, 0, n - 1))
        )
          return mismatch('invalid directed cycle vertices');
        for (let i = 0; i < vertices.length; i++)
          if (!edges.has(edge(vertices[i]!, vertices[(i + 1) % vertices.length]!)))
            return mismatch('cycle edge not implied by branch');
        break;
      }
      case 'mandatory-window-overload': {
        energyLeaves++;
        if (energyLeaves > (r.maximumEnergyChecks ?? 0))
          return mismatch('mandatory energy leaf exceeds original declared allowance');
        if (!safe(node.start, 0, r.horizon) || !safe(node.end, node.start + 1, r.horizon))
          return mismatch('invalid resource overload interval');
        // Independent Bellman-style longest paths forward and backward on
        // implied DAG constraints. A cycle/horizon contradiction is not
        // interchangeable with an asserted numerical interval witness.
        const earliest = Array<bigint>(n).fill(0n),
          latest = ops.map((x) => BigInt(r.horizon - x.duration));
        let converged = false;
        for (let pass = 0; pass < n; pass++) {
          let changed = false;
          for (const encoded of edges) {
            const u = Math.floor(encoded / n),
              v = encoded % n;
            const end = earliest[u]! + BigInt(ops[u]!.duration);
            if (end > earliest[v]!) {
              earliest[v] = end;
              changed = true;
            }
            const before = latest[v]! - BigInt(ops[u]!.duration);
            if (before < latest[u]!) {
              latest[u] = before;
              changed = true;
            }
          }
          if (!changed) {
            converged = true;
            break;
          }
        }
        work += n * edges.size;
        if (work > r.maximumWork)
          return {
            status: 'job-shop-disjunctive-replay-work-withheld' as const,
            certificate: null,
          };
        if (!converged || earliest.some((v, i) => v > latest[i]!))
          return mismatch('energy cut window relaxation not independently valid');
        const start = BigInt(node.start),
          end = BigInt(node.end),
          minimum = (a: bigint, b: bigint) => (a < b ? a : b),
          maximum = (a: bigint, b: bigint) => (a > b ? a : b);
        const mandatory = ops.reduce((sum, x, i) => {
          if (x.resource !== node.resource) return sum;
          const overlap = (s: bigint) =>
            maximum(0n, minimum(s + BigInt(x.duration), end) - maximum(s, start));
          return sum + minimum(overlap(earliest[i]!), overlap(latest[i]!));
        }, 0n);
        if (mandatory !== BigInt(node.mandatoryUnits) || mandatory <= end - start)
          return mismatch('mandatory window overlap does not contradict capacity');
        break;
      }
      case 'resource-load': {
        if (
          ops
            .filter((x) => x.resource === node.resource)
            .reduce((sum, x) => sum + BigInt(x.duration), 0n) <= BigInt(r.horizon)
        )
          return mismatch('resource load does not contradict horizon');
        break;
      }
      default:
        return mismatch('unknown infeasibility leaf');
    }
  }
  if (seen.size !== nodes.length) return mismatch('extra unreachable proof-tree nodes');
  return {
    status: 'verified-infeasible-job-shop-disjunctive-tree' as const,
    certificate: { nodes: nodes.length, horizon: r.horizon, hardwareExecuted: false as const },
  };
}
