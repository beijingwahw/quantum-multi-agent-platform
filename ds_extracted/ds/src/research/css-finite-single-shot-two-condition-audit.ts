import { createHash } from 'node:crypto';
import {
  certifyCssFiniteSyndromeRepresentativeContraction,
  type CssFiniteSyndromeRepresentativeContractionRequest,
} from './css-finite-syndrome-representative-contraction.js';
import { verifyCssFiniteSyndromeRepresentativeContraction } from './css-finite-syndrome-representative-contraction-replay.js';
import {
  certifyFiniteFaultClusterDensity,
  type FiniteFaultClusterDensityRequest,
} from './finite-fault-cluster-density.js';
import { verifyFiniteFaultClusterDensity } from './finite-fault-cluster-density-replay.js';
export interface CssFiniteSingleShotTwoConditionAuditRequest {
  readonly contraction: CssFiniteSyndromeRepresentativeContractionRequest;
  readonly density: FiniteFaultClusterDensityRequest;
  readonly blockMeasurementRecords: ReadonlyArray<{
    readonly blockId: string;
    readonly measuredSyndrome: string;
  }>;
  readonly maxContractionReplayWork: number;
  readonly maxDensityReplayFamilies: number;
}
/** Bind the finite analogues of Proposition 5 conditions 1 and 2 to the same
 * data graph and supplied decoder. The explicit blocks remain an externally
 * supplied subset, not a complete circuit-channel expansion. */
export function auditCssFiniteSingleShotTwoConditions(
  input: CssFiniteSingleShotTwoConditionAuditRequest,
) {
  const r = structuredClone(input),
    scope =
      'finite-binary-sector-two-condition-audit-with-explicit-block-subset-and-independent-replay' as const,
    c = r.contraction,
    d = r.density;
  const canonical = (e: ReadonlyArray<{ readonly u: number; readonly v: number }>) =>
    e
      .map((x) => [Math.min(x.u, x.v), Math.max(x.u, x.v)])
      .sort((a, b) => a[0]! - b[0]! || a[1]! - b[1]!);
  if (
    c.dataGraph.vertices !== d.vertices ||
    JSON.stringify(canonical(c.dataGraph.edges)) !== JSON.stringify(canonical(d.edges))
  )
    throw new RangeError('Density and contraction data graph must match');
  if (
    r.blockMeasurementRecords.length !== d.blocks.length ||
    new Set(r.blockMeasurementRecords.map((x) => x.blockId)).size !==
      r.blockMeasurementRecords.length
  )
    throw new RangeError('One measurement record required per explicit block');
  const records = new Map(r.blockMeasurementRecords.map((x) => [x.blockId, x.measuredSyndrome])),
    decoder = new Map(c.decoder.map((x) => [x.syndrome, x.correction]));
  for (const b of d.blocks) {
    const y = records.get(b.id);
    if (y === undefined || decoder.get(y) !== b.correctionSupport)
      throw new RangeError('Block correction support differs from supplied decoder record');
  }
  const a = certifyCssFiniteSyndromeRepresentativeContraction(c),
    b = certifyFiniteFaultClusterDensity(d);
  if (a.certificate === null || b.certificate === null)
    return { status: 'condition-census-withheld' as const, scope, certificate: null };
  const ar = verifyCssFiniteSyndromeRepresentativeContraction(c, a, r.maxContractionReplayWork),
    br = verifyFiniteFaultClusterDensity(d, b, r.maxDensityReplayFamilies);
  if (ar.certificate === null || br.certificate === null)
    return { status: 'independent-replay-withheld' as const, scope, certificate: null };
  const condition1 = a.status === 'certified-finite-syndrome-contraction',
    condition2 = b.status === 'certified-explicit-block-density';
  return {
    status:
      condition1 && condition2
        ? ('both-finite-censuses-passed' as const)
        : ('finite-condition-violation' as const),
    scope,
    certificate: {
      modelDigest: createHash('sha256')
        .update(
          JSON.stringify([
            a.certificate.modelDigest,
            b.certificate.modelDigest,
            [...r.blockMeasurementRecords].sort((x, y) => x.blockId.localeCompare(y.blockId)),
          ]),
        )
        .digest('hex'),
      condition1,
      condition2,
      contraction: a,
      density: b,
      contractionReplay: ar,
      densityReplay: br,
      allSuppliedBlockCorrectionsMatchDecoder: true as const,
      exhaustiveCircuitBlocksEstablished: false as const,
      fullPauliChannelEstablished: false as const,
      familyThresholdClaimAllowed: false as const,
    },
  };
}
