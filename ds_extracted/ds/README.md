# ⚛️ 量子多Agent开发调度平台

# Quantum Multi-Agent Development & Scheduling Platform

> 🇬🇧 **English version**: [README.en.md](./README.en.md)（图内文字为中文，图注附英文关键词）

![version](https://img.shields.io/badge/version-1.18.0-blue)
[![CI](https://github.com/beijingwahw/quantum-multi-agent-platform/actions/workflows/ci.yml/badge.svg)](https://github.com/beijingwahw/quantum-multi-agent-platform/actions/workflows/ci.yml)
![typescript](https://img.shields.io/badge/TypeScript-5.9%20strict-blue)
![node](https://img.shields.io/badge/node-%3E%3D22-green)
![license](https://img.shields.io/badge/license-MIT-lightgrey)

一个把**真实量子算法**（QAOA / 绝热量子退火 / Born 测量坍缩）作为调度决策引擎的多Agent平台：任务分配被编码为哈密顿量，在约束子空间上**精确演化**——联合调度规模达**等效 80 量子比特**（全空间模拟需 10¹⁵ TB 内存，宇宙尺度不可行），且在 NP-hard 耦合赛道上 **5/5 精确命中最优**（最强经典对手为匈牙利 4/5、耦合感知最强经典 SA 3/5，全 25 实例赛道则为量子 25/25 vs SA 23/25；`npm run bench` 一键复现，v1.11 统一记账勘误见[基准节](#-基准与性能-benchmarks--performance)）。

![架构总览](docs/diagrams/01-architecture.png)

本 README 的全部原理图由仓内脚本 [`docs/diagrams/generate.py`](./docs/diagrams/generate.py) 从**真实工件**（`out/bench/bench-report.json` 机器可读基准报告 + 公开实测数字）渲染，`python docs/diagrams/generate.py` 一键重建。

---

## 📑 目录

- [Frontier research control plane](FRONTIER-RESEARCH.md) | 可证伪理论假设、证据更新与实验优先级

| | 章节 | 看点 |
|---|---|---|
| ✨ | [核心能力](#-核心能力) | 八项能力一览 |
| 🏗️ | [架构总览](#️-架构总览) | 四层架构 |
| ⚛️ | [量子调度核心](#️-量子调度核心) | 管线 · 哈密顿量 · 子空间 · 纤维 · QAOA · 退火 · Born |
| 🔌 | [真 QPU 与执行分级](#-真-qpu-后端与执行分级路由) | D-Wave · Qiskit · FTQC 三态路由 |
| 🧠 | [市场机制研究线](#-市场机制研究线) | 增广 WDP · DSIC · 学习曲线 |
| 📊 | [基准与性能](#-基准与性能) | 量子 5/5 · 匈牙利互证 · 23.5× 并行 |
| 🚀 | [快速开始](#-快速开始) | 十条命令 + 代码示例 |
| 🧪 | [测试与质量](#-测试与质量) | 当前 CI · 六门禁 · 覆盖率棘轮 |
| 📁 | [目录结构](#-目录结构) | 含图集生成器 |
| 🗓️ | [版本演进](#️-版本演进时间线) | v1.0 → v1.18 |
| ⚠️ | [诚实的边界](#️-诚实的边界) | 等效≠真机 · 组合爆炸 · 热路径 |

---

## ✨ 核心能力

| | 能力 |
|---|---|
| ⚛️ | **真实量子物理引擎**：复振幅态矢量、幺正演化（范数恒为 1.000000000000）、QAOA 变分电路、绝热退火、Born 规则测量坍缩 |
| 🌌 | **约束子空间突破**：在合法分配集合（维度 P(n,m)）上精确演化，零罚项、纤维混合器闭式解，等效 80 量子比特 |
| 🔗 | **纠缠 = 物理耦合**：agent 纠缠对进入哈密顿量耦合项，实测可翻转联合最优解 |
| 🏆 | **认证经典基线**：线性赛道与匈牙利算法 O(n³) 逐点一致（独立算法互证）；NP-hard 耦合赛道 5/5 全胜 |
| 🔌 | **真 QPU 后端层**：D-Wave SAPI v3 结构化适配（需显式工作图与逻辑映射）+ IBM Qiskit 程序导出 + 本地精确引擎自动回退 |
| 🧭 | **执行层级路由（v1.11）**：FTQC 资源估算器（qLDPC gross [[144,12,12]]/surface 码目录，显式假设）在提交前判定任务发 NISQ、转 FTQC 等待队列（`FtqcDeferredError` 携带资源画像）或回退经典精确引擎 |
| 🧠 | **市场机制研究线**：CompoundBrain 增长复利大脑（DSIC 定理 + 在线学习曲线校准）、批量 VCG、相变定律 |
| 🔌 | **完整平台能力**：WebSocket 总线（487,448 msgs/s）、DSH 工具/工作流集成、Web 控制台、主动智能规则插件 |

---

## 🏗️ 架构总览

平台分四层：**接口层**（Web 控制台 / SDK / WebSocket 总线）→ **平台层**（事件编排与快照广播）→ **调度核心**（优先级分桶、能力索引、并发背压）→ **量子引擎层**（全空间态矢量与约束子空间两套精确引擎，经典基线作对照，真 QPU 后端可切换）。市场机制研究线与主动智能插件通过 `MarketBrain` 接口接入，是独立的机制研究核心。

![调度管线](docs/diagrams/02-pipeline.png)

如上管线图所示，每一批任务都经历一次完整的「编码 → 演化 → 观测」量子过程——这是本平台与"用量子词汇装饰的经典调度器"的本质区别（对照表见[量子调度核心](#-量子调度核心)节）。

---

## ⚛️ 量子调度核心

### 从隐喻到物理

| 概念 | v1.0（隐喻） | v1.3+（物理实现） |
|---|:---|:---|
| **叠加态** | 随机 `amplitude` 装饰字段 | 全部合法分配共存于 P(n,m) 维希尔伯特空间，复振幅 |
| **演化** | 无（直接加权评分） | 薛定谔方程数值积分：QAOA 变分 / 绝热退火 |
| **坍缩** | `probability` = 分数归一化 | **Born 规则**：P(x) = \|ψ(x)\|²，决策概率是真实量子概率 |
| **纠缠** | 字符串数组（调度无视） | **哈密顿量耦合项** J·x₁x₂，改变基态（最优解） |

### 1. 调度问题 → 物理问题：哈密顿量编码

调度器把「m 个任务分给 n 个 agent」编码为一个对角代价哈密顿量：亲和度矩阵 `w` 进入对角（单点价值），agent 间的纠缠对进入耦合项 `J`（协作增益/冲突惩罚）——耦合项会**移动基态**，即改变最优联合分配，这是被测试钉住的对照面。

![哈密顿量编码](docs/diagrams/03-hamiltonian.png)

无耦合时问题退化为线性分配问题（匈牙利 O(n³) 可精确求解，成为互证面）；有耦合时为 QAP 型 NP-hard——这正是子空间精确演化的主场。

### 2. 约束子空间：为什么「等效 80 量子比特」是可能的

直接模拟 8任务×10agent 需要 2⁸⁰ ≈ 1.2×10²⁴ 维态矢量（约 10¹⁵ TB 内存）；但**合法分配只有 P(n,m) = n!/(n−m)! = 1,814,400 个**——「每任务恰占一个不同 agent」的约束直接长在基上，罚项为零：

![全空间 vs 子空间](docs/diagrams/04-subspace.png)

| | 全空间态矢量 | 约束子空间 |
|---|---|---|
| 希尔伯特维度 | 2^(m·n) | **P(n,m) = n!/(n−m)!** |
| 8任务×10agent | 2⁸⁰ ≈ 1.2×10²⁴ 维（≈10¹⁵ TB，不可行） | **1,814,400 维（≈150 MB，42 秒精确解）** |
| 约束处理 | 二次罚项（能量尺度压缩风险） | **内建于子空间（零罚项）** |
| 混合算符 | X 旋转（逐比特） | **纤维完全图旋转（闭式精确）** |

### 3. 纤维混合器：约束子空间上的闭式幺正

子空间引擎的核心构造：把「移动单个任务的指派」看作图上的邻接算符——固定其余任务后，单任务的自由落点构成**完全图 K_k = J − I**，其矩阵指数有闭式解，于是混合层可以逐纤维**精确**施加、O(dim) 完成、零 Trotter 误差：

![纤维混合器](docs/diagrams/05-fiber.png)

绝热初态取均匀叠加：由 Perron–Frobenius 定理，非负邻接阵的顶本征矢恰为 −ΣA 的基态——初态即初哈密顿量基态，无制备缺口。n = m 时自动切换换位（transposition）混合器。

### 4. QAOA 变分电路与两种角度布局

全空间引擎实现交替层 QAOA（代价层 `e^{−iγC}` × 混合层，p 层，坐标下降离线优化角度）；v1.10 引入 **ma-QAOA**（逐算子变分角）：

![QAOA 电路与角度布局](docs/diagrams/06-qaoa.png)

**支配性是构造性定理，不是经验观察**：multi 模式以 layer 最优角的展开态为种子（末态逐位相同），种子化坐标下降只接受严格改进 ⇒ 同一变分目标下 ⟨E⟩_multi ≤ ⟨E⟩_layer 恒成立。子空间变分 regime 实测增益显著（下图），全空间坍缩读数已饱和——如实不宣称收益，定理保证的支配依旧成立：

![ma-QAOA 构造性支配](docs/diagrams/13-ma-qaoa.png)

另支持 **CVaR 分位数目标**（`cvarAlpha`，v1.9）：只优化"最好的那 α 概率质量"，按能量升序预排序的**精确态矢量 CVaR**（无 shot 采样噪声）；在坍缩已近饱和的读数上 CVaR 有害——不宣称（`tests/cvar-qaoa.test.ts` 钉住）。

对于同一问题的可验证深度增长，`qaoaSolve` 和 `qaoaSolveSubspace` 可接收 `initialLayerAngles`（布局 `[γ₁…γₚ, β₁…βₚ]`）。例如使用 `transferLayerAngles(parent.angles!, p, 'identity-append')` 将父电路的角度作为下一层的种子，新增的零角层保持理想父电路不变。`maxOptimizationEvaluations` 是 layer 与 multi 全部重启共享的目标函数求值硬上限；可选 `optimizationBudget` 报告分别记录两部分调用数，达到预算时保留已接受的最佳角度（不能据此宣称收敛）。若没有剩余预算，multi 只返回等价的 layer 展开态。该上限不含最终的态重建及测量，也不等同于物理 QPU 调用或量子优势证据。

更多原始论文、实验前提与可复验边界见 [FRONTIER-RESEARCH.md](FRONTIER-RESEARCH.md)，包括有符号重建采样成本、质量约束的分布式调度和小型 CSS 码对角逻辑门证书。

### 5. 绝热退火：慢过临界点，基态全程跟随

子空间默认算法是绝热演化：H(s) = (1−s)·(−ΣA) + s·C 在离散 s 网格上数值积分（默认 τ=20、steps=150），代价相位走复乘递推、纤维旋转闭式施加——**每一步都是精确幺正**：

![绝热退火](docs/diagrams/07-annealing.png)

### 6. Born 坍缩：概率就是振幅的模方

演化的终点是一次真实的量子观测：末态振幅按 Born 规则坍缩为决策概率，调度器的 `decision.probability` 是**真实量子概率**而非分数归一化；top-K 候选用线性选择（O(dim)）取代全量排序：

![Born 坍缩](docs/diagrams/08-born.png)

### 批量调度时序

```mermaid
sequenceDiagram
    participant U as 用户 / 控制台
    participant S as QuantumScheduler
    participant Q as 子空间引擎 SubspaceEngine
    participant Ag as Agents

    U->>S: submitTask() × N（autoSchedule: false）
    Note over S: 任务按优先级挂起
    U->>S: scheduleBatchQuantum()
    S->>Q: buildBatchProblem()<br/>w = 优先级×亲和度, J = 纠缠耦合
    Q->>Q: buildSubspaceModel()<br/>枚举 P(n,m) ≤ subspaceCap（调度缺省 2²⁰；引擎自身缺省 2²¹）个合法分配
    Q->>Q: 均匀叠加 → 绝热演化(τ=20/150步) → 测量
    Q-->>S: assignment[] + Born 概率 + optimalityRatio
    S->>Ag: applyAssignmentDecision()
    Ag-->>U: task_scheduled 事件 × N
    S-->>U: QuantumBatchReport{dimension, equivalentQubits,<br/>optimality, entanglementCouplings}
```

---

## 🔌 真 QPU 后端与执行分级路由

量子核心是薛定谔方程的**经典精确模拟**；`toIsing()` 导出的 (h, J) 可直接提交真实量子退火机，届时同一问题无需改代码即可换执行位置。真机采样经**三道闸门**（合法性校验 · 噪声过滤 · 最优率对照）后才进调度器：

- **D-Wave Leap（REST）**：凭据由 `DWAVE_API_TOKEN` 提供。显式构造 `DWaveBackend({ structuredTarget: { topology, logicalToPhysical } })`，其中 topology 为目标求解器实际返回的 name、graph_id、物理变量总数与有序 qubits/couplers（对应 `SapiQpTopology` 字段），逻辑变量需直嵌到工作图；注册该后端或显式传入调度器。当前结构化路径符合官方 qp v3 文档和本地模拟验证，尚未在此项目中进行实际远端验证。只有 token 不会自动把 legacy adapter 认作物理硬件；默认仍为本地精确引擎，官方地址没有结构化配置时拒绝发送旧格式。官方混合求解器可显式使用 `SapiHybridBqmBackend({ solverName, timeLimitSeconds })`，按 multipart/ref 协议上传 SPIN 模型；通过配置的时间预算而非 numReads 控制，混合计算结果不自动声明量子硬件贡献。需要多物理比特链时可显式构造 `MinorEmbeddedDWaveBackend`，使用已验证的工作图、链、链惩罚与系数范围。断链样本拒绝但保留原始 reads 分母。以上路径均经本地协议验证，尚未实际远端执行。
- **IBM Qiskit 导出**：`toQiskitProgram()` 产出可运行的 Qiskit 程序（内嵌本仓训练好的 QAOA 角度）。
- **FTQC 执行分级（v1.11）**：提交前先过资源估算器——每个数字都带来源与假设注释，三态路由本身由 14 个测试钉住：

![执行分级路由](docs/diagrams/15-execution-tier.png)

---

## 🧠 市场机制研究线

与量子核心并行的研究主线：把任务分配建模为**智力资本市场**——每个分配同时是消费决策（当期净价值）与投资决策（学习资本的增长影子价值 g）。结算流在线校准学习曲线 q̂(k)，增广 WDP 求解，Clarke pivot 支付保证 DSIC：

![市场机制闭环](docs/diagrams/14-market.png)

**关键实测结论**（真实 glm-4-flash，n=2112）：

| 发现 | 数据 |
|---|---|
| 隐性技能随案例积累上升 | q: 0.458 → 0.747（**+0.289**，α≈0.58，β≈0.09，z=2.77） |
| 污染案例库是负资本 | q 坍缩至 0.129（增益 −0.704） |
| 培训 vs 雇佣存在封闭相变口袋 | L1–L4 闭式定律 + Buckingham π 普适标度 |

---

## 📊 基准与性能

> 🧪 **v1.11 起可复现**：`npm run bench` 一条命令重跑全部对照（50 实例 × 7 求解器，`npm run bench:regenerate` 从公开种子重建实例族），机器可读报告输出到 `out/bench/bench-report.{json,md}`。下节图表即由该报告渲染；**裁判永远是穷举枚举，双方计同一本账**。

### 1️⃣ 子空间规模阶梯

等效 30 → 80 量子比特，四档退火最优率全部 **100.0%**（穷举裁判）：

![规模阶梯](docs/diagrams/09-ladder.png)

| 实例 | 等效量子比特 | 全空间维度 | 子空间维度 | 构建 | 退火 | 贪心差距 | **退火最优率** |
|---|---|---|---|---|---|---|---|
| 5×6 | 30 | 2³⁰ | 720 | 4 ms | 9 ms | 14.1% | **100.0%** |
| 6×8 | 48 | 2⁴⁸ | 20,160 | 49 ms | 296 ms | 16.5% | **100.0%** |
| 7×9 | 63 | 2⁶³ | 181,440 | 575 ms | 2.9 s | 5.2% | **100.0%** |
| 8×10 | 80 | 2⁸⁰ ≈ 1.2×10²⁴ | 1,814,400 | 8.7 s | 32.6 s | 6.7% | **100.0%** |

### 2️⃣ 线性赛道：量子 × 匈牙利 逐点一致（独立算法互证）

25 个无耦合实例（含 6×8）上，量子子空间引擎与匈牙利 O(n³) **双双 25/25 逐点命中最优**——两种完全独立的算法落在同一条对角线上：

![线性赛道](docs/diagrams/10-bench-linear.png)

### 3️⃣ 耦合赛道：NP-hard 上量子 5/5 全胜

纠缠耦合使问题成为 QAP 型 NP-hard（6×8 × 5 公开种子，统一记账）：

![耦合赛道](docs/diagrams/11-bench-nphard.png)

| 方法 | 命中最优 |
|---|---|
| 贪心 Greedy | 2/5 |
| 局部搜索 Local search | 2/5 |
| 匈牙利 Hungarian（线性分配松弛） | 4/5 |
| 模拟退火 Simulated annealing | 3/5 |
| **量子子空间 Quantum subspace** | **5/5** ✅ |

> ⚠️ **勘误（v1.11，由 QuantumSched-Bench 定罪）**：本表早期版本载"贪心 0/5、局部搜索 0/5"——那是示例脚本给经典侧只记**不含耦合加成的半账**、却对照含耦合的最优所致的记账 Artifact；统一记账下经典侧实为 2/5。量子侧 5/5 与线性侧逐点一致原样复现，胜负结论不变，差距数字如实修正。R12 复核再勘误：同家族最强经典实为匈牙利（线性分配松弛）4/5 而非 SA 3/5，上表已补行；全 25 实例赛道最强经典为 SA 23/25、量子 25/25。

### 4️⃣ 确定性并行演化（v1.6）

量子管线全部三阶段（构建→演化→坍缩）重写并跨核并行：纤维尺寸查表消除逐纤维三角函数（8×10 实例曾需 29 亿次 `Math.cos/sin`）、退火代价相位复乘递推、构建期字典序单调键 + 二分查找、坍缩 top-K 线性选择（~500×）。大维度经 `worker_threads + SharedArrayBuffer + Atomics` 屏障多线程执行——**并行 = 确定性**，与串行路径共享同一份内核源码，结果逐位一致（测试逐位断言钉死）：

![确定性并行](docs/diagrams/12-parallel.png)

同机同状态实测（8×10，1,814,400 维，i9-12900H，20 逻辑核）：

| 管线阶段 | v1.5 | v1.6 | 提升 |
|---|---|---|---|
| 演化（串行内核） | 285.8 s* | 56.2 s | **5.1×** |
| 演化（16 线程） | — | 12.2 s | **23.5×** |
| 构建（DFS+能量+纤维组） | 14.5 s | 2.9 s | **5.0×**（纤维组八组并行，逐位一致） |
| 坍缩 top-K 候选 | ~6.7 s | ~0.01 s | **~500×** |

\* 同场对比基准（同一进程内逐字复刻优化前内核）；绝对时间随热状态浮动，**相对倍数**是稳定口径。并行失败自动回退串行；开关：`QUANTUM_WORKERS=<n>` / `QUANTUM_DISABLE_PARALLEL=1`。

### 5️⃣ 平台热路径性能（经典 hybrid 模式）

`npm run performance` 一键复现（实测环境 Node.js v24 / Windows / 2026-08；绝对吞吐随机器与热状态浮动，相对优化倍数是稳定口径）：

![热路径性能](docs/diagrams/17-hotpath.png)

| 指标 | 吞吐 | 优化倍数 |
|---|---|---|
| Agent 注册 | 28,500 ops/s | 4.7× |
| 调度吞吐（200 Agent 并发） | 2,702 ops/s | **83×** |
| 通信总线 | 487,448 msgs/s | 4.3× |
| DSH 集成 | 4,791 ops/s | 3.2× |

---

## 🚀 快速开始

开发复验建议使用 Node.js 24（CI 同时验证 Node 22/24）；运行时 engines 声明并非开发依赖的最低版本保证。使用提交对应锁文件及 `npm ci`。最近已完成的 [d01001e CI 验收](https://github.com/beijingwahw/quantum-multi-agent-platform/actions/runs/52486316704) 的 Ubuntu/Node 24 覆盖率为 98.48%，插桩测试 2,905 通过、3 跳过；该数字不等同于 `npm test` 总数。当前分支结果以其 CI 为准。

```bash
git clone https://github.com/beijingwahw/quantum-multi-agent-platform.git
cd quantum-multi-agent-platform/ds_extracted/ds
npm ci

npm test                # 完整测试，计数以当前输出为准
npm run typecheck       # 全仓类型检查（strict + noUncheckedIndexedAccess）
npm run lint            # ESLint（typescript-eslint 推荐规则集）
npm run example:basic   # 基础用法全链路（平台启停/调度/DSH 工具调用）
npm run example:advanced # 高级工作流（纠缠/依赖/批量调度）
npm run example:quantum # 量子突破基准（7 部分）
npm run example:qpu     # QPU 接口示例（默认离线；实机需显式 --live 和工作图 JSON）
npm run example:qpu -- --link-smoke # 独立 1×2 工作边编码烟测（无真实请求）
# 提供 DWAVE_STRUCTURED_TARGET_FILE 后可用 --check-direct 离线检查 3×5 的 K5 必要条件
npm run bench           # QuantumSched-Bench 全量对照（50 实例 × 7 求解器）
npm run dev             # 启动平台（WS :8080，watch 模式）
```

> 端口口径（06#6）：架构图与 `npm run dev` 的 :8080 是**平台默认端口**；示例统一用 `port: 0`（系统分配临时端口），从根上杜绝与运行中的 dev 平台或彼此并行重跑的端口冲突。两套口径都是配置项，不是硬编码约定。

### 批量联合量子调度

```typescript
import { QuantumScheduler } from './src/index.js';

const scheduler = new QuantumScheduler({
  scheduling: {
    quantumAlgorithm: 'quantum-annealing', // 或 'quantum-qaoa' | 'hybrid'（默认经典）
    autoSchedule: false,                   // 攒任务做联合调度 | batch mode
    quantum: { subspaceCap: 1 << 20, anneal: { tau: 20, steps: 150 } }
  }
});

scheduler.registerAgent({ id: 'a1', name: 'Dev-1', type: 'developer',
  capabilities: ['typescript'], state: 'idle', load: 0,
  position: { x: 0, y: 0, z: 0 }, quantumEntanglement: ['a2'], lastHeartbeat: new Date() });
// ... 注册更多 agent，提交多个任务 ...

const report = scheduler.scheduleBatchQuantum();
console.log(report.representation);        // 'subspace'
console.log(report.subspace);              // { dimension: P(n,m), equivalentQubits }
console.log(report.optimality);            // { achieved, optimal, ratio } 精确对照
console.log(report.assignments.map(a => `${a.taskName} → ${a.agentId} (p=${a.probability})`));
```

单任务模式（`autoSchedule: true`）下每次决策走"叠加 → 演化 → Born 坍缩"；默认 `hybrid` 路径与经典行为完全一致（零回归）。

---

## 🧪 测试与质量

**v1.18 历史快照：1297 用例 · 0 失败 · 113 个测试文件 / 397 个套件**（性能灵敏度用例按测量环境守卫自跳过，跳过数随机器负载浮动）；六道门禁全绿，覆盖率棘轮只升不降：

![质量门禁体系](docs/diagrams/16-quality.png)

| 套件 | 用例 | 覆盖 |
|---|---|---|
| `quantum-optimizer.test.ts` | 20 | 解析振幅 · 幺正性 · Born 分布 · Ising 导出逐点一致 |
| `subspace-optimizer.test.ts` | 10 | 维度 = P(n,m) · 纤维可逆性(机器精度) · 双引擎交叉验证 |
| `subspace-parallel.test.ts` | 5 | **并行=串行逐位一致** · 序列化完整性 |
| `subspace-parallel-trajectory.test.ts` | 2 | 异步/同步轨迹一致 · 跨运行确定性 |
| `subspace-parallel-lifecycle.test.ts` | 7 | deadline/cancel/Worker回收 · 大维度最优 · 禁用回退 |
| `classical-baselines.test.ts` | 5 | **量子×匈牙利逐点一致** · 多轮调度 · 超维回退 |
| `qpu-backend.test.ts` | 12 | D-Wave 客户端**真实 HTTP 往返**(stub) · 双格式解析 · 轮询 · 调度器异步入口 |
| qiskit-selfcheck · qpu-crossval-smoke | 8 | Qiskit 导出自检 · QPU 跨验证冒烟 |
| CVaR / ma-QAOA（v1.9/v1.10） | 22 | CVaR 数学性质 · ma-QAOA 支配定理 · 位级等价 |
| execution-tier（v1.11 FTQC） | 14 | 资源估算数值内核 · 三态路由 · 接缝行为 |
| twin-convergence（v1.12 单源化） | 13 | 孪生收敛对拍 · 引擎级位同构回放 · 独立算法互证 |
| `security-hardening.test.ts` | 24 | 命令注入 · 沙箱逃逸 · 原型污染 · 引擎回归 · junction 穿越 |
| 调度/管理/通信/平台/控制台 | 48 | 平台全链路回归 · 控制台协议端到端（R10 拆分后委托不变式钉板） |
| DSH / 主动智能 | 36 | DSH 集成 · 插件全量 + 冒烟 · 容量边界（05#16） |
| 市场机制（CompoundBrain/VCG/增长市场/相变） | 87 | DSIC · 校准 · 定律验证 · 模拟器分离（08#11）· 守恒不变量（05#7） |
| 回归/质量波（regression·wave1-3·quality·golden·audit·coverage·utils·docs·scripts） | 339 | 回归钉板 · 黄金契约 · 属性测试 · 标注审计 · 工具域负对照 · R10 情报/总线/QPU 回归（intelligence-bus-r10 18 · qpu-r10 9） · R12 并发余量/守卫回归（r12-scheduler-concurrency 3） |
| tests/ 子目录（bench·mutation·sched-bench） | 46 | 基准诚实性 · 变异杀死 · 基准错误面负对照 |
| R13 位级同一优化钉（r13-kernel/market/bus-qpu/infra/testnet-gaps） | 54 | 状态矢量复用/路由索引/环形窗口/记忆化的失效路径 · 双引擎指纹往返 · 位级对拍参考实现 |
| R14 调度/机制/优化器创新（r14a/d/i/j） | 121 | 纠缠批组成零遗憾性质 · 位势流对拍 SPFA 150 实例 · 参数移位精确梯度 · 自然梯度 FS 度规 · 保留价 VCG DSIC · 影子价格准入 LP 对偶证书 |
| R14 QPU/智能创新（r14b/c） | 67 | 跨后端共识 tau-b/Wilson/TVD · 读出 MAP 缓解闭式 · Beta 数值内核解析锚 · 贝叶斯雇佣三策略 · 能力策略 default-deny |
| R15 缺陷清偿（r15p1/p2，红测先行） | 24 | dwave 超时预算共享·occurrences 垃圾具名拒绝 · 总线未知帧熔断·连接封顶入 security 账 · complete_task 严格布尔 · benchmark 种子化 RNG · min-cost-flow 增量陷阱具名拒绝 |
| R16 ECCM（r16，两值谱单余弦定理） | 21 | 定理钉 ≤1e-12 · 闭式全局极小 vs 稠密 argmin ≤1e-9 · 双轴对拍 11/12 实例质量≤CD 且评估数 −99~−326 · 帕累托点四构形钉死 · 负对照 11 组 |
| R17 严格正向升格（r17a-d：位势流 SPFA 平价·准入精确拒绝·批组成零成本路径·Hedge 组合） | 51 | 单解墙钟 9/9 CI 含 1.0（旧 +122%）· 增量收益 4.93× 重测 · 拒绝证书四元构造性零错 · 无耦合 O(T+E+P) 零搜索 · 后悔界 ln3/η+ηT/2 三对抗流验证（一流反超 +50） |
| R18 创新波批 1（r18a-d：影子价格割线·挂起可达性·噪声感知选择器·对易 FT·SPRT 门·证据门控探索·γ 谱买断） | 111 | 分段仿射 3 评估命中定理 · T1 零错杀可达性刻画 · 保持率闭式＋Beta 精确优势概率 · Kőnig 精确构造达 Δ(G⁺) 下界 · 截断混合 SPRT Ⅰ 类误差 ≤α/(1−β) · 探索预算 ≤e₀√(N+κ₀+1) 望远镜证书 · γ 段三角多项式买断（N=2M+1 DFT 精确恢复＋Lipschitz 夹逼证书） |
| R18 接线与背压（r18i/j：λ 割线生产接线·挂起早失败·总线分级降质） | 27 | secant 路径评估数 −89%（福利逐位一致） · unsatisfiable 提前失败终态与等满 TTL 逐任务相同 · 滞回分级状态机（降级永不静默，缺省字节不变） |
| R19 第三轮创新波·平台（r19q/r/s/t：γβ 联合交替精修器·非均匀采样买断·联合后验 sd·序贯雇佣审计·最小授权推导·执行层级双画像·Misra-Gries 分解·倒排索引化＋增量三分律） | 126 | 交替序列单调不增＋ε-联合不动点（不夸大联合极小） · K=2R+1 非均匀设计矩阵可逆（贪心最大体积选点，7 vs 405 点域扩张） · σ_joint Lipschitz 证书＋预算望远镜（对拍 1e-12） · 族误差 MC 0.0430≤0.0510＋虚报检出 0.970 · 最小授权三定理（越权走私定罪） · 决策面逐字节冻结＋FT 双账并列 · 一般图 gap∈{0,1}（6 顶点全图普查 First-Fit 反例 507 例分离） · 桶判定输出位同构＋探针 2400→20 精确计数 |
| **全套** | **1297** | **113 个测试文件 / 397 个套件 · 0 失败** |

（表内计数为文档对账时点一次绿色全量运行的快照；以 `npm test` 实时输出为准。）

**本地全门禁与断点恢复（不替代远端 CI）。** 在同一干净 Git 提交上：

```bash
npm run verify:complete-local -- 4 ../qma-local-evidence --max-phases=2
npm run verify:complete-local -- 4 ../qma-local-evidence --resume --max-phases=1
npm run verify:complete-local -- 4 ../qma-local-evidence --resume
npm run verify:complete-local-evidence -- ../qma-local-evidence <exact-commit-sha>
```

阶段上限仅用于主动暂停。恢复时校验原始计划、同一干净提交、已完成阶段的退出状态和日志 SHA-256；已记录失败不能重试，未完成阶段重新执行并保留中断日志。只有全部七阶段成功才产生完整成功摘要和证据 manifest；覆盖率、正确性分片及专门长测试仍独立回放。暂停状态不是成功记录。证据链是本地完整性校验，不是签名或远端 CI 证明。 干净提交的覆盖率阶段还逐个保存已经完成的计时和 instrumented 分组的原始日志、V8 数据摘要及原始测试计划；恢复只重跑未完成分组，已记录的失败不得重试，采集失败的全新尝试仍必须重新运行全部 instrumented 分组。

```bash
npm run build     # TypeScript 严格模式 + noUncheckedIndexedAccess，0 错误
npm run typecheck # src+tests+examples 全仓类型检查
npm run lint      # ESLint 0 错误（类型感知 strict 集：no-floating-promises/
                  #   no-unnecessary-condition/prefer-nullish-coalescing/
                  #   no-base-to-string/no-unsafe-* 等 18 条抓 bug 规则）
npm run coverage  # V8→Istanbul 覆盖率，含 92/82/92/92 防回归门槛
npm run knip      # 死代码/未用导出/未用依赖（唯一既定发现：index.ts 的同名 named+default 双导出，为兼容 import X from 的刻意 API）
npm test          # 完整测试，计数以当前输出为准
npm run format    # Prettier 统一格式
```

**质量纪律（v1.7 起，逐版本棘轮）**：typescript-eslint recommendedTypeChecked 基座 + 精选严格规则（v1.7 修复 117 项源码违规）；v1.12 质量交付波完成错误面收敛（PlatformError 层级，现 15 类）、单源化孪生收敛（四组、位同构对拍先行）、11 处静默垃圾路径守卫、21 处文档对账。运行时依赖收敛为 `ws` 一项（uuid 以原生 `crypto.randomUUID()` 取代，0 供应链告警）。

### 🔐 安全基线

工具面与控制台协议按不可信输入处理：

- **命令执行闸门**：程序白名单默认仅 tsc/git/ls/echo；解释器与包管理器等价于任意代码执行，须 `configureCommandPolicy()` 显式授权；`-e`/`--eval` 内联代码恒拒绝；引号外 shell 元字符一律拒绝；无 shell 数组直呼（Windows 借道 cmd 时 `/s`+verbatim 引用协议）；超时强制整树终止；`workdir` 须在白名单根内。
- **文件系统沙箱**：所有路径在真实路径（解引用符号链接，含悬空）上强制解析到沙箱根内；绝对路径、`../` 逃逸与符号链接逃逸直接拒绝。
- **总线鉴权与网络边界**：配置 `communication.authToken` 后全部流量路径须先 `authenticate`（SHA-256 后 `timingSafeEqual` 常数时间比较），已认证连接不得冒用他人 `sourceAgentId`；未配置时总线默认绑定 127.0.0.1；另有 maxConnections（默认 256）、4MB 慢消费者背压、单帧 maxMessageSize（默认 1MB）三层资源防线。
- **配置净化**：`deepMerge` 拒绝 `__proto__`/`constructor`/`prototype` 键。
- **QPU 凭据**：D-Wave endpoint 强制 https（本机调试除外），令牌从不落日志。

### 🎨 原理图集与复现

本 README 的 18 张原理图全部由 [`docs/diagrams/generate.py`](./docs/diagrams/generate.py) 渲染：

```bash
python docs/diagrams/generate.py   # 重建全部 18 张 PNG（需 matplotlib，中文用微软雅黑）
```

数据来源：`out/bench/bench-report.json`（`npm run bench` 产物）+ README/QUANTUM-SCHEDULING.md 公开实测数字；生成器自带三项机器自检（缺字警告零容忍、框内文本溢出零容忍、文本/框碰撞与越界零容忍），物理示意图（退火能级/Born/纤维）按公式解析绘制并在图题标注「示意」。

---

## 📁 目录结构

```
├── src/
│   ├── core/
│   │   ├── quantum-optimizer.ts      # ⚛️ v1.1 全空间量子引擎（QAOA/退火/Ising）
│   │   ├── subspace-optimizer.ts     # 🌌 v1.2 约束子空间引擎（纤维闭式混合器）
│   │   ├── fiber-kernel.ts           # ⚡ v1.6 纯内核（串行/并行同一份源码）
│   │   ├── subspace-parallel.ts      # ⚡ v1.6 确定性并行演化（Worker+Atomics）
│   │   ├── classical-baselines.ts    # 🏆 v1.3 匈牙利 + 局部搜索基线
│   │   ├── qpu/                      # 🔌 v1.4 真 QPU 后端 + v1.11 FTQC 执行分级
│   │   │   └── （dwave/qiskit/execution-tier/ft-estimate 等）
│   │   ├── quantum-scheduler.ts      # 调度器（单任务坍缩 + 批量联合 + 多轮）
│   │   ├── agent-manager.ts          # Agent 生命周期 · 纠缠网络 · 健康检查
│   │   ├── compound-brain.ts         # 🧠 增长复利大脑（DSIC）
│   │   ├── batch-vcg-scheduler.ts    # 批量 VCG 三层机制
│   │   └── growth-market-scheduler.ts# 增长市场调度器
│   │       （core/ 另含 constants/solver-common/min-cost-flow/
│   │         market-estimation/task-lifecycle）
│   ├── communication/quantum-bus.ts  # WebSocket 通信总线
│   ├── dsh/dsh-integration.ts        # DeepSeek Harness 集成
│   ├── proactive-intelligence/       # 主动智能规则引擎（三层）
│   └── types/ · tools/ · utils/ · performance/ · bench/
├── tests/                            # 测试套件（以当前 CI 输出为准）
├── docs/diagrams/                    # 🎨 README 原理图集 + generate.py 生成器
├── examples/
│   ├── quantum-breakthrough-benchmark.ts  # 量子基准（7 部分）
│   └── *-benchmark.ts                      # 市场机制基准
├── experiments/                      # 真实 LLM 实验（学习曲线/相变标定）
│   （仓外同级 ../_x1_bench/ 存 01#18 A/B/C 交错基准残骸：HEAD 基线副本
│     对照本仓 src 求解热路径，node --import tsx bench-ab.ts 运行）
├── web-console/index.html            # 单文件可视化控制台
├── QUANTUM-SCHEDULING.md             # 量子核心完整文档
└── PROJECT_SUMMARY.md                # 项目总结
```

---

## 🗓️ 版本演进时间线

![版本时间线](docs/diagrams/18-timeline.png)

- **v1.0 平台基座**——经典启发式调度 + 83× 性能优化
- **v1.1 真实量子物理**——复振幅态矢量 · QAOA · 绝热退火 · Born 坍缩 · 纠缠入哈密顿量
- **v1.2 约束子空间**——纤维闭式混合器 · 零罚项 · 等效 80 量子比特 · 100% 最优
- **v1.3 认证基线**——匈牙利逐点互证 · NP-hard 5/5
- **v1.4 真 QPU 后端**——D-Wave · Qiskit · 三道闸门
- **v1.5–v1.7 全量质量跃迁**——注入免疫内核 · noUncheckedIndexedAccess 清零 · 类型感知 lint · 覆盖率/死代码门禁
- **v1.6 确定性并行**——演化 23.5× · 逐位一致
- **v1.9/v1.10 CVaR + ma-QAOA**——分位数目标 · 构造性支配（定理级）
- **v1.11 QuantumSched-Bench + FTQC 分级**——可复现基准 · 执行层级路由
- **v1.12 质量交付波**——错误面收敛 · 单源化孪生收敛 · 静默垃圾守卫 · 文档对账 · 本图集
- **v1.13 创新波**——11 个 opt-in 新模块（纠缠批组成 · 位势增量流 · 影子价格准入 · 参数移位/自然梯度 · 保留价 VCG · 跨后端共识 · 读出缓解 · 贝叶斯雇佣 · 能力策略），默认路径字节不变
- **v1.14 缺陷清偿波**——七项登记缺陷红测修复（dwave 超时预算 2×/occurrences 静默回退 · 总线未知帧熔断/连接封顶计数 · complete_task 严格口径 · benchmark 种子化 · min-cost-flow 增量陷阱具名拒绝）＋文档双披露
- **v1.15 ECCM**——两值谱混合器的单余弦定理：三点定弦、闭式全局极小、零步长超参（Rotosolve 面的仓内精确化）；4×5 基准族 11/12 实例对坐标下降**双轴同时占优**（质量≤CD 且评估数 −99~−326），帕累托点如实入账
- **v1.16 严格正向升格**——四个「条件性正向」的代价面逐一消除：位势流引擎 SPFA 化（单解墙钟 9/9 CI 含 1.0，旧 +122%）、准入拒绝 exact 反事实验证（证书四元构造性零错）、批组成无耦合 O(T+E+P) 快速路径、Hedge 策略组合（对所携任意固定策略的后悔界保证，一流反超 +50）
- **v1.17 第二轮创新波**——7 个 opt-in 新模块＋2 处 opt-in 接线：影子价格 λ 分段仿射割线（3 评估命中定理）、挂起任务可达性三分类（零错杀刻画）、噪声感知后端选择器（保持率闭式＋Beta 精确优势概率）、对易性感知 FT 并行画像（Kőnig 精确构造达匹配下界）、混合 SPRT 序贯校准门（截断族 Ⅰ 类误差界）、证据门控探索反馈环（预算望远镜证书）、γ 段谱差三角多项式买断（parameter-shift/ECCM 域外冻结段的精确面）；λ 割线生产接线（评估数 −89% 福利逐位一致）与总线分级降质背压（滞回分级、降级永不静默），默认路径全部字节不变
- **v1.18 第三轮创新波**——平台设计稿清偿 8 项 opt-in（γβ 联合交替精修器·非均匀贪心采样买断（收窄不可公度拒绝域）·联合后验 sd 探索系数·逐能力序贯雇佣审计·DSH 最小授权格论推导·执行层级 FT 双画像·Misra-Gries 分解（一般图 gap∈{0,1}）·能力倒排索引化＋增量维护三分律），研究仓 7 仓 9 定理（qram 回本闭式·nonstoq 提升定理·ent-clearing GHZ 三联·binding-price 楔损定律·depreciation Q(√2) 证书·retro 凸论证·choice 收费几何律＋Haar 面·ent-sched 守恒不敏感性），默认路径字节不变

---

## ⚠️ 诚实的边界

1. 量子核心是薛定谔方程的**经典精确模拟**，不是真 QPU；`toIsing()` 导出的 (h,J) 可直接提交真实量子退火机，届时同一问题无需改代码即可换执行位置。
2. 子空间维度仍组合增长 P(n,m)，调度器批量路径默认上限 2²⁰（SCHEDULER_SUBSPACE_CAP，≈150MB 内存；`config.subspaceCap` 可覆盖；引擎全局缺省为 2²¹=SUBSPACE_DIMENSION_CAP，constants.ts 双常量口径）；8×10 规模为**决策质量模式**而非热路径——v1.6 内核使其演化提速 23.5×（同机同状态，16 线程并行，与串行逐位一致），绝对耗时随机器核数与热状态浮动。
3. 高吞吐热路径（>10³ tasks/s）仍走经典 `hybrid` 启发式。
4. 所有最优率/概率均为末态真实观测量；耦合赛道的最优对照来自子空间枚举（≤2²¹ 维时精确），不做外推。
5. 本 README 图集中的退火能级、Born 分布与纤维结构为**按公式解析绘制的示意图**（图题已标注）；一切实测数字以命令产物为准（`npm test` / `npm run bench` / `npm run performance`）。
6. 多轮/分块批量调度下，被切到不同轮/分块的**跨轮任务对的纠缠耦合项不进入任何单轮哈密顿量**（优先级切片的结构性丢弃）；opt-in 的纠缠感知组批恢复面是 `composeBatches`（`src/core/entanglement-batch-composer.ts`，R14 交付，对基线切片零遗憾）。

---

## 📄 许可

MIT © Quantum Agent Team
