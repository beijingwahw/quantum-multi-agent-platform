/**
 * qiskit-export —— IBM 门型 QPU 的 QAOA 程序导出
 *
 * Cross-language contract: Python decode enforces the complete one-hot,
 * capacity and eligibility predicate. JSON-compatible fixture vectors are
 * anchored in the TS implementation, and actually executed in Python tests.
 * Hardware-QUBO normalization is explicit; supplied angles may have been
 * trained on a different landscape, which is reported rather than hidden.
 *
 * 生成可直接运行的 Qiskit Python 程序：调度问题的全空间 QAOA 电路
 * （含本仓库角度优化得到的 (γ, β)），提交本地 Aer 模拟或 IBM 真机
 * （替换为 qiskit_ibm_runtime 后端即可）。
 *
 * 电路构成（硬件 QUBO 目标；旧目标训练角度不宣称等价）：
 *   |0⟩^nq → H^⊗nq → [ 距相位层 exp(-iγC) : RZ(2γh_i) 与
 *   RZZ(2γJ_ij)（cx-rz-cx） | 混合层 exp(-iβΣX) : RX(2β) ]×p → 测量
 *
 * Ising 能量 E = Σh_i z_i + ΣJ_ij z_i z_j + offset（z=+1 ↔ x=0）；
 * Qiskit RZ(θ)=exp(-iθZ/2)，故代价项 RZ(2γh_i)、RZZ(2γJ_ij)。
 */

import type {
  AssignmentProblem,
  FullspaceObjectiveModel,
  QuantumSolution,
} from '../quantum-optimizer.js';
import {
  toIsing,
  assignmentObjectiveDigest,
  qaoaCircuitDigest,
  computeEnergies,
  decodeAssignment,
  decodeCouplingKey,
  isValidAssignment,
} from '../quantum-optimizer.js';
import { QuantumEngineError } from '../../utils/errors.js';
import { normalizedEnergies } from '../solver-common.js';
import { prepareExactPrimitiveQaoaPhasePlan } from './exact-primitive-phase-plan.js';

export interface QiskitExportOptions {
  /** QAOA 角度 [γ1..γp, β1..βp]（来自 qaoaSolve().angles） */
  angles?: number[];
  /** Multi mode layout is [gamma_1..gamma_p, beta_{layer,qubit}], layer-major. */
  angleMode?: 'layer' | 'multi';
  /** Validate the declared layer count rather than inferring the wrong layout. */
  angleLayers?: number;
  /** Actual training span, if it is known; zero denotes a flat cost spectrum. */
  angleNormalizationSpan?: number;
  /** Objective model used to train supplied angles; omit when unknown. */
  angleObjectiveModel?: FullspaceObjectiveModel;
  /** 任务数与 agent 数（缺省从 problem 推断） */
  numTasks?: number;
  numAgents?: number;
  /** 运行后端：aer（本地模拟）或 ibm（留 TODO 注释） */
  runtime?: 'aer' | 'ibm';
}

/** A deterministic unweighted augmenting-path reference, independent of
 * the QAOA objective. It finds a positive self-check whenever one exists. */
function feasibleWideAssignment(problem: AssignmentProblem, descending: boolean): number[] | null {
  const m = problem.taskIds.length,
    n = problem.agentIds.length;
  if (m > n) return null;
  const taskMate = new Int32Array(m).fill(-1),
    agentMate = new Int32Array(n).fill(-1);
  for (let root = 0; root < m; root++) {
    const parent = new Int32Array(n).fill(-1),
      visited = new Uint8Array(m);
    const queue = [root];
    visited[root] = 1;
    let free = -1;
    for (let k = 0; k < queue.length && free < 0; k++) {
      const t = queue[k]!;
      for (let i = 0; i < n; i++) {
        const a = descending ? n - 1 - i : i;
        if (parent[a] !== -1 || problem.ineligible[t]![a]) continue;
        parent[a] = t;
        const next = agentMate[a]!;
        if (next === -1) {
          free = a;
          break;
        }
        if (visited[next] === 0) {
          visited[next] = 1;
          queue.push(next);
        }
      }
    }
    if (free < 0) return null;
    while (free !== -1) {
      const t = parent[free]!,
        old = taskMate[t]!;
      taskMate[t] = free;
      agentMate[free] = t;
      free = old;
    }
  }
  const assignment = Array.from(taskMate);
  if (!isValidAssignment(problem, assignment))
    throw new QuantumEngineError('Wide matching witness invalid');
  return assignment;
}

