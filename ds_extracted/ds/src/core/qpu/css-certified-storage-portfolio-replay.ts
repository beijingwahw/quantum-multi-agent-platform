import type {
  CssCertifiedStoragePortfolioRequest,
  selectCssCertifiedStoragePortfolio,
  CssCertifiedStoragePortfolioRow,
} from './css-certified-storage-portfolio.js';
import { verifyCssAdaptiveDistanceResourceArtifact } from './css-adaptive-distance-resource-artifact-replay.js';
import { verifyCssDistanceProofSearch } from '../../research/css-distance-proof-search-replay.js';
export type CssCertifiedStoragePortfolioReport = ReturnType<
  typeof selectCssCertifiedStoragePortfolio
>;
export function verifyCssCertifiedStoragePortfolio(
  input: CssCertifiedStoragePortfolioRequest,
  claimed: CssCertifiedStoragePortfolioReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  const mismatch = (reason: string) => ({
    status: 'proof-mismatch' as const,
    certificate: null,
    reason,
  });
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
    ) ||
    r.candidates.reduce((s, x) => s + 2 * x.search.maximumNodesPerSector, 0) >
      r.maximumDeclaredSearchNodes
  )
    throw new RangeError('Invalid bounded CSS storage portfolio replay');
  if (
    !Object.is(
      p.scope,
      'best-among-supplied-certified-css-storage-models-not-full-ft-computation',
    ) ||
    !Object.is(p.hardwareExecuted, false) ||
    p.reports.length !== r.candidates.length
  )
    return mismatch('portfolio scope or population differs');
  const rows: CssCertifiedStoragePortfolioRow[] = [];
  let unresolved = 0;
  for (const [i, model] of r.candidates.entries()) {
    const item = p.reports[i]!;
    if (item.id !== model.id) return mismatch('candidate order or identity differs');
    const req = {
      search: model.search,
      minimumCorrectableWeight: r.minimumCorrectableWeight,
      requireExactDistance: r.requireExactDistance,
    };
    const nested = verifyCssDistanceProofSearch(model.search, item.report.search);
    if (nested.status !== 'verified-css-adaptive-distance-proof-search') {
      if (item.report.artifact || nested.status === 'proof-mismatch')
        return mismatch('invalid nested distance evidence');
      unresolved++;
      continue;
    }
    const v = nested.certificate.verified,
      exact = v.status === 'verified-exact-css-distance';
    const required =
      v.guaranteedCorrectableWeight >= r.minimumCorrectableWeight &&
      (!r.requireExactDistance || exact);
    if (!required) {
      if (item.report.artifact) return mismatch('insufficient distance unexpectedly admitted');
      continue;
    }
    const proof = verifyCssAdaptiveDistanceResourceArtifact(req, item.report);
    if (proof.status !== 'verified-css-adaptive-distance-resource-artifact-replay')
      return mismatch('verified qualifying resource unnecessarily withheld or changed');
    const k = BigInt(v.encodedQubits),
      count = (BigInt(r.logicalQubits) + k - 1n) / k,
      total = count * (BigInt(model.search.qubits) + BigInt(model.ancillaryQubitsPerBlock));
    if (total <= BigInt(r.maximumPhysicalQubits))
      rows.push({
        id: model.id,
        encodedQubits: v.encodedQubits,
        blocks: String(count),
        physicalQubits: String(total),
        distanceLowerBound: v.lowerBound,
        exactDistance: exact,
      });
  }
  rows.sort((a, b) =>
    BigInt(a.physicalQubits) < BigInt(b.physicalQubits)
      ? -1
      : BigInt(a.physicalQubits) > BigInt(b.physicalQubits)
        ? 1
        : b.distanceLowerBound - a.distanceLowerBound || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  if (
    JSON.stringify(rows) !== JSON.stringify(p.admitted) ||
    JSON.stringify(rows[0] ?? null) !== JSON.stringify(p.selected) ||
    p.status !==
      (rows.length
        ? 'selected-independently-certified-storage-footprint'
        : 'no-certified-storage-footprint-admitted')
  )
    return mismatch('independent certified footprint ranking differs');
  return {
    status: 'verified-css-certified-storage-portfolio' as const,
    certificate: {
      selected: rows[0] ?? null,
      unresolvedCandidates: unresolved,
      scope: 'best-among-independently-proved-candidates-not-global-code-optimum' as const,
      hardwareExecuted: false as const,
    },
  };
}
