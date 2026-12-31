import { createHash } from 'node:crypto';
import { groverQueryPlanDigest } from './grover-plan-identity.js';
/** Query-unit scheduling of independent fixed Grover circuits, motivated by
 * arXiv:2405.14697v3 Sec. 4.3. No inter-QPU entanglement, wall-clock or
 * physical gate-time claim. */
export interface GroverParallelScheduleRequest {
  readonly contextId: string;
  readonly programDigest: string;
  readonly depths: ReadonlyArray<{ readonly depth: number; readonly shots: number }>;
  readonly processors: number;
  readonly accounting: 'paper-grover' | 'preparation-calls';
  readonly maxTotalPaperQueries: number;
  readonly maxExpandedShots: number;
  readonly maxExactStates: number;
}
interface Job {
  depth: number;
  cost: bigint;
}
const isArray = (x: unknown): boolean => Array.isArray(x);
const max = (a: bigint, b: bigint) => (a > b ? a : b);
const ceil = (n: bigint, d: bigint) => (n + d - 1n) / d;
const pos = (v: number) => Number.isSafeInteger(v) && v > 0;
const nonneg = (v: number) => Number.isSafeInteger(v) && v >= 0;
export function scheduleGroverParallelQueries(r: GroverParallelScheduleRequest) {
  const {
    contextId,
    programDigest,
    depths,
    processors,
    accounting,
    maxTotalPaperQueries,
    maxExpandedShots,
    maxExactStates,
  } = r;
  const mode: unknown = accounting;
  if (
    typeof contextId !== 'string' ||
    !contextId.trim() ||
    typeof programDigest !== 'string' ||
    !programDigest.trim() ||
    !isArray(depths) ||
    depths.length > 128 ||
    !pos(processors) ||
    processors > 256 ||
    (mode !== 'paper-grover' && mode !== 'preparation-calls') ||
    !nonneg(maxTotalPaperQueries) ||
    !nonneg(maxExpandedShots) ||
    maxExpandedShots > 100000 ||
    !nonneg(maxExactStates) ||
    maxExactStates > 1000000
  )
    throw new RangeError('Invalid bounded Grover query scheduling model');
  const plan = Array.from(depths, (d) => {
    const raw: unknown = d;
    if (raw === null || typeof raw !== 'object' || !nonneg(d.depth) || !pos(d.shots))
      throw new RangeError('Invalid Grover depth or shot plan');
    return { depth: d.depth, shots: d.shots };
  }).sort((a, b) => b.depth - a.depth);
  if (new Set(plan.map((d) => d.depth)).size !== plan.length)
    throw new RangeError('Duplicate Grover depth');
  let paper = 0n,
    preparations = 0n,
    shots = 0n;
  for (const d of plan) {
    const depth = BigInt(d.depth),
      n = BigInt(d.shots);
    paper += max(depth, 1n) * n;
    preparations += (2n * depth + 1n) * n;
    shots += n;
  }
  if (paper > BigInt(maxTotalPaperQueries) || shots > BigInt(maxExpandedShots))
    throw new RangeError('Grover query or expansion budget exceeded');
  const contextDigest = createHash('sha256')
    .update(JSON.stringify({ contextId, programDigest, plan, processors, accounting }))
    .digest('hex');
  const jobs: Job[] = plan.flatMap((d) =>
    Array.from({ length: d.shots }, () => ({
      depth: d.depth,
      cost: accounting === 'paper-grover' ? max(BigInt(d.depth), 1n) : 2n * BigInt(d.depth) + 1n,
    })),
  );
  const total = accounting === 'paper-grover' ? paper : preparations;
  const initialLower = max(jobs[0]?.cost ?? 0n, ceil(total, BigInt(processors)));
  // Min-heap by current load, with stable processor ID as tie-breaker.
  const loads = Array<bigint>(processors).fill(0n),
    heap = Array.from({ length: processors }, (_, i) => i),
    assigned = Array.from({ length: processors }, () => [] as Job[]);
  const before = (a: number, b: number) =>
    loads[a]! < loads[b]! || (loads[a] === loads[b] && a < b);
  for (const job of jobs) {
    const q = heap[0]!;
    loads[q]! += job.cost;
    assigned[q]!.push(job);
    let i = 0;
    for (;;) {
      const left = 2 * i + 1,
        right = left + 1;
      if (left >= heap.length) break;
      const child = right < heap.length && before(heap[right]!, heap[left]!) ? right : left;
      if (!before(heap[child]!, heap[i]!)) break;
      [heap[i], heap[child]] = [heap[child]!, heap[i]!];
      i = child;
    }
  }
  const lpt = loads.reduce(max, 0n);
  let best = lpt,
    bestAssignment = assigned.map((a) => a.slice()),
    states = 0,
    optimalityProven = lpt === initialLower;
  const search = { exhausted: false };
  // Direct exact small branch-and-bound: symmetry of identical processors only.
  if (!optimalityProven && jobs.length <= 20 && processors <= 8 && maxExactStates > 0) {
    const work = Array<bigint>(processors).fill(0n),
      current = Array.from({ length: processors }, () => [] as Job[]);
    const visit = (k: number) => {
      if (best === initialLower) return;
      if (states >= maxExactStates) {
        search.exhausted = true;
        return;
      }
      states++;
      if (k === jobs.length) {
        best = work.reduce(max, 0n);
        bestAssignment = current.map((a) => a.slice());
        return;
      }
      const job = jobs[k]!,
        used = new Set<string>();
      const order = Array.from({ length: processors }, (_, i) => i).sort((a, b) =>
        work[a]! < work[b]! ? -1 : work[a]! > work[b]! ? 1 : a - b,
      );
      for (const q of order) {
        const prev = work[q]!,
          key = prev.toString();
        if (used.has(key) || prev + job.cost >= best) continue;
        used.add(key);
        work[q] = prev + job.cost;
        current[q]!.push(job);
        visit(k + 1);
        work[q] = prev;
        current[q]!.pop();
        if (search.exhausted || best === initialLower) break;
      }
    };
    visit(0);
    optimalityProven = !search.exhausted || best === initialLower;
  }
  const counters = new Map<number, number>();
  const schedules = bestAssignment.map((a, q) => {
    const counts = new Map<number, number>();
    let load = 0n,
      paperLoad = 0n,
      uLoad = 0n;
    for (const job of a) {
      counts.set(job.depth, (counts.get(job.depth) ?? 0) + 1);
      counters.set(job.depth, (counters.get(job.depth) ?? 0) + 1);
      load += job.cost;
      paperLoad += max(1n, BigInt(job.depth));
      uLoad += 2n * BigInt(job.depth) + 1n;
    }
    return {
      processor: q,
      depths: [...counts].sort((a, b) => b[0] - a[0]).map(([depth, shots]) => ({ depth, shots })),
      load: load.toString(),
      paperQueries: paperLoad.toString(),
      preparationCalls: uLoad.toString(),
    };
  });
  if (
    plan.some((d) => counters.get(d.depth) !== d.shots) ||
    schedules.reduce((s, q) => s + BigInt(q.paperQueries), 0n) !== paper ||
    schedules.reduce((s, q) => s + BigInt(q.preparationCalls), 0n) !== preparations ||
    schedules.reduce((m, q) => max(m, BigInt(q.load)), 0n) !== best
  )
    throw new Error('Grover schedule failed exact accounting replay');
  const lower = optimalityProven ? best : initialLower;
  return {
    contextDigest,
    planDigest: groverQueryPlanDigest(contextId, programDigest, plan),
    accounting,
    totalPaperQueries: paper.toString(),
    totalPreparationCalls: preparations.toString(),
    lptMakespan: lpt.toString(),
    selectedMakespan: best.toString(),
    lowerBound: lower.toString(),
    optimalityProven,
    exactStates: states,
    boundedSearchExhausted: search.exhausted,
    schedules,
  };
}