import { auditRelativePhaseArrays, type QiskitRelativePhaseAudit } from './relative-phase-audit.js';
export type { QiskitRelativePhaseAudit } from './relative-phase-audit.js';
/** Compare actual binary64 angle arithmetic on each computational basis
 * state, up to a separate global phase per layer. RZ/RZZ gate angles are
 * charged as emitted, including coefficient-division and multiplication
 * rounding. The sum of per-layer relative phase errors bounds the ideal
 * diagonal-circuit discrepancy by a telescoping norm argument. This is
 * not a device execution or a hardware calibration certificate. */
export function auditQiskitRelativeCostPhases(
  problem: AssignmentProblem,
  gammas: readonly number[],
  trainingSpan: number,
  maxWork = 10_000_000,
): QiskitRelativePhaseAudit {
  const n = problem.taskIds.length * problem.agentIds.length;
  if (
    !Number.isSafeInteger(maxWork) ||
    maxWork < 1 ||
    maxWork > 10_000_000 ||
    n < 1 ||
    n > 20 ||
    gammas.length < 1 ||
    gammas.some((g) => !Number.isFinite(g) || !Number.isFinite(2 * g)) ||
    !Number.isFinite(trainingSpan) ||
    trainingSpan < 0
  )
    throw new QuantumEngineError('Qiskit relative phase audit admission failed');
  const ising = toIsing(problem),
    dim = 2 ** n;
  if (dim * gammas.length * (n + ising.J.size + 1) > maxWork)
    throw new QuantumEngineError('Qiskit relative phase audit work bound exceeded');
  // A fresh value snapshot avoids relying on a mutable public cache result.
  const fresh = {
    ...problem,
    taskIds: [...problem.taskIds],
    agentIds: [...problem.agentIds],
    weights: problem.weights.map((x) => [...x]),
    ineligible: problem.ineligible.map((x) => [...x]),
    couplings: new Map(problem.couplings),
  };
  const e = computeEnergies(fresh, 'hardware-qubo');
  if (e.max - e.min !== trainingSpan)
    throw new QuantumEngineError('Qiskit relative phase audit training span mismatch');
  if (
    trainingSpan === 0 &&
    (ising.h.some((x) => x !== 0) || [...ising.J.values()].some((x) => x !== 0))
  )
    throw new QuantumEngineError('Flat training spectrum contradicts exported Ising phases');
  const scaled = normalizedEnergies(e.energies, e.min, e.max, 1),
    span = trainingSpan === 0 ? 1 : trainingSpan;
  const h = ising.h.map((v) => v / span),
    j = [...ising.J].map(([key, v]) => ({ ...decodeCouplingKey(key, n), v: v / span, raw: v }));
  if (h.some((v, i) => ising.h[i] !== 0 && v === 0) || j.some((x) => x.raw !== 0 && x.v === 0))
    throw new QuantumEngineError('Nonzero Qiskit coefficient underflow');
  return auditRelativePhaseArrays(scaled, h, j, gammas, maxWork);
}

/** Native arbitrary-precision bit contract. Keep the int32 simulator's
 * established small self-check table, and encode large states as hex text. */
