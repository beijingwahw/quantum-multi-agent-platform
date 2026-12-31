import { deriveCssSectorWeightParity } from '../../research/css-sector-parity-distance-proof.js';
import { verifyCssHierarchicalLossResourceAdmission } from './css-hierarchical-loss-resource-admission-replay.js';
import type {
  selectCssLossAwareStoragePortfolio,
  CssLossAwareStoragePortfolioRequest,
  CssLossAwareStorageRow,
} from './css-loss-aware-storage-portfolio.js';
export type CssLossAwareStoragePortfolioReport = ReturnType<
  typeof selectCssLossAwareStoragePortfolio
>;
export function verifyCssLossAwareStoragePortfolio(
  input: CssLossAwareStoragePortfolioRequest,
  claimed: CssLossAwareStoragePortfolioReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (
    !safe(r.logicalQubits, 1, Number.MAX_SAFE_INTEGER) ||
    !safe(r.maximumPhysicalSlots, 1, Number.MAX_SAFE_INTEGER) ||
    !safe(r.maximumDeclaredRegions, 1, 1000000) ||
    !safe(r.maximumDeclaredRankWork, 1, 1000000000) ||
    !safe(r.maximumDeclaredGlobalSearchNodes, 0, 200000) ||
    !safe(r.maximumDeclaredDecompositionWork, 1, 1000000000) ||
    !safe(r.candidates.length, 1, 16) ||
    new Set(r.candidates.map((x) => x.id)).size !== r.candidates.length ||
    r.candidates.some(
      (c) =>
        !c.id ||
        !safe(c.ancillarySlotsPerBlock, 0, Number.MAX_SAFE_INTEGER) ||
        !safe(c.proof.loss.geometry.maximumRegions, 1, 100000) ||
        !safe(c.proof.loss.geometry.maximumRankWork, 1, 50000000) ||
        !safe(c.proof.maximumDecompositionWork, 1, 100000000) ||
        !safe(c.proof.loss.globalSearch?.maximumNodesPerSector ?? 0, 0, 20000),
    )
  )
    throw new RangeError('Invalid bounded loss-aware portfolio replay');
  const declared = r.candidates.reduce(
    (a, c) => ({
      regions: a.regions + c.proof.loss.geometry.maximumRegions,
      rankWork: a.rankWork + c.proof.loss.geometry.maximumRankWork,
      globalNodes: a.globalNodes + 2 * (c.proof.loss.globalSearch?.maximumNodesPerSector ?? 0),
      decomposition: a.decomposition + c.proof.maximumDecompositionWork,
    }),
    { regions: 0, rankWork: 0, globalNodes: 0, decomposition: 0 },
  );
  if (
    declared.regions > r.maximumDeclaredRegions ||
    declared.rankWork > r.maximumDeclaredRankWork ||
    declared.globalNodes > r.maximumDeclaredGlobalSearchNodes ||
    declared.decomposition > r.maximumDeclaredDecompositionWork
  )
    throw new RangeError('Loss-aware replay aggregate resource cap exceeded');
  if (
    !Object.is(
      p.scope,
      'best-among-independently-certified-fixed-loss-storage-models-not-full-FT-computation',
    ) ||
    !Object.is(p.hardwareExecuted, false) ||
    p.evidence.length !== r.candidates.length ||
    JSON.stringify(p.declared) !== JSON.stringify(declared)
  )
    return mismatch('portfolio scope, candidates or aggregate declared caps differ');
  const rows: CssLossAwareStorageRow[] = [];
  let unresolved = 0;
  for (const [i, c] of r.candidates.entries()) {
    const e = p.evidence[i]!;
    if (e.id !== c.id) return mismatch('original candidate identity differs');
    const v = verifyCssHierarchicalLossResourceAdmission(c.proof, e.report);
    if (!v.artifact) {
      if (e.report.artifact || v.status === 'proof-mismatch')
        return mismatch('invalid nested loss evidence');
      unresolved++;
      continue;
    }
    const g = c.proof.loss.geometry,
      k = deriveCssSectorWeightParity({
        qubits: g.qubits,
        checks: g.zChecks,
        stabilizers: g.xChecks,
        weightCutoff: 0,
      }).encodedQubits;
    const blocks = (BigInt(r.logicalQubits) + BigInt(k) - 1n) / BigInt(k),
      slots = blocks * (BigInt(g.qubits) + BigInt(c.ancillarySlotsPerBlock)),
      erased = blocks * BigInt(g.locatedErasures.length);
    if (slots <= BigInt(r.maximumPhysicalSlots))
      rows.push({
        id: c.id,
        encodedQubitsPerBlock: k,
        blocks: String(blocks),
        physicalSlots: String(slots),
        knownErasedSlots: String(erased),
        certificationMethod: v.artifact.method,
      });
  }
  rows.sort((a, b) =>
    BigInt(a.physicalSlots) < BigInt(b.physicalSlots)
      ? -1
      : BigInt(a.physicalSlots) > BigInt(b.physicalSlots)
        ? 1
        : a.id < b.id
          ? -1
          : a.id > b.id
            ? 1
            : 0,
  );
  if (
    JSON.stringify(rows) !== JSON.stringify(p.rows) ||
    JSON.stringify(rows[0] ?? null) !== JSON.stringify(p.selected) ||
    p.status !==
      (rows.length
        ? 'selected-certified-loss-aware-storage-footprint'
        : 'no-certified-loss-aware-storage-footprint')
  )
    return mismatch('independent loss-aware footprint ranking differs');
  return {
    status: 'verified-css-loss-aware-storage-portfolio' as const,
    certificate: {
      selected: rows[0] ?? null,
      unresolvedCandidates: unresolved,
      hardwareExecuted: false as const,
      scope: 'best-among-verified-fixed-loss-storage-candidates' as const,
    },
  };
}
