import { toIsing, decodeCouplingKey, type AssignmentProblem } from '../quantum-optimizer.js';
import { encodeSapiQpIsing, type SapiQpTopology } from './sapi-qp-codec.js';

/** A verified logical clique of nonzero couplings requires a clique of
 * equal size in any injective native placement. Exhaustive bounded physical
 * clique search can rule out direct placement; it cannot rule out minor
 * embedding or certify feasibility from one found clique. */
export function certifyDirectCliqueObstruction(
  problem: AssignmentProblem,
  topology: SapiQpTopology,
  logicalClique: readonly number[],
  maxWork: number,
) {
  if (
    !Number.isSafeInteger(maxWork) ||
    maxWork < 0 ||
    maxWork > 5_000_000 ||
    logicalClique.length < 2 ||
    logicalClique.length > 32 ||
    new Set(logicalClique).size !== logicalClique.length
  )
    throw new RangeError('Invalid bounded logical clique or search budget');
  const ising = toIsing(problem);
  if (logicalClique.some((i) => !Number.isSafeInteger(i) || i < 0 || i >= ising.nqubits))
    throw new RangeError('Logical clique outside assignment model');
  const logicalEdges = new Map<number, Set<number>>();
  for (const [key, value] of ising.J) {
    if (value === 0) continue;
    const { q1, q2 } = decodeCouplingKey(key, ising.nqubits);
    const next = logicalEdges.get(q1) ?? new Set<number>();
    next.add(q2);
    logicalEdges.set(q1, next);
  }
  for (const [i, a] of logicalClique.entries())
    for (const b of logicalClique.slice(i + 1))
      if (!logicalEdges.get(Math.min(a, b))?.has(Math.max(a, b)))
        throw new RangeError('Declared logical clique has a missing nonzero coupling');
  if (topology.orderedQubits.length === 0) throw new RangeError('Empty declared working graph');
  // Reuse strict SAPI topology validation (no network I/O).
  const wire = encodeSapiQpIsing({
    topology,
    logicalToPhysical: [topology.orderedQubits[0]!],
    linear: [0],
    quadratic: [],
  });
  const adj = new Map(topology.orderedQubits.map((q) => [q, new Set<number>()]));
  for (const [a, b] of topology.orderedCouplers) {
    adj.get(a)!.add(b);
    adj.get(b)!.add(a);
  }
  let work = 0;
  const k = logicalClique.length;
  const chosen: number[] = [];
  type Status = 'completed-without-clique' | 'physical-clique-found' | 'budget-exhausted';
  function search(candidates: readonly number[], remaining: number): Status {
    if (remaining === 0) return 'physical-clique-found';
    if (candidates.length < remaining) return 'completed-without-clique';
    for (const [i, v] of candidates.entries()) {
      if (candidates.length - i < remaining) break;
      if (work === maxWork) return 'budget-exhausted';
      work++;
      chosen.push(v);
      if (remaining === 1) return 'physical-clique-found';
      const next: number[] = [];
      for (const u of candidates.slice(i + 1)) {
        if (work === maxWork) {
          chosen.pop();
          return 'budget-exhausted';
        }
        work++;
        if (adj.get(v)!.has(u)) next.push(u);
      }
      const result = search(next, remaining - 1);
      if (result === 'physical-clique-found') return result;
      chosen.pop();
      if (result === 'budget-exhausted') return result;
    }
    return 'completed-without-clique';
  }
  // Root neighbor-list filtering avoids a quadratic scan of all vertices.
  let status: Status = 'completed-without-clique';
  for (const v of topology.orderedQubits) {
    if (work === maxWork) {
      status = 'budget-exhausted';
      break;
    }
    work++;
    if (adj.get(v)!.size < k - 1) continue;
    const next: number[] = [];
    for (const u of adj.get(v)!) {
      if (work === maxWork) {
        status = 'budget-exhausted';
        break;
      }
      work++;
      if (u > v) next.push(u);
    }
    if (status === 'budget-exhausted') break;
    chosen.push(v);
    const result = search(
      next.sort((a, b) => a - b),
      k - 1,
    );
    if (result === 'physical-clique-found') {
      status = result;
      break;
    }
    chosen.pop();
    if (result === 'budget-exhausted') {
      status = result;
      break;
    }
  }
  return {
    topologyDigest: wire.topologyDigest,
    logicalClique: [...logicalClique],
    status: status === 'completed-without-clique' ? 'direct-placement-impossible' : status,
    physicalClique: status === 'physical-clique-found' ? [...chosen] : null,
    work,
    scope: 'declared-native-graph-clique-obstruction-not-minor-embedding' as const,
  };
}