function wideSelfCheck(problem: AssignmentProblem): Array<[string, number[] | null]> {
  const m = problem.taskIds.length,
    n = problem.agentIds.length,
    nq = m * n;
  if (nq <= 31) return [];
  const limit = 1n << BigInt(nq),
    mask = (1n << BigInt(n)) - 1n;
  const decode = (bits: bigint): number[] | null => {
    if (bits < 0n || bits >= limit) return null;
    const assignment = Array.from({ length: m }, (_, t) => {
      const row = (bits >> BigInt(t * n)) & mask;
      return row === 0n || (row & (row - 1n)) !== 0n ? -1 : row.toString(2).length - 1;
    });
    return isValidAssignment(problem, assignment) ? assignment : null;
  };
  const encode = (assignment: readonly number[]) =>
    assignment.reduce((bits, a, t) => bits | (1n << BigInt(t * n + a)), 0n);
  const seen = new Set<bigint>([-1n, 0n, limit]);
  if (n >= 2) seen.add(3n << BigInt((m - 1) * n));
  if (m >= 2) seen.add(encode(Array<number>(m).fill(n - 1)));
  for (const descending of [false, true]) {
    const assignment = feasibleWideAssignment(problem, descending);
    if (assignment === null) continue;
    const bits = encode(assignment);
    seen.add(bits);
    const last = m - 1,
      chosen = assignment[last]!;
    seen.add(bits ^ (1n << BigInt(last * n + chosen)));
    if (n >= 2) seen.add(bits | (1n << BigInt(last * n + ((chosen + 1) % n))));
    for (let t = 0; t < m; t++) {
      const a = problem.ineligible[t]!.findIndex(Boolean);
      if (a >= 0) {
        const forbidden = assignment.slice();
        forbidden[t] = a;
        seen.add(encode(forbidden));
        break;
      }
    }
  }
  return Array.from(seen, (bits) => [bits.toString(16), decode(bits)]);
}

