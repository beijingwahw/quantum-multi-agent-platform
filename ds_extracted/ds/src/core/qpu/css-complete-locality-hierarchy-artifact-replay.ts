import { createHash } from 'node:crypto';
import { verifyLocalCircuitSpread } from '../../research/local-circuit-spread-replay.js';
import { verifyCssMaximalCleaningRegionSearch } from '../../research/css-maximal-cleaning-region-search-replay.js';
import { verifyCssLocalityHierarchyPlanningArtifact } from './css-locality-hierarchy-planning-artifact-replay.js';
import type {
  CssCompleteLocalityHierarchyArtifactRequest,
  compileCssCompleteLocalityHierarchyArtifact,
} from './css-complete-locality-hierarchy-artifact.js';
export type CssCompleteLocalityHierarchyArtifactReport = ReturnType<
  typeof compileCssCompleteLocalityHierarchyArtifact
>;
/** Independently reconstruct actual spread, complete maximal-region
 * census and signed-preservation/sufficient-bound admission under the
 * exact same circuit and graph. */
export function verifyCssCompleteLocalityHierarchyArtifact(
  input: CssCompleteLocalityHierarchyArtifactRequest,
  claimed: CssCompleteLocalityHierarchyArtifactReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed);
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    spread = verifyLocalCircuitSpread(
      {
        qubits: r.circuit.qubits,
        edges: r.edges,
        layers: r.circuit.layers.map((l) => l.map((g) => g.qubits)),
      },
      c.spreadProof,
    );
  if (!spread.certificate) return mismatch('circuit spread proof withheld');
  const regionModel = {
      qubits: r.circuit.qubits,
      xChecks: r.circuit.xChecks,
      zChecks: r.circuit.zChecks,
      edges: r.edges,
      spread: spread.certificate.spreadUpper,
      maxLevel: r.maxLevel,
      maxTransitions: r.maxTransitions,
      maximumRegionMasks: r.maximumRegionMasks,
      maximumExhaustiveOperations: r.maximumExhaustiveOperations,
    },
    regions = verifyCssMaximalCleaningRegionSearch(regionModel, c.maximalRegionProof);
  if (!regions.certificate) return mismatch('complete correctable-region proof withheld');
  const model = {
      circuit: r.circuit,
      edges: r.edges,
      cleanableRegions: regions.certificate.maximalRegions,
      maxLevel: r.maxLevel,
      maxTransitions: r.maxTransitions,
      maximumExhaustiveOperations: r.maximumExhaustiveOperations,
      maximumCertifiedHierarchyLevel: r.maximumCertifiedHierarchyLevel,
    },
    planning = verifyCssLocalityHierarchyPlanningArtifact(model, c.planningProof);
  if (!planning.certificate) return mismatch('signed preservation or hierarchy proof withheld');
  const artifactDigest = createHash('sha256')
    .update(JSON.stringify([r, spread.certificate, regions.certificate, planning.certificate]))
    .digest('hex');
  if (
    !Object.is(p.status, 'compiled-complete-CSS-locality-hierarchy-artifact') ||
    !Object.is(p.scope, 'complete-finite-CSS-locality-hierarchy-sufficient-bound') ||
    JSON.stringify([
      c.decision,
      c.sufficientLogicalHierarchyLevel,
      c.completeRegionMaskCount,
      c.maximalRegions,
      c.independentSpreadReplay,
      c.independentMaximalRegionReplay,
      c.independentPlanningReplay,
      c.artifactDigest,
      c.globalCircuitInfeasibilityEstablished,
      c.hardwareExecuted,
    ]) !==
      JSON.stringify([
        planning.certificate.decision,
        planning.certificate.sufficientLogicalHierarchyLevel,
        regions.certificate.completeRegionMaskCount,
        regions.certificate.maximalRegions,
        spread,
        regions,
        planning,
        artifactDigest,
        false,
        false,
      ])
  )
    return mismatch('complete locality-hierarchy bound or digest differs');
  return {
    status: 'verified-complete-CSS-locality-hierarchy-artifact' as const,
    certificate: {
      decision: planning.certificate.decision,
      sufficientLogicalHierarchyLevel: planning.certificate.sufficientLogicalHierarchyLevel,
      completeRegionMaskCount: regions.certificate.completeRegionMaskCount,
      artifactDigest,
      hardwareExecuted: false as const,
    },
  };
}
