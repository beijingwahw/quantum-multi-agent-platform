import {
  certifyPrimeCssEncodedCliffordProgram,
  type PrimeCssEncodedCliffordProgramRequest,
} from './prime-css-encoded-clifford-program.js';
import { certifyPrimeCssSingleFaultRisk } from './prime-css-single-fault-risk.js';
import { certifyPrimeCssMarginalFaultRisk } from './prime-css-marginal-fault-risk.js';
import { parseExactProbabilityFraction } from './exact-probability.js';
type Fraction = { readonly numerator: string; readonly denominator: string };
export interface PrimeCssProgramRiskSelectionRequest {
  readonly blocks: PrimeCssEncodedCliffordProgramRequest['blocks'];
  readonly expectedLogicalImages: NonNullable<
    PrimeCssEncodedCliffordProgramRequest['expectedLogicalImages']
  >;
  readonly candidates: ReadonlyArray<{
    readonly id: string;
    readonly operations: PrimeCssEncodedCliffordProgramRequest['operations'];
  }>;
  readonly dependence: 'independent-location-faults' | 'marginal-only';
  readonly oneQuditGateFaultRateUpper: Fraction;
  readonly twoQuditGateFaultRateUpper: Fraction;
  readonly maximumFailureUpper: Fraction;
  readonly maximumOccupiedLayers: number;
  readonly maxRationalBits: number;
  readonly maxLookupErrorsPerBlock: number;
}
/** Select among complete finite declared logically equivalent program
 * implementations by independently certified ideal-endpoint gate-fault
 * risk and actual declared resource ledger. Unresolved proofs withhold. */
export function selectPrimeCssProgramRisk(input: PrimeCssProgramRiskSelectionRequest) {
  const r = structuredClone(input),
    dependence: unknown = r.dependence,
    bits = r.maxRationalBits;
  if (
    (dependence !== 'independent-location-faults' && dependence !== 'marginal-only') ||
    r.candidates.length < 1 ||
    r.candidates.length > 32 ||
    r.candidates.reduce((s, c) => s + c.operations.length, 0) > 2048 ||
    !Number.isSafeInteger(r.maximumOccupiedLayers) ||
    r.maximumOccupiedLayers < 0 ||
    r.maximumOccupiedLayers > 4096 ||
    !Number.isSafeInteger(bits) ||
    bits < 1 ||
    bits > 16384
  )
    throw new RangeError('Invalid bounded prime CSS program risk selection');
  const parse = (x: Fraction) => parseExactProbabilityFraction(x.numerator, x.denominator, bits),
    limit = parse(r.maximumFailureUpper);
  parse(r.oneQuditGateFaultRateUpper);
  parse(r.twoQuditGateFaultRateUpper);
  const ids = new Set<string>(),
    scope =
      'finite-equivalent-declared-prime-css-program-risk-selection-ideal-endpoint-correction-not-device-optimization' as const;
  type Valid = {
    id: string;
    failureUpper: Fraction;
    occupiedLayers: number;
    physicalGateCount: number;
    programDigest: string;
  };
  const evaluated: Array<
    Valid | { id: string; reason: 'logical-image-mismatch' | 'layer-budget' | 'risk-budget' }
  > = [];
  const admitted: Valid[] = [];
  for (const c of r.candidates) {
    if (typeof c.id !== 'string' || !c.id.trim() || c.id.length > 256 || ids.has(c.id))
      throw new RangeError('Invalid or duplicate prime CSS program candidate');
    ids.add(c.id);
    const program = {
      blocks: r.blocks,
      operations: c.operations,
      expectedLogicalImages: r.expectedLogicalImages,
    };
    const checked = certifyPrimeCssEncodedCliffordProgram(program);
    if (checked.certificate === null) {
      if (checked.status === 'logical-program-mismatch') {
        evaluated.push({ id: c.id, reason: 'logical-image-mismatch' });
        continue;
      }
      return { status: 'program-proof-withheld' as const, scope, certificate: null };
    }
    if (checked.certificate.declaredOccupiedLayerDepth > r.maximumOccupiedLayers) {
      evaluated.push({ id: c.id, reason: 'layer-budget' });
      continue;
    }
    const common = {
      program,
      maxLookupErrorsPerBlock: r.maxLookupErrorsPerBlock,
      maxRationalBits: bits,
    };
    const risk =
      dependence === 'independent-location-faults'
        ? certifyPrimeCssSingleFaultRisk({
            ...common,
            assumption: 'independent-gate-location-weyl-fault-events-ideal-final-correction',
            oneQuditGateFaultRate: r.oneQuditGateFaultRateUpper,
            twoQuditGateFaultRate: r.twoQuditGateFaultRateUpper,
          })
        : certifyPrimeCssMarginalFaultRisk({
            ...common,
            assumption:
              'marginal-gate-location-weyl-fault-rates-arbitrary-dependence-ideal-final-correction',
            oneQuditGateFaultRateUpper: r.oneQuditGateFaultRateUpper,
            twoQuditGateFaultRateUpper: r.twoQuditGateFaultRateUpper,
          });
    if (risk.certificate === null)
      return { status: 'risk-proof-withheld' as const, scope, certificate: null };
    if (risk.certificate.programDigest !== checked.certificate.programDigest)
      throw new Error('Program risk certificate identity mismatch');
    const upper = parse(risk.certificate.logicalFailureUpper);
    if (upper.p * limit.q > limit.p * upper.q) {
      evaluated.push({ id: c.id, reason: 'risk-budget' });
      continue;
    }
    const row = {
      id: c.id,
      failureUpper: risk.certificate.logicalFailureUpper,
      occupiedLayers: checked.certificate.declaredOccupiedLayerDepth,
      physicalGateCount: checked.certificate.physicalGateCount,
      programDigest: checked.certificate.programDigest,
    };
    evaluated.push(row);
    admitted.push(row);
  }
  admitted.sort((a, b) => {
    const x = parse(a.failureUpper),
      y = parse(b.failureUpper),
      d = x.p * y.q - y.p * x.q;
    return d < 0n
      ? -1
      : d > 0n
        ? 1
        : a.physicalGateCount - b.physicalGateCount ||
          a.occupiedLayers - b.occupiedLayers ||
          (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  });
  return {
    status:
      admitted.length === 0
        ? ('no-admitted-declared-program' as const)
        : ('certified-finite-selection' as const),
    scope,
    certificate: {
      dependence: r.dependence,
      evaluated,
      selected: admitted[0] ?? null,
      empiricalHardwareClaimAllowed: false as const,
    },
  };
}
