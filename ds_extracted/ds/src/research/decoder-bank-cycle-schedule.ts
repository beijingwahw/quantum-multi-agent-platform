import { createHash } from 'node:crypto';
export interface DecoderBankCycleScheduleRequest {
  readonly contextId: string;
  readonly checks: readonly string[];
  readonly groups: ReadonlyArray<{
    readonly id: string;
    readonly checkIds: readonly string[];
    readonly frequency: number;
  }>;
  readonly banks: number;
  readonly entriesPerBank: number;
  readonly readPortsPerBank: number;
  readonly maxWork: number;
}
const id = (s: string) => typeof s === 'string' && s.trim().length > 0 && s.length <= 256;
const pos = (n: number) => Number.isSafeInteger(n) && n > 0;
const arr = (x: unknown): boolean => Array.isArray(x);
/** Exact finite bank assignment with serialized groups and independently
 * parallel read ports. Unlike the single-cycle bank feasibility gate, this
 * proves weighted total read cycles under a constrained number of banks. */
export function optimizeDecoderBankCycleSchedule(input: DecoderBankCycleScheduleRequest) {
  const r = structuredClone(input);
  if (
    !id(r.contextId) ||
    !arr(r.checks) ||
    r.checks.length < 1 ||
    r.checks.length > 18 ||
    !r.checks.every(id) ||
    new Set(r.checks).size !== r.checks.length ||
    !arr(r.groups) ||
    r.groups.length < 1 ||
    r.groups.length > 256 ||
    !pos(r.banks) ||
    r.banks > 18 ||
    !pos(r.entriesPerBank) ||
    !pos(r.readPortsPerBank) ||
    !pos(r.maxWork) ||
    r.maxWork > 20000000
  )
    throw new RangeError('Invalid bounded decoder bank-cycle request');
  const n = r.checks.length,
    k = Math.min(n, r.banks),
    indices = new Map(r.checks.map((x, i) => [x, i])),
    ids = new Set<string>(),
    incidence = Array.from({ length: n }, () => [] as number[]);
  const groups = r.groups.map((g, i) => {
    if (
      !id(g.id) ||
      ids.has(g.id) ||
      !pos(g.frequency) ||
      !arr(g.checkIds) ||
      g.checkIds.length < 1 ||
      g.checkIds.length > n ||
      new Set(g.checkIds).size !== g.checkIds.length
    )
      throw new RangeError('Invalid weighted sparse read group');
    ids.add(g.id);
    const checks = g.checkIds.map((c) => {
      const j = indices.get(c);
      if (j === undefined) throw new RangeError('Unknown read check');
      incidence[j]!.push(i);
      return j;
    });
    return {
      id: g.id,
      checks,
      frequency: BigInt(g.frequency),
      lower: Math.ceil(checks.length / (k * r.readPortsPerBank)),
    };
  });
  if (BigInt(k) * BigInt(r.entriesPerBank) < BigInt(n))
    return {
      contextDigest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
      status: 'storage-cap-infeasible' as const,
      minimumWeightedCycles: null,
      assignment: null,
      witness: null,
      searchWork: 0,
      scope: 'serialized-weighted-read-groups-fixed-bank-port-model' as const,
    };
  const occupancy = new Array<number>(k).fill(0),
    counts = groups.map(() => new Array<number>(k).fill(0)),
    assignment = new Array<number>(n).fill(-1),
    order = Array.from({ length: n }, (_, i) => i).sort(
      (a, b) => incidence[b]!.length - incidence[a]!.length || a - b,
    );
  let work = 0,
    best: { cost: bigint; peak: number; assignment: number[] } | null = null;
  const charge = (v: number) => {
    work += v;
    if (work > r.maxWork) throw new RangeError('Decoder bank-cycle search work exhausted');
  };
  function lower() {
    charge(groups.length * k + 1);
    let cost = 0n,
      peak = 0;
    for (const [i, g] of groups.entries()) {
      const m = Math.max(g.lower, Math.ceil(Math.max(...counts[i]!) / r.readPortsPerBank));
      cost += BigInt(m) * g.frequency;
      peak = Math.max(peak, m);
    }
    return { cost, peak };
  }
  function visit(at: number, used: number) {
    const b = lower();
    if (best !== null && (b.cost > best.cost || (b.cost === best.cost && b.peak >= best.peak)))
      return;
    if (at === n) {
      best = { ...b, assignment: [...assignment] };
      return;
    }
    const check = order[at]!,
      inc = incidence[check]!;
    for (let j = 0; j < Math.min(k, used + 1); j++) {
      charge(inc.length + 1);
      if (occupancy[j]! >= r.entriesPerBank) continue;
      occupancy[j]!++;
      assignment[check] = j;
      for (const i of inc) counts[i]![j]!++;
      visit(at + 1, Math.max(used, j + 1));
      occupancy[j]!--;
      assignment[check] = -1;
      for (const i of inc) counts[i]![j]!--;
    }
  }
  visit(0, 0);
  // TypeScript does not account for closure mutation in recursive visit.
  const result = best as { cost: bigint; peak: number; assignment: number[] } | null;
  if (result === null) throw new Error('Capacity-admitted bank model has no assignment');
  const replayCounts = new Array<number>(k).fill(0);
  for (const a of result.assignment) {
    if (a < 0 || a >= k) throw new Error('Bank-cycle witness index invalid');
    replayCounts[a]!++;
  }
  if (replayCounts.some((a) => a > r.entriesPerBank))
    throw new Error('Bank-cycle storage replay failed');
  const witness = groups.map((g) => {
    const byBank = Array.from({ length: k }, () => [] as string[]);
    for (const i of g.checks) byBank[result.assignment[i]!]!.push(r.checks[i]!);
    const cycles = Math.max(...byBank.map((a) => Math.ceil(a.length / r.readPortsPerBank)));
    const reads = Array.from({ length: cycles }, (_, c) =>
      byBank.flatMap((a, b) =>
        a
          .slice(c * r.readPortsPerBank, (c + 1) * r.readPortsPerBank)
          .map((check) => ({ bank: b, check })),
      ),
    );
    const covered = reads.flatMap((a) => a.map((x) => x.check));
    if (new Set(covered).size !== g.checks.length || covered.length !== g.checks.length)
      throw new Error('Incomplete bank-cycle read witness');
    return { id: g.id, cycles, frequency: g.frequency.toString(), reads };
  });
  const replay = witness.reduce((s, g) => s + BigInt(g.cycles) * BigInt(g.frequency), 0n);
  if (replay !== result.cost || Math.max(...witness.map((g) => g.cycles)) !== result.peak)
    throw new Error('Bank-cycle objective replay mismatch');
  return {
    contextDigest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
    status: 'minimum-weighted-cycles-proved' as const,
    minimumWeightedCycles: result.cost.toString(),
    peakReadCycles: result.peak,
    assignment: r.checks.map((check, i) => ({ check, bank: result.assignment[i]! })),
    witness,
    searchWork: work,
    scope: 'serialized-weighted-read-groups-fixed-bank-port-model' as const,
    hardwareLatencyProved: false as const,
  };
}
