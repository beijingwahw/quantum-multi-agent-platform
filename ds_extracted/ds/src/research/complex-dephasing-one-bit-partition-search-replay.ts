import { boundedComplexRational } from './bounded-complex-rational.js';
import { verifyComplexDephasingSdpWitnessSearch } from './complex-dephasing-sdp-witness-search-replay.js';
import { verifyComplexDephasingOneBitPartition } from './complex-dephasing-one-bit-partition-proof-replay.js';
import type {
  ComplexDephasingOneBitPartitionSearchRequest,
  searchComplexDephasingOneBitPartition,
} from './complex-dephasing-one-bit-partition-search.js';
export type ComplexDephasingOneBitPartitionSearchReport = ReturnType<
  typeof searchComplexDephasingOneBitPartition
>;
/** Independently replay the declared complete binary partition search,
 * including each cell's aggregated weighted channel, candidate admission
 * and global envelope. Dual PSD search counts are bounded telemetry, not
 * independently reconstructed dual-search transcripts. */
export function verifyComplexDephasingOneBitPartitionSearch(
  input: ComplexDephasingOneBitPartitionSearchRequest,
  claimed: ComplexDephasingOneBitPartitionSearchReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    m = r.labels.length,
    d = r.labels[0]?.weightedCorrelation.length ?? 0,
    b = r.maxIntegerBits;
  const safe = (v: number, min: number, max: number) =>
    Number.isSafeInteger(v) && v >= min && v <= max;
  if (
    !safe(m, 1, 10) ||
    !safe(d, 2, 8) ||
    (d & (d - 1)) !== 0 ||
    !safe(b, 1, 4096) ||
    !safe(r.maxPartitions, 1, 512) ||
    !safe(r.dyadicDualBits, 0, 24) ||
    !safe(r.maxPrimalPhaseAssignments, 1, 65536) ||
    !safe(r.maxDualPsdChecks, 1, 10000) ||
    !safe(r.maxTotalPhaseAssignments, 1, 2_000_000) ||
    !safe(r.maxTotalDualPsdChecks, 1, 2_000_000) ||
    new Set(r.labels.map((x) => x.id)).size !== m ||
    r.labels.some(
      (x) =>
        typeof x.id !== 'string' ||
        !x.id.trim() ||
        x.weightedCorrelation.length !== d ||
        x.weightedCorrelation.some((row) => row.length !== d),
    )
  )
    throw new RangeError('Invalid bounded automatic dephasing partition search replay');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    A = boundedComplexRational(b),
    partitions = 2 ** (m - 1),
    cells = 2 * partitions - 1,
    phaseCap = cells * Math.min(4 ** (d - 1), r.maxPrimalPhaseAssignments),
    dualCap = cells * r.maxDualPsdChecks,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (
    partitions > r.maxPartitions ||
    phaseCap > r.maxTotalPhaseAssignments ||
    dualCap > r.maxTotalDualPsdChecks ||
    c.partitionCount !== partitions ||
    c.cellCount !== cells ||
    c.phaseAssignmentCap !== phaseCap ||
    c.dualPsdCheckCap !== dualCap ||
    c.cellSearchReports.length !== partitions ||
    c.partitionRequest.candidates.length !== partitions ||
    c.partitionRequest.maxPartitions !== r.maxPartitions ||
    c.partitionRequest.maxIntegerBits !== b ||
    JSON.stringify(c.partitionRequest.labels) !== JSON.stringify(r.labels) ||
    !Object.is(c.hardwareRecoveryExecuted, false)
  )
    return mismatch('aggregate budget or complete population differs');
  try {
    const matrices = r.labels.map((x) => x.weightedCorrelation.map((row) => row.map(A.pc)));
    let assignments = 0,
      checks = 0;
    for (let k = 0; k < partitions; k++) {
      const mask = 2 * k,
        count = mask === 0 ? 1 : 2,
        row = c.cellSearchReports[k]!,
        q = c.partitionRequest.candidates[k]!;
      if (
        row.mask !== mask ||
        q.mask !== mask ||
        row.cells.length !== count ||
        q.cells.length !== count
      )
        return mismatch('partition cells or canonical mask differ');
      for (let g = 0; g < count; g++) {
        const cell = row.cells[g]!,
          witness = q.cells[g]!,
          members = r.labels.map((_, i) => i).filter((i) => ((mask >> i) & 1) === g);
        const matrix = Array.from({ length: d }, () => Array.from({ length: d }, () => A.zero));
        for (const i of members)
          for (let a = 0; a < d; a++)
            for (let z = 0; z < d; z++)
              matrix[a]![z] = A.cadd(matrix[a]![z]!, matrices[i]![a]![z]!);
        const req = {
          weightedCorrelation: matrix.map((x) => x.map(A.serialize)),
          dyadicDualBits: r.dyadicDualBits,
          maxPrimalPhaseAssignments: r.maxPrimalPhaseAssignments,
          maxDualPsdChecks: r.maxDualPsdChecks,
          maxIntegerBits: b,
        };
        const replay = verifyComplexDephasingSdpWitnessSearch(req, cell);
        if (!replay.certificate || !cell.certificate)
          return mismatch('cell search admission withheld');
        const cc = cell.certificate;
        if (
          JSON.stringify(witness) !==
          JSON.stringify({
            primalCorrelation: cc.sdpRequest.primalCorrelation,
            dualDiagonal: cc.sdpRequest.dualDiagonal,
          })
        )
          return mismatch('cell proof not bound to selected searched witness');
        assignments += replay.certificate.phaseAssignmentsIndependentlyReplayed;
        checks += cc.dualPsdChecks;
      }
    }
    if (
      assignments !== phaseCap ||
      c.phaseAssignmentsEvaluated !== assignments ||
      checks > dualCap ||
      c.dualPsdChecks !== checks
    )
      return mismatch('complete cell accounting differs');
    const replay = verifyComplexDephasingOneBitPartition(c.partitionRequest, c.partitionProof);
    if (
      !replay.certificate ||
      JSON.stringify(c.partitionReplay) !== JSON.stringify(replay) ||
      c.selectedMask !== replay.certificate.selectedMask ||
      JSON.stringify(c.exactGlobalOptimum) !==
        JSON.stringify(replay.certificate.exactGlobalOptimum) ||
      c.completeOneBitPartitionOptimalityEstablished !==
        replay.certificate.completeOneBitPartitionOptimalityEstablished ||
      p.status !==
        (replay.certificate.completeOneBitPartitionOptimalityEstablished
          ? 'certified-automatic-complex-one-bit-partition-optimum'
          : 'certified-automatic-complex-one-bit-partition-bracket')
    )
      return mismatch('final complete partition envelope differs');
    return {
      status: 'verified-automatic-complex-one-bit-partition-search' as const,
      certificate: {
        partitionCount: partitions,
        cellCount: cells,
        phaseAssignmentsIndependentlyReplayed: assignments,
        dualSearchTraceIndependentlyReplayed: false as const,
        selectedMask: replay.certificate.selectedMask,
        exactGlobalOptimum: replay.certificate.exactGlobalOptimum,
        completeOneBitPartitionOptimalityEstablished:
          replay.certificate.completeOneBitPartitionOptimalityEstablished,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'complex-partition-search-replay-integer-budget-exhausted' as const,
        certificate: null,
      };
    throw e;
  }
}
