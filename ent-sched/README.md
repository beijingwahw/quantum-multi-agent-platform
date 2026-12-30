# ent-sched — 分布式纠缠调度原型（未来技术版图 #3）

**把"多智能体"变成"多量子处理器"：调度器直接调度纠缠资源。**

跨 QPU 量子网络的任务分配原型：量子中继 + 纠缠分发世界里，链路尝试带宽、
量子存储器占用、交换时机与纯化阶梯全部由调度器仲裁。TypeScript 严格模式、
零运行时依赖、NodeNext、node:test；`npm run repro` 一条命令全量重建本
README 引用的所有数字。

## 核心结果（全部可由 `npm run repro` 重建）

1. **物理层裁判互证**：交换（Bell 标签 XOR 卷积）、BBPSSW 纯化（twirl 协议，
   含成功概率）、存储退极化（替换信道）全部与独立 4 量子比特密度矩阵电路
   模拟逐点一致（随机网格，最大偏差 ~1e-15；`out/exp1-physics.md`）。
   两个机器锁定的常数：纯化改进阈值 **恰为纠缠阈值 F = 1/2**（1e-10），
   Werner 单向密钥分数阈值 **F\* = 0.810710**。
2. **引擎 vs 精确 DTMC**：2 链路中继链（非对称 p，M=1）在无噪声 4 态与
   T₂/截止 49 态年龄链两种配置下，交付率与平均保真度均与精确平稳分布吻合
   （`out/exp2-chain.md` A 表）。
3. **截止策略**：4 跳链 T₂=300、截止=6 使坏交付占比 0.436 → 0.086，
   且好交付反升 ~14%（截止释放的槽位让新鲜对更快积累）。
   另一实测发现：**无释放机制的 swap-asap 会冻结死锁**（6 跳 T₂=400，
   陈旧重叠段占满锚点后 attempts 永久停止；低 qSwap 时交换失败反而充
   当清道夫）——释放/丢弃是一等调度原语，不是可选装饰。v0.2 普查
   （exp2-D）：冻结家族在 **hops=6 ∧ slots=2 ∧ qSwap≥0.8** 精确出现
   （3/3 种子），加释放原语（截止=10）后全部解冻、goodput 恢复
   0.24–0.42/轮——机器验证的普适解冻。
4. **多 QPU 调度（六节点梯形网，三路并发 EPR 需求）**：
   - 良性区间（T₂=∞）：swap-asap 吞吐最高（1.358/轮）——急切合并在该
     区间免费，如实报告。
   - **严格 QoS 区间（F₀=0.97, fMin=0.975）：ERS 0.670/轮（F̄=0.979），
     三个基线全部为 0**——纯化调度把其他策略结构性无法交付的 QoS 变成
     可交付（`out/exp3-network.md` C 表）。
     > **2026-11-01 勘误**：`src/net/policies.ts` 的融合配对比较器含析取分支
     > `fSeg < action.fSeg`，允许 fHi 更大的配对凭更低段保真度赢得融合，违反
     > §6"改进配对里 fHi 最小的先融合"定律。修复后 exp3（ers 行）、exp4-A
     > （slots≥4 行）、exp6-S2 表格数字小幅移动（例：本条 ERS 0.666→0.670/轮），
     > 全部结论与硬壁（slots=2/3 零交付、0.9497 饱和墙、基线为 0）不变，
     > out/ 报告已按 `npm run repro` 重建。
5. **纯化阶梯的硬件下限**：F₀=0.85 → fMin=0.95 的 2⁴ 阶梯需要 **≥4
   存储槽/链路**；slots=3 时混合阶梯饱和于 0.9497 < 0.95，交付为零——
   硬件需求，不是调度器可绕的参数（`out/exp4-purify.md` A 表）。
   v0.2 相位边界（exp4-D，(F₀, slots) 平面）：F₀ ≤ 0.84 需 slots ≥ 4，
   F₀ ≥ 0.86 时 slots=3 即可，slots=2 在 F₀ ∈ [0.80, 0.90] 全网格
   交付恰为零——三条硬壁作为数据。
