import { certifyPrimeCssEncodedCliffordProgram } from './prime-css-encoded-clifford-program.js';
import { certifyPrimeCssScheduledIdleFaultRisk } from './prime-css-scheduled-idle-fault-risk.js';
import type { PrimeCssDeadlineRiskSelectionRequest } from './prime-css-deadline-risk-selection.js';
import { parseExactProbabilityFraction } from './exact-probability.js';
type Fraction = { readonly numerator: string; readonly denominator: string };
export interface PrimeCssScheduledRiskSelectionRequest extends PrimeCssDeadlineRiskSelectionRequest {
  readonly idleQuditLayerFaultRateUpper: Fraction;
}
/** Finite equivalent-program choice under the actual declared capacity layers,
 * including both gate and within-sublayer resident idle fault locations. */
export function selectPrimeCssScheduledRisk(input: PrimeCssScheduledRiskSelectionRequest) {
  const r = structuredClone(input),
    dependence: unknown = r.dependence;
  if (
    (dependence !== 'independent-location-faults' && dependence !== 'marginal-only') ||
    r.candidates.length < 1 ||
    r.candidates.length > 32 ||
    r.candidates.reduce((s, c) => s + c.operations.length, 0) > 2048 ||
    !Number.isSafeInteger(r.maximumScheduledSublayers) ||
    r.maximumScheduledSublayers < 0 ||
    r.maximumScheduledSublayers > 100000 ||
    !Number.isSafeInteger(r.maximumOccupiedLayers) ||
    r.maximumOccupiedLayers < 0 ||
    r.maximumOccupiedLayers > 4096
  )
    throw new RangeError('Invalid bounded prime CSS scheduled risk selection');
  const parse = (x: Fraction) =>
      parseExactProbabilityFraction(x.numerator, x.denominator, r.maxRationalBits),
    target = parse(r.maximumFailureUpper);
  parse(r.oneQuditGateFaultRateUpper);
  parse(r.twoQuditGateFaultRateUpper);
  parse(r.idleQuditLayerFaultRateUpper);
  const ids = new Set<string>(),
    scope =
      'finite-equivalent-program-capacity-and-gate-plus-idle-declared-weyl-risk-selection' as const;
  type Row = {
    id: string;
    riskUpper: Fraction;
    scheduledSublayers: number;
    idleQuditLocations: number;
    gateLocations: number;
    programDigest: string;
    layerDigest: string;
  };
  const results: Array<
      | Row
      | {
          id: string;
          reason:
            | 'logical-image-mismatch'
            | 'occupied-layer-budget'
            | 'scheduled-deadline-budget'
            | 'risk-budget';
        }
    > = [],
    admitted: Row[] = [];
  for (const c of r.candidates) {
    if (typeof c.id !== 'string' || !c.id.trim() || c.id.length > 256 || ids.has(c.id))
      throw new RangeError('Invalid or duplicate scheduled risk candidate');
    ids.add(c.id);
    const program = {
      blocks: r.blocks,
      operations: c.operations,
      expectedLogicalImages: r.expectedLogicalImages,
    };
    const checked = certifyPrimeCssEncodedCliffordProgram(program);
    if (checked.certificate === null) {
      if (checked.status === 'logical-program-mismatch') {
        results.push({ id: c.id, reason: 'logical-image-mismatch' });
        continue;
      }
      return { status: 'program-proof-withheld' as const, scope, certificate: null };
    }
    if (checked.certificate.declaredOccupiedLayerDepth > r.maximumOccupiedLayers) {
      results.push({ id: c.id, reason: 'occupied-layer-budget' });
      continue;
    }
    const risk = certifyPrimeCssScheduledIdleFaultRisk({ ...r, program });
    if (risk.certificate === null)
      return { status: 'scheduled-risk-proof-withheld' as const, scope, certificate: null };
    if (risk.certificate.programDigest !== checked.certificate.programDigest)
      throw new Error('Scheduled idle risk program identity mismatch');
    if (risk.certificate.scheduledSublayers > r.maximumScheduledSublayers) {
      results.push({ id: c.id, reason: 'scheduled-deadline-budget' });
      continue;
    }
    const upper = parse(risk.certificate.logicalFailureUpper);
    if (upper.p * target.q > target.p * upper.q) {
      results.push({ id: c.id, reason: 'risk-budget' });
      continue;
    }
    const row = {
      id: c.id,
      riskUpper: risk.certificate.logicalFailureUpper,
      scheduledSublayers: risk.certificate.scheduledSublayers,
      idleQuditLocations: risk.certificate.idleQuditLocations,
      gateLocations:
        risk.certificate.oneQuditGateLocations + risk.certificate.twoQuditGateLocations,
      programDigest: risk.certificate.programDigest,
      layerDigest: risk.certificate.layerDigest,
    };
    results.push(row);
    admitted.push(row);
  }
  admitted.sort((a, b) => {
    const x = parse(a.riskUpper),
      y = parse(b.riskUpper),
      d = x.p * y.q - y.p * x.q;
    return d < 0n
      ? -1
      : d > 0n
        ? 1
        : a.scheduledSublayers - b.scheduledSublayers ||
          a.gateLocations - b.gateLocations ||
          (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  });
  return {
    status:
      admitted.length === 0
        ? ('no-admitted-declared-program' as const)
        : ('certified-finite-selection' as const),
    scope,
    certificate: {
      results,
      selected: admitted[0] ?? null,
      withinSublayerIdleIncluded: true as const,
      outsideSublayerIdleIncluded: false as const,
      empiricalHardwareClaimAllowed: false as const,
    },
  };
}
