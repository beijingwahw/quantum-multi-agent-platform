/**
 * ft-estimate —— 容错量子计算（FTQC）资源估算器（v1.11 引入）
 *
 * ============ 定位 ============
 *
 * 给"这个调度任务若上容错量子计算机要花多少"一个可复算的画像：
 * 物理比特数、墙钟时间、T 门数、总逻辑错误率。与 execution-tier.ts
 * 配套——估算器出数字，路由器出决策（NISQ 直发 / FTQC 排队 / 经典回退）。
 *
 * 数值内核与独立研究原型 ft-qaoa（工作区 D:\multi-agent\ft-qaoa）完全
 * 同构：同一码目录、同一幂律、同一 T 计数缩放——两侧数字可互证。
 *
 * ============ 诚实的边界 ============
 * - 码参数引自公开文献（见各码 source 字段）；阈值为估计输入而非硬件规格。
 * - 逻辑错误模型是标准阈值以下幂律启发式（A 与指数显式可配）；达到或超过阈值不予准入。
 * - T 工厂常数是文献量级锚点的显式假设，单级/两级蒸馏对深电路预算的
 *   差异本身就是估算器的输出结论（单级 1e-8 地板会压死深电路预算）。
 * - 本估算器不产生任何"量子优势"声称，只产生资源画像。
 */

/** 容错码规格：[[n,k,d]] + 综合征规模 + 阈值（估计输入）+ 出处 */
export interface FtCodeSpec {
  readonly id: string;
  readonly family: 'surface' | 'gross';
  /** 数据物理比特 n */
  readonly n: number;
  /** 逻辑比特 k */
  readonly k: number;
  /** 码距 d */
  readonly d: number;
  /** 每块综合征辅助比特 */
  readonly ancilla: number;
  /** 每轮每块独立检查数（综合征比特数） */
  readonly checks: number;
  /** 电路级伪阈值（估计输入） */
  readonly threshold: number;
  readonly source: string;
}

/**
 * 旋转面码 [[d², 1, d]]。阈值默认 0.6% 取电路级文献常用值
 * （Fowler et al., Phys. Rev. A 86, 032324 (2012)）。
 */
export function surfaceCode(d: number, threshold = 0.006): FtCodeSpec {
  if (!Number.isSafeInteger(d) || d < 2 || !Number.isSafeInteger(d * d)) {
    throw new QuantumEstimateError(
      `surface distance must be a safe integer >= 2 with safe squared size, got ${d}`,
    );
  }
  if (!(threshold > 0 && threshold <= 1) || !Number.isFinite(threshold)) {
    // threshold ≤ 0 使 logicalErrorPerRound 的 pPhys/threshold 变 ±Infinity/NaN，
    // 幂律结果静默穿流成「负错误率在预算内」类读数
    throw new QuantumEstimateError(
      `surface code threshold must be a positive finite probability <= 1, got ${threshold}`,
    );
  }
  return {
    id: `surface-d${d}`,
    family: 'surface',
    n: d * d,
    k: 1,
    d,
    ancilla: d * d - 1,
    checks: d * d - 1,
    threshold,
    source: 'Fowler et al., Phys. Rev. A 86, 032324 (2012)',
  };
}

/**
 * IBM "gross" 双变量自行车码 [[144, 12, 12]]：144 数据比特 + 144 辅助 =
 * 288 物理比特/块，weight-6 稳定子，BP+OSD 电路级伪阈值 0.6–0.8%。
 */
export function grossCode(threshold = 0.007): FtCodeSpec {
  if (!(threshold > 0 && threshold <= 1) || !Number.isFinite(threshold)) {
    throw new QuantumEstimateError(
      `gross code threshold must be a positive finite probability <= 1, got ${threshold}`,
    );
  }
  return {
    id: 'gross-bb-144-12-12',
    family: 'gross',
    n: 144,
    k: 12,
    d: 12,
    ancilla: 144,
    checks: 144,
    threshold,
    source: 'Bravyi et al., Nature 627, 778-783 (2024); arXiv:2308.07915',
  };
}

/** 容纳 logicalQubits 个逻辑比特需要的码块数 */
export function blocksFor(logicalQubits: number, code: FtCodeSpec): number {
  requireCount('logicalQubits', logicalQubits, 1);
  requireCount('code.k', code.k, 1);
  return Number((BigInt(logicalQubits) + BigInt(code.k) - 1n) / BigInt(code.k));
}

