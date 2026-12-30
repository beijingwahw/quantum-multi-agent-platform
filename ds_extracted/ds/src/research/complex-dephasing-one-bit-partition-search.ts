import { boundedComplexRational } from './bounded-complex-rational.js';
import {
  searchComplexDephasingSdpWitnesses,
  type ComplexDephasingSdpWitnessSearchRequest,
} from './complex-dephasing-sdp-witness-search.js';
import {
  verifyComplexDephasingSdpWitnessSearch,
  type ComplexDephasingSdpWitnessSearchReport,
} from './complex-dephasing-sdp-witness-search-replay.js';
import {
  certifyComplexDephasingOneBitPartition,
  type ComplexDephasingOneBitPartitionProofRequest,
} from './complex-dephasing-one-bit-partition-proof.js';
import { verifyComplexDephasingOneBitPartition } from './complex-dephasing-one-bit-partition-proof-replay.js';
export interface ComplexDephasingOneBitPartitionSearchRequest extends Omit<
  ComplexDephasingSdpWitnessSearchRequest,
  'weightedCorrelation'
> {
  readonly labels: ComplexDephasingOneBitPartitionProofRequest['labels'];
  readonly maxPartitions: number;
  readonly maxTotalPhaseAssignments: number;
  readonly maxTotalDualPsdChecks: number;
}
/** Automatically generate a witness for every nonempty cell in the canonical
 * binary partitions. A worst-case aggregate budget is admitted before any
 * SDP search; global optimum requires a complete, independently replayed
 * primal/dual envelope with zero gap. */
export function searchComplexDephasingOneBitPartition(
  input: ComplexDephasingOneBitPartitionSearchRequest,
) {
  const r = structuredClone(input),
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
    throw new RangeError('Invalid bounded automatic dephasing partition search');
  const scope = 'finite-complete-one-bit-partition-automatic-SDP-search' as const,
    partitions = 2 ** (m - 1),
    cells = 2 ** m - 1,
    phaseCap = cells * Math.min(4 ** (d - 1), r.maxPrimalPhaseAssignments),
    dualCap = cells * r.maxDualPsdChecks;
  if (
    partitions > r.maxPartitions ||
    phaseCap > r.maxTotalPhaseAssignments ||
    dualCap > r.maxTotalDualPsdChecks
  )
    return {
      status: 'complex-partition-search-aggregate-budget-withheld' as const,
      scope,
      certificate: null,
    };
  const A = boundedComplexRational(b);
  try {
    const matrices = r.labels.map((x) => x.weightedCorrelation.map((row) => row.map(A.pc))),
      reports: Array<{ mask: number; cells: ComplexDephasingSdpWitnessSearchReport[] }> = [],
      candidates: Array<ComplexDephasingOneBitPartitionProofRequest['candidates'][number]> = [];
    let phaseAssignments = 0,
      dualPsdChecks = 0;
    for (let k = 0; k < partitions; k++) {
      const mask = k * 2,
        count = mask === 0 ? 1 : 2,
        groupReports: ComplexDephasingSdpWitnessSearchReport[] = [],
        witnesses: Array<
          ComplexDephasingOneBitPartitionProofRequest['candidates'][number]['cells'][number]
        > = [];
      for (let j = 0; j < count; j++) {
        const members = matrices.filter((_, i) => ((mask >> i) & 1) === j);
        const weightedCorrelation = Array.from({ length: d }, (_, a) =>
          Array.from({ length: d }, (_, z) =>
            A.serialize(members.reduce((sum, M) => A.cadd(sum, M[a]![z]!), A.zero)),
          ),
        );
        const req = {
          weightedCorrelation,
          dyadicDualBits: r.dyadicDualBits,
          maxPrimalPhaseAssignments: r.maxPrimalPhaseAssignments,
          maxDualPsdChecks: r.maxDualPsdChecks,
          maxIntegerBits: b,
        };
        const p = searchComplexDephasingSdpWitnesses(req),
          v = verifyComplexDephasingSdpWitnessSearch(req, p);
        if (!p.certificate || !v.certificate)
          return {
            status: 'complex-partition-search-cell-withheld' as const,
            scope,
            certificate: null,
          };
        const c = p.certificate;
        phaseAssignments += c.phaseAssignmentsEvaluated;
        dualPsdChecks += c.dualPsdChecks;
        groupReports.push(p);
        witnesses.push({
          primalCorrelation: c.sdpRequest.primalCorrelation,
          dualDiagonal: c.sdpRequest.dualDiagonal,
        });
      }
      reports.push({ mask, cells: groupReports });
      candidates.push({ mask, cells: witnesses });
    }
    const partitionRequest = {
        labels: r.labels,
        candidates,
        maxPartitions: r.maxPartitions,
        maxIntegerBits: b,
      },
      proof = certifyComplexDephasingOneBitPartition(partitionRequest),
      replay = verifyComplexDephasingOneBitPartition(partitionRequest, proof);
    if (!replay.certificate)
      return {
        status: 'complex-partition-search-envelope-withheld' as const,
        scope,
        certificate: null,
      };
    return {
      status: replay.certificate.completeOneBitPartitionOptimalityEstablished
        ? ('certified-automatic-complex-one-bit-partition-optimum' as const)
        : ('certified-automatic-complex-one-bit-partition-bracket' as const),
      scope,
      certificate: {
        partitionCount: partitions,
        cellCount: cells,
        phaseAssignmentCap: phaseCap,
        dualPsdCheckCap: dualCap,
        phaseAssignmentsEvaluated: phaseAssignments,
        dualPsdChecks,
        cellSearchReports: reports,
        partitionRequest,
        partitionProof: proof,
        partitionReplay: replay,
        selectedMask: replay.certificate.selectedMask,
        exactGlobalOptimum: replay.certificate.exactGlobalOptimum,
        completeOneBitPartitionOptimalityEstablished:
          replay.certificate.completeOneBitPartitionOptimalityEstablished,
        hardwareRecoveryExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'complex-partition-search-integer-budget-exhausted' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
