import { createHash } from 'node:crypto';
import type {
  FiniteFeedbackDagEngineSchedulingRequest,
  optimizeFiniteFeedbackDagEngineScheduling,
} from './finite-feedback-dag-engine-scheduling.js';
export type FiniteFeedbackDagEngineSchedulingReport = ReturnType<
  typeof optimizeFiniteFeedbackDagEngineScheduling
>;
/** Independent assignment and ordered-engine permutations; solve the
 * combined original precedence and engine-order DAG by topological
 * earliest-start propagation, rejecting cycles and missing predecessors. */
export function verifyFiniteFeedbackDagEngineScheduling(
  input: FiniteFeedbackDagEngineSchedulingRequest,
  claimed: FiniteFeedbackDagEngineSchedulingReport,
  maximumIndependentWork: number,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (!c) return { status: 'producer-withheld' as const, certificate: null };
  try {
    const n = r.jobs.length,
      M = r.engines.length,
      cap = r.maximumAdmittedJobs ?? n,
      safe = (x: number, min: number, max = Number.MAX_SAFE_INTEGER) =>
        Number.isSafeInteger(x) && x >= min && x <= max,
      id = (x: string) => typeof x === 'string' && x.trim().length > 0,
      engineMap = new Map(r.engines.map((e, i) => [e.id, i])),
      jobMap = new Map(r.jobs.map((j, i) => [j.id, i]));
    if (
      !safe(n, 0, 12) ||
      !safe(M, 1, 4) ||
      !safe(cap, 0, 12) ||
      engineMap.size !== M ||
      jobMap.size !== n ||
      r.engines.some((e) => !id(e.id) || !safe(e.availableTick, 0)) ||
      r.jobs.some(
        (j) =>
          !id(j.id) ||
          !safe(j.recordReadyTick, 0) ||
          !safe(j.worstCaseServiceTicks, 1) ||
          !safe(j.deadlineTick, 0) ||
          !j.eligibleEngineIds.length ||
          new Set(j.eligibleEngineIds).size !== j.eligibleEngineIds.length ||
          j.eligibleEngineIds.some((e) => !engineMap.has(e)) ||
          new Set(j.predecessorJobIds).size !== j.predecessorJobIds.length ||
          j.predecessorJobIds.some((p) => p === j.id || !jobMap.has(p)),
      ) ||
      !safe(r.maximumStates, 1, 1000000) ||
      !safe(r.maximumTransitions, 1, 10000000) ||
      !safe(maximumIndependentWork, 1, 10000000)
    )
      return mismatch('Original precedence feedback engine model invalid');
    const preds = r.jobs.map((j) => j.predecessorJobIds.map((x) => jobMap.get(x)!)),
      done = new Set<number>();
    for (let pass = 0; pass < n; pass++)
      for (let i = 0; i < n; i++) if (preds[i]!.every((j) => done.has(j))) done.add(i);
    if (done.size !== n) return mismatch('Original precedence graph contains a cycle');
    type Slot = { engineIndex: number; start: bigint; end: bigint };
    type Candidate = { slots: Array<Slot | null>; count: number; end: bigint; sum: bigint };
    let best: Candidate | null = null,
      work = 0;
    const spend = () => {
      if (++work > maximumIndependentWork)
        throw new Error('feedback-DAG-engine-independent-work-withheld');
    };
    const better = (a: Candidate, b: Candidate) => {
      if (a.count !== b.count) return a.count > b.count;
      for (let i = 0; i < n; i++) {
        const x = a.slots[i] !== null,
          y = b.slots[i] !== null;
        if (x !== y) return x;
      }
      if (a.end !== b.end) return a.end < b.end;
      if (a.sum !== b.sum) return a.sum < b.sum;
      for (let i = 0; i < n; i++) {
        const x = a.slots[i],
          y = b.slots[i];
        if (!x || !y) continue;
        if (x.engineIndex !== y.engineIndex) return x.engineIndex < y.engineIndex;
        if (x.start !== y.start) return x.start < y.start;
      }
      return false;
    };
    const byEngine = Array.from({ length: M }, () => [] as number[]),
      assignment = Array<number>(n).fill(-1);
    const scoreOrders = (orders: number[][]) => {
      spend();
      const selected = assignment.flatMap((e, i) => (e >= 0 ? [i] : [])),
        pred = preds.map((x) => [...x]);
      if (selected.some((i) => pred[i]!.some((j) => assignment[j] === -1))) return;
      for (const order of orders)
        for (let i = 1; i < order.length; i++) pred[order[i]!]!.push(order[i - 1]!);
      const remain = new Set(selected),
        slots = Array<Slot | null>(n).fill(null);
      while (remain.size) {
        spend();
        const i = [...remain].find((x) => pred[x]!.every((j) => slots[j] !== null));
        if (i === undefined) return;
        const engineIndex = assignment[i]!,
          job = r.jobs[i]!,
          base = BigInt(r.engines[engineIndex]!.availableTick),
          ready = BigInt(job.recordReadyTick);
        let start = base > ready ? base : ready;
        for (const j of pred[i]!) {
          const end = slots[j]!.end;
          if (end > start) start = end;
        }
        const end = start + BigInt(job.worstCaseServiceTicks);
        if (end > BigInt(job.deadlineTick)) return;
        slots[i] = { engineIndex, start, end };
        remain.delete(i);
      }
      const occupied = slots.filter((x): x is Slot => x !== null),
        candidate = {
          slots,
          count: occupied.length,
          end: occupied.reduce((m, v) => (m > v.end ? m : v.end), 0n),
          sum: occupied.reduce((s, v) => s + v.end, 0n),
        };
      if (!best || better(candidate, best)) best = candidate;
    };
    const permute = (
      engine: number,
      remaining: readonly number[],
      order: number[],
      orders: number[][],
    ) => {
      spend();
      if (engine === M) {
        scoreOrders(orders);
        return;
      }
      if (!remaining.length) {
        permute(engine + 1, byEngine[engine + 1] ?? [], [], [...orders, order]);
        return;
      }
      for (const [i, value] of remaining.entries())
        permute(
          engine,
          remaining.filter((_, j) => i !== j),
          [...order, value],
          orders,
        );
    };
    const assign = (i: number, count: number) => {
      spend();
      if (i === n) {
        permute(0, byEngine[0]!, [], []);
        return;
      }
      assign(i + 1, count);
      if (count >= cap) return;
      for (const engine of r.jobs[i]!.eligibleEngineIds) {
        const e = engineMap.get(engine)!;
        assignment[i] = e;
        byEngine[e]!.push(i);
        assign(i + 1, count + 1);
        byEngine[e]!.pop();
        assignment[i] = -1;
      }
    };
    try {
      assign(0, 0);
    } catch (error) {
      if (
        error instanceof Error &&
        error.message === 'feedback-DAG-engine-independent-work-withheld'
      )
        return {
          status: 'independent-feedback-DAG-engine-work-withheld' as const,
          certificate: null,
        };
      throw error;
    }
    const b = best as Candidate | null;
    if (!b) return mismatch('Original independent precedence engine population empty');
    const selected = b.slots.flatMap((slot, i) =>
        slot
          ? [
              {
                jobId: r.jobs[i]!.id,
                engineId: r.engines[slot.engineIndex]!.id,
                startTick: String(slot.start),
                completeTick: String(slot.end),
              },
            ]
          : [],
      ),
      semantic = {
        selected,
        admissionVector: b.slots.map((x) => x !== null),
        admittedCount: b.count,
        makespanTick: String(b.end),
        sumCompletionTicks: String(b.sum),
      },
      expected = {
        ...semantic,
        statesExamined: c.statesExamined,
        transitionsExamined: c.transitionsExamined,
        optimalWithinDeclaredPrecedenceEngineModelEstablished: true as const,
        actualPhysicalDecoderLatencyEstablished: false as const,
        hardwareExecuted: false as const,
      },
      digest = createHash('sha256')
        .update(JSON.stringify([r, expected]))
        .digest('hex');
    if (
      !safe(c.statesExamined, 1, r.maximumStates) ||
      !safe(c.transitionsExamined, 0, r.maximumTransitions) ||
      !Object.is(p.status, 'optimized-finite-declared-feedback-DAG-engine-schedule') ||
      !Object.is(
        p.scope,
        'finite-declared-precedence-DAG-nonpreemptive-feedback-engine-scheduling',
      ) ||
      JSON.stringify(c) !== JSON.stringify({ ...expected, artifactDigest: digest })
    )
      return mismatch('Original independent precedence feedback engine schedule optimum differs');
    return {
      status: 'verified-finite-declared-feedback-DAG-engine-schedule' as const,
      certificate: {
        artifactDigest: digest,
        ...semantic,
        independentWork: work,
        actualPhysicalDecoderLatencyEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
