/** Bounded proof-oriented Pauli rotation scheduling under periodic magic-state supply. */
import { createHash } from 'node:crypto';
export interface MagicRotation {
  readonly id: string;
  readonly pauli: string;
}
export interface MagicBatchScheduleRequest {
  readonly contextId: string;
  readonly qubits: number;
  readonly rotations: readonly MagicRotation[];
  readonly factories: number;
  readonly factoryPeriodCycles: number;
  readonly measurementCycles: number;
  readonly maxExactTransitions?: number;
}
export interface MagicRotationBatch {
  readonly startCycle: number;
  readonly endCycle: number;
  readonly rotationIds: readonly string[];
}
export interface MagicBatchScheduleReport {
  readonly modelDigest: string;
  readonly batches: readonly MagicRotationBatch[];
  readonly fifoBatches: number;
  readonly longestDependencyChain: number;
  readonly supplyLowerBound: number;
  readonly batchLowerBound: number;
  readonly optimalBatchCountProved: boolean;
  readonly proof: 'lower-bound' | 'exhaustive' | 'unproved';
  readonly exactTransitions: number;
  readonly makespanCycles: number;
  readonly unusedMagicStates: number;
  readonly quantumAdvantageClaimAllowed: false;
}
const MAX_TRANSITIONS = 1_000_000;
function commutes(a: string, b: string): boolean {
  let p = 0;
  for (let i = 0; i < a.length; i++) if (a[i] !== 'I' && b[i] !== 'I' && a[i] !== b[i]) p ^= 1;
  return p === 0;
}
function prepare(q: MagicBatchScheduleRequest) {
  const { contextId, qubits, rotations, factories, factoryPeriodCycles, measurementCycles } = q,
    n = rotations.length,
    budget = q.maxExactTransitions ?? MAX_TRANSITIONS;
  if (
    typeof contextId !== 'string' ||
    !contextId.trim() ||
    !Number.isSafeInteger(qubits) ||
    qubits < 1 ||
    qubits > 128 ||
    n < 1 ||
    n > 512 ||
    !Number.isSafeInteger(factories) ||
    factories < 1 ||
    factories > 512 ||
    !Number.isSafeInteger(factoryPeriodCycles) ||
    factoryPeriodCycles < 1 ||
    !Number.isSafeInteger(measurementCycles) ||
    measurementCycles < 1 ||
    measurementCycles > factoryPeriodCycles ||
    !Number.isSafeInteger((n - 1) * factoryPeriodCycles + measurementCycles) ||
    !Number.isSafeInteger(budget) ||
    budget < 0 ||
    budget > MAX_TRANSITIONS
  )
    throw new RangeError('Invalid magic batch scheduling request');
  const ids = new Set<string>();
  for (const r of rotations) {
    if (
      typeof r.id !== 'string' ||
      !r.id.trim() ||
      ids.has(r.id) ||
      typeof r.pauli !== 'string' ||
      r.pauli.length !== qubits ||
      !/^[IXYZ]+$/.test(r.pauli) ||
      !/[XYZ]/.test(r.pauli)
    )
      throw new RangeError('Invalid or duplicate nonidentity Pauli rotation');
    ids.add(r.id);
  }
  const predecessors = rotations.map(() => [] as number[]),
    successors = rotations.map(() => [] as number[]);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < j; i++)
      if (!commutes(rotations[i]!.pauli, rotations[j]!.pauli)) {
        predecessors[j]!.push(i);
        successors[i]!.push(j);
      }
  const tail = new Array<number>(n).fill(1);
  for (let i = n - 1; i >= 0; i--)
    for (const j of successors[i]!) tail[i] = Math.max(tail[i]!, 1 + tail[j]!);
  const longestDependencyChain = Math.max(...tail),
    supplyLowerBound = Math.ceil(n / factories),
    batchLowerBound = Math.max(longestDependencyChain, supplyLowerBound);
  const modelDigest = createHash('sha256')
    .update(
      JSON.stringify({
        contextId,
        qubits,
        rotations: rotations.map((r) => [r.id, r.pauli]),
        factories,
        factoryPeriodCycles,
        measurementCycles,
      }),
    )
    .digest('hex');
  return {
    n,
    budget,
    predecessors,
    successors,
    tail,
    longestDependencyChain,
    supplyLowerBound,
    batchLowerBound,
    modelDigest,
  };
}
type Prepared = ReturnType<typeof prepare>;
function greedy(q: MagicBatchScheduleRequest, p: Prepared, priority: boolean): number[][] {
  const remaining = p.predecessors.map((x) => x.length),
    scheduled = new Set<number>(),
    batches: number[][] = [];
  while (scheduled.size < p.n) {
    const ready = Array.from({ length: p.n }, (_, i) => i).filter(
      (i) => remaining[i] === 0 && !scheduled.has(i),
    );
    if (priority) ready.sort((a, b) => p.tail[b]! - p.tail[a]! || a - b);
    const batch = ready.slice(0, q.factories);
    if (batch.length === 0) throw new Error('Pauli dependency graph unexpectedly cyclic');
    for (const i of batch) {
      scheduled.add(i);
      for (const j of p.successors[i]!) remaining[j]!--;
    }
    batches.push(batch);
  }
  return batches;
}
export function verifyMagicRotationBatches(
  q: MagicBatchScheduleRequest,
  batches: readonly MagicRotationBatch[],
): boolean {
  const p = prepare(q),
    byId = new Map(q.rotations.map((r, i) => [r.id, i])),
    at = new Map<number, number>();
  const declared: unknown = batches;
  if (!Array.isArray(declared) || batches.length < 1 || batches.length > p.n) return false;
  for (let b = 0; b < batches.length; b++) {
    const batch = batches[b]!;
    const shape: unknown = batch;
    if (typeof shape !== 'object' || shape === null) return false;
    const ids: unknown = batch.rotationIds;
    if (!Array.isArray(ids)) return false;
    if (
      batch.startCycle !== b * q.factoryPeriodCycles ||
      batch.endCycle !== batch.startCycle + q.measurementCycles ||
      batch.rotationIds.length < 1 ||
      batch.rotationIds.length > q.factories
    )
      return false;
    for (const id of batch.rotationIds) {
      const i = byId.get(id);
      if (i === undefined || at.has(i)) return false;
      at.set(i, b);
    }
  }
  if (at.size !== p.n) return false;
  for (let i = 0; i < p.n; i++)
    for (const j of p.predecessors[i]!) if (at.get(j)! >= at.get(i)!) return false;
  return true;
}
/** Every anti-commuting pair preserves input order; commuting ready operations
 * may share a supply slot, at most one consumed state per rotation. Identical
 * factories deliver at times 0,p,..., with no storage carryover; all modeled
 * measurements fit the period and initially available states are assumed.
 * Scope excludes geometry, additional feedback, variable surgery duration,
 * and physical factory errors. The exact search proves only this abstraction.
 */