/**
 * 每综合征轮逻辑错误（幂律启发式）：
 *   eps_L = A · (p_phys / p_th)^{floor(d/2)+1}
 * A 默认 0.1——显式假设，无隐藏常量。
 */
export function logicalErrorPerRound(code: FtCodeSpec, pPhys: number, amplitude = 0.1): number {
  return logicalErrorAcrossRounds(code, pPhys, 1, amplitude);
}

/** Accumulate the declared power-law per-round heuristic using exact rational
 * arithmetic and round the aggregate outward. This also preserves positive
 * subnormal evidence rather than underflowing before exposure multiplication. */
export function logicalErrorAcrossRounds(
  code: FtCodeSpec,
  pPhys: number,
  rounds: number,
  amplitude = 0.1,
): number {
  validateCode(code);
  requireCount('syndrome rounds', rounds);
  if (
    !Number.isFinite(pPhys) ||
    pPhys < 0 ||
    pPhys > 1 ||
    !Number.isFinite(amplitude) ||
    amplitude < 0 ||
    amplitude > 1
  )
    throw new QuantumEstimateError(
      'Logical error physical rate and amplitude must be finite probability values',
    );
  if (pPhys === 0 || amplitude === 0 || rounds === 0) return 0;
  const exponent = Math.floor(code.d / 2) + 1;
  // Exact rational in 2^-1074 units: rounds * A_units * (p_units/th_units)^exponent.
  let p = exactBinary64Units(pPhys),
    q = exactBinary64Units(code.threshold),
    a = p,
    b = q;
  while (b !== 0n) [a, b] = [b, a % b];
  p /= a;
  q /= a;
  if (exponent * Math.max(p.toString(2).length, q.toString(2).length) > 2_000_000)
    throw new QuantumEstimateError('Logical error calculation exceeds exact power budget');
  const numerator = BigInt(rounds) * exactBinary64Units(amplitude) * p ** BigInt(exponent),
    denominator = q ** BigInt(exponent);
  return outwardFtError(numerator, denominator);
}

/** T 工厂假设：吞吐、占地、蒸馏错误——全部显式 */
export interface TFactoryAssumptions {
  /** 每条蒸馏链物理比特 */
  readonly physicalQubits: number;
  /** 产出一个逻辑 T 态的墙钟纳秒 */
  readonly nsPerT: number;
  /** 每个蒸馏 T 态的逻辑错误 */
  readonly epsilonPerT: number;
  readonly source: string;
}

export interface FtEstimateAssumptions {
  /** 物理比特错误率 */
  readonly pPhys: number;
  /** 综合征提取轮周期（微秒） */
  readonly cycleTimeUs: number;
  /** 每逻辑操作消耗的综合征轮数（码距倍数，格点手术量级） */
  readonly roundsPerOpDistanceFactor: number;
  /** 整电路可接受的总逻辑失败概率 */
  readonly targetCircuitError: number;
  /** Clifford+T 合成精度（T 计数 = ceil(3·log2(1/eps)) + 4） */
  readonly synthesisEpsilon: number;
  /** Optional independently declared per-rotation channel-distance bound.
   * The synthesis target used for T counts is not itself such evidence. */
  readonly synthesisErrorBoundPerRotation?: number;
  readonly tFactory: TFactoryAssumptions;
}

export const DEFAULT_FT_ASSUMPTIONS: FtEstimateAssumptions = {
  pPhys: 1e-3,
  cycleTimeUs: 1,
  roundsPerOpDistanceFactor: 1,
  targetCircuitError: 1e-2,
  synthesisEpsilon: 1e-6,
  tFactory: {
    physicalQubits: 5000,
    nsPerT: 100,
    epsilonPerT: 1e-12,
    source:
      'assumption (two-level distillation, Gidney-Ekera 2019 class); ' +
      'single-level 1e-8 fails deep-circuit budgets outright',
  },
};

/** 待估算的逻辑电路画像：规模 × 耦合数 × 深度（QAOA 层数 p） */
export interface LogicalCircuitProfile {
  readonly logicalQubits: number;
  readonly couplings: number;
  readonly depth: number;
}

