import type { IsingModel } from "../core/ising.js";
import { requireThat } from "../core/errors.js";
import {binary64Units,ceilNonnegativeRatio,reducedRatio,DYADIC_SCALE} from "../core/dyadic.js";
import {
  blocksFor,
  DEFAULT_LOGICAL_ERROR_MODEL,
  logicalErrorPerRound,
  surfaceCode,
  grossCode,
} from "./codes.js";
import type { CodeSpec, LogicalErrorModel } from "./codes.js";
import { DEFAULT_SYNTHESIS, qaoaLayerProfile } from "./synthesis.js";
import type { RotationSynthesisOptions } from "./synthesis.js";

export interface TFactoryAssumptions {
  /** Physical qubits per distillation chain (placeholder assumption). */
  readonly physicalQubits: number;
  /** Wall nanoseconds to produce one logical T state. */
  readonly nsPerT: number;
  /** Logical error per distilled T state. */
  readonly epsilonPerT: number;
  readonly source: string;
}

export interface FtAssumptions {
  /** Physical qubit error rate. */
  readonly pPhys: number;
  /** Syndrome extraction round period in microseconds. */
  readonly cycleTimeUs: number;
  /**
   * Syndrome rounds consumed per logical operation, as a multiple of code
   * distance (lattice-surgery / injection latency heuristic, default 1).
   */
  readonly roundsPerOpDistanceFactor: number;
  /** Acceptable heuristic channel-plus-distillation fault score; synthesis error is separate. */
  readonly targetCircuitError: number;
  readonly logicalErrorModel: LogicalErrorModel;
  readonly synthesis: RotationSynthesisOptions;
  readonly tFactory: TFactoryAssumptions;
}

/**
 * Single-source discipline: the logical-error prefactor and the synthesis
 * defaults are declared exactly once (codes.ts / synthesis.ts) and consumed
 * here by reference — the constants audit binds these same objects through
 * LIVE_CONSTANT_VALUES, so a second literal copy would be a drift site the
 * gate only catches post-hoc.
 */
export const DEFAULT_FT_ASSUMPTIONS: FtAssumptions = {
  pPhys: 1e-3,
  cycleTimeUs: 1,
  roundsPerOpDistanceFactor: 1,
  targetCircuitError: 1e-2,
  logicalErrorModel: DEFAULT_LOGICAL_ERROR_MODEL,
  synthesis: DEFAULT_SYNTHESIS,
  tFactory: {
    physicalQubits: 5000,
    nsPerT: 100,
    epsilonPerT: 1e-12,
    source:
      "assumption (scenario-swept in exp2): two-level distillation, Gidney-Ekera 2019 class; a single-level 1e-8 floor fails deep-circuit budgets outright",
  },
};

export interface DeepQaoaEstimateInput {
  readonly model: IsingModel;
  readonly code: CodeSpec;
  readonly qaoaDepth: number;
  readonly assumptions?: Partial<FtAssumptions>;
}

export interface DeepQaoaEstimate {
  readonly code: CodeSpec;
  readonly blocks: number;
  readonly dataQubits: number;
  readonly ancillaQubits: number;
  readonly factoryQubits: number;
  readonly totalPhysicalQubits: number;
  readonly rotationsPerLayer: number;
  readonly logicalOpsTotal: number;
  readonly syndromeRoundsPerOp: number;
  readonly syndromeRoundsTotal: number;
  readonly wallTimeUs: number;
  readonly wallTimeHuman: string;
  readonly tGatesTotal: number;
  readonly tRatePerSec: number;
  readonly factoriesNeeded: number;
  /** Exact mean throughput lower bound, not a finite-buffer supply schedule. */
  readonly meanFactoryCapacityProof:{readonly requiredFactoryUnits:{readonly numerator:string;readonly denominator:string};readonly meanThroughputOnly:true;readonly initialBufferCertified:false};
  readonly epsilonChannelPerOp: number;
  readonly epsilonChannelTotal: number;
  readonly epsilonDistillationTotal: number;
  /** Heuristic fault score, excluding synthesis approximation. */
  readonly epsilonTotal: number;
  /** Sum of nominal per-rotation synthesis targets; not a certified operator error. */
  readonly nominalSynthesisErrorSum: number;
  /** The suppression model is only used to promote below-threshold scenarios. */
  readonly belowThresholdModelApplicable: boolean;
  readonly meetsBudget: boolean;
  readonly syndromeBitsPerRound: number;
  readonly syndromeDataRateMbps: number;
}