6. **规模 × 存储寿命相位图**：密钥率坍缩边界在 n·(1/p) ≈ T₂ 处接管
   （4 跳在 T₂=200 保留率 0.011；6 跳 T₂=∞ 仍有 0.082 比特/轮，
   T₂=400 归零；`out/exp5-scaling.md`）。
7. **估计器 + 鲁棒性（v0.2 主交付）**：oracle 换成传感器层——每链路
   Welford 估计器银行由**破坏性校准层析**喂养（5% 牺牲率，三角噪声 σ，
   系统偏差 δ），策略只看**信念镜像**，物理裁判按真值记账（exp6，
   `out/exp6-robustness.md`）：
   - 完美信念保持率 0.90–1.09×——校准传感器的全部代价就这么大；
   - **系统性偏差 δ=+0.02 撕毁 QoS**：违约 655.9/千交付（最差真 F
     0.9395 < 0.95）；**LCB z=2 救不了**（777.7/千）——统计裕度按 1/√n
     收缩，吸收不了系统偏差；δ=−0.02 方向安全但保持率掉到 0.55–0.72×；
   - **T₂ 误信不对称**：乐观 ×2 违约 90.0/千；悲观 ÷2 零违约但吞吐
     坍缩到 0.114×；不校准则先验 0.90 卡死（违约 1000/千，交付为零）。
   走私审判守卫（test/sensors.test.ts）：伪造样本来源/伪造层析读数被
   银行点名拒收；声称达标而真值不达标的释放被审计账本点名（QOS_CLAIM_
   VIOLATION）。
8. **工作守恒不敏感性定理（v0.4.0，`src/net/conservation.ts`）**：饱和
   两链路单请求链上，任何工作守恒策略（每空槽必尝试＋就绪即交换）诱导
   **同一个嵌入随机过程**——四个结构迥异的策略（swap-asap / swap-late /
   tdm / 超订冗余策略）同种子计数器**逐位相同**，平稳交付率全部落在
   精确 DTMC 值的 4σ 内，且等于更新论闭式 **r\* = qSwap / E[max(G₁,G₂)]**
   （闭式与 4 态 DTMC 两独立路恒等到 1e-12；49 态年龄链同理）。
   平稳率是**物理的属性，不是策略的属性**。负对照：奇偶停摆策略
   （空转份额恰为 0——从不浪费尝试槽）损失 ~10% 交付率，其精确值由
   8 态奇偶增广链解出、引擎 4σ 内复认——「损失＝空转份额」恒等式
   在守恒类外被定罪：空转不是损失的唯一来源。多请求面（DATA）：
   六节点三请求网格上 ERS 亏额仲裁的 Jain 公平指数逐种子 ≥ 轮转指针
   （代价：总吞吐更低，如实披露，不主张）。
9. **纯化梯 IFS 相界定理（v0.5.0，`src/physics/ladder.ts`）**：混合纯化梯
   的经验壁升格为闭式。四层：(L1) Werner 复合 g(f₁,f₂) 等臂不动点集恰为
   **{1/4, 1/2, 1}**（BBPSSW 改进阈值 1/2 的多项式闭式化）；(L2) 新鲜混合
   不动点 **μ(F)** 是显式二次 2(4F−1)μ²+6(1−2F)μ+(F−1)=0 的正根
   （F=0.85 → **0.9093646522**——policies.ts 散文里 "≈0.909" 无操作壁的
   精确化），链梯单调收敛于它；(L3) s 槽稳态饱和保真度满足**嵌套不动点
   递推 S₁=F₀、S_{s+1}=μ(S_s)**，相界 F₀\*(s,fMin)（S_s(F₀)=fMin 的唯一根）
   括号至任意精度——exp4 的经验壁全部成为特例点：S_3(0.85)=0.949369<0.95
   ≤S_4(0.85)=0.973102（**slots 下限 4** ✓）、F₀=0.8 行的 2/3 槽零交付
   （exp4-D 网格列 ✓）、0.9497 饱和墙=S_3+MIN_GAIN 截断；(L4) 一次性平衡
   批次（"2^k 阶梯"）B_{k+1}=g(B_k,B_k)：F₀=0.84/0.85 到 0.95 恰需
   **2⁴=16 叶**（exp4-A 的 "the 2^4 ladder" ✓）。引擎交叉核对：(F₀,slots)
   网格上交付⟺S_slots≥fMin（种子化 3 种子×30k 轮）；负对照双枚——
   s−1 槽绕壁断言被引擎零交付定罪、伪造相界值（0.75）被两侧无符号翻转
   定罪。文献：BBPSSW-1996（仓内双源）；Hutchinson-1981 迭代函数系统
   〔待双源〕。诚实边界：Werner/twirl 后族、值域分析（成功率与时间动力学
   留给引擎）。