/** FTQC 资源估算结果（全部可由假设复算） */
export interface FtEstimate {
  readonly code: FtCodeSpec;
  readonly blocks: number;
  readonly physicalQubits: number;
  readonly factoryQubits: number;
  readonly factoryCount: number;
  readonly factoryThroughputScope: 'average-rate-lower-bound';
  readonly totalPhysicalQubits: number;
  readonly logicalOpsTotal: number;
  readonly syndromeRoundsTotal: number;
  readonly wallTimeMs: number;
  readonly tGatesTotal: number;
  readonly epsilonChannel: number;
  readonly epsilonDistillation: number;
  readonly epsilonSynthesis: number | null;
  readonly errorBudgetScope:
    'channel-distillation-only' | 'declared-channel-distillation-synthesis';
  readonly epsilonTotal: number;
  readonly meetsBudget: boolean;
}

import { QuantumEstimateError } from '../../utils/errors.js';
import { exactBinary64Units, roundExactBinary64Units } from '../../utils/exact-binary64.js';

function requireCount(name: string, count: number, min = 0): void {
  if (!Number.isSafeInteger(count) || count < min) {
    throw new QuantumEstimateError(`${name} must be a safe integer >= ${min}, got ${count}`);
  }
}

function validateCode(code: FtCodeSpec): void {
  requireCount('code.n', code.n, 1);
  requireCount('code.k', code.k, 1);
  requireCount('code.d', code.d, 1);
  requireCount('code.ancilla', code.ancilla);
  requireCount('code.checks', code.checks);
  if (code.k > code.n || code.d > code.n) {
    throw new QuantumEstimateError('code k and distance cannot exceed data qubits');
  }
  if (!(code.threshold > 0 && code.threshold <= 1)) {
    throw new QuantumEstimateError('code threshold must be a positive finite probability <= 1');
  }
}

function outwardFtError(numerator: bigint, denominator = 1n): number {
  const rounded = roundExactBinary64Units(numerator, denominator);
  if (rounded === null) throw new QuantumEstimateError('FT error aggregate overflow');
  if (exactBinary64Units(rounded) * denominator >= numerator) return rounded;
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, rounded);
  view.setBigUint64(0, view.getBigUint64(0) + 1n);
  const upper = view.getFloat64(0);
  if (!Number.isFinite(upper)) throw new QuantumEstimateError('FT error aggregate overflow');
  return upper;
}
/** Minimal integer k with 2^k eps^3 >= 1. Exact at binary64 boundaries. */
function synthesisTCount(eps: number): number {
  const scaled = exactBinary64Units(eps) ** 3n,
    denominator = 1n << 3222n;
  let k = denominator.toString(2).length - scaled.toString(2).length;
  if (scaled << BigInt(k) < denominator) k++;
  return k + 4;
}
/** The same explicit mean throughput model for both serial and parallel.
 * This is a necessary rate bound, not a factory startup/burst schedule. */
export function estimateAverageFtSupply(tGates: number, rounds: number, a: FtEstimateAssumptions) {
  requireCount('tGates', tGates, 1);
  requireCount('rounds', rounds, 1);
  const demand = BigInt(tGates) * exactBinary64Units(a.tFactory.nsPerT);
  const time = BigInt(rounds) * exactBinary64Units(a.cycleTimeUs);
  const availablePerFactory = time * 1000n;
  const count = (demand + availablePerFactory - 1n) / availablePerFactory;
  if (count < 1n || count > BigInt(Number.MAX_SAFE_INTEGER))
    throw new QuantumEstimateError('FT factory count overflow');
  return {
    factoryCount: Number(count),
    factoryThroughputScope: 'average-rate-lower-bound' as const,
    wallTimeMs: outwardFtError(time, 1000n),
  };
}
/** Common stochastic and optional synthesis ledger for serial/parallel
 * resources. Synthesis exposure is the number of rotations, not groups. */