// 2026-11-01 修复：分钟换算曾按 1 min = 1e9 us（偏差恰 16.67 倍），正确为 1 min = 6e7 us；
// 小时阈值同步为 3.6e9 us（1 h，与小时的除数一致），秒/分钟边界为 6e7 us（1 min）。
function humanTime(us: number): string {
  if (us < 1e3) return `${us.toFixed(1)} us`;
  if (us < 1e6) return `${(us / 1e3).toFixed(2)} ms`;
  if (us < 6e7) return `${(us / 1e6).toFixed(2)} s`;
  if (us < 3.6e9) return `${(us / 6e7).toFixed(2)} min`;
  return `${(us / 3.6e9).toFixed(2)} h`;
}

/**
 * Resource estimate for executing a deep QAOA circuit fault-tolerantly.
 *
 * Model (all constants visible in FtAssumptions, none hidden):
 *  - one QAOA layer costs (m + 2n) arbitrary rotations = logical ops;
 *  - each logical op consumes `factor * d` syndrome rounds;
 *  - channel error accrues per syndrome round, distillation error per T state;
 *  - wall time is serial logical execution at the cycle period.
 */
export function estimateDeepQaoa(input: DeepQaoaEstimateInput): DeepQaoaEstimate {
  requireThat(
    Number.isSafeInteger(input.qaoaDepth) && input.qaoaDepth >= 1,
    "QAOA_DEPTH_INVALID",
    `qaoaDepth must be an integer >= 1 (0 depth makes the T-rate infinite and factories NaN), got ${input.qaoaDepth}`,
  );
  const a: FtAssumptions = { ...DEFAULT_FT_ASSUMPTIONS, ...input.assumptions };
  const { model, code, qaoaDepth: p } = input;
  const positiveFinite = (v: number) => Number.isFinite(v) && v > 0;
  const probability = (v: number) => Number.isFinite(v) && v >= 0 && v <= 1;
  requireThat(
    probability(a.pPhys) && positiveFinite(a.cycleTimeUs) && positiveFinite(a.roundsPerOpDistanceFactor)
      && probability(a.targetCircuitError) && positiveFinite(a.tFactory.nsPerT)
      && Number.isSafeInteger(a.tFactory.physicalQubits) && a.tFactory.physicalQubits >= 1
      && probability(a.tFactory.epsilonPerT),
    "FT_ASSUMPTIONS_INVALID", "FT assumptions require valid probability, positive timing, and integer factory resources",
  );

  const blocks = blocksFor(model.n, code);
  const layer = qaoaLayerProfile(model, a.synthesis);
  const rotationsPerLayer = layer.twoQubitRotations + layer.singleQubitRotations;
  const logicalOpsTotal = p * rotationsPerLayer;
  const roundsExact=ceilNonnegativeRatio(binary64Units(a.roundsPerOpDistanceFactor)*BigInt(code.d),DYADIC_SCALE);
  requireThat(roundsExact>=1n&&roundsExact<=BigInt(Number.MAX_SAFE_INTEGER),
    "RESOURCE_COUNT_OVERFLOW","FT syndrome rounds per operation exceed safe integer range");
  const syndromeRoundsPerOp=Number(roundsExact);
  const syndromeRoundsTotal = logicalOpsTotal * syndromeRoundsPerOp;

  const epsRound = logicalErrorPerRound(code, a.pPhys, a.logicalErrorModel);
  const epsilonChannelPerOp = epsRound * syndromeRoundsPerOp;
  const epsilonChannelTotal = logicalOpsTotal * epsilonChannelPerOp;
  const tGatesTotal = p * layer.tCount;
  const epsilonDistillationTotal = tGatesTotal * a.tFactory.epsilonPerT;
  const epsilonTotal = epsilonChannelTotal + epsilonDistillationTotal;

  const wallTimeUs = syndromeRoundsTotal * a.cycleTimeUs;
  const wallSeconds = wallTimeUs / 1e6;
  requireThat(positiveFinite(wallTimeUs) && positiveFinite(wallSeconds),
    "RESOURCE_NUMERIC_RANGE", "serial wall time is outside the finite positive range");
  const tRatePerSec = tGatesTotal / wallSeconds;
  const factoryRatePerSec = 1e9 / a.tFactory.nsPerT;
  requireThat(Number.isFinite(tRatePerSec) && tRatePerSec >= 0 && positiveFinite(factoryRatePerSec),
    "RESOURCE_NUMERIC_RANGE", "factory or circuit throughput is outside finite range");
  requireThat(Number.isSafeInteger(tGatesTotal)&&tGatesTotal>=0&&Number.isSafeInteger(syndromeRoundsTotal)&&syndromeRoundsTotal>0,
    "RESOURCE_COUNT_OVERFLOW","FT T/round count exceeds safe integer range");
  // Exact primitive timing units cancel. A floating ratio can round from
  // just above an integer down to that integer and underprovision factories.
  const requiredNumerator=BigInt(tGatesTotal)*binary64Units(a.tFactory.nsPerT);
  const requiredDenominator=BigInt(syndromeRoundsTotal)*binary64Units(a.cycleTimeUs)*1000n;
  const factoryCeiling=ceilNonnegativeRatio(requiredNumerator,requiredDenominator);
  requireThat(factoryCeiling<=BigInt(Number.MAX_SAFE_INTEGER),"RESOURCE_COUNT_OVERFLOW","FT factory count exceeds safe integer range");
  const factoriesNeeded=Number(factoryCeiling);
  const factoryQubits = factoriesNeeded * a.tFactory.physicalQubits;

  const dataQubits = blocks * code.n;
  const ancillaQubits = blocks * code.ancilla;
  const syndromeBitsPerRound = blocks * code.checks;
  const totalPhysicalQubits = dataQubits + ancillaQubits + factoryQubits;
  const nominalSynthesisErrorSum = logicalOpsTotal * a.synthesis.epsilon;
  const syndromeDataRateMbps = syndromeBitsPerRound / a.cycleTimeUs;
  const belowThresholdModelApplicable = a.pPhys < code.threshold;
  requireThat([rotationsPerLayer, logicalOpsTotal, syndromeRoundsPerOp, syndromeRoundsTotal,
    tGatesTotal, factoriesNeeded, factoryQubits, dataQubits, ancillaQubits, syndromeBitsPerRound,
    totalPhysicalQubits].every(v => Number.isSafeInteger(v) && v >= 0),
    "RESOURCE_COUNT_OVERFLOW", "FT resource count exceeds safe integer range");
  requireThat([epsilonChannelPerOp, epsilonChannelTotal, epsilonDistillationTotal, epsilonTotal,
    nominalSynthesisErrorSum, syndromeDataRateMbps].every(v => Number.isFinite(v) && v >= 0),
    "RESOURCE_NUMERIC_RANGE", "FT error or rate calculation exceeds finite range");

  return {
    code,
    blocks,
    dataQubits,
    ancillaQubits,
    factoryQubits,
    totalPhysicalQubits,
    rotationsPerLayer,
    logicalOpsTotal,
    syndromeRoundsPerOp,
    syndromeRoundsTotal,
    wallTimeUs,
    wallTimeHuman: humanTime(wallTimeUs),
    tGatesTotal,
    tRatePerSec,
    factoriesNeeded,
    meanFactoryCapacityProof:{requiredFactoryUnits:reducedRatio(requiredNumerator,requiredDenominator),meanThroughputOnly:true,initialBufferCertified:false},
    epsilonChannelPerOp,
    epsilonChannelTotal,
    epsilonDistillationTotal,
    epsilonTotal,
    nominalSynthesisErrorSum,
    belowThresholdModelApplicable,
    meetsBudget: belowThresholdModelApplicable && epsilonTotal <= a.targetCircuitError,
    syndromeBitsPerRound,
    syndromeDataRateMbps, // bits/us == Mb/s
  };
}