export function scheduleMagicRotationBatches(
  q: MagicBatchScheduleRequest,
): MagicBatchScheduleReport {
  const p = prepare(q),
    fifo = greedy(q, p, false),
    critical = greedy(q, p, true);
  let best = critical.length <= fifo.length ? critical : fifo,
    proof: MagicBatchScheduleReport['proof'] =
      best.length === p.batchLowerBound ? 'lower-bound' : 'unproved',
    exactTransitions = 0;
  if (proof === 'unproved' && p.n <= 18 && p.budget > 0) {
    const full = (1 << p.n) - 1,
      pre = p.predecessors.map((row) => row.reduce((mask, i) => mask | (1 << i), 0));
    const parent = new Map<number, { previous: number; batch: number }>([
        [0, { previous: -1, batch: 0 }],
      ]),
      queue = [0];
    let found = false;
    search: for (const mask of queue) {
      const ready = Array.from({ length: p.n }, (_, i) => i).filter(
        (i) => (mask & (1 << i)) === 0 && (pre[i]! & mask) === pre[i]!,
      );
      // Enumerate capacity-sized ready subsets, or all when below capacity.
      // Starting an otherwise idle ready operation cannot delay another task.
      const count = Math.min(ready.length, q.factories);
      const combinations: number[] = [];
      function visit(start: number, left: number, selected: number): boolean {
        if (left === 0) {
          if (exactTransitions >= p.budget) return false;
          exactTransitions++;
          combinations.push(selected);
          return true;
        }
        for (let i = start; i <= ready.length - left; i++)
          if (!visit(i + 1, left - 1, selected | (1 << ready[i]!))) return false;
        return true;
      }
      if (!visit(0, count, 0)) break;
      for (const batch of combinations) {
        const next = mask | batch;
        if (parent.has(next)) continue;
        parent.set(next, { previous: mask, batch });
        queue.push(next);
        if (next === full) {
          found = true;
          break search;
        }
      }
    }
    if (found) {
      const result: number[][] = [];
      let current = full;
      while (current !== 0) {
        const step = parent.get(current)!;
        result.push(Array.from({ length: p.n }, (_, i) => i).filter((i) => step.batch & (1 << i)));
        current = step.previous;
      }
      best = result.reverse();
      proof = 'exhaustive';
    }
  }
  const batches = best.map((indices, b) => ({
    startCycle: b * q.factoryPeriodCycles,
    endCycle: b * q.factoryPeriodCycles + q.measurementCycles,
    rotationIds: indices.map((i) => q.rotations[i]!.id),
  }));
  if (!verifyMagicRotationBatches(q, batches))
    throw new Error('Invalid independent magic batch witness');
  return {
    modelDigest: p.modelDigest,
    batches,
    fifoBatches: fifo.length,
    longestDependencyChain: p.longestDependencyChain,
    supplyLowerBound: p.supplyLowerBound,
    batchLowerBound: p.batchLowerBound,
    optimalBatchCountProved: proof !== 'unproved',
    proof,
    exactTransitions,
    makespanCycles: batches.at(-1)!.endCycle,
    unusedMagicStates: batches.length * q.factories - p.n,
    quantumAdvantageClaimAllowed: false,
  };
}