export function aggregateFtErrorBudget(
  epsilonChannel: number,
  tGates: number,
  rotations: number,
  a: FtEstimateAssumptions,
) {
  const bound = a.synthesisErrorBoundPerRotation;
  if (bound !== undefined && (!Number.isFinite(bound) || bound < 0 || bound > 1))
    throw new QuantumEstimateError('Invalid synthesis error probability bound');
  const epsilonDistillation = outwardFtError(
    BigInt(tGates) * exactBinary64Units(a.tFactory.epsilonPerT),
  );
  const epsilonSynthesis =
    bound === undefined ? null : outwardFtError(BigInt(rotations) * exactBinary64Units(bound));
  const epsilonTotal = outwardFtError(
    exactBinary64Units(epsilonChannel) +
      exactBinary64Units(epsilonDistillation) +
      (epsilonSynthesis === null ? 0n : exactBinary64Units(epsilonSynthesis)),
  );
  return {
    epsilonChannel,
    epsilonDistillation,
    epsilonSynthesis,
    epsilonTotal,
    errorBudgetScope:
      bound === undefined
        ? ('channel-distillation-only' as const)
        : ('declared-channel-distillation-synthesis' as const),
  };
}

/**
 * 估算容错执行一个逻辑电路的资源。
 *
 * 模型（与 ft-qaoa 同构）：
 *   - 每层非 Clifford 内容 = (couplings + 2·logicalQubits) 个任意角旋转
 *     （耦合 RZZ + 场 RZ + 混合器 RX），每旋转 T 数 = ceil(3·log2(1/eps))+4；
 *   - 每逻辑操作消耗 factor·d 轮综合征，信道错误按轮幂律累积；
 *   - 蒸馏错误按 T 门数累积；墙钟按串行逻辑执行（保守）。
 */
export function estimateFtCircuit(
  profile: LogicalCircuitProfile,
  code: FtCodeSpec,
  assumptions: Partial<FtEstimateAssumptions> = {},
): FtEstimate {
  const a: FtEstimateAssumptions = { ...DEFAULT_FT_ASSUMPTIONS, ...assumptions };
  const { logicalQubits, couplings, depth } = profile;
  validateCode(code);
  if (
    !Number.isSafeInteger(logicalQubits) ||
    logicalQubits < 1 ||
    !Number.isSafeInteger(couplings) ||
    couplings < 0 ||
    !Number.isSafeInteger(depth) ||
    depth < 1
  ) {
    throw new QuantumEstimateError(
      `invalid circuit profile (safe integer counts required): qubits=${logicalQubits}, couplings=${couplings}, depth=${depth}`,
    );
  }
  // 假设退化值的命名拒绝（第二遍质量遍历）：此前 pPhys=-1e-3 使幂律输出
  // **负**错误率且 meetsBudget=true；cycleTimeUs=0 使 wallTimeMs=0 而
  // 工厂数/占地为 Infinity——两者都以「可信画像」的形态静默外流。
  // 估算器的其余假设（roundsPerOpDistanceFactor）已有 Math.max(1,·) 夹取。
  if (!(a.pPhys > 0 && a.pPhys <= 1) || !Number.isFinite(a.pPhys)) {
    throw new QuantumEstimateError(
      `pPhys must be a positive finite probability <= 1, got ${a.pPhys}`,
    );
  }
  if (!(a.cycleTimeUs > 0) || !Number.isFinite(a.cycleTimeUs)) {
    throw new QuantumEstimateError(
      `cycleTimeUs must be a positive finite number, got ${a.cycleTimeUs} (0 zeroes wall time and drives factory count to Infinity)`,
    );
  }
  if (!(a.synthesisEpsilon > 0 && a.synthesisEpsilon < 1) || !Number.isFinite(a.synthesisEpsilon)) {
    throw new QuantumEstimateError(`synthesisEpsilon must be in (0, 1), got ${a.synthesisEpsilon}`);
  }
  if (
    !(a.targetCircuitError > 0 && a.targetCircuitError <= 1) ||
    !Number.isFinite(a.targetCircuitError)
  ) {
    throw new QuantumEstimateError(
      `targetCircuitError must be a positive finite probability <= 1, got ${a.targetCircuitError}`,
    );
  }
  if (!Number.isFinite(a.roundsPerOpDistanceFactor) || a.roundsPerOpDistanceFactor < 0) {
    throw new QuantumEstimateError(
      `roundsPerOpDistanceFactor must be a non-negative finite number, got ${a.roundsPerOpDistanceFactor}`,
    );
  }
  if (!(a.tFactory.nsPerT > 0) || !Number.isFinite(a.tFactory.nsPerT)) {
    throw new QuantumEstimateError(
      `tFactory.nsPerT must be a positive finite number, got ${a.tFactory.nsPerT}`,
    );
  }
  if (
    !Number.isFinite(a.tFactory.epsilonPerT) ||
    a.tFactory.epsilonPerT < 0 ||
    a.tFactory.epsilonPerT > 1
  ) {
    throw new QuantumEstimateError(
      `tFactory.epsilonPerT must be a finite probability in [0, 1], got ${a.tFactory.epsilonPerT}`,
    );
  }
  requireCount('tFactory.physicalQubits', a.tFactory.physicalQubits, 1);

  const blocks = blocksFor(logicalQubits, code);
  const rotationsPerLayer = couplings + 2 * logicalQubits;
  const tPerRotation = synthesisTCount(a.synthesisEpsilon);
  const logicalOpsTotal = depth * rotationsPerLayer;
  const tGatesTotal = logicalOpsTotal * tPerRotation;
  const syndromeRoundsPerOp = Math.max(1, Math.round(a.roundsPerOpDistanceFactor * code.d));
  const syndromeRoundsTotal = logicalOpsTotal * syndromeRoundsPerOp;
  for (const [name, count] of Object.entries({
    rotationsPerLayer,
    tPerRotation,
    logicalOpsTotal,
    tGatesTotal,
    syndromeRoundsPerOp,
    syndromeRoundsTotal,
  })) {
    requireCount(name, count, 1);
  }

  const epsilonChannel = logicalErrorAcrossRounds(code, a.pPhys, syndromeRoundsTotal);
  const errorBudget = aggregateFtErrorBudget(epsilonChannel, tGatesTotal, logicalOpsTotal, a);
  const { epsilonTotal } = errorBudget;

  const supply = estimateAverageFtSupply(tGatesTotal, syndromeRoundsTotal, a);
  const factories = supply.factoryCount;

  const physicalQubits = blocks * (code.n + code.ancilla);
  const factoryQubits = factories * a.tFactory.physicalQubits;
  const totalPhysicalQubits = physicalQubits + factoryQubits;
  for (const [name, count] of Object.entries({
    factories,
    physicalQubits,
    factoryQubits,
    totalPhysicalQubits,
  })) {
    requireCount(name, count, 1);
  }
  if (
    !Number.isFinite(supply.wallTimeMs) ||
    supply.wallTimeMs <= 0 ||
    !Number.isFinite(epsilonTotal) ||
    epsilonTotal < 0
  ) {
    throw new QuantumEstimateError(
      'FT estimated runtime and error bound must be finite and nonnegative',
    );
  }

  return {
    code,
    blocks,
    physicalQubits,
    factoryQubits,
    totalPhysicalQubits,
    logicalOpsTotal,
    syndromeRoundsTotal,
    ...supply,
    tGatesTotal,
    ...errorBudget,
    meetsBudget: a.pPhys < code.threshold && epsilonTotal <= a.targetCircuitError,
  };
}

