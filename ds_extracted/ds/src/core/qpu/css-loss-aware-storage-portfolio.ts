import {
  compileCssHierarchicalLossResourceAdmission,
  type CssHierarchicalLossResourceAdmissionRequest,
} from './css-hierarchical-loss-resource-admission.js';
import { parseBinaryRow, gf2Rank } from '../../research/binary-linear.js';
export interface CssLossAwareStoragePortfolioRequest {
  readonly logicalQubits: number;
  readonly maximumPhysicalSlots: number;
  readonly maximumDeclaredRegions: number;
  readonly maximumDeclaredRankWork: number;
  readonly maximumDeclaredGlobalSearchNodes: number;
  readonly maximumDeclaredDecompositionWork: number;
  readonly candidates: ReadonlyArray<{
    readonly id: string;
    readonly proof: CssHierarchicalLossResourceAdmissionRequest;
    readonly ancillarySlotsPerBlock: number;
  }>;
}
export interface CssLossAwareStorageRow {
  readonly id: string;
  readonly encodedQubitsPerBlock: number;
  readonly blocks: string;
  readonly physicalSlots: string;
  readonly knownErasedSlots: string;
  readonly certificationMethod: string;
}
/** Compare only independently certified fixed-loss code configurations.
 * Storage slot arithmetic is exact; this is not a full FT gate/factory cost. */
export function selectCssLossAwareStoragePortfolio(input: CssLossAwareStoragePortfolioRequest) {
  const r = structuredClone(input),
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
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
    throw new RangeError('Invalid bounded loss-aware CSS storage portfolio');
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
    throw new RangeError('Loss-aware portfolio aggregate declared resource cap exceeded');
  const rows: CssLossAwareStorageRow[] = [];
  const evidence = r.candidates.map((c) => {
    const p = compileCssHierarchicalLossResourceAdmission(c.proof),
      g = c.proof.loss.geometry;
    if (p.artifact) {
      const k =
        g.qubits -
        gf2Rank(g.xChecks.map((x) => parseBinaryRow(x, g.qubits, 'X'))) -
        gf2Rank(g.zChecks.map((z) => parseBinaryRow(z, g.qubits, 'Z')));
      if (!safe(k, 1, g.qubits))
        throw new Error('Invalid encoded dimension in certified loss candidate');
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
          certificationMethod: p.artifact.method,
        });
    }
    return { id: c.id, report: p };
  });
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
  return {
    status: rows.length
      ? ('selected-certified-loss-aware-storage-footprint' as const)
      : ('no-certified-loss-aware-storage-footprint' as const),
    evidence,
    rows,
    selected: rows[0] ?? null,
    declared,
    hardwareExecuted: false as const,
    scope:
      'best-among-independently-certified-fixed-loss-storage-models-not-full-FT-computation' as const,
  };
}
