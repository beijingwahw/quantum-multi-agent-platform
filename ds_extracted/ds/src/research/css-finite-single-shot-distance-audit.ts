import {
  auditCssFiniteSingleShotStructure,
  type CssFiniteSingleShotStructuralAuditRequest,
} from './css-finite-single-shot-structural-audit.js';
import { certifyCssDistance, type CssDistanceRequest } from './css-distance.js';
import { produceCssLowerBoundProof } from './css-proof-producer.js';
export interface CssFiniteSingleShotDistanceAuditRequest {
  readonly structure: CssFiniteSingleShotStructuralAuditRequest;
  readonly distance: Omit<CssDistanceRequest, 'qubits' | 'xChecks' | 'zChecks'>;
  readonly maxDistanceProofNodes: number;
}
/** The theorem's finite suppression scale is bounded by BOTH confinement
 * and distance. Independently prove absence of low-weight logical errors
 * in both CSS sectors through min(t,d_lower-1), without assuming asymptotic
 * growth or promoting a finite code to a sustainable threshold. */
export function auditCssFiniteSingleShotDistance(input: CssFiniteSingleShotDistanceAuditRequest) {
  const r = structuredClone(input),
    scope =
      'finite-CSS-structure-and-independently-proved-distance-scale-not-family-threshold' as const;
  if (
    !Number.isSafeInteger(r.maxDistanceProofNodes) ||
    r.maxDistanceProofNodes < 1 ||
    r.maxDistanceProofNodes > 20000
  )
    throw new RangeError('Invalid finite single-shot distance proof budget');
  const structure = auditCssFiniteSingleShotStructure(r.structure);
  if (structure.certificate === null)
    return { status: 'structure-withheld' as const, scope, certificate: null };
  const shadow = r.structure.shadowContraction.shadow,
    xChecks = r.structure.shadowContraction.contraction.stabilizerRows,
    zChecks = shadow.checkRows;
  const distance = certifyCssDistance({ ...r.distance, qubits: shadow.qubits, xChecks, zChecks });
  if (distance.k === 0 || distance.distanceLower === null)
    return {
      status: 'no-logical-qubits' as const,
      scope,
      certificate: {
        structure,
        distance,
        finiteDistanceConfinementScale: null,
        positiveScale: false,
        familyThresholdClaimAllowed: false as const,
      },
    };
  const cutoff = Math.min(r.structure.confinement.scale, distance.distanceLower - 1);
  const x = produceCssLowerBoundProof(
      { qubits: shadow.qubits, checks: zChecks, stabilizers: xChecks, weightCutoff: cutoff },
      r.maxDistanceProofNodes,
    ),
    z = produceCssLowerBoundProof(
      { qubits: shadow.qubits, checks: xChecks, stabilizers: zChecks, weightCutoff: cutoff },
      r.maxDistanceProofNodes,
    );
  if (x.status !== 'proved' || z.status !== 'proved')
    return { status: 'distance-proof-withheld' as const, scope, certificate: null };
  return {
    status: 'verified-finite-distance-scale' as const,
    scope,
    certificate: {
      structure,
      distance,
      independentDistanceProofs: { x, z },
      finiteDistanceConfinementScale: cutoff,
      positiveScale: cutoff > 0,
      finiteStructurePass: structure.status === 'finite-structural-checks-pass',
      familyThresholdClaimAllowed: false as const,
    },
  };
}