/**
 * 码选择：surface 距离扫描（奇数 d，3..31）取最小可行占地，与固定 d=12
 * 的 gross 码对照。无可行 surface 距离时回落最小占地（meetsBudget=false
 * 如实上报），gross 恒参与对照。
 */
export function selectFtCode(
  profile: LogicalCircuitProfile,
  assumptions: Partial<FtEstimateAssumptions> = {},
): { surface: FtEstimate; gross: FtEstimate; chosen: FtEstimate } {
  const candidates: FtEstimate[] = [];
  for (let d = 3; d <= 31; d += 2) {
    candidates.push(estimateFtCircuit(profile, surfaceCode(d), assumptions));
  }
  const feasible = candidates.filter((c) => c.meetsBudget);
  const surface = (feasible.length > 0 ? feasible : candidates).reduce((best, c) =>
    c.totalPhysicalQubits < best.totalPhysicalQubits ? c : best,
  );
  const gross = estimateFtCircuit(profile, grossCode(), assumptions);
  const feasiblePool = [surface, gross].filter((candidate) => candidate.meetsBudget);
  // Never trade a valid error budget for the cheaper infeasible surface fallback.
  const pool = feasiblePool.length > 0 ? feasiblePool : [surface];
  const chosen = pool.reduce((best, c) =>
    c.totalPhysicalQubits < best.totalPhysicalQubits ? c : best,
  );
  return { surface, gross, chosen };
}