## 调度的是什么资源

| 资源 | 仲裁者 | 决策 |
| --- | --- | --- |
| 链路尝试槽（生成带宽） | ERS 亏额优先 | 少交付的请求优先拿尝试槽 |
| 量子存储器 | 引擎占用计数 | 每对在其段的两端各占一槽 |
| 交换时机 | late/ERS 保真度门 | 铺贴完成且投影 F ≥ fMin 才级联合并 |
| 纯化阶梯 | ERS 自底向上配对 | 最小 fHi 优先、严格改进 + MIN_GAIN、压力释放 |

## 策略

- `swap-asap`：经典嵌套中继——相邻段即合并（延迟最低，暴露最大）
- `swap-late`：全路径铺贴后级联合并（make-before-break）
- `tdm`：时间分区轮转（无空间复用，下界对照）
- `ers`：本原型交付物——k 路径滞回选择 + 亏额仲裁 + 纯化阶梯 + 严格 QoS

## 快速开始

```bash
npm install
npm test          # 95 项测试：物理裁判、引擎记账、策略、Markov 互证、传感器层、工作守恒定理、纯化梯 IFS 相界定理、走私审判与具名错误审判
npm run repro     # ~13 分钟重建 out/*.md 全部报告
npm run exp:physics   # 单跑某一实验（exp:chain / exp:network / exp:purify / exp:scaling / exp:robustness）
```

## 诚实的边界

- **经典控制层仿真**：物理层抽象为 heralded Bernoulli 尝试 + Werner/Pauli
  噪声代数；无光子级物理，无谱细节。
- **v0.2 已执行：估计器替代 oracle**（exp6 / theory §10）。剩余边界如实
  列出：估计只覆盖 f₀ 与 T₂（点信念；无全分布/在线贝叶斯）；层析噪声为
  三角分布（非完整读出误差模型）；鲁棒性只扫 σ/δ/T₂ 三轴、每轴一族场
  景；走私审判覆盖银行与审计账本两个可执法接口——策略绕过视图直读
  `pair.vec` 在 JS 层不可机械拦截（spy 测试佐证视图只回信念）。
- 同构轮时长（全网一个时钟）；操作时长以轮为单位。
- 纯化为 BBPSSW-Z 递归 + twirl（Werner 输入下与 DEJMPS 等价）；无 hashing
  批量纯化、无 QEC 存储、无 GHZ/多播。
- Markov 裁判限于 2 链路小链；网络级无解析对照，与 Q-CAST 类基线为定性
  对照（未逐点复现其开源实现）。
- ERS 的价值在 QoS/公平/纯化维度，不在良性区间的裸吞吐——exp3-A 如实
  显示 asap 在 T₂=∞ 时吞吐最高，我们不粉饰。

## 引用锚点（全部原文核实，2026-09-05）

- 中继器架构：Briegel, Dür, Cirac, Zoller, *Phys. Rev. Lett.* **81**, 5932 (1998)
- 纯化：Bennett et al., *Phys. Rev. Lett.* **76**, 722 (1996)（BBPSSW）；
  Deutsch et al., *Phys. Rev. Lett.* **77**, 2818 (1996)（DEJMPS/twirl）
- 交换：Żukowski, Zeilinger, Horne, Ekert, *Phys. Rev. Lett.* **71**, 4287 (1993)
- 多路径纠缠路由：Pant et al., *npj Quantum Inf.* **5**, 25 (2019)
- 并发纠缠路由（Q-CAST）：Shi & Qian, *ACM SIGCOMM* (2020)
- 开关排队论分析：Vardoyan, Guha, Nain, Towsley, *Queueing Systems*（星型
  纠缠分发开关的 Markov 分析传统——本仓库的 DTMC 裁判属于同一方法论）
