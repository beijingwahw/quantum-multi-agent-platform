// QPU 后端层桶导出：真实量子硬件（D-Wave Leap）+ 本地精确引擎 + 桥接与导出
// + 执行层级路由（FTQC 估算器决定 NISQ / FTQC 排队 / 经典回退）
import { registerLocalDefaults } from './quantum-backend.js';
import { registerDWaveDefaults } from './dwave-backend.js';

// Q6：本桶是默认后端的**唯一刻意注册点**。后端模块自身导入零副作用
//（与仓库文档的注册哲学一致）；导入本桶 = 显式选择加入默认注册。
registerLocalDefaults();
registerDWaveDefaults();

export * from './quantum-backend.js';
export * from './dwave-backend.js';
export * from './solve.js';
export * from './qiskit-export.js';
export * from './ft-estimate.js';
export * from './execution-tier.js';
// R14 创新波 opt-in：跨后端共识统计与读出误差缓解解码（未接入默认管线）
export * from './cross-backend-consensus.js';
export * from './readout-mitigation.js';
// R18 创新波 opt-in：噪声感知后端选择器与对易性感知 FT 并行画像（未接入默认管线）
export * from './noise-aware-backend-selector.js';
export * from './commutation-ft.js';
// R19 创新波 opt-in：执行层级双画像与 Misra-Gries 分解（未接入默认管线）
export * from './execution-tier-dual.js';
export * from './misra-gries-partition.js';

export * from './sapi-hybrid-bqm-backend.js';

export * from './minor-embedded-dwave-backend.js';

export * from './ising-order-envelope.js';

export * from './structured-link-smoke.js';

export * from './direct-embedding-obstruction.js';

