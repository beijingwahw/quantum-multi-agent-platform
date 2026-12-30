import { certifyComplexDephasingComplementaryDual } from './complex-dephasing-complementary-dual.js';
import {
  verifyComplexDephasingComplementaryDual,
  type ComplexDephasingComplementaryDualReport,
} from './complex-dephasing-complementary-dual-replay.js';
import {
  certifyComplexDephasingOneBitPartition,
  type ComplexDephasingOneBitPartitionProofRequest,
} from './complex-dephasing-one-bit-partition-proof.js';
import { verifyComplexDephasingOneBitPartition } from './complex-dephasing-one-bit-partition-proof-replay.js';
import {
  verifyComplexDephasingOneBitPartitionSearch,
  type ComplexDephasingOneBitPartitionSearchReport,
} from './complex-dephasing-one-bit-partition-search-replay.js';
import type { ComplexDephasingOneBitPartitionSearchRequest } from './complex-dephasing-one-bit-partition-search.js';
/**
 * Refine an independently admitted finite complete search using the forced
 * rational complementary dual in each cell. Keep the original witness
 * when exact closure cannot be certified; no cell or partition is omitted.
 */
export function refineComplexDephasingOneBitPartition(
  input: ComplexDephasingOneBitPartitionSearchRequest,
  original: ComplexDephasingOneBitPartitionSearchReport,
) {
  const r = structuredClone(input),
    p = structuredClone(original),
    scope = 'complete-one-bit-dephasing-complementary-dual-refinement' as const,
    v = verifyComplexDephasingOneBitPartitionSearch(r, p);
  if (!p.certificate || !v.certificate)
    return {
      status: 'complex-partition-refinement-input-withheld' as const,
      scope,
      certificate: null,
    };
  const c = p.certificate,
    refinements: Array<{
      mask: number;
      cells: Array<ComplexDephasingComplementaryDualReport | null>;
    }> = [],
    candidates: Array<ComplexDephasingOneBitPartitionProofRequest['candidates'][number]> = [];
  let refinedCells = 0;
  for (const row of c.cellSearchReports) {
    const reports: Array<ComplexDephasingComplementaryDualReport | null> = [],
      witnesses: Array<
        ComplexDephasingOneBitPartitionProofRequest['candidates'][number]['cells'][number]
      > = [];
    for (const item of row.cells) {
      if (!item.certificate) throw new Error('Admitted partition search cell proof absent');
      const o = item.certificate.sdpRequest,
        req = {
          weightedCorrelation: o.weightedCorrelation,
          primalCorrelation: o.primalCorrelation,
          maxIntegerBits: o.maxIntegerBits,
        },
        result = certifyComplexDephasingComplementaryDual(req),
        replay = verifyComplexDephasingComplementaryDual(req, result);
      if (result.certificate && replay.certificate) {
        refinedCells++;
        reports.push(result);
        witnesses.push({
          primalCorrelation: o.primalCorrelation,
          dualDiagonal: replay.certificate.dualDiagonal,
        });
      } else {
        reports.push(null);
        witnesses.push({ primalCorrelation: o.primalCorrelation, dualDiagonal: o.dualDiagonal });
      }
    }
    refinements.push({ mask: row.mask, cells: reports });
    candidates.push({ mask: row.mask, cells: witnesses });
  }
  const req = { ...c.partitionRequest, candidates },
    proof = certifyComplexDephasingOneBitPartition(req),
    replay = verifyComplexDephasingOneBitPartition(req, proof);
  if (!replay.certificate || !proof.certificate)
    return {
      status: 'complex-partition-refinement-envelope-withheld' as const,
      scope,
      certificate: null,
    };
  return {
    status: replay.certificate.completeOneBitPartitionOptimalityEstablished
      ? ('certified-refined-complex-one-bit-partition-optimum' as const)
      : ('certified-refined-complex-one-bit-partition-bracket' as const),
    scope,
    certificate: {
      refinedCells,
      refinements,
      refinedPartitionRequest: req,
      refinedPartitionProof: proof,
      independentPartitionReplay: replay,
      selectedMask: replay.certificate.selectedMask,
      exactGlobalOptimum: replay.certificate.exactGlobalOptimum,
      previousExactGlobalOptimum: v.certificate.exactGlobalOptimum,
      hardwareRecoveryExecuted: false as const,
    },
  };
}
