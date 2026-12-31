import { createHash } from 'node:crypto';
import {
  planStatelessLossWindows,
  type StatelessLossWindowRequest,
} from './stateless-loss-window-plan.js';

export interface StatelessWindowParityRequest {
  readonly plan: StatelessLossWindowRequest;
  readonly expectedPlanDigest: string;
  readonly logicalOrder: readonly string[];
  readonly predictions: ReadonlyArray<{
    windowId: number;
    completionTick: number;
    logicalWord: string;
  }>;
  /** Complete declared logical-flip event ledger for a synthetic/reference shot.
   * Terminal events own the final core, never a preceding context buffer. */
  readonly referenceEvents?: ReadonlyArray<{
    id: string;
    roundIndex: number | null;
    logicalIds: readonly string[];
  }>;
  readonly maxWork: number;
}
const valid = (x: number, lo = 0, hi = Number.MAX_SAFE_INTEGER) =>
  Number.isSafeInteger(x) && x >= lo && x <= hi;
const id = (s: string) => typeof s === 'string' && s.trim().length > 0;
const max = (a: bigint, b: bigint) => (a > b ? a : b);
const stringWord = (v: bigint, n: number) =>
  Array.from({ length: n }, (_, j) => ((v & (1n << BigInt(j))) === 0n ? '0' : '1')).join('');
/** Exactly one result per exclusive core, causal in-order XOR accumulation.
 * Overlapping context is input only. Matched local and terminal parity errors
 * are distinct; two incorrect local words can cancel at the terminal. */
export function replayStatelessWindowParity(input: StatelessWindowParityRequest) {
  const r = structuredClone(input),
    plan = planStatelessLossWindows(r.plan),
    n = r.logicalOrder.length;
  if (
    r.expectedPlanDigest !== plan.planDigest ||
    !valid(n, 1, 1024) ||
    !r.logicalOrder.every(id) ||
    new Set(r.logicalOrder).size !== n ||
    r.predictions.length !== plan.windows.length ||
    !valid(r.maxWork, 1, 2_000_000) ||
    plan.windows.length * n > r.maxWork ||
    (r.referenceEvents !== undefined && r.referenceEvents.length > 100000)
  )
    throw new RangeError('Invalid bound or mismatched window parity context');
  let work = plan.windows.length * n;
  const charge = (k: number) => {
    if (k > r.maxWork - work) throw new RangeError('Window parity work budget exceeded');
    work += k;
  };
  const predicted = new Map<number, { word: bigint; completion: bigint }>();
  for (const p of r.predictions) {
    if (
      !valid(p.windowId, 0, plan.windows.length - 1) ||
      predicted.has(p.windowId) ||
      !valid(p.completionTick) ||
      BigInt(p.completionTick) < BigInt(plan.windows[p.windowId]!.completionTick) ||
      typeof p.logicalWord !== 'string' ||
      p.logicalWord.length !== n ||
      /[^01]/.test(p.logicalWord)
    )
      throw new RangeError('Missing, duplicate, noncausal, or malformed core prediction');
    let word = 0n;
    for (let j = 0; j < n; j++) if (p.logicalWord[j] === '1') word |= 1n << BigInt(j);
    predicted.set(p.windowId, { word, completion: BigInt(p.completionTick) });
  }
  let reference: bigint[] | null = null;
  if (r.referenceEvents !== undefined) {
    reference = Array<bigint>(plan.windows.length).fill(0n);
    const owner = Array<number>(plan.roundCount).fill(-1);
    charge(plan.roundCount);
    for (const w of plan.windows)
      for (let i = w.coreStart; i < w.coreEndExclusive; i++) {
        if (owner[i] !== -1) throw new Error('Overlapping logical core ownership');
        owner[i] = w.id;
      }
    if (owner.some((x) => x === -1)) throw new Error('Missing logical core ownership');
    const logicalIndex = new Map(r.logicalOrder.map((x, i) => [x, i])),
      seen = new Set<string>();
    for (const e of r.referenceEvents) {
      charge(e.logicalIds.length + 1);
      if (
        !id(e.id) ||
        seen.has(e.id) ||
        (e.roundIndex !== null && !valid(e.roundIndex, 0, plan.roundCount - 1)) ||
        e.logicalIds.length < 1 ||
        new Set(e.logicalIds).size !== e.logicalIds.length
      )
        throw new RangeError('Invalid or duplicate logical reference event');
      seen.add(e.id);
      const window = e.roundIndex === null ? plan.windows.length - 1 : owner[e.roundIndex]!;
      let flip = 0n;
      for (const l of e.logicalIds) {
        const j = logicalIndex.get(l);
        if (j === undefined) throw new RangeError('Unknown logical reference observable');
        flip ^= 1n << BigInt(j);
      }
      reference[window] = reference[window]! ^ flip;
    }
  }
  let accumulated = 0n,
    truth = 0n,
    commit = 0n;
  const incorrect: number[] = [],
    missed: number[] = [];
  const records = plan.windows.map((w) => {
    const y = predicted.get(w.id)!;
    accumulated ^= y.word;
    commit = max(commit, y.completion);
    if (commit > BigInt(w.deadlineTick)) missed.push(w.id);
    const localTruth = reference === null ? null : reference[w.id]!;
    if (localTruth !== null) {
      truth ^= localTruth;
      if (localTruth !== y.word) incorrect.push(w.id);
    }
    return {
      windowId: w.id,
      completionTick: y.completion.toString(),
      commitTick: commit.toString(),
      predictedWord: stringWord(y.word, n),
      referenceWord: localTruth === null ? null : stringWord(localTruth, n),
      accumulatedPredictedWord: stringWord(accumulated, n),
    };
  });
  return {
    planDigest: plan.planDigest,
    recordDigest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
    work,
    records,
    finalPredictedWord: stringWord(accumulated, n),
    finalReferenceWord: reference === null ? null : stringWord(truth, n),
    incorrectCoreIds: reference === null ? null : incorrect,
    finalParityCorrect: reference === null ? null : accumulated === truth,
    missedWindowIds: missed,
    finalCommitTick: commit.toString(),
    oneResultPerCoreVerified: true as const,
    declaredReferenceEventCompletenessExternallyVerified: false as const,
    hardwareAccuracyOrActualWorkerFeasibilityCertified: false as const,
  };
}