export function toQiskitProgram(
  problem: AssignmentProblem,
  options: QiskitExportOptions = {},
): string {
  return renderQiskitProgram(problem, options);
}
function renderQiskitProgram(
  problem: AssignmentProblem,
  options: QiskitExportOptions,
  phasePlan?: ReturnType<typeof prepareExactPrimitiveQaoaPhasePlan>,
): string {
  const m = options.numTasks ?? problem.taskIds.length;
  const n = options.numAgents ?? problem.agentIds.length;
  if (m !== problem.taskIds.length || n !== problem.agentIds.length || m < 1 || n < 1)
    throw new QuantumEngineError(
      'Qiskit export dimensions must match the nonempty assignment problem',
    );
  const nqubits = m * n;
  const runtime = options.runtime ?? 'aer';
  const declaredRuntime: unknown = runtime;
  if (declaredRuntime !== 'aer' && declaredRuntime !== 'ibm')
    throw new QuantumEngineError('Unknown Qiskit export runtime request');
  const declaredModel: unknown = options.angleObjectiveModel;
  if (
    declaredModel !== undefined &&
    declaredModel !== 'legacy-filtered' &&
    declaredModel !== 'hardware-qubo'
  )
    throw new QuantumEngineError('Unknown angle objective model');
  const angleModel =
    phasePlan === undefined
      ? options.angles?.length
        ? (options.angleObjectiveModel ?? 'unspecified')
        : 'heuristic'
      : 'hardware-qubo-exact-primitive';

  const mode = options.angleMode ?? 'layer',
    declaredMode: unknown = mode;
  if (declaredMode !== 'layer' && declaredMode !== 'multi')
    throw new QuantumEngineError('Unknown Qiskit angle layout');
  const stride = mode === 'layer' ? 2 : 1 + nqubits;
  if (mode === 'multi' && !options.angles?.length)
    throw new QuantumEngineError('Multi-angle export requires explicit trained angles');
  if (options.angles !== undefined && options.angles.length % stride !== 0)
    throw new QuantumEngineError(
      mode === 'layer'
        ? `angles must be an even-length [γ1..γp, β1..βp] array (got ${options.angles.length})`
        : `multi angles must contain p*(1+NQ) entries (got ${options.angles.length})`,
    );
  const angles = options.angles?.length ? options.angles : [Math.PI / 2, Math.PI / 4];
  if (
    Array.from(angles).some(
      (angle) =>
        typeof angle !== 'number' || !Number.isFinite(angle) || !Number.isFinite(2 * angle),
    )
  )
    throw new QuantumEngineError('Qiskit angles must be finite with finite gate-angle scaling');
  const layers = angles.length / stride;
  if (
    options.angleLayers !== undefined &&
    (!Number.isSafeInteger(options.angleLayers) || options.angleLayers !== layers)
  )
    throw new QuantumEngineError('Qiskit declared angle layer count does not match layout');
  const gammas = angles.slice(0, layers),
    betas = angles.slice(layers);
  const mixerRows =
    mode === 'layer'
      ? betas
      : Array.from({ length: layers }, (_, p) => betas.slice(p * nqubits, (p + 1) * nqubits));
  const trainedSpan = options.angleNormalizationSpan;
  if (trainedSpan !== undefined && (!Number.isFinite(trainedSpan) || trainedSpan < 0))
    throw new QuantumEngineError('Invalid Qiskit training normalization span');

  // A truly flat cost requires no nonconstant phase. Do not floor tiny,
  // nonzero spans: the fullspace solver normalizes by the actual range.
  // Above the enumeration limit only a matching supplied hardware-QUBO
  // training span is usable as such; otherwise report an upper bound.
  let span: number;
  let normalizationKind:
    | 'hardware-qubo-enumerated'
    | 'hardware-qubo-declared-span'
    | 'ising-range-upper-bound'
    | 'flat-constant'
    | 'exact-primitive-normalized';
  let linear: Array<readonly [number, number]>, couplings: Array<readonly [number, number, number]>;
  if (phasePlan !== undefined) {
    if (
      phasePlan.nqubits !== nqubits ||
      phasePlan.layers !== layers ||
      phasePlan.angleMode !== mode
    )
      throw new QuantumEngineError('Exact primitive phase-plan layout mismatch');
    span = 1;
    normalizationKind = 'exact-primitive-normalized';
    linear = [...phasePlan.linear];
    couplings = [...phasePlan.quadratic];
  } else {
    const ising = toIsing(problem);
    if (nqubits <= 20) {
      const energies = computeEnergies(problem, 'hardware-qubo');
      span = energies.max - energies.min;
      normalizationKind = 'hardware-qubo-enumerated';
      if (angleModel === 'hardware-qubo' && trainedSpan !== undefined && trainedSpan !== span)
        throw new QuantumEngineError('Qiskit hardware-QUBO training span mismatch');
    } else if (angleModel === 'hardware-qubo' && trainedSpan !== undefined) {
      span = trainedSpan;
      normalizationKind = 'hardware-qubo-declared-span';
    } else {
      let l1 = 0;
      for (const h of ising.h) l1 += Math.abs(h);
      for (const j of ising.J.values()) l1 += Math.abs(j);
      span = 2 * l1;
      normalizationKind = 'ising-range-upper-bound';
    }
    if (!Number.isFinite(span) || span < 0)
      throw new QuantumEngineError('Nonfinite Qiskit normalization span');
    if (span === 0) {
      if (ising.h.some((h) => h !== 0) || [...ising.J.values()].some((j) => j !== 0))
        throw new QuantumEngineError(
          'Flat training spectrum contradicts nonconstant exported Ising coefficients',
        );
      span = 1;
      normalizationKind = 'flat-constant';
    }
    couplings = [];
    for (const [key, value] of ising.J) {
      if (value !== 0) {
        const { q1, q2 } = decodeCouplingKey(key, nqubits);
        const normalized = value / span;
        if (normalized === 0) throw new QuantumEngineError('Nonzero Qiskit coefficient underflow');
        couplings.push([q1, q2, normalized]);
      }
    }
    linear = ising.h
      .map((h, q) => {
        const normalized = h / span;
        if (h !== 0 && normalized === 0)
          throw new QuantumEngineError('Nonzero Qiskit coefficient underflow');
        return [q, normalized] as [number, number];
      })
      .filter(([, h]) => h !== 0);
  }
  const maximumGamma = gammas.reduce((largest, gamma) => Math.max(largest, Math.abs(2 * gamma)), 0);
  if (
    [...linear.map(([, h]) => h), ...couplings.map(([, , j]) => j)].some(
      (c) => !Number.isFinite(c) || !Number.isFinite(maximumGamma * c),
    )
  )
    throw new QuantumEngineError('Nonfinite normalized Qiskit gate angle');

  // 自检向量（Q5）：由 TS 真值（decodeAssignment + 完整合法性判定）
  // 计算，嵌入生成物——Python 侧启动即断言，CI 侧由 qpu-backend 测试
  // 回读锚定。覆盖四类形态：合法分配、one-hot 违约、空任务、agent 复用。
  const selfCheck: Array<[number, number[] | null]> = [];
  const bitsOf = (assignment: number[]): number =>
    assignment.reduce((acc, a, t) => acc | (1 << (t * n + a)), 0);
  // 位打包的 int32 边界：bitsOf 用 1<<q 打包、decodeAssignment 真值同样
  // 按 int32 掩码解码（q ≥ 32 时 1<<q 回绕混叠低位，负 bits 时符号位
  // 污染高位读数），而生成物的 Python decode 是任意精度整数——两侧对
  // 同一 bits 的读位在 NQ ≥ 32 时系统性分歧（例：m=3、n=15 时 [0,1]
  // 向量 TS 解码 [0,1,2]，Python 解码 None）。NQ ≥ 32 时仅保留结论
  // 完全由任务 0 行决定的通用安全位型（0 = 空任务、3 = 任务 0 one-hot
  // 违约）——绝不嵌入会让导出程序启动自检即崩溃的错误锚点。
  const maskSafe = nqubits <= 31;
  const pythonDecodeSemantics = (bits: number): number[] | null => {
    const decoded = decodeAssignment(bits, m, n);
    return isValidAssignment(problem, decoded) ? decoded : null;
  };
  const seen = new Set<number>();
  const pushCase = (bits: number) => {
    if (seen.has(bits)) return;
    seen.add(bits);
    selfCheck.push([bits, pythonDecodeSemantics(bits)]);
  };
  if (m >= 2 && n >= 2) {
    if (maskSafe && m <= n) pushCase(bitsOf(Array.from({ length: m }, (_, t) => t))); // full diagonal assignment
    if (maskSafe) pushCase(bitsOf(new Array<number>(m).fill(0))); // agent reuse
    pushCase(0); // 空任务
    pushCase((1 << 0) | (1 << 1)); // 任务 0 双置位（one-hot 违约）
    if (maskSafe && m <= n) pushCase(bitsOf(Array.from({ length: m }, (_, t) => (t + n - 1) % n))); // alternate complete assignment
  } else {
    pushCase(0);
    if (maskSafe && m === 1 && n >= 1) pushCase(1);
  }
  // Explicit forbidden-cell witness wherever a complete one-hot pattern fits.
  if (maskSafe && m <= n) {
    for (let t = 0; t < m; t++) {
      const a = problem.ineligible[t]!.findIndex(Boolean);
      if (a >= 0) {
        const remaining = Array.from({ length: n }, (_, i) => i).filter((i) => i !== a);
        pushCase(
          bitsOf(
            Array.from({ length: m }, (_, i) => (i === t ? a : remaining[i < t ? i : i - 1]!)),
          ),
        );
        break;
      }
    }
  }

  return `# ============================================================
# Quantum Multi-Agent Scheduler → Qiskit QAOA 程序（自动生成）
# 问题: ${m} 任务 × ${n} agent，${nqubits} 量子比特（one-hot + 罚项编码）
# 角度: 来自本仓库 QAOA 变分训练 (${gammas.map((g) => g.toFixed(4)).join(', ')} | ${betas.map((b) => b.toFixed(4)).join(', ')})
# 运行: python qaoa_schedule.py   （需 pip install qiskit qiskit-aer）
# 后端请求: ${runtime}；实际生成程序使用 AerSimulator（真机须另行配置）
# ============================================================
from qiskit import QuantumCircuit, transpile
from qiskit_aer import AerSimulator

NQ = ${nqubits}
M, N = ${m}, ${n}
GAMMAS = [${gammas.join(', ')}]
BETAS  = ${mode === 'layer' ? '[' + betas.join(', ') + ']' : JSON.stringify(mixerRows)}
LINEAR     = ${JSON.stringify(linear)}     # [[qubit, h_q], ...]
QUADRATIC  = ${JSON.stringify(couplings)}  # [[q1, q2, J_q1q2], ...]
INELIGIBLE = ${JSON.stringify(problem.ineligible.map((row) => row.map((b) => (b ? 1 : 0))))}
OBJECTIVE_MODEL = "${phasePlan === undefined ? 'hardware-qubo' : 'hardware-qubo-exact-primitive'}"
ANGLE_OBJECTIVE_MODEL = "${angleModel}"
ANGLE_MODE = "${mode}"
ANGLE_LAYERS = ${layers}
ANGLE_TRAINING_SPAN = ${trainedSpan === undefined ? 'None' : String(trainedSpan)}
NORMALIZATION_KIND = "${normalizationKind}"
NORMALIZATION_SPAN = ${span}
EXECUTED_BACKEND = "aer"

def build_circuit():
    qc = QuantumCircuit(NQ, NQ)
    qc.h(range(NQ))                       # |+>^nq：均匀叠加
    for gamma, beta in zip(GAMMAS, BETAS):
        # ---- 代价层 exp(-i γ C) ----
        for q, h in LINEAR:
            qc.rz(2 * gamma * h, q)
        for q1, q2, j in QUADRATIC:
            qc.cx(q1, q2)
            qc.rz(2 * gamma * j, q2)
            qc.cx(q1, q2)
        # ---- 混合层 exp(-i β ΣX) ----
        if ANGLE_MODE == "multi":
            for q, beta_q in enumerate(beta):
                qc.rx(2 * beta_q, q)
        else:
            for q in range(NQ):
                qc.rx(2 * beta, q)
    qc.measure(range(NQ), range(NQ))
    return qc

def decode(bits):
    # 跨语言双实现（Q5）：与 quantum-optimizer.ts 的 decodeAssignment +
    # isValidAssignment（one-hot/不复用/资格）语义一致——SELF_CHECK 向量
    # 双侧锚定，改任意一边都必须同步另一边并重跑向量。
    """测量位串（小端）→ 分配；非法（违约罚）返回 None"""
    if not isinstance(bits, int) or isinstance(bits, bool) or bits < 0 or bits >= (1 << NQ):
        return None
    x = [(bits >> q) & 1 for q in range(NQ)]
    assignment, used = [], set()
    for t in range(M):
        chosen, count = -1, 0
        for a in range(N):
            if x[t * N + a]:
                chosen, count = a, count + 1
        if count != 1 or chosen in used or INELIGIBLE[t][chosen]:
            return None
        assignment.append(chosen)
        used.add(chosen)
    return assignment

# TS 侧真值生成的 JSON 兼容自检向量；Python uses None for JSON null.
null = None
SELF_CHECK = ${JSON.stringify(selfCheck)}
# Exact hexadecimal strings avoid JavaScript number rounding at wide dimensions.
WIDE_SELF_CHECK = ${JSON.stringify(wideSelfCheck(problem))}

def _run_self_check():
    for bits, expected in SELF_CHECK:
        got = decode(bits)
        assert got == expected, (
            f"decode({bits}) = {got}, expected {expected} -- "
            "cross-language contract broken vs quantum-optimizer.ts"
        )
    for hex_bits, expected in WIDE_SELF_CHECK:
        bits = int(hex_bits, 16)
        got = decode(bits)
        assert got == expected, f"wide decode({hex_bits}) = {got}, expected {expected}"

def main():
    _run_self_check()
    qc = build_circuit()
    backend = AerSimulator()  # TODO(真机): qiskit_ibm_runtime QPU 后端
    shots = 2048
    counts = backend.run(transpile(qc, backend), shots=shots).result().get_counts()
    valid = 0
    for bitstr, count in counts.items():
        assignment = decode(int(bitstr.replace(' ', ''), 2))
        if assignment is not None:
            valid += count
            if count >= 5:
                print(f"p={count/shots:.3f}  assignment={assignment}")
    print(f"objective={OBJECTIVE_MODEL}; angles={ANGLE_OBJECTIVE_MODEL}/{ANGLE_MODE}; normalization={NORMALIZATION_KIND}; backend={EXECUTED_BACKEND}")
    print(f"valid-subspace mass: {valid/shots:.3f}")

if __name__ == "__main__":
    main()
`;
}