- 调度复杂度：Even, Itai, Shamir, *SIAM J. Comput.* **5**, 691 (1976)
  （2 商品整流 NP-完全——网络级最优离线仲裁的下界背景）

v0.2 新增前沿锚点（纠缠新鲜度 / 保真度保证路由，2026，双源核实——
arXiv + INSPIRE/Semantic Scholar）见 **docs/citations.md**：Ceran
(AoE, INFOCOM 2026)、Ercetin & Gedik (Fidelity-Age)、Mitrolaris et al.
(记忆受限开关 AoEE, INFOCOM 2026)、Gatti et al. (Q-GUARD)。全部为
引用锚点，非复现方法。

## 目录

```
src/core/rng.ts          确定性 RNG（与 ft-qaoa 同源）
src/core/cx.ts           复数稠密矩阵内核（裁判用）
src/core/errors.ts       具名错误契约（每个 throw 带机器可查 code）
src/physics/             Werner/Bell 代数 + 密度矩阵裁判（twirl 电路）
src/net/topology.ts      图、最短路、k 简单路
src/net/engine.ts        轮次引擎（截止→尝试→操作→交付；oracle/传感器双模式）
src/net/sensors.ts       v0.2 传感器层：估计器银行 + 信念镜像 + 走私守卫
src/net/policies.ts      asap / late / TDM / ERS（估计器无关）
src/net/markov.ts        2 链路精确 DTMC（4 态 / 年龄态）
src/experiments/         exp1..exp6 + run-all
```

同系列：`ft-qaoa`（版图 #1 容错深度 QAOA）、`nonstoq-anneal`（版图 #2
非 stoquastic 退火）——同一套方法论：数值内核 + 独立裁判 + 诚实边界。

### Detached sensor observations and pair-resource integrity (2026-12-29)

The discrete-event referee keeps physical fidelity and memory parameters
private to the engine. Each policy callback now receives a detached
snapshot: sensor-mode pair vectors, link fidelity values, topology and
memory constant expose the declared belief, including `onComplete`.
The default memory prior is explicitly infinite, not copied from the
unknown physical T₂; it is optimistic and can fail QoS, which the
physical release ledger still measures. Policy mutation of snapshot
arrays cannot change engine physics, and stale views cannot read future
delivery counters. The view contract is not a sandbox preventing callers
from embedding outside knowledge in their own policy closure.

Synthetic calibration tokens are object-attested and single-use per
estimator bank; a structural clone with the same kind and sequence is
not valid, while one authentic observation may feed independent
benchmark banks. This is simulator provenance, not proof of an actual
device measurement. Entanglement purification and swapping require
distinct live resource IDs, and purification additionally requires
matching physical endpoints. A self-purification request is ignored
without consuming or improving the pair.

### Exact finite-deadline joint control and route certification

