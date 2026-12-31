import { createHash } from 'node:crypto';
import {
  evaluateDecoderSteadyState,
  type DecoderSteadyStateRequest,
} from './decoder-steady-state.js';
import { parseStreamingQecRoundCount } from './streaming-qec-periodic.js';
interface FpgaBudget {
  readonly id: string;
  readonly usedLuts: number;
  readonly availableLuts: number;
  readonly usedBram: number;
  readonly availableBram: number;
  readonly usedDsp: number;
  readonly availableDsp: number;
}
interface Candidate {
  readonly id: string;
  readonly codeId: string;
  readonly workloadId: string;
  readonly noiseModelId: string;
  readonly endpointId: string;
  readonly evidenceOrigin: 'synthetic' | 'simulated' | 'measured';
  readonly timing: DecoderSteadyStateRequest;
  readonly logicalRounds: number | string;
  readonly physicalQubits: number;
  readonly fpgas: readonly FpgaBudget[];
  readonly heldoutSeriesId: string;
  readonly heldoutModelDigest: string;
  readonly heldoutTrials: number;
  readonly logicalFailures: number;
}
export interface FtDecoderDeploymentRequest {
  readonly contextId: string;
  readonly workloadId: string;
  readonly noiseModelId: string;
  readonly endpointId: string;
  readonly evidenceOrigin: 'synthetic' | 'simulated' | 'measured';
  readonly assumption: 'declared-iid-heldout-uniform-round-risk';
  readonly tickUnit: string;
  readonly reactionDeadlineTicks: number;
  readonly maxPhysicalQubits: number;
  readonly maxFpgas: number;
  readonly maxRunTicks: number;
  readonly confidenceFailureNumerator: number;
  readonly confidenceFailureDenominator: number;
  readonly logicalFailureBudgetNumerator: number;
  readonly logicalFailureBudgetDenominator: number;
  readonly candidates: readonly Candidate[];
}
const S = 1000000000000000000n;
const pos = (n: number) => Number.isSafeInteger(n) && n > 0;
const nonneg = (n: number) => Number.isSafeInteger(n) && n >= 0;
const id = (x: string) => typeof x === 'string' && x.trim().length > 0;
const arr = (x: unknown): boolean => Array.isArray(x);
const ceil = (a: bigint, b: bigint) => (a + b - 1n) / b;
const min = (a: bigint, b: bigint) => (a < b ? a : b);
function root(n: bigint) {
  if (n === 0n) return 0n;
  let x = 1n << BigInt(Math.ceil(n.toString(2).length / 2));
  for (let y = (x + n / x) / 2n; y < x; y = (x + n / x) / 2n) x = y;
  return x * x === n ? x : x + 1n;
}
/** Joint FT decoder deployment gate, Rapids-inspired independent classical
 * FPGA resources, regular throughput, reaction latency and heldout uniform
 * per-round risk. Simultaneous candidate-selection confidence and workload
 * union bound; no products of independent logical-error assumptions. */