function enumerateCodeRoutes(
  model: IsingModel,
  qaoaDepth: number,
  assumptions?: Partial<FtAssumptions>,
): { surface: DeepQaoaEstimate[]; gross: DeepQaoaEstimate; distances: number[] } {
  const surface: DeepQaoaEstimate[] = [];
  const distances: number[] = [];
  for (let d = 3; d <= 31; d += 2) {
    distances.push(d);
    surface.push(estimateDeepQaoa({
      model, code: surfaceCode(d), qaoaDepth,
      ...(assumptions === undefined ? {} : { assumptions }),
    }));
  }
  const gross = estimateDeepQaoa({
    model, code: grossCode(), qaoaDepth,
    ...(assumptions === undefined ? {} : { assumptions }),
  });
  return { surface, gross, distances };
}

/**
 * Pick the rotated-surface-code distance (odd, 3..31) with the smallest
 * qubit footprint that still meets the circuit error budget, and compare
 * against the fixed gross code. An infeasible surface result remains a
 * diagnostic, not a feasible choice.
 */
export function selectCodes(
  model: IsingModel,
  qaoaDepth: number,
  assumptions?: Partial<FtAssumptions>,
): { surface: DeepQaoaEstimate; gross: DeepQaoaEstimate; surfaceDistancesTried: number[] } {
  const { surface: candidates, gross, distances } = enumerateCodeRoutes(model, qaoaDepth, assumptions);
  const feasible = candidates.filter(c => c.meetsBudget);
  const surface = (feasible.length > 0 ? feasible : candidates).reduce((best, c) =>
    c.totalPhysicalQubits < best.totalPhysicalQubits ? c : best,
  );
  return { surface, gross, surfaceDistancesTried: distances };
}

