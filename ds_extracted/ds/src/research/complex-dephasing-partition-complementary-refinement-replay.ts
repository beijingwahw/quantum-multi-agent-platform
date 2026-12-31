import { boundedComplexRational } from './bounded-complex-rational.js';
import { verifyComplexDephasingComplementaryDual } from './complex-dephasing-complementary-dual-replay.js';
import { verifyComplexDephasingOneBitPartition } from './complex-dephasing-one-bit-partition-proof-replay.js';
import {
  verifyComplexDephasingOneBitPartitionSearch,
  type ComplexDephasingOneBitPartitionSearchReport,
} from './complex-dephasing-one-bit-partition-search-replay.js';
import type { ComplexDephasingOneBitPartitionSearchRequest } from './complex-dephasing-one-bit-partition-search.js';
import type { refineComplexDephasingOneBitPartition } from './complex-dephasing-partition-complementary-refinement.js';
export type ComplexDephasingPartitionComplementaryRefinementReport = ReturnType<
  typeof refineComplexDephasingOneBitPartition
>;
/** Independently verify each replaced exact complementary dual and each
 * unmodified fallback. Require the same full partition population and
 * unchanged primal lower bound, and a non-increasing global upper bound. */
export function verifyComplexDephasingPartitionComplementaryRefinement(
  input: ComplexDephasingOneBitPartitionSearchRequest,
  original: ComplexDephasingOneBitPartitionSearchReport,
  claimed: ComplexDephasingPartitionComplementaryRefinementReport,
) {
  const r = structuredClone(input),
    p = structuredClone(original),
    q = structuredClone(claimed),
    ov = verifyComplexDephasingOneBitPartitionSearch(r, p);
  if (!ov.certificate || !p.certificate || !q.certificate)
    return { status: 'producer-withheld' as const, certificate: null };
  const old = p.certificate,
    c = q.certificate,
    A = boundedComplexRational(r.maxIntegerBits),
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    req = c.refinedPartitionRequest;
  if (
    c.refinements.length !== old.cellSearchReports.length ||
    req.candidates.length !== old.cellSearchReports.length ||
    req.maxIntegerBits !== old.partitionRequest.maxIntegerBits ||
    req.maxPartitions !== old.partitionRequest.maxPartitions ||
    JSON.stringify(req.labels) !== JSON.stringify(old.partitionRequest.labels) ||
    !Object.is(c.hardwareRecoveryExecuted, false)
  )
    return mismatch('refinement population or labels differ');
  let count = 0;
  for (const [i, row] of old.cellSearchReports.entries()) {
    const rr = c.refinements[i]!,
      candidate = req.candidates[i]!;
    if (
      rr.mask !== row.mask ||
      candidate.mask !== row.mask ||
      rr.cells.length !== row.cells.length ||
      candidate.cells.length !== row.cells.length
    )
      return mismatch('partition refinement row differs');
    for (const [j, item] of row.cells.entries()) {
      const originalCell = item.certificate,
        refinement = rr.cells[j],
        newCell = candidate.cells[j]!;
      if (!originalCell) return mismatch('original admitted cell missing');
      const o = originalCell.sdpRequest;
      let dual = o.dualDiagonal;
      if (refinement) {
        const v = verifyComplexDephasingComplementaryDual(
          {
            weightedCorrelation: o.weightedCorrelation,
            primalCorrelation: o.primalCorrelation,
            maxIntegerBits: o.maxIntegerBits,
          },
          refinement,
        );
        if (!v.certificate) return mismatch('replacement complementary dual invalid');
        count++;
        dual = v.certificate.dualDiagonal;
      }
      if (
        JSON.stringify(newCell) !==
        JSON.stringify({ primalCorrelation: o.primalCorrelation, dualDiagonal: dual })
      )
        return mismatch('refined candidate not bound to original primal and admitted dual');
    }
  }
  const v = verifyComplexDephasingOneBitPartition(req, c.refinedPartitionProof),
    newProof = c.refinedPartitionProof.certificate,
    oldProof = old.partitionProof.certificate;
  if (!v.certificate || Object.is(newProof, null) || !oldProof)
    return mismatch('envelope replay withheld');
  const f = (x: { numerator: string; denominator: string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    before = f(oldProof.globalFidelityUpperBound),
    after = f(newProof.globalFidelityUpperBound);
  if (
    count !== c.refinedCells ||
    JSON.stringify(oldProof.bestFidelityLowerBound) !==
      JSON.stringify(newProof.bestFidelityLowerBound) ||
    after.n * before.d > before.n * after.d ||
    JSON.stringify(v) !== JSON.stringify(c.independentPartitionReplay) ||
    c.selectedMask !== v.certificate.selectedMask ||
    JSON.stringify(c.exactGlobalOptimum) !== JSON.stringify(v.certificate.exactGlobalOptimum) ||
    JSON.stringify(c.previousExactGlobalOptimum) !==
      JSON.stringify(ov.certificate.exactGlobalOptimum) ||
    q.status !==
      (v.certificate.completeOneBitPartitionOptimalityEstablished
        ? 'certified-refined-complex-one-bit-partition-optimum'
        : 'certified-refined-complex-one-bit-partition-bracket')
  )
    return mismatch('monotonic refinement or global optimum differs');
  return {
    status: 'verified-complex-one-bit-complementary-refinement' as const,
    certificate: {
      refinedCells: count,
      selectedMask: v.certificate.selectedMask,
      previousGlobalFidelityUpperBound: oldProof.globalFidelityUpperBound,
      refinedGlobalFidelityUpperBound: newProof.globalFidelityUpperBound,
      exactGlobalOptimum: v.certificate.exactGlobalOptimum,
      hardwareRecoveryExecuted: false as const,
    },
  };
}
