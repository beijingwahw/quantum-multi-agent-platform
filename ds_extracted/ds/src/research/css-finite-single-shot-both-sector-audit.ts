import {
  auditCssFiniteSingleShotDistance,
  type CssFiniteSingleShotDistanceAuditRequest,
} from './css-finite-single-shot-distance-audit.js';
import {
  auditCssFiniteSingleShotStructure,
  type CssFiniteSingleShotStructuralAuditRequest,
} from './css-finite-single-shot-structural-audit.js';
export interface CssFiniteSingleShotBothSectorAuditRequest {
  readonly xSector: CssFiniteSingleShotDistanceAuditRequest;
  readonly zSector: CssFiniteSingleShotStructuralAuditRequest;
}
/** Explicitly require swapped CSS check/stabilizer matrices before joining
 * the independently verified binary sector decoders. The full CSS distance
 * proof already covers both logical types; restrict scale by both finite
 * confinement requests. No family theorem is inferred. */
export function auditCssFiniteSingleShotBothSectors(
  input: CssFiniteSingleShotBothSectorAuditRequest,
) {
  const r = structuredClone(input),
    scope =
      'finite-both-CSS-sector-shadow-contraction-locality-distance-audit-not-threshold' as const;
  const a = r.xSector.structure.shadowContraction,
    b = r.zSector.shadowContraction;
  if (
    a.shadow.qubits !== b.shadow.qubits ||
    JSON.stringify(a.shadow.checkRows) !== JSON.stringify(b.contraction.stabilizerRows) ||
    JSON.stringify(a.contraction.stabilizerRows) !== JSON.stringify(b.shadow.checkRows)
  )
    throw new RangeError(
      'Both-sector audit requires the same CSS code with swapped check and stabilizer rows',
    );
  const x = auditCssFiniteSingleShotDistance(r.xSector);
  if (x.status !== 'verified-finite-distance-scale')
    return { status: 'x-sector-or-distance-withheld' as const, scope, certificate: null };
  const z = auditCssFiniteSingleShotStructure(r.zSector);
  if (z.certificate === null)
    return { status: 'z-sector-withheld' as const, scope, certificate: null };
  const cutoff = Math.min(
    x.certificate.finiteDistanceConfinementScale,
    r.zSector.confinement.scale,
  );
  const passed =
    x.certificate.finiteStructurePass && z.status === 'finite-structural-checks-pass' && cutoff > 0;
  return {
    status: passed
      ? ('finite-both-sector-checks-pass' as const)
      : ('finite-both-sector-checks-not-admitted' as const),
    scope,
    certificate: {
      x,
      z,
      logicalQubits: x.certificate.distance.k,
      exactDistance: x.certificate.distance.exactDistance,
      conservativeFiniteScale: cutoff,
      positiveScale: cutoff > 0,
      asymptoticThresholdEstablished: false as const,
      circuitFaultClusterCriterionEstablished: false as const,
    },
  };
}