[Chalkias, Krzywda and van Nieuwenburg, arXiv:2612.19476v1](https://arxiv.org/abs/2612.19476)
optimizes swapping and discarding separately and jointly in the additive-age
repeater model. The new exact finite-horizon DP compares four control
classes under the same probability/cutoff/deadline contract, using
simultaneous connected swap components (all their local successes are
required), strictly rejects a combined overage delivery, and includes
both pre-generation and post-swap decisions. It deliberately optimizes
deadline delivery probability, not the paper's infinite-horizon mean
delivery time, and is distinct from the existing endpoint-age engine.
With 4 nodes, cutoff 2, 3 rounds, p_e=p_s=1/4, the exact joint success
8247601/1073741824 exceeds forced swap 7888177/1073741824, never discard
7933105/1073741824 and ASAP 7564465/1073741824. Each optimal frozen
policy replays via independent forward exact probability propagation.
No hardware gain is claimed.

The route search now certifies the hop/serial-ET prefix by complete
hop layers. A hard work limit rejects uncertified prefixes rather
than treating the first 200 DFS completions as globally best.
The serial sum of geometric link times is labeled a proxy, not the
time until parallel entanglement generation completes.

### Spatial-superposition forwarding and uncertain Bell-frame evidence

[Pellitteri et al., arXiv:2612.24437v1](https://arxiv.org/abs/2612.24437)
derive a correlated-Pauli forwarding stage under fixed vacuum amplitudes.
Our declared model tracks the complete classical control record, its
unnormalized probability, independent survival, and conditional
squared Bell overlap (not the paper's root-fidelity convention).
Homogeneous routes reduce to count classes; bounded heterogeneous routes
enumerate all control records. Thirty-two direct 16-Kraus density checks
anchor the numerical likelihood law; 512 independent interval samples
check conservative uncertainty boxes. Nominal p=1/2 has an analytical
dark sector; a near-nominal p must not be rounded into an exact Bell
certificate. Route selection prices duration, two modeled arm uses per
stage, frame-corrected quality and survival. The parameter-box classifier
has an explicit numerical separation margin, not a directed-rounding
interval proof. It does not imply measured hardware performance or
superiority over repeater forwarding. Run `npm run exp:spatial`.

### Simultaneous calibration confidence

Optional calibration evidence applies Hoeffding to a declared bounded
independent tomography model, allocating the global failure budget
delta/(L*n*(n+1)) across L links and all positive sample-count looks n.
A separately declared maximum absolute systematic bias remains a radius
floor even for large sample counts. No-data intervals remain [0,1].
Sensor execution freezes the model and verifies it covers the declared
noise/bias, using a fresh calibration bank for each certified epoch.
Only the detached observation is exposed; the original z-margin remains
a heuristic, and link-confidence evidence is not an end-to-end QoS proof.

### Causal heralding and exact finite preparation exposure

[Benito Díaz et al., arXiv:2610.07991v1](https://arxiv.org/abs/2610.07991),
Section II, distinguish memory exposure during physical generation and
classical heralding from merely elapsed wall time. The new finite
prepare-and-swap model convolves independent first-success histories by
(maximum readiness, sum of physical births), retaining exact probability
mass and the failed-generation tail. Each composition stage must
consume contiguous disjoint live segments and wait for declared global
classical propagation before the next stage. Successive BSM failures
abort future stages but still pay the processing, herald and restart
time of the executed prefix. Werner visibility decays with cumulative
pair exposure; log-negativity is averaged over the unconditional finite
history law, not evaluated at average fidelity. The model uses a common
effective pair-exposure lifetime and a conservative global herald barrier,
separate from the reactive simulator and from the original paper's
specific timing configuration. In the two-link fixture, generation
success is 9/16, full success 9/20, expected cycle 31/4 ticks and
quality-qualified success 1/4. Twenty independent heterogeneous
first-success enumerations cross-check the integer history mass and
numerical quality. Run `npm run exp:exposure`.

The finite composition bank also enumerates every ordered partition of
the BSM boundaries into nonempty simultaneous stages (13 plans for
three boundaries), with a shared work and plan-count budget. It ranks
by modeled log-negativity rate or conservatively qualified probability
per expected cycle tick, keeping numerical/quality-boundary ambiguity
explicit. The best candidate is a declaration-specific finite optimum,
not a general repeater-policy optimum.

### Staged buffering reservation certificate (2026-12-30)

Following [Parallel Entanglement Buffering with Staged Purification](https://arxiv.org/abs/2612.47008),
`src/net/staged-buffer-trace.ts` verifies a finite mGnB staged-purification
trace with one application-facing G slot and n background slots per lane.
It accounts for physical expiry, logical role promotion, one purification
per lane, background-only reservations, FIFO final admission, the global
final-reservation cap, retained versus consumed pairs, and exact completion
identity. Background failure does not discard the G pair; waiting for
final admission does not reserve G. At least (m-r_{max}) G slots remain
unreserved, which is explicitly **not** a guarantee they hold eligible pairs.
Operation outcomes are supplied by the trace; the verifier does not claim a
DEJMPS fidelity simulation or reproduce SeQUeNCe's measured wait-time ratios.
