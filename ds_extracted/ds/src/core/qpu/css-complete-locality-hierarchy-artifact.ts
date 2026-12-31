import { createHash } from 'node:crypto';
import { boundLocalCircuitSpread } from '../../research/css-cleaning-sequence.js';
import { verifyLocalCircuitSpread } from '../../research/local-circuit-spread-replay.js';
import { certifyCssMaximalCleaningRegionSearch } from '../../research/css-maximal-cleaning-region-search.js';
import { verifyCssMaximalCleaningRegionSearch } from '../../research/css-maximal-cleaning-region-search-replay.js';
import {
  compileCssLocalityHierarchyPlanningArtifact,
  type CssLocalityHierarchyPlanningArtifactRequest,
} from './css-locality-hierarchy-planning-artifact.js';
import { verifyCssLocalityHierarchyPlanningArtifact } from './css-locality-hierarchy-planning-artifact-replay.js';
export interface CssCompleteLocalityHierarchyArtifactRequest extends Omit<
  CssLocalityHierarchyPlanningArtifactRequest,
  'cleanableRegions'
> {
  readonly maximumRegionMasks: number;
}
/** Derive the complete correctable-region maximal antichain from the
 * supplied CSS checks and actual circuit spread instead of accepting
 * a hand-picked cleaning family. Bind the complete census to the
 * signed-preservation and sufficient hierarchy planning proof. */
export function compileCssCompleteLocalityHierarchyArtifact(
  input: CssCompleteLocalityHierarchyArtifactRequest,
) {
  const r = structuredClone(input),
    scope = 'complete-finite-CSS-locality-hierarchy-sufficient-bound' as const,
    geometry = {
      qubits: r.circuit.qubits,
      edges: r.edges,
      layers: r.circuit.layers.map((layer) => layer.map((g) => g.qubits)),
    },
    spread = boundLocalCircuitSpread(geometry),
    spreadReplay = verifyLocalCircuitSpread(geometry, spread);
  if (!spreadReplay.certificate)
    return { status: 'CSS-complete-locality-spread-withheld' as const, scope, certificate: null };
  const regionRequest = {
      qubits: r.circuit.qubits,
      xChecks: r.circuit.xChecks,
      zChecks: r.circuit.zChecks,
      edges: r.edges,
      spread: spreadReplay.certificate.spreadUpper,
      maxLevel: r.maxLevel,
      maxTransitions: r.maxTransitions,
      maximumRegionMasks: r.maximumRegionMasks,
      maximumExhaustiveOperations: r.maximumExhaustiveOperations,
    },
    regions = certifyCssMaximalCleaningRegionSearch(regionRequest),
    regionReplay = verifyCssMaximalCleaningRegionSearch(regionRequest, regions);
  if (!regionReplay.certificate)
    return {
      status: 'CSS-complete-locality-region-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const model = {
      circuit: r.circuit,
      edges: r.edges,
      cleanableRegions: regionReplay.certificate.maximalRegions,
      maxLevel: r.maxLevel,
      maxTransitions: r.maxTransitions,
      maximumExhaustiveOperations: r.maximumExhaustiveOperations,
      maximumCertifiedHierarchyLevel: r.maximumCertifiedHierarchyLevel,
    },
    planning = compileCssLocalityHierarchyPlanningArtifact(model),
    replay = verifyCssLocalityHierarchyPlanningArtifact(model, planning);
  if (!replay.certificate)
    return {
      status: 'CSS-complete-locality-planning-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const artifactDigest = createHash('sha256')
    .update(
      JSON.stringify([r, spreadReplay.certificate, regionReplay.certificate, replay.certificate]),
    )
    .digest('hex');
  return {
    status: 'compiled-complete-CSS-locality-hierarchy-artifact' as const,
    scope,
    certificate: {
      decision: replay.certificate.decision,
      sufficientLogicalHierarchyLevel: replay.certificate.sufficientLogicalHierarchyLevel,
      completeRegionMaskCount: regionReplay.certificate.completeRegionMaskCount,
      maximalRegions: regionReplay.certificate.maximalRegions,
      spreadProof: spread,
      independentSpreadReplay: spreadReplay,
      maximalRegionProof: regions,
      independentMaximalRegionReplay: regionReplay,
      planningProof: planning,
      independentPlanningReplay: replay,
      artifactDigest,
      globalCircuitInfeasibilityEstablished: false as const,
      hardwareExecuted: false as const,
    },
  };
}
