import { createHash } from 'node:crypto';
import {
  verifyFiniteRiskAwareBlockAllocation,
  type FiniteRiskAwareBlockAllocationReport,
} from './finite-risk-aware-block-allocation-replay.js';
import type {
  optimizeFiniteRiskAwareBlockPartitionMenu,
  FiniteRiskAwareBlockPartitionMenuRequest,
} from './finite-risk-aware-block-partition-menu.js';
import type { FiniteRiskAwareBlockAllocationRequest } from './finite-risk-aware-block-allocation.js';
export type FiniteRiskAwareBlockPartitionMenuReport = ReturnType<
  typeof optimizeFiniteRiskAwareBlockPartitionMenu
>;
/** Independent exact cover replay through incremental disjoint-set packing.
 * Enumerate all candidate subset packs, reconstruct pivot-prefix census
 * and canonical cover order, then replay each admitted allocation proof. */
export function verifyFiniteRiskAwareBlockPartitionMenu(
  input: FiniteRiskAwareBlockPartitionMenuRequest,
  claimed: FiniteRiskAwareBlockPartitionMenuReport,
  maxPartialPacks: number,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    n = r.logicalQubits,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    !safe(n, 1, 12) ||
    !safe(r.candidateBlocks.length, 1, 128) ||
    !safe(r.maxExactCovers, 1, 4096) ||
    !safe(r.maxCoverBranchVisits, 1, 1_000_000) ||
    !safe(r.maxTotalAllocationCombinations, 1, 65536) ||
    !safe(r.maxSubsetsPerOption, 1, 65536) ||
    !safe(maxPartialPacks, 1, 200000) ||
    !safe(r.circuitCollapseThreshold, 1, n) ||
    !safe(r.maxIntegerBits, 1, 4096)
  )
    throw new RangeError('Invalid bounded partition replay');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    ids = new Set<string>(),
    options = [...r.candidateBlocks]
      .sort((a, x) => (a.id < x.id ? -1 : a.id > x.id ? 1 : 0))
      .map((x) => {
        if (
          typeof x.id !== 'string' ||
          !x.id.trim() ||
          ids.has(x.id) ||
          !safe(x.qubits.length, 1, n) ||
          new Set(x.qubits).size !== x.qubits.length ||
          x.qubits.some((q) => !safe(q, 0, n - 1)) ||
          !safe(x.collapseThreshold, 1, x.qubits.length) ||
          !safe(x.options.length, 1, 32)
        )
          throw new RangeError('Invalid candidate block replay');
        ids.add(x.id);
        return {
          block: x,
          mask: x.qubits.reduce((m, q) => m | (1 << q), 0),
          first: Math.min(...x.qubits),
        };
      }),
    full = (1 << n) - 1,
    packs: Array<{ mask: number; ids: number[] }> = [{ mask: 0, ids: [] }];
  for (const [i, x] of options.entries()) {
    const initial = packs.length;
    for (let j = 0; j < initial; j++) {
      const z = packs[j]!;
      if ((z.mask & x.mask) !== 0) continue;
      if (packs.length === maxPartialPacks)
        return {
          status: 'partition-disjoint-pack-replay-budget-exhausted' as const,
          certificate: null,
        };
      packs.push({ mask: z.mask | x.mask, ids: [...z.ids, i] });
    }
  }
  const covers: number[][] = [];
  let visits = 0;
  for (const pack of packs) {
    const sequence = [...pack.ids].sort((a, x) => options[a]!.first - options[x]!.first);
    let used = 0,
      valid = true;
    for (const i of sequence) {
      const rest = full ^ used,
        pivot = rest & -rest,
        x = options[i]!;
      if ((x.mask & pivot) === 0) {
        valid = false;
        break;
      }
      used |= x.mask;
    }
    if (valid && sequence.length > 0) visits++;
    if (pack.mask === full) covers.push(sequence);
  }
  covers.sort((a, x) => {
    for (let i = 0; i < Math.min(a.length, x.length); i++) if (a[i] !== x[i]) return a[i]! - x[i]!;
    return a.length - x.length;
  });
  if (
    visits > r.maxCoverBranchVisits ||
    covers.length > r.maxExactCovers ||
    covers.length !== c.rows.length
  )
    return mismatch('cover completeness or producer search caps differ');
  let total = 0n,
    selected: typeof c.selected = null;
  for (const [i, cover] of covers.entries()) {
    const blocks = cover.map((j) => options[j]!.block),
      blockIds = blocks.map((x) => x.id),
      containment =
        blocks.reduce((s, x) => s + x.collapseThreshold - 1, 0) < r.circuitCollapseThreshold,
      row = c.rows[i]!;
    if (JSON.stringify([row.blockIds, row.containment]) !== JSON.stringify([blockIds, containment]))
      return mismatch('partition row identity differs');
    if (!containment) {
      if (row.allocation !== null) return mismatch('insufficient containment was admitted');
      continue;
    }
    if (row.allocation === null) return mismatch('allocation proof missing');
    const combos = blocks.reduce((z, x) => z * BigInt(x.options.length), 1n);
    total += combos;
    if (total > BigInt(r.maxTotalAllocationCombinations))
      return mismatch('allocation combination budget exceeded');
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
      allocation: FiniteRiskAwareBlockAllocationReport = row.allocation,
      v = verifyFiniteRiskAwareBlockAllocation(
        req,
        allocation,
        Number(combos),
        r.maxSubsetsPerOption,
      );
    if (!v.certificate)
      return { status: 'partition-allocation-replay-withheld' as const, certificate: null };
    if (v.certificate.selected !== null) {
      const cost = v.certificate.selected.physicalQubits;
      if (selected === null || cost < selected.physicalQubits)
        selected = { blockIds, rowIndex: i, physicalQubits: cost };
    }
  }
  const digest = createHash('sha256')
    .update(JSON.stringify([r, c.rows, selected, visits]))
    .digest('hex');
  if (
    JSON.stringify([
      c.modelDigest,
      c.selected,
      c.exactCovers,
      c.coverBranchVisits,
      c.allocationCombinations,
      c.declaredCandidateBlocksOnly,
      c.arbitraryFailureDependenceCovered,
    ]) !== JSON.stringify([digest, selected, covers.length, visits, Number(total), true, true])
  )
    return mismatch('complete partition optimum or census mismatch');
  return {
    status: 'verified-exact-risk-aware-block-partition-menu' as const,
    certificate: {
      modelDigest: digest,
      exactCovers: covers.length,
      partialPacks: packs.length,
      selected,
      arbitraryFailureDependenceCovered: true as const,
    },
  };
}