/** Export actual full-space, hardware-QUBO solver output only after checking
 * the exact source problem, angle layout and training spectrum identity.
 * Legacy filtered or annealing solutions cannot enter this verified route;
 * explicitly experimental unbound angle export remains available above.
 */
export function toQiskitProgramFromSolution(
  problem: AssignmentProblem,
  solution: Pick<
    QuantumSolution,
    'engine' | 'objectiveModel' | 'layers' | 'angles' | 'circuitProvenance'
  >,
  options: Pick<QiskitExportOptions, 'runtime'> = {},
): string {
  const p = solution.circuitProvenance;
  if (
    solution.engine !== 'qaoa' ||
    solution.angles === null ||
    p?.objectiveModel !== 'hardware-qubo' ||
    solution.objectiveModel !== p.objectiveModel ||
    p.layers !== solution.layers ||
    p.nqubits !== problem.taskIds.length * problem.agentIds.length ||
    p.problemDigest !== assignmentObjectiveDigest(problem, p.objectiveModel) ||
    p.circuitDigest !== qaoaCircuitDigest(p, solution.angles)
  )
    throw new QuantumEngineError(
      'Qiskit solution provenance does not match the hardware-QUBO QAOA problem',
    );
  const audit = auditQiskitRelativeCostPhases(
    problem,
    solution.angles.slice(0, p.layers),
    p.normalizationSpan,
  );
  if (!audit.withinTolerance)
    throw new QuantumEngineError('Qiskit solution provenance relative cost phase mismatch');
  const source = toQiskitProgram(problem, {
    ...options,
    angles: solution.angles,
    angleMode: p.angleMode,
    angleLayers: p.layers,
    angleObjectiveModel: p.objectiveModel,
    angleNormalizationSpan: p.normalizationSpan,
  });
  return (
    `# Source problem digest: ${p.problemDigest}\n# Source circuit digest: ${p.circuitDigest}\n` +
    `# Relative cost phase audit: ${audit.statesChecked} states, ${audit.layersChecked} layers; summed bound ${audit.totalRelativeCostPhaseErrorUnits} * 2^-1074 radians (ideal logical circuit, not hardware fidelity).\n` +
    source
  );
}

