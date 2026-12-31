import { compileCssAdaptiveDistanceResourceArtifact } from './css-adaptive-distance-resource-artifact.js';
import type { CssDistanceProofSearchRequest } from '../../research/css-distance-proof-search.js';
export interface CssCertifiedStoragePortfolioRequest {
  readonly logicalQubits: number;
  readonly minimumCorrectableWeight: number;
  readonly requireExactDistance: boolean;
  readonly maximumPhysicalQubits: number;
  readonly maximumDeclaredSearchNodes: number;
  readonly candidates: ReadonlyArray<{
    readonly id: string;
    readonly search: CssDistanceProofSearchRequest;
    readonly ancillaryQubitsPerBlock: number;
  }>;
}
export interface CssCertifiedStoragePortfolioRow {
  readonly id: string;
  readonly encodedQubits: number;
  readonly blocks: string;
  readonly physicalQubits: string;
  readonly distanceLowerBound: number;
  readonly exactDistance: boolean;
}
export function selectCssCertifiedStoragePortfolio(input: CssCertifiedStoragePortfolioRequest) {
  const r = structuredClone(input),
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    !safe(r.logicalQubits, 1, Number.MAX_SAFE_INTEGER) ||
    !safe(r.minimumCorrectableWeight, 0, 10) ||
    typeof r.requireExactDistance !== 'boolean' ||
    !safe(r.maximumPhysicalQubits, 1, Number.MAX_SAFE_INTEGER) ||
    !safe(r.maximumDeclaredSearchNodes, 0, 100000) ||
    !safe(r.candidates.length, 1, 16) ||
    new Set(r.candidates.map((x) => x.id)).size !== r.candidates.length ||
    r.candidates.some(
      (x) =>
        !x.id ||
        !safe(x.ancillaryQubitsPerBlock, 0, Number.MAX_SAFE_INTEGER) ||
        !safe(x.search.maximumNodesPerSector, 0, 20000),
    )
  )
    throw new RangeError('Invalid bounded CSS storage portfolio');
  if (
    r.candidates.reduce((s, x) => s + 2 * x.search.maximumNodesPerSector, 0) >
    r.maximumDeclaredSearchNodes
  )
    throw new RangeError('CSS storage portfolio declared aggregate search cap exceeded');
  const admitted: CssCertifiedStoragePortfolioRow[] = [];
  const reports = r.candidates.map((c) => {
    const request = {
      search: c.search,
      minimumCorrectableWeight: r.minimumCorrectableWeight,
      requireExactDistance: r.requireExactDistance,
    };
    const report = compileCssAdaptiveDistanceResourceArtifact(request);
    if (report.artifact) {
      const v = report.replay.certificate.verified,
        k = BigInt(v.encodedQubits),
        blocks = (BigInt(r.logicalQubits) + k - 1n) / k,
        physical = blocks * (BigInt(c.search.qubits) + BigInt(c.ancillaryQubitsPerBlock));
      if (physical <= BigInt(r.maximumPhysicalQubits))
        admitted.push({
          id: c.id,
          encodedQubits: v.encodedQubits,
          blocks: String(blocks),
          physicalQubits: String(physical),
          distanceLowerBound: v.lowerBound,
          exactDistance: report.artifact.exactDistance,
        });
    }
    return { id: c.id, report };
  });
  admitted.sort((a, b) =>
    BigInt(a.physicalQubits) < BigInt(b.physicalQubits)
      ? -1
      : BigInt(a.physicalQubits) > BigInt(b.physicalQubits)
        ? 1
        : b.distanceLowerBound - a.distanceLowerBound || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  return {
    status: admitted.length
      ? ('selected-independently-certified-storage-footprint' as const)
      : ('no-certified-storage-footprint-admitted' as const),
    reports,
    admitted,
    selected: admitted[0] ?? null,
    scope: 'best-among-supplied-certified-css-storage-models-not-full-ft-computation' as const,
    hardwareExecuted: false as const,
  };
}
