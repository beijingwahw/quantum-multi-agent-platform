import { createHash } from 'node:crypto';
import {
  optimizeFiniteRiskAwareBlockAllocation,
  type FiniteRiskAwareBlockAllocationRequest,
} from './finite-risk-aware-block-allocation.js';
import { verifyFiniteRiskAwareBlockAllocation } from './finite-risk-aware-block-allocation-replay.js';
type Block = FiniteRiskAwareBlockAllocationRequest['blocks'][number];
export interface FiniteRiskAwareBlockPartitionMenuRequest extends Omit<
  FiniteRiskAwareBlockAllocationRequest,
  'blocks' | 'maxCombinations'
> {
  readonly candidateBlocks: readonly Block[];
  readonly maxExactCovers: number;
  readonly maxCoverBranchVisits: number;
  readonly maxTotalAllocationCombinations: number;
  readonly maxSubsetsPerOption: number;
}
/** A bounded exact-cover extension of the fixed-partition ERA-DQC menu.
 * Enumerate all disjoint covers assembled from declared candidate blocks.
 * Each cover's processor/encoding option census is independently verified.
 * Scope is the declared candidates and verified integer containment, not
 * unrestricted code construction or physical reliability. */
export function optimizeFiniteRiskAwareBlockPartitionMenu(
  input: FiniteRiskAwareBlockPartitionMenuRequest,
) {
  const r = structuredClone(input),
    n = r.logicalQubits,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h,
    label = (x: string) => typeof x === 'string' && x.trim().length > 0;
  if (
    !safe(n, 1, 12) ||
    !safe(r.candidateBlocks.length, 1, 128) ||
    !safe(r.maxExactCovers, 1, 4096) ||
    !safe(r.maxCoverBranchVisits, 1, 1_000_000) ||
    !safe(r.maxTotalAllocationCombinations, 1, 65536) ||
    !safe(r.maxSubsetsPerOption, 1, 65536) ||
    !safe(r.circuitCollapseThreshold, 1, n) ||
    !safe(r.maxIntegerBits, 1, 4096)
  )
    throw new RangeError('Invalid bounded block partition menu');
  const ids = new Set<string>(),
    choices = [...r.candidateBlocks]
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
      .map((x) => {
        if (
          !label(x.id) ||
          ids.has(x.id) ||
          !safe(x.qubits.length, 1, n) ||
          new Set(x.qubits).size !== x.qubits.length ||
          x.qubits.some((q) => !safe(q, 0, n - 1)) ||
          !safe(x.collapseThreshold, 1, x.qubits.length) ||
          !safe(x.options.length, 1, 32)
        )
          throw new RangeError('Invalid candidate block');
        ids.add(x.id);
        return { block: x, mask: x.qubits.reduce((m, q) => m | (1 << q), 0) };
      });
  const full = (1 << n) - 1,
    state = { visits: 0, exhausted: false },
    covers: number[][] = [];
  function walk(used: number, chosen: number[]) {
    if (state.exhausted) return;
    if (used === full) {
      if (covers.length === r.maxExactCovers) {
        state.exhausted = true;
        return;
      }
      covers.push([...chosen]);
      return;
    }
    const rest = full ^ used,
      pivot = rest & -rest;
    for (const [i, x] of choices.entries()) {
      if ((x.mask & pivot) === 0 || (x.mask & used) !== 0) continue;
      if (state.visits === r.maxCoverBranchVisits) {
        state.exhausted = true;
        return;
      }
      state.visits++;
      chosen.push(i);
      walk(used | x.mask, chosen);
      chosen.pop();
      if (Array.of<boolean>(state.exhausted).includes(true)) return;
    }
  }
  walk(0, []);
  const scope = 'exact-declared-block-set-partition-and-encoding-allocation-menu' as const;
  if (state.exhausted)
    return { status: 'partition-cover-search-budget-exhausted' as const, scope, certificate: null };
  type Row = {
    blockIds: string[];
    containment: boolean;
    allocation: ReturnType<typeof optimizeFiniteRiskAwareBlockAllocation> | null;
  };
  const rows: Row[] = [];
  let total = 0n,
    selected: null | { blockIds: string[]; rowIndex: number; physicalQubits: number } = null;
  for (const chosen of covers) {
    const blocks = chosen.map((i) => choices[i]!.block),
      blockIds = blocks.map((x) => x.id),
      containment =
        blocks.reduce((s, x) => s + x.collapseThreshold - 1, 0) < r.circuitCollapseThreshold;
    if (!containment) {
      rows.push({ blockIds, containment, allocation: null });
      continue;
    }
    const combos = blocks.reduce((z, x) => z * BigInt(x.options.length), 1n);
    total += combos;
    if (total > BigInt(r.maxTotalAllocationCombinations))
      return {
        status: 'partition-allocation-combination-budget-exhausted' as const,
        scope,
        certificate: null,
      };
    const req: FiniteRiskAwareBlockAllocationRequest = {
        logicalQubits: n,
        processors: r.processors,
        blocks,
        circuitCollapseThreshold: r.circuitCollapseThreshold,
        circuitRiskBudget: r.circuitRiskBudget,
        aggregateErrorBudget: r.aggregateErrorBudget,
        maxIntegerBits: r.maxIntegerBits,
        maxCombinations: Number(combos),
      },
      allocation = optimizeFiniteRiskAwareBlockAllocation(req),
      v = verifyFiniteRiskAwareBlockAllocation(
        req,
        allocation,
        Number(combos),
        r.maxSubsetsPerOption,
      );
    if (!v.certificate)
      return { status: 'partition-allocation-proof-withheld' as const, scope, certificate: null };
    if (v.certificate.selected !== null) {
      const cost = v.certificate.selected.physicalQubits;
      if (selected === null || cost < selected.physicalQubits)
        selected = { blockIds, rowIndex: rows.length, physicalQubits: cost };
    }
    rows.push({ blockIds, containment, allocation });
  }
  return {
    status:
      selected === null
        ? ('certified-no-admitted-partition-in-declared-menu' as const)
        : ('certified-optimal-block-partition-in-declared-menu' as const),
    scope,
    certificate: {
      modelDigest: createHash('sha256')
        .update(JSON.stringify([r, rows, selected, state.visits]))
        .digest('hex'),
      rows,
      selected,
      exactCovers: covers.length,
      coverBranchVisits: state.visits,
      allocationCombinations: Number(total),
      declaredCandidateBlocksOnly: true as const,
      arbitraryFailureDependenceCovered: true as const,
    },
  };
}