/** Explicit exact-primitive export route. It cannot be confused with the legacy
 * hardware-polynomial provenance path; normalization precedes coefficient rounding. */
export function toQiskitProgramFromExactPrimitiveSolution(
  problem: AssignmentProblem,
  solution: Pick<
    QuantumSolution,
    'engine' | 'objectiveModel' | 'layers' | 'angles' | 'exactPrimitiveObjectiveEvidence'
  >,
  options: Pick<QiskitExportOptions, 'runtime'> = {},
): string {
  const plan = prepareExactPrimitiveQaoaPhasePlan(problem, solution);
  if (solution.angles === null) throw new QuantumEngineError('Missing exact primitive QAOA angles');
  const source = renderQiskitProgram(
    problem,
    {
      ...options,
      angles: solution.angles,
      angleMode: plan.angleMode,
      angleLayers: plan.layers,
      angleObjectiveModel: 'hardware-qubo',
    },
    plan,
  );
  return (
    `# Exact primitive source problem digest: ${plan.sourceProblemDigest}\n# Source simulator circuit digest: ${plan.sourceCircuitDigest}\n# Exact normalized phase plan digest: ${plan.planDigest}\n# Primitive normalization span: ${plan.primitiveNormalizationSpanUnits} * 2^-1074; coefficients normalized before rounding.\n# Relative cost phase audit: ${plan.audit.statesChecked} states, ${plan.audit.layersChecked} layers; summed bound ${plan.audit.totalRelativeCostPhaseErrorUnits} * 2^-1074 radians (ideal logical circuit only).\n` +
    source
  );
}
