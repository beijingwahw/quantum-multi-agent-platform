import { createHash } from 'node:crypto';
import type {
  FiniteFeedbackEngineSchedulingRequest,
  optimizeFiniteFeedbackEngineScheduling,
} from './finite-feedback-engine-scheduling.js';
export type FiniteFeedbackEngineSchedulingReport = ReturnType<
  typeof optimizeFiniteFeedbackEngineScheduling
>;
/** Independent assignment plus per-engine permutation census; no producer
 * subset/engine-free state pruning. Every feasible earliest-start order
 * is compared under the original lexicographic objective. */
export function verifyFiniteFeedbackEngineScheduling(
  input: FiniteFeedbackEngineSchedulingRequest,
  claimed: FiniteFeedbackEngineSchedulingReport,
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
      engineMap = new Map(r.engines.map((e, i) => [e.id, i]));
    if (
      !safe(n, 0, 12) ||
      !safe(M, 1, 4) ||
      !safe(cap, 0, 12) ||
      engineMap.size !== M ||
      new Set(r.jobs.map((j) => j.id)).size !== n ||
      r.engines.some((e) => !id(e.id) || !safe(e.availableTick, 0)) ||
      r.jobs.some(
        (j) =>
          !id(j.id) ||
          !safe(j.recordReadyTick, 0) ||
          !safe(j.worstCaseServiceTicks, 1) ||
          !safe(j.deadlineTick, 0) ||
          !j.eligibleEngineIds.length ||
          new Set(j.eligibleEngineIds).size !== j.eligibleEngineIds.length ||
          j.eligibleEngineIds.some((e) => !engineMap.has(e)),
      ) ||
      !safe(r.maximumStates, 1, 1000000) ||
      !safe(r.maximumTransitions, 1, 10000000) ||
      !safe(maximumIndependentWork, 1, 10000000)
    )
      return mismatch('Original finite feedback engine scheduling model invalid');
    type Slot = { engineIndex: number; start: bigint; complete: bigint };
    type Candidate = { slots: Array<Slot | null>; count: number; end: bigint; sum: bigint };
    let best: Candidate | null = null,
      work = 0;
    const spend = () => {
      if (++work > maximumIndependentWork)
        throw new Error('feedback-engine-independent-work-withheld');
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
    const byEngine = Array.from({ length: M }, () => [] as number[]);
    const assign = (i: number, count: number) => {
      spend();
      if (i < n) {
        assign(i + 1, count);
        if (count >= cap) return;
        for (const id of r.jobs[i]!.eligibleEngineIds) {
          const e = engineMap.get(id)!;
          byEngine[e]!.push(i);
          assign(i + 1, count + 1);
          byEngine[e]!.pop();
        }
        return;
      }
      const order = (
        engine: number,
        remaining: readonly number[],
        tick: bigint,
        slots: Array<Slot | null>,
      ) => {
        spend();
        if (engine === M) {
          const selected = slots.filter((x): x is Slot => x !== null),
            candidate = {
              slots: [...slots],
              count: selected.length,
              end: selected.reduce((m, x) => (m > x.complete ? m : x.complete), 0n),
              sum: selected.reduce((s, x) => s + x.complete, 0n),
            };
          if (!best || better(candidate, best)) best = candidate;
          return;
        }
        if (!remaining.length) {
          const next = engine + 1;
          order(
            next,
            byEngine[next] ?? [],
            next < M ? BigInt(r.engines[next]!.availableTick) : 0n,
            slots,
          );
          return;
        }
        for (const [j, index] of remaining.entries()) {
          const job = r.jobs[index]!,
            ready = BigInt(job.recordReadyTick),
            start = tick > ready ? tick : ready,
            complete = start + BigInt(job.worstCaseServiceTicks);
          if (complete > BigInt(job.deadlineTick)) continue;
          const updated = [...slots];
          updated[index] = { engineIndex: engine, start, complete };
          order(
            engine,
            remaining.filter((_, k) => j !== k),
            complete,
            updated,
          );
        }
      };
      order(0, byEngine[0]!, BigInt(r.engines[0]!.availableTick), Array<Slot | null>(n).fill(null));
    };
    try {
      assign(0, 0);
    } catch (error) {
      if (error instanceof Error && error.message === 'feedback-engine-independent-work-withheld')
        return {
          status: 'independent-feedback-engine-schedule-work-withheld' as const,
          certificate: null,
        };
      throw error;
    }
    const b = best as Candidate | null;
    if (!b) return mismatch('Original complete independent feedback population empty');
    const selected = b.slots.flatMap((slot, i) =>
        slot
          ? [
              {
                jobId: r.jobs[i]!.id,
                engineId: r.engines[slot.engineIndex]!.id,
                startTick: String(slot.start),
                completeTick: String(slot.complete),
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
      };
    const expected = {
        ...semantic,
        statesExamined: c.statesExamined,
        transitionsExamined: c.transitionsExamined,
        optimalWithinDeclaredNonpreemptiveEngineModelEstablished: true as const,
        actualPhysicalDecoderLatencyEstablished: false as const,
        hardwareExecuted: false as const,
      },
      digest = createHash('sha256')
        .update(JSON.stringify([r, expected]))
        .digest('hex');
    if (
      !safe(c.statesExamined, 1, r.maximumStates) ||
      !safe(c.transitionsExamined, 0, r.maximumTransitions) ||
      !Object.is(p.status, 'optimized-finite-declared-feedback-engine-schedule') ||
      !Object.is(
        p.scope,
        'finite-ordered-declared-nonpreemptive-feedback-engine-deadline-scheduling',
      ) ||
      JSON.stringify(c) !== JSON.stringify({ ...expected, artifactDigest: digest })
    )
      return mismatch('Original ordered feedback engine deadline optimum differs');
    return {
      status: 'verified-finite-declared-feedback-engine-schedule' as const,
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
