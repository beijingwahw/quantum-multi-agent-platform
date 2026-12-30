/** Bounded exact PBC schedule under finite nonuniform magic releases,
 * inspired by arXiv:2612.14103v1 scheduling and factory constraints.
 * One processor runs one pairwise-commuting batch at a time; each rotation
 * consumes one state, with an explicitly declared batch duration model.
 */
export interface FiniteMagicBatchRequest {
  readonly qubits: number;
  readonly rotations: ReadonlyArray<{
    readonly id: string;
    readonly pauli: string;
    readonly measurementCycles: number;
  }>;
  readonly supply: ReadonlyArray<{ readonly tick: number; readonly states: number }>;
  readonly initialStored: number;
  readonly bufferCapacity: number;
  readonly maxBatchSize: number;
  readonly horizon: number;
  readonly maxWork: number;
}
const int = (v: number, lo: number, hi: number) => Number.isSafeInteger(v) && v >= lo && v <= hi;
const pop = (x: number) => {
  let n = 0;
  for (; x !== 0; x &= x - 1) n++;
  return n;
};
const anti = (a: string, b: string) => {
  let parity = 0;
  for (let i = 0; i < a.length; i++) if (a[i] !== 'I' && b[i] !== 'I' && a[i] !== b[i]) parity ^= 1;
  return parity === 1;
};
class WorkLimit extends Error {}
export function optimizeFiniteMagicBatches(r: FiniteMagicBatchRequest) {
  const n = r.rotations.length,
    H = r.horizon,
    B = r.bufferCapacity;
  if (
    !int(r.qubits, 1, 128) ||
    !int(n, 1, 12) ||
    !int(H, 1, 256) ||
    !int(B, 0, 128) ||
    !int(r.initialStored, 0, B) ||
    !int(r.maxBatchSize, 1, n) ||
    !int(r.supply.length, 0, 4096) ||
    !int(r.maxWork, 1, 2_000_000)
  )
    throw new RangeError('Invalid bounded finite magic batch model');
  const ids = new Set<string>(),
    full = (1 << n) - 1,
    pred = Array<number>(n).fill(0),
    incoming = Array<number>(H + 1).fill(0);
  for (const [i, op] of r.rotations.entries()) {
    if (
      !op.id ||
      ids.has(op.id) ||
      op.pauli.length !== r.qubits ||
      !/^[IXYZ]+$/.test(op.pauli) ||
      !/[XYZ]/.test(op.pauli) ||
      !int(op.measurementCycles, 1, H)
    )
      throw new RangeError('Invalid finite magic rotation');
    ids.add(op.id);
    for (let j = 0; j < i; j++)
      if (anti(r.rotations[j]!.pauli, op.pauli)) pred[i] = pred[i]! | (1 << j);
  }
  for (const release of r.supply) {
    if (!int(release.tick, 0, H) || !int(release.states, 1, 1000000))
      throw new RangeError('Invalid finite magic release');
    incoming[release.tick] = incoming[release.tick]! + release.states;
  }
  const prefix = [0];
  for (const v of incoming) prefix.push(prefix.at(-1)! + v);
  const duration = Array.from({ length: 1 << n }, (_, mask) =>
    r.rotations.reduce((d, op, i) => (mask & (1 << i) ? Math.max(d, op.measurementCycles) : d), 0),
  );
  interface Result {
    readonly finish: number;
    readonly batch: number;
  }
  const memo = new Map<string, Result>();
  const key = (done: number, t: number, stored: number) => done + ':' + t + ':' + stored;
  let work = 0;
  const spend = () => {
    if (work >= r.maxWork) throw new WorkLimit();
    work++;
  };
  const ready = (done: number) =>
    pred.reduce((s, p, i) => (!(done & (1 << i)) && (p & done) === p ? s | (1 << i) : s), 0);
  // At state entry current-tick supply is not yet stored: direct delivery
  // can feed a started batch even with zero buffer. Surplus is capped only
  // after the consumption decision. No other operation uses the inventory.
  function nextInventory(t: number, end: number, available: number, consumed: number) {
    return Math.min(B, available - consumed + prefix[end]! - prefix[t + 1]!);
  }
  function search(done: number, t: number, stored: number): number {
    spend();
    if (done === full) return t;
    if (t === H) return Infinity;
    const k = key(done, t, stored),
      prior = memo.get(k);
    if (prior !== undefined) return prior.finish;
    const avail = stored + incoming[t]!,
      possible = ready(done);
    let best = search(done, t + 1, Math.min(B, avail)),
      batch = 0;
    for (let sub = possible; sub !== 0; sub = (sub - 1) & possible) {
      spend();
      const count = pop(sub),
        end = t + duration[sub]!;
      if (count > avail || count > r.maxBatchSize || end > H) continue;
      const finish = search(done | sub, end, nextInventory(t, end, avail, count));
      if (finish < best || (finish === best && Number.isFinite(finish) && batch === 0)) {
        best = finish;
        batch = sub;
      }
    }
    memo.set(k, { finish: best, batch });
    return best;
  }
  try {
    const finish = search(0, 0, r.initialStored);
    if (!Number.isFinite(finish))
      return { status: 'horizon-infeasible' as const, work, completionTick: null, batches: null };
    const batches: Array<{
      startTick: number;
      endTick: number;
      rotationIds: readonly string[];
      storedBeforeArrival: number;
      directArrival: number;
      storedAfterBatchBeforeNextArrival: number;
    }> = [];
    let done = 0,
      t = 0,
      stored = r.initialStored;
    while (done !== full) {
      spend();
      const state = memo.get(key(done, t, stored));
      if (state === undefined) throw new Error('Missing finite magic schedule witness');
      const available = stored + incoming[t]!;
      if (state.batch === 0) {
        stored = Math.min(B, available);
        t++;
        continue;
      }
      const sub = state.batch,
        count = pop(sub),
        end = t + duration[sub]!,
        following = nextInventory(t, end, available, count);
      if ((sub & ready(done)) !== sub || count > available || count > r.maxBatchSize)
        throw new Error('Invalid finite magic replay');
      batches.push({
        startTick: t,
        endTick: end,
        rotationIds: r.rotations.flatMap((op, i) => (sub & (1 << i) ? [op.id] : [])),
        storedBeforeArrival: stored,
        directArrival: incoming[t]!,
        storedAfterBatchBeforeNextArrival: following,
      });
      done |= sub;
      t = end;
      stored = following;
    }
    if (t !== finish) throw new Error('Finite magic completion witness mismatch');
    return {
      status: 'optimal' as const,
      work,
      completionTick: finish,
      batches,
      scope: 'declared-finite-magic-supply-and-single-commuting-batch-processor' as const,
    };
  } catch (e) {
    if (!(e instanceof WorkLimit)) throw e;
    return { status: 'budget-exhausted' as const, work, completionTick: null, batches: null };
  }
}