export function selectFtDecoderDeployment(input: FtDecoderDeploymentRequest) {
  const r = structuredClone(input),
    assumption: unknown = r.assumption;
  if (
    ![r.contextId, r.workloadId, r.noiseModelId, r.endpointId, r.tickUnit].every(id) ||
    !nonneg(r.reactionDeadlineTicks) ||
    !['synthetic', 'simulated', 'measured'].includes(r.evidenceOrigin) ||
    assumption !== 'declared-iid-heldout-uniform-round-risk' ||
    ![
      r.maxPhysicalQubits,
      r.maxFpgas,
      r.maxRunTicks,
      r.confidenceFailureNumerator,
      r.confidenceFailureDenominator,
      r.logicalFailureBudgetDenominator,
    ].every(pos) ||
    r.confidenceFailureNumerator >= r.confidenceFailureDenominator ||
    !nonneg(r.logicalFailureBudgetNumerator) ||
    r.logicalFailureBudgetNumerator > r.logicalFailureBudgetDenominator ||
    !arr(r.candidates) ||
    r.candidates.length < 1 ||
    r.candidates.length > 256
  )
    throw new RangeError('Invalid matched FT decoder deployment request');
  const ids = new Set<string>(),
    series = new Set<string>();
  let k = 0n;
  while (
    BigInt(r.candidates.length) * BigInt(r.confidenceFailureDenominator) >
    BigInt(r.confidenceFailureNumerator) * (1n << k)
  )
    k++;
  const rows = r.candidates.map((c) => {
    if (
      ![c.id, c.codeId, c.heldoutSeriesId, c.heldoutModelDigest].every(id) ||
      ids.has(c.id) ||
      series.has(c.heldoutSeriesId) ||
      c.workloadId !== r.workloadId ||
      c.noiseModelId !== r.noiseModelId ||
      c.endpointId !== r.endpointId ||
      c.evidenceOrigin !== r.evidenceOrigin ||
      c.heldoutModelDigest !== c.timing.modelDigest ||
      c.timing.tickUnit !== r.tickUnit ||
      c.timing.reactionDeadlineTicks !== r.reactionDeadlineTicks ||
      !pos(c.physicalQubits) ||
      !arr(c.fpgas) ||
      c.fpgas.length < 1 ||
      c.fpgas.length > 256 ||
      !pos(c.heldoutTrials) ||
      !nonneg(c.logicalFailures) ||
      c.logicalFailures > c.heldoutTrials
    )
      throw new RangeError('Invalid or unmatched FT decoder candidate evidence');
    ids.add(c.id);
    series.add(c.heldoutSeriesId);
    const fpgaIds = new Set<string>();
    let fpgaAdmitted = true,
      usedLuts = 0n,
      usedBram = 0n,
      usedDsp = 0n;
    for (const f of c.fpgas) {
      if (
        !id(f.id) ||
        fpgaIds.has(f.id) ||
        ![
          f.usedLuts,
          f.availableLuts,
          f.usedBram,
          f.availableBram,
          f.usedDsp,
          f.availableDsp,
        ].every(nonneg)
      )
        throw new RangeError('Invalid per-FPGA resource evidence');
      fpgaIds.add(f.id);
      usedLuts += BigInt(f.usedLuts);
      usedBram += BigInt(f.usedBram);
      usedDsp += BigInt(f.usedDsp);
      if (
        f.usedLuts > f.availableLuts ||
        f.usedBram > f.availableBram ||
        f.usedDsp > f.availableDsp
      )
        fpgaAdmitted = false;
    }
    const n = BigInt(c.heldoutTrials),
      rounds = parseStreamingQecRoundCount(c.logicalRounds),
      radius = root(ceil(7n * k * S * S, 20n * n)),
      upper = min(S, ceil(BigInt(c.logicalFailures) * S, n) + radius),
      workloadRisk = min(S, rounds * upper),
      timing = evaluateDecoderSteadyState(c.timing),
      runtime =
        timing.exactStableLatencyTicks === null
          ? null
          : (rounds - 1n) * BigInt(c.timing.syndromePeriodTicks) +
            BigInt(timing.exactStableLatencyTicks),
      reasons: string[] = [];
    if (!timing.throughputAdmitted) reasons.push('decoder-throughput');
    if (!timing.bufferAdmitted) reasons.push('decoder-buffer');
    if (!timing.reactionAdmitted) reasons.push('reaction-deadline');
    if (!fpgaAdmitted || c.fpgas.length > r.maxFpgas) reasons.push('classical-fpga-capacity');
    if (c.physicalQubits > r.maxPhysicalQubits) reasons.push('physical-qubit-capacity');
    if (runtime === null || runtime > BigInt(r.maxRunTicks)) reasons.push('runtime-budget');
    if (
      workloadRisk * BigInt(r.logicalFailureBudgetDenominator) >
      S * BigInt(r.logicalFailureBudgetNumerator)
    )
      reasons.push('logical-risk-budget');
    return {
      id: c.id,
      codeId: c.codeId,
      eligible: reasons.length === 0,
      reasons,
      timing,
      rounds: rounds.toString(),
      physicalQubits: c.physicalQubits,
      fpgas: c.fpgas.length,
      usedLuts: usedLuts.toString(),
      usedBram: usedBram.toString(),
      usedDsp: usedDsp.toString(),
      runtimeTicks: runtime?.toString() ?? null,
      physicalQubitTicks: runtime === null ? null : (runtime * BigInt(c.physicalQubits)).toString(),
      fpgaTicks: runtime === null ? null : (runtime * BigInt(c.fpgas.length)).toString(),
      perRoundRiskUpperUnits: upper.toString(),
      workloadRiskUpperUnits: workloadRisk.toString(),
    };
  });
  const admitted = rows.filter((x) => x.eligible);
  function vector(a: (typeof rows)[number]) {
    return [
      BigInt(a.physicalQubitTicks!),
      BigInt(a.fpgaTicks!),
      BigInt(a.timing.exactStableLatencyTicks!),
      BigInt(a.workloadRiskUpperUnits),
    ];
  }
  function dominates(a: (typeof rows)[number], b: (typeof rows)[number]) {
    const x = vector(a),
      y = vector(b);
    return x.every((v, i) => v <= y[i]!) && x.some((v, i) => v < y[i]!);
  }
  const pareto = admitted.filter((b) => !admitted.some((a) => dominates(a, b)));
  const selected = [...pareto].sort((a, b) => {
    const x = vector(a),
      y = vector(b);
    for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i]! < y[i]! ? -1 : 1;
    return a.id.localeCompare(b.id);
  })[0];
  return {
    contextDigest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
    candidates: rows,
    paretoIds: pareto.map((x) => x.id),
    selectedId: selected?.id ?? null,
    riskScale: S.toString(),
    simultaneousOneSidedTailCount: r.candidates.length,
    dyadicExponent: k.toString(),
    scope: 'declared-matched-regular-stream-ft-decoder-deployment' as const,
    hardwareOrLogicalAdvantageProved: false as const,
  };
}
