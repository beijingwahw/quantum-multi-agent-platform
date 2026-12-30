import {
  certifyExactCliffordTComposite,
  type ExactCliffordTCompositeRequest,
} from './exact-clifford-t-composite.js';
import {
  certifyLogicalNoiseGate,
  type CertifiedLogicalNoiseGateRequest,
} from './certified-logical-noise-gate.js';
export interface CertifiedCliffordTBlockRequest {
  readonly symbolic: ExactCliffordTCompositeRequest;
  /** One declared physical implementation and block-level noise, not a
   * claim about separate unmodeled individual T gates. */
  readonly physical: Omit<CertifiedLogicalNoiseGateRequest, 'intendedLogicalUnitary'>;
  readonly maxWork: number;
}
/** Connect exact algebraic symbolic composites to independently verified
 * rational physical recovery blocks only when a representative is certified. */
export function certifyCliffordTBlock(r: CertifiedCliffordTBlockRequest) {
  if (
    !Number.isSafeInteger(r.maxWork) ||
    r.maxWork < 1 ||
    r.maxWork > 50_000_000 ||
    !Number.isSafeInteger(r.symbolic.maxWork) ||
    r.symbolic.maxWork < 1 ||
    !Number.isSafeInteger(r.physical.maxWork) ||
    r.physical.maxWork < 1
  )
    throw new RangeError('Invalid finite Clifford+T block proof budget');
  const common = {
    reservedWork: r.symbolic.maxWork + r.physical.maxWork,
    scope: 'exact-grouped-symbolic-block-noise-recovery-not-individual-t-or-hardware' as const,
  };
  if (common.reservedWork > r.maxWork)
    return {
      ...common,
      status: 'block-work-budget-exhausted' as const,
      symbolic: null,
      physical: null,
    };
  const symbolic = certifyExactCliffordTComposite(r.symbolic);
  if (symbolic.status !== 'exact-unitary-composite')
    return { ...common, status: 'symbolic-block-not-certified' as const, symbolic, physical: null };
  if (symbolic.certificate.rationalRepresentative === null)
    return {
      ...common,
      status: 'algebraic-block-rational-representation-unavailable' as const,
      symbolic,
      physical: null,
    };
  if (r.physical.codeVectors.length !== 2 ** r.symbolic.logicalQubits)
    throw new RangeError('Physical block code does not match symbolic logical width');
  const physical = certifyLogicalNoiseGate({
    ...r.physical,
    intendedLogicalUnitary: symbolic.certificate.rationalRepresentative,
  });
  return {
    ...common,
    status:
      physical.status === 'exact-intended-logical-channel-certified'
        ? ('exact-grouped-clifford-t-block-certified' as const)
        : ('physical-block-not-certified' as const),
    symbolic,
    physical,
  };
}
