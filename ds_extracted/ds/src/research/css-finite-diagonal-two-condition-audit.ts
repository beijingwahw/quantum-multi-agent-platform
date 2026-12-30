import {
  enumerateCssFiniteDiagonalFaultBlocks,
  type CssFiniteDiagonalFaultBlocksRequest,
} from './css-finite-diagonal-fault-blocks.js';
import { auditCssFiniteSingleShotTwoConditions } from './css-finite-single-shot-two-condition-audit.js';
import type { CssFiniteSyndromeRepresentativeContractionRequest } from './css-finite-syndrome-representative-contraction.js';
export interface CssFiniteDiagonalTwoConditionAuditRequest {
  readonly diagonal: CssFiniteDiagonalFaultBlocksRequest;
  readonly contraction: Omit<
    CssFiniteSyndromeRepresentativeContractionRequest,
    'checkRows' | 'dataGraph' | 'decoder'
  >;
  readonly maxContractionReplayWork: number;
  readonly maxDensityReplayFamilies: number;
}
/** Integrate the complete declared diagonal population and both independently
 * replayed finite deterministic conditions using exactly one decoder table. */
export function auditCssFiniteDiagonalTwoConditions(
  input: CssFiniteDiagonalTwoConditionAuditRequest,
) {
  const r = structuredClone(input),
    scope =
      'finite-declared-classical-diagonal-two-condition-audit-not-general-CPTP-threshold' as const;
  if (
    r.diagonal.retainedRepresentativeClosenessCap > r.contraction.inputClosenessCap ||
    r.contraction.residualClosenessCap > r.diagonal.retainedRepresentativeClosenessCap
  )
    throw new RangeError('Declared residual radii must satisfy output <= retained <= input');
  const population = enumerateCssFiniteDiagonalFaultBlocks(r.diagonal);
  if (population.certificate === null)
    return { status: 'diagonal-population-withheld' as const, scope, certificate: null };
  const d = population.certificate,
    audit = auditCssFiniteSingleShotTwoConditions({
      contraction: {
        ...r.contraction,
        checkRows: r.diagonal.checkRows,
        dataGraph: r.diagonal.dataGraph,
        decoder: r.diagonal.decoder,
      },
      density: d.densityRequest,
      blockMeasurementRecords: d.blockMeasurementRecords,
      maxContractionReplayWork: r.maxContractionReplayWork,
      maxDensityReplayFamilies: r.maxDensityReplayFamilies,
    });
  if (audit.certificate === null)
    return { status: 'condition-audit-withheld' as const, scope, certificate: null };
  return {
    status:
      audit.status === 'both-finite-censuses-passed'
        ? ('both-declared-diagonal-finite-conditions-passed' as const)
        : ('finite-diagonal-condition-violation' as const),
    scope,
    certificate: {
      population,
      audit,
      completeWithinDeclaredDiagonalModel: true as const,
      fullCoherentCircuitBlockCoverageEstablished: false as const,
      independentPopulationReplayEstablished: false as const,
      familyThresholdClaimAllowed: false as const,
    },
  };
}