export * from './czzd-native-artifact.js';
export * from './czzd-native-artifact-replay.js';
export * from './czzd-native-batch-schedule.js';
export * from './czzd-native-batch-schedule-replay.js';
export * from './czzd-native-placement-menu.js';
export * from './czzd-native-placement-menu-replay.js';
export * from './risk-aware-block-placement.js';
export * from './risk-aware-block-placement-replay.js';
export * from './risk-aware-dynamic-block-placement.js';
export * from './risk-aware-dynamic-block-placement-replay.js';
export * from './risk-aware-partition-placement.js';
export * from './risk-aware-partition-placement-replay.js';
export * from './elastic-state-vector-batch-plan.js';
export * from './elastic-state-vector-batch-plan-replay.js';
export * from './elastic-state-vector-batch-recovery.js';
export * from './elastic-state-vector-batch-recovery-replay.js';
export * from './projected-linear-planning-artifact.js';
export * from './projected-linear-planning-artifact-replay.js';
export * from './complex-dephasing-recovery-planning-artifact.js';
export * from './complex-dephasing-recovery-planning-artifact-replay.js';
export * from './shor-terminal-recovery-planning-artifact.js';
export * from './shor-terminal-recovery-planning-artifact-replay.js';
export * from './shor-terminal-risk-gated-plan.js';
export * from './shor-terminal-risk-gated-plan-replay.js';
export * from './shor-terminal-second-order-risk-gate.js';
export * from './shor-terminal-second-order-risk-gate-replay.js';
export * from './passive-linear-recovery-obstruction-gate.js';
export * from './passive-linear-recovery-obstruction-gate-replay.js';
export * from './bpx-finite-planning-artifact.js';
export * from './bpx-finite-planning-artifact-replay.js';
export * from './color-code-movable-program-planning-artifact.js';
export * from './color-code-movable-program-planning-artifact-replay.js';
export * from './color-code-movable-time-planning-artifact.js';
export * from './color-code-movable-time-planning-artifact-replay.js';
export * from './dynamic-loop-deadline-planning-artifact.js';
export * from './dynamic-loop-deadline-planning-artifact-replay.js';
export * from './dynamic-loop-adaptive-deadline-artifact.js';
export * from './dynamic-loop-adaptive-deadline-artifact-replay.js';
export * from './finite-frohlich-operator-resource-artifact.js';
export * from './finite-frohlich-operator-resource-artifact-replay.js';
export * from './finite-frohlich-operator-selection-artifact.js';
export * from './finite-frohlich-operator-selection-artifact-replay.js';
export * from './distributed-bell-demand-planning-artifact.js';
export * from './distributed-bell-demand-planning-artifact-replay.js';
export * from './distributed-bell-trace-bound-planning-artifact.js';
export * from './distributed-bell-trace-bound-planning-artifact-replay.js';
export * from './higher-order-qbm-gibbs-planning-artifact.js';
export * from './higher-order-qbm-gibbs-planning-artifact-replay.js';
export * from './higher-order-qbm-surrogate-admission-artifact.js';
export * from './higher-order-qbm-surrogate-admission-artifact-replay.js';
export * from './css-locality-hierarchy-planning-artifact.js';
export * from './css-locality-hierarchy-planning-artifact-replay.js';
export * from './css-complete-locality-hierarchy-artifact.js';
export * from './css-complete-locality-hierarchy-artifact-replay.js';
export * from './qep-grouped-gradient-planning-artifact.js';
export * from './qep-grouped-gradient-planning-artifact-replay.js';
export * from './qep-dyadic-gradient-planning-artifact.js';
export * from './qep-dyadic-gradient-planning-artifact-replay.js';
export * from './temporal-memory-rank-planning-artifact.js';
export * from './temporal-memory-rank-planning-artifact-replay.js';
export * from './temporal-bilocal-memory-admission-artifact.js';
export * from './temporal-bilocal-memory-admission-artifact-replay.js';
export * from './temporal-memory-weighted-shot-selection-artifact.js';
export * from './temporal-memory-weighted-shot-selection-artifact-replay.js';
export * from './charge-canonical-generator-planning-artifact.js';
export * from './charge-canonical-generator-planning-artifact-replay.js';
export * from './charge-dilation-local-generator-planning-artifact.js';
export * from './charge-dilation-local-generator-planning-artifact-replay.js';
export * from './dynamic-loop-robust-adaptive-deadline-artifact.js';
export * from './dynamic-loop-robust-adaptive-deadline-artifact-replay.js';
export * from './dynamic-loop-mixed-robust-deadline-artifact.js';
export * from './dynamic-loop-mixed-robust-deadline-artifact-replay.js';
export * from './complex-dephasing-cycle-recovery-admission.js';
export * from './complex-dephasing-cycle-recovery-admission-replay.js';
export * from './projective-qpe-adaptive-restart-artifact.js';
export * from './projective-qpe-adaptive-restart-artifact-replay.js';
export * from './monitored-surface-communication-planning-artifact.js';
export * from './monitored-surface-communication-planning-artifact-replay.js';
export * from './monitored-surface-oneway-message-artifact.js';
export * from './monitored-surface-oneway-message-artifact-replay.js';
export * from './dyadic-lexicographic-host-planning-artifact.js';
export * from './dyadic-lexicographic-host-planning-artifact-replay.js';
export * from './assignment-dyadic-host-planning-artifact.js';
export * from './assignment-dyadic-host-planning-artifact-replay.js';
export * from './assignment-dyadic-compiled-host-admission.js';
export * from './assignment-dyadic-compiled-host-admission-replay.js';
export * from './assignment-dyadic-qubo-radius-admission.js';
export * from './assignment-dyadic-qubo-radius-admission-replay.js';
export * from './distributed-readout-multibudget-planning-artifact.js';
export * from './distributed-readout-multibudget-planning-artifact-replay.js';
export * from './distributed-readout-deadline-planning-artifact.js';
export * from './distributed-readout-deadline-planning-artifact-replay.js';
export * from './distributed-readout-weighted-estimator-artifact.js';
export * from './distributed-readout-weighted-estimator-artifact-replay.js';
export * from './distributed-bell-scenario-architecture-admission.js';
export * from './distributed-bell-scenario-architecture-admission-replay.js';
export * from './gkp-weyl-shot-admission-artifact.js';
export * from './gkp-weyl-shot-admission-artifact-replay.js';
export * from './color-code-movable-hunter-risk-artifact.js';
export * from './color-code-movable-hunter-risk-artifact-replay.js';
export * from './color-code-movable-hunter-shot-confidence-artifact.js';
export * from './color-code-movable-hunter-shot-confidence-artifact-replay.js';
export * from './assignment-matched-qubo-ising-radius-admission.js';
export * from './assignment-matched-qubo-ising-radius-admission-replay.js';
export * from './css-distance-proof-admission.js';
export * from './css-distance-proof-admission-replay.js';
export * from './qshell-route-planning-artifact.js';
export * from './qshell-route-planning-artifact-replay.js';
export * from './qshell-trace-planning-artifact.js';
export * from './qshell-trace-planning-artifact-replay.js';
export * from './qshell-phase-route-planning-artifact.js';
export * from './qshell-phase-route-planning-artifact-replay.js';
export * from './qshell-phase-trace-planning-artifact.js';
export * from './qshell-phase-trace-planning-artifact-replay.js';
export * from './css-adaptive-distance-resource-artifact.js';
export * from './css-adaptive-distance-resource-artifact-replay.js';
export * from './css-certified-storage-portfolio.js';
export * from './css-certified-storage-portfolio-replay.js';
export * from './css-mixed-error-erasure-admission.js';
export * from './css-mixed-error-erasure-admission-replay.js';
export * from './css-located-erasure-resource-artifact.js';
export * from './css-located-erasure-resource-artifact-replay.js';