export interface FtRouteSelection {
  readonly status: "feasible" | "no-feasible-route";
  readonly selected: DeepQaoaEstimate | null;
  readonly diagnostic: DeepQaoaEstimate;
  readonly pareto: readonly DeepQaoaEstimate[];
  readonly candidatesTried: number;
}

/**
 * Re-optimize the discrete code family/distance under the actual factory
 * scenario, optionally imposing a serial wall-time ceiling. Return the
 * qubit-time Pareto front so a smaller modeled footprint cannot hide the
 * cost of a slower logical route. No global optimum beyond this catalog
 * or measured throughput is implied.
 */
export function selectFtRoute(
  model: IsingModel,
  qaoaDepth: number,
  assumptions?: Partial<FtAssumptions>,
  maxWallTimeUs?: number,
): FtRouteSelection {
  requireThat(maxWallTimeUs === undefined || (Number.isFinite(maxWallTimeUs) && maxWallTimeUs > 0),
    "FT_ROUTE_DEADLINE_INVALID", "route deadline must be finite and positive");
  const { surface, gross } = enumerateCodeRoutes(model, qaoaDepth, assumptions);
  const compare = (a: DeepQaoaEstimate, b: DeepQaoaEstimate): number =>
    a.totalPhysicalQubits - b.totalPhysicalQubits || a.wallTimeUs - b.wallTimeUs ||
    (a.code.id < b.code.id ? -1 : a.code.id > b.code.id ? 1 : 0);
  const candidates = [...surface, gross].sort(compare);
  const feasible = candidates.filter(c => c.meetsBudget && (maxWallTimeUs === undefined || c.wallTimeUs <= maxWallTimeUs));
  const pareto = feasible.filter(c => !feasible.some(other =>
    other.totalPhysicalQubits <= c.totalPhysicalQubits && other.wallTimeUs <= c.wallTimeUs &&
    (other.totalPhysicalQubits < c.totalPhysicalQubits || other.wallTimeUs < c.wallTimeUs),
  ));
  const selected = feasible[0] ?? null;
  return { status: selected === null ? "no-feasible-route" : "feasible", selected,
    diagnostic: selected ?? candidates[0]!, pareto, candidatesTried: candidates.length };
}
