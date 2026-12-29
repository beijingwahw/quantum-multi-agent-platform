import { createHash } from 'node:crypto';
export interface DecoderCheckMemoryBankRequest {
  readonly contextId: string;
  readonly checks: readonly string[];
  readonly simultaneousReads: ReadonlyArray<{
    readonly id: string;
    readonly checkIds: readonly string[];
  }>;
  readonly maximumBanks: number;
  readonly entriesPerBank: number;
  readonly readPortsPerBank: number;
  readonly maxWork: number;
}
const id = (s: string) => typeof s === 'string' && s.trim().length > 0 && s.length <= 256;
const pos = (n: number) => Number.isSafeInteger(n) && n > 0;
const arr = (x: unknown): boolean => Array.isArray(x);
/** Exact finite banking assignment for simultaneous sparse syndrome reads.
 * Generalizes the one-read-port conflict coloring to capacity and port counts.
 * Inspired by the check banking in Rapids arXiv:2611.26447v1 Fig.3. */
export function optimizeDecoderCheckMemoryBanks(input: DecoderCheckMemoryBankRequest) {
  const r = structuredClone(input);
  if (
    !id(r.contextId) ||
    !arr(r.checks) ||
    r.checks.length < 1 ||
    r.checks.length > 64 ||
    !r.checks.every(id) ||
    new Set(r.checks).size !== r.checks.length ||
    !arr(r.simultaneousReads) ||
    r.simultaneousReads.length > 4096 ||
    !pos(r.maximumBanks) ||
    r.maximumBanks > 64 ||
    !pos(r.entriesPerBank) ||
    !pos(r.readPortsPerBank) ||
    !pos(r.maxWork) ||
    r.maxWork > 20000000
  )
    throw new RangeError('Invalid bounded decoder bank model');
  const indices = new Map(r.checks.map((x, i) => [x, i])),
    readIds = new Set<string>(),
    incidence = Array.from({ length: r.checks.length }, () => [] as number[]);
  let lower = Math.ceil(r.checks.length / r.entriesPerBank);
  for (const [g, x] of r.simultaneousReads.entries()) {
    if (
      !id(x.id) ||
      readIds.has(x.id) ||
      !arr(x.checkIds) ||
      x.checkIds.length < 1 ||
      x.checkIds.length > r.checks.length ||
      new Set(x.checkIds).size !== x.checkIds.length
    )
      throw new RangeError('Invalid simultaneous decoder read identity');
    readIds.add(x.id);
    lower = Math.max(lower, Math.ceil(x.checkIds.length / r.readPortsPerBank));
    for (const check of x.checkIds) {
      const i = indices.get(check);
      if (i === undefined) throw new RangeError('Unknown syndrome check');
      incidence[i]!.push(g);
    }
  }
  const order = Array.from({ length: r.checks.length }, (_, i) => i).sort(
    (a, b) => incidence[b]!.length - incidence[a]!.length || a - b,
  );
  let work = 0,
    assignment = new Array<number>(r.checks.length).fill(-1),
    minimum: number | null = null;
  const charge = (n: number) => {
    work += n;
    if (work > r.maxWork) throw new RangeError('Decoder bank search work exhausted');
  };
  for (let k = lower; k <= Math.min(r.maximumBanks, r.checks.length); k++) {
    const occupancy = new Array<number>(k).fill(0),
      readCounts = Array.from({ length: r.simultaneousReads.length }, () =>
        new Array<number>(k).fill(0),
      );
    assignment = new Array<number>(r.checks.length).fill(-1);
    function search(at: number, used: number): boolean {
      charge(1);
      if (at === order.length) return true;
      const check = order[at]!,
        groups = incidence[check]!;
      for (let b = 0; b < Math.min(k, used + 1); b++) {
        charge(1 + groups.length);
        if (
          occupancy[b]! >= r.entriesPerBank ||
          groups.some((g) => readCounts[g]![b]! >= r.readPortsPerBank)
        )
          continue;
        assignment[check] = b;
        occupancy[b]!++;
        for (const g of groups) readCounts[g]![b]!++;
        if (search(at + 1, Math.max(used, b + 1))) return true;
        assignment[check] = -1;
        occupancy[b]!--;
        for (const g of groups) readCounts[g]![b]!--;
      }
      return false;
    }
    if (search(0, 0)) {
      minimum = k;
      break;
    }
  }
  const witness =
    minimum === null ? null : r.checks.map((check, i) => ({ check, bank: assignment[i]! }));
  let maximumObservedReads = 0;
  if (witness !== null) {
    const counts = new Map<number, number>();
    for (const w of witness) {
      if (w.bank < 0 || w.bank >= minimum!) throw new Error('Invalid bank witness');
      counts.set(w.bank, (counts.get(w.bank) ?? 0) + 1);
    }
    if ([...counts.values()].some((n) => n > r.entriesPerBank))
      throw new Error('Bank storage replay failed');
    for (const x of r.simultaneousReads) {
      const demand = new Map<number, number>();
      for (const c of x.checkIds) {
        const b = assignment[indices.get(c)!]!;
        demand.set(b, (demand.get(b) ?? 0) + 1);
      }
      const peak = Math.max(...demand.values());
      maximumObservedReads = Math.max(maximumObservedReads, peak);
      if (peak > r.readPortsPerBank) throw new Error('Bank port replay failed');
    }
  }
  return {
    contextDigest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
    status:
      minimum === null
        ? ('infeasible-declared-bank-cap' as const)
        : ('minimum-banks-proved' as const),
    minimumBanks: minimum,
    lowerBoundBanks: lower,
    witness,
    maximumObservedReads,
    searchWork: work,
    scope: 'declared-check-storage-and-simultaneous-read-ports' as const,
    hardwareResourceOrLatencyProved: false as const,
  };
}
