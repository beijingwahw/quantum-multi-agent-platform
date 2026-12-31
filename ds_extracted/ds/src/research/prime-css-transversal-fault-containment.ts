import {
  certifyPrimeCssEncodedCliffordProgram,
  type PrimeCssEncodedCliffordProgramRequest,
} from './prime-css-encoded-clifford-program.js';
import { certifyPrimeCssSingleSiteLookup } from './prime-css-single-site-lookup.js';
/** All verified local and corresponding-site SUM maps preserve the physical
 * site index of a Weyl fault. A single one- or two-qudit gate-location fault
 * can spread across blocks but never to two sites of any block. Independent
 * noiseless single-site lookups thus remove the complete final fault. */
export interface PrimeCssTransversalFaultContainmentRequest {
  readonly program: PrimeCssEncodedCliffordProgramRequest;
  readonly maxLookupErrorsPerBlock: number;
}
export function certifyPrimeCssTransversalFaultContainment(
  input: PrimeCssTransversalFaultContainmentRequest,
) {
  const r = structuredClone(input),
    program = certifyPrimeCssEncodedCliffordProgram(r.program);
  const scope =
    'structural-single-gate-location-weyl-fault-containment-with-ideal-final-css-correction-not-full-fault-tolerance' as const;
  if (program.certificate === null)
    return { status: 'program-proof-withheld' as const, scope, certificate: null };
  const lookups = [];
  for (const block of r.program.blocks) {
    const lookup = certifyPrimeCssSingleSiteLookup({
      code: block.code,
      maxErrors: r.maxLookupErrorsPerBlock,
    });
    if (lookup.certificate === null)
      return { status: 'endpoint-lookup-withheld' as const, scope, certificate: null };
    lookups.push({
      blockId: block.id,
      digest: lookup.certificate.digest,
      enumeratedSingleSiteErrors: lookup.certificate.enumeratedErrors,
    });
  }
  const p = BigInt(program.certificate.prime),
    singleTypes = p * p - 1n,
    twoTypes = p ** 4n - 1n;
  let oneLocations = 0,
    twoLocations = 0;
  for (const op of r.program.operations) {
    const row = program.certificate.ledger.find((x) => x.id === op.id);
    if (!row) throw new Error('Verified gate ledger missing operation');
    if (op.kind === 'local') oneLocations += row.physicalGateCount;
    else twoLocations += row.physicalGateCount;
  }
  if (oneLocations + twoLocations !== program.certificate.physicalGateCount)
    throw new Error('Single gate fault population mismatch');
  return {
    status: 'certified-structural-single-location-containment' as const,
    scope,
    certificate: {
      programDigest: program.certificate.programDigest,
      endpointLookupProofs: lookups,
      physicalOneQuditGateLocations: oneLocations,
      physicalTwoQuditGateLocations: twoLocations,
      classifiedSingleLocationWeylFaultChoices: (
        BigInt(oneLocations) * singleTypes +
        BigInt(twoLocations) * twoTypes
      ).toString(),
      maximumAffectedSitesPerCodeBlock: 1,
      idealFinalCorrectionRequired: true as const,
      fullFaultToleranceClaimAllowed: false as const,
      empiricalHardwareClaimAllowed: false as const,
    },
  };
}
