# Frontier research control plane

The platform now treats new quantum theory as a falsifiable research stream rather than a production assumption.

`FrontierResearchEngine` keeps five tracks in an explicit ledger:

- error-aware QAOA and readout-aware selection;
- gap-aware counterdiabatic annealing;
- Fubini–Study / quantum natural-gradient trainability;
- tensor-network optimum certificates;
- honest quantum-advantage boundaries with matched classical baselines.

Each claim has a prior, a provenance-bearing observation schema, a deterministic heuristic log-odds update, and a promotion state (`proposed`, `inconclusive`, `supported`, `refuted`). `nextExperiment()` chooses the unresolved claim with the highest information value. No hypothesis changes scheduler policy by itself. The historical posterior field is a probability-like prioritization score, not a calibrated probabilistic inference; source independence and preregistered evidence must still be audited.

This is intentionally a research ledger, not evidence of a quantum speedup. Every positive result must survive an end-to-end benchmark, a matched classical baseline, and a reproducible artifact.

```ts
import { FrontierResearchEngine } from 'quantum-multi-agent-platform';

const research = new FrontierResearchEngine();
const experiment = research.nextExperiment();
research.observe({
  id: 'bench-2026-12-21-a',
  hypothesisId: experiment.hypothesisId,
  success: true,
  effectSize: 0.18,
  standardError: 0.04,
  sampleSize: 200,
  provenance: 'out/bench/noise-aware-qaoa.json',
});
```

### Job-shop scheduling windows

Inspired by [Solving Job Shop Scheduling by Iterative Quantum Annealing](https://doi.org/10.1002/qute.70573),
`propagateJobShopWindows` propagates precedence bounds forward and backward and uses the
longest precedence path and maximum single-resource workload as lower bounds. The resulting
windows safely prune a time-indexed model but do not prove that the retained choices admit a
schedule. `validateJobShopSchedule` checks a complete witness before it can tighten the
makespan upper bound. This is classical preprocessing and validation, not an annealer integration
or a claim of quantum advantage.
`improveJobShopSchedule` takes any proposal backend and tries lower horizons within an explicit
round budget. A missing or invalid proposal leaves the last feasible schedule intact and does
not prove infeasibility or optimality.

### Scheduling compiler ablation

`compareSchedulingCompilers` compares a penalty-QUBO baseline, a program-based variant inspired
by [Prog-QAOA](https://doi.org/10.22331/q-2025-03-20-1663), and a constraint-preserving
variant inspired by [SAQC](https://arxiv.org/abs/2609.05737). Run all variants on the same
scheduling fixture and target coupling map/gate basis. Feasibility and feasible objective
values must match the independently generated fixture before resource deltas are reported.
Success rates use all shots as their denominator. The harness evaluates provided results;
it does not implement those compilers or infer circuit equivalence outside the fixture.

### Finite-shot differential evidence

`compareCategoricalSamples` extends the compiler ablation with a sampling-aware
equivalence gate. It computes total-variation distance from two shot histograms
and adds a simultaneous union-Hoeffding confidence radius over the complete
outcome support. A candidate is equivalent only when the empirical distance plus
that radius is within the declared tolerance. This follows the testing concern
identified by [QDiff](https://arxiv.org/abs/2611.08220): probabilistic quantum
outputs require distribution-level comparison rather than exact sample equality.
The radius is deliberately conservative and is evidence for a finite fixture,
not a proof of circuit equivalence or a quantum-advantage claim.

The scheduling evidence layer also rejects non-discrete quantum resource costs
(`logicalQubits`, `physicalQubits`, `twoQubitGates`, and `depth`) and the FTQC
estimator rejects fractional or non-finite circuit counts. This keeps resource
accounting falsifiable before a result reaches a promotion or benchmark report.

The static preflight `evaluateDifferentialExecutionGate` follows [QDiff: Differential Testing of Quantum Software Stacks](https://arxiv.org/abs/2611.08220): depth, two-qubit count, declared gate-error rate, and target T1 are checked before allocating hardware shots. It is intentionally a shot-allocation filter with explicit input contracts, not a circuit-equivalence test or a claim that an eligible circuit will outperform another.

`validateQubitRoutingCertificate` adds a topology witness inspired by [Generating Compilers for Qubit Mapping and Routing](https://arxiv.org/abs/2508.10781). It checks injective logical-to-physical mapping, canonical coupling edges, and every routed two-qubit operation before compiler metrics enter an ablation report. This is a routing-feasibility certificate, not an optimality proof.

The cycle-level FTQC study [Modeling the Classical Side of Fault Tolerance](https://arxiv.org/abs/2612.05937) motivates `evaluateFaultTolerantCycleBudget`. It makes decoder plus controller latency, host queue depth, and total cycle runtime explicit, rejecting plans whose classical side cannot keep up with the QEC cadence. This is a capacity gate only; it does not simulate a decoder or infer logical error rates.

The movement-aware resource-estimation direction in [Resource Estimation via Efficient Compilation of Key Quantum Primitives](https://arxiv.org/abs/2604.01376) motivates `estimateRoutingSwapLowerBound`. It computes a topology-derived lower bound of `distance - 1` swaps per non-adjacent two-qubit operation under a fixed mapping, while reporting disconnected or unmapped operations separately. The result is a planning lower bound, not an optimal routing schedule.

### Modular fault-tolerant resource gate

`evaluateDistributedFtNetwork` keeps modular execution assumptions explicit: it
checks the Bell-pair capacity available across execution cycles and a declared
Bell-pair fidelity floor for remote logical two-qubit operations. The one-pair
per remote operation convention is an input contract, not a physical law; a
protocol with distillation or teleportation overhead must scale the required
operation count before calling the gate. This is a conservative resource gate
inspired by the network accounting in [Network Requirements for Distributed
Quantum Computation](https://arxiv.org/abs/2504.08891), not an end-to-end decoder
or logical-error simulation.
# Evidence-backed FT uncertainty envelopes

The resource-estimation study [Standard estimators cannot represent fault-tolerant workloads at measured error rates](https://arxiv.org/abs/2610.10490) argues that a single FT resource number hides uncertainty from measured hardware rates and model disagreement. The implementation now exposes that uncertainty as an explicit `FaultTolerantCostEnvelope`: callers provide nominal and conservative endpoints plus a declared confidence level, and `evaluateFaultTolerantEnvelope` promotes only when the conservative endpoint fits every existing budget gate. The endpoint is validated to move only in the conservative direction (higher resource counts, higher discard rate, or lower success probability). This is an evidence/reproducibility gate, not a statistical estimator or a quantum-advantage claim.

## Cross-compiler provenance contract

The provenance study [Toward Standardized Quantum Provenance](https://arxiv.org/abs/2608.08272) identifies compilation provenance as a weak point across providers. `QuantumProvenanceRecord` and `compareQuantumProvenance` now require the program digest, target, gate basis, and evidence origin to match before compiler outputs are compared. Compiler identity and version may differ by design, while semantic or hardware drift is reported as a hard mismatch. This prevents a resource or output difference from being attributed to a compiler when the compared artifacts are not the same experiment.

## Compiler-derived fault-tolerant resource ledger

The retargetable lowering design in [CUDA-Q Logical: Retargetable Compilation for Fault-Tolerant Quantum Computing](https://arxiv.org/abs/2609.13388) and the platform-aware resource study in [A Platform-aware Compilation Framework for Fault-tolerant Quantum Computation](https://arxiv.org/abs/2609.08908) motivate keeping resource estimates attached to compiler artifacts instead of treating them as detached scalar claims. `buildFaultTolerantResourceLedger` records each lowering stage, validates every discrete/probability field, and requires all stages to share program, target, gate-basis, and evidence-origin provenance. `compareFaultTolerantResourceLedgers` reports final-stage deltas only after that same provenance gate passes. The ledger is an audit and reproducibility contract; it does not model decoder failure rates or establish a quantum advantage.

## Metamorphic compiler output checks

The stabilizer-state metamorphic testing work [Metamorphic Testing of Quantum Software based on Stabilizer States](https://arxiv.org/abs/2611.18838) motivates testing relations whose expected output is a transformed distribution rather than a second oracle. `compareCategoricalUnderRelabeling` applies an explicit injective outcome relabeling before the existing total-variation check, rejects unknown or colliding mappings, and preserves the no-advantage/no-equivalence-proof boundary. It is suitable for compiler-pass tests such as qubit-label permutations, not a replacement for semantic fixtures.


### Event-driven FTQC scheduling (2026-12-26)

`scheduleEventDrivenOperations` is a deterministic resource-aware list scheduler that starts each ready operation at the earliest cycle allowed by completed dependencies and resource reservations. It intentionally reports a reproducible schedule artifact rather than an optimality claim. The implementation follows the event-driven, cycle-granular scheduling principle described in [C-Phase-Aware Compilation for Efficient Fault-Tolerant Quantum Execution](https://arxiv.org/abs/2605.14042), while leaving layout-specific routing and magic-state cost models to future, separately validated work.

The scheduler now accepts an explicit integer priority for equal-time ready
operations. Higher priority wins, with original input order as a stable final
tie-breaker, making the event queue policy auditable without claiming an
optimal scheduling policy.

### Distributed execution scheduling (2026-12-25)

`selectDistributedExecutionPlan` makes the distributed-runtime choice auditable by adding quantum runtime, queue latency, communication latency, and host reconstruction latency. It rejects candidates that exceed QPU-count or per-QPU qubit capacity and can enforce an end-to-end latency budget. This is an evidence contract for runtime scheduling, not a quantum-advantage claim. The design is motivated by [Resource-Aware Scheduling for Distributed Quantum Computing](https://arxiv.org/abs/2610.30482), whose central point is that cutting, distribution, queueing, communication, and reconstruction must be compared end to end.

### Dynamic control-flow reconciliation certificate (2026-12-26)

`validateControlFlowReconciliation` checks that all paths entering a dynamic
branch merge or loop-entry boundary expose the same logical-to-physical layout.
It rejects duplicate or aliased mappings and reports each unreconciled
boundary. This is the static reconciliation certificate motivated by [Mapping
Dynamic, Hierarchical Quantum Circuits](https://arxiv.org/abs/2609.08075); it
does not implement a dynamic mapper, choose remaps, or claim routing
optimality.

### Fault-tolerant model-disagreement gate (2026-12-26)

`evaluateFaultTolerantModelDisagreement` compares multiple independently
structured FT resource snapshots and exposes the maximum spread across discrete
resource counts. A declared ratio threshold can reject promotion when model
disagreement is too large, rather than silently selecting one estimator. This
implements the structural-uncertainty concern in [Standard estimators cannot
represent fault-tolerant workloads at measured error rates](https://arxiv.org/abs/2610.10490).
It is an evidence-comparison gate, not a probability model or a claim that any
estimator is physically correct.

### Retromorphic compiler-pass contract (2026-12-26)

`evaluateCompilerPassContract` requires both distribution-level semantic
preservation and an explicitly declared structural effect such as a depth or
two-qubit-count change. It quarantines a pass when semantics change or when the
claimed metric remains unchanged. The contract is motivated by [Retromorphic
Testing of Quantum Compiler Passes](https://arxiv.org/abs/2610.11195) and is a
finite-fixture reliability check, not a proof over all circuits.

### Routing lower-bound consistency gap (2026-12-26)

`evaluateRoutingSwapGap` compares an observed compiler SWAP count with the
fixed-mapping topology lower bound from `estimateRoutingSwapLowerBound`. It
rejects impossible reports below the bound and refuses to compute a gap when
operations are unmapped or disconnected. The ratio is a diagnostic for routing
headroom, not a proof of global optimality because remapping and gate
resynthesis are outside this static bound. This keeps the device-state and
routing constraints emphasized by [Generating Compilers for Qubit Mapping and
Routing](https://arxiv.org/abs/2508.10781) explicit in compiler evidence.

### Scheduling and routing evidence corrections (2026-12-28)

A reported feasible objective strictly better than a claimed exact optimum is
an evidence contradiction, not a match. The scheduling report preserves signed
gaps but marks such contradictions and incompatible exact bounds as
`evidence-inconsistent`. Equal objective values are diagnostic matches only:
single-run wall time does not establish an independently verified,
equal-budget quantum advantage. A fixed-resource three-operation regression
reuses the existing job-shop witness validator and critical-path bound.
The independent benchmark validation in [Exact SAT and Constraint Programming
for Job Shop Scheduling with Time-Varying Peak Power Constraints](https://arxiv.org/abs/2608.25351)
motivates checking feasibility before claiming improvement; time-varying
capacity is not silently assumed to be supported by this fixed-resource model.

For a fixed initial placement and adjacent SWAP-only routing, the maximum
individual distance deficit is a valid static total lower bound: a single SWAP
can reduce multiple pair distances at once, so summing individual deficits is
not generally valid. The four-site path regression uses one shared SWAP to
serve two distinct gates and a repetition. Any measured gap remains a
diagnostic, not a certificate of a globally optimal routing solution.

Event-driven scheduling also checks that each computed end cycle remains a
safe integer before updating completion or resource reservations; exact
safe-integer boundaries and independent parallel schedules remain valid.

Final resource deltas additionally require equal measurement scopes (an explicit
canonical scope, defaulting to the exact stage name) and final-stage provenance.
Logical-stage and physical-stage counts are not interchangeable. The ledger
retains initial lineage separately, freezes independent snapshots, and rejects
externally supplied final costs that disagree with the final stage.

### Phase-sensitive compiler fixtures (2026-12-28)

The phase-domain verification perspective in [Efficient Symbolic Execution of
Dynamic and Static Quantum Circuits in the Phase Domain](https://arxiv.org/abs/2612.28728)
and retromorphic testing motivate a finite fixture suite that checks every
declared input and observation context. `compareCategoricalFixtureSuite`
rejects missing, unexpected, or mismatching contexts and supplies its aggregate
verdict to the compiler pass contract. The analytic one-qubit regression uses
identical computational-basis probabilities for H and ZH applied to |0⟩,
but a common H measurement suffix distinguishes their relative phase.
This is a regression witness, not implementation of the paper's symbolic
verification algorithm or a proof of arbitrary circuit equivalence.

### Release supply-chain preflight (2026-12-28)

The tag-triggered Publish workflow now requires an independent security job on
the same GitHub SHA, scanning the active package lockfile with OSV and running
the production npm audit. Any failure prevents publication. Only the publishing
job receives OIDC token permissions. This does not weaken the repository's
existing CI scanning, and does not publish a tag or package during PR validation.

Distributed plan evidence now enforces one QPU for intact/sequential mode and
at least two for distributed mode, rejects nonfinite aggregate latency, and
preserves special plan identifiers as own keys in the cost table. This models
the three execution plans without asserting equal output accuracy or advantage.

### Shot-controlled nonstabilizerness witness (2026-12-28)

[Predicting Magic from Very Few Measurements](https://arxiv.org/abs/2602.18939)
motivates retaining observable identity rather than averaging magnitudes alone.
For any anticommuting Pauli pair a stabilizer mixture has a sum of absolute
expectations at most one. `estimateAnticommutingMagicWitness` uses signed raw
shot counts and simultaneous Hoeffding lower bounds for fixed distinct
observables. A lower sum above one witnesses nonstabilizerness under independent
shots, common state preparation and ideal measurement assumptions. The absence
of a witness is inconclusive. The legacy proxy's empirical spread and declared
confidence are descriptive metadata, not calibrated spectrum-wide uncertainty.

### Finite-shot compiler equivalence bounds (2026-12-28)

For two independent fixed categorical distributions, let A be the (unknown,
but fixed) event maximizing their true probability difference. Their empirical
TV distance is at least the empirical difference on A. Applying
[Hoeffding's inequality](https://doi.org/10.1080/01621459.1963.10500830)
to the weighted independent indicators gives a one-sided upper radius
sqrt((1/n+1/m) log(1/alpha)/2), including unobserved outcomes. If a complete
outcome alphabet of K categories is fixed in advance, the lower radius uses
a union over its 2^K events; allocating alpha/2 to each tail gives simultaneous
coverage. The API distinguishes matching, mismatching, and insufficient
evidence. A positive verdict refers only to the declared observation context
and IID shot model, never general program equivalence or quantum advantage.

### Budget-feasible depth selection and dynamic decoding (2026-12-28)

[The Power of Depth in QAOA](https://arxiv.org/abs/2612.17208) proves a depth
hierarchy in a particular oracle-query setting. It does not prove that deeper
project circuits win under finite gate budgets. The adaptive depth controller
now retains over-budget evaluations only in its diagnostic trace, never as
the selected best layer; if no evaluated layer fits, it fails explicitly.
Counts, scores, angles and resource estimates are validated before promotion.

[Real-Time Dynamic Decoding for Fast Transversal Architectures](https://arxiv.org/abs/2612.40740)
motivates distinguishing initiation interval, end-to-end reaction time and
backlog. The new finite FIFO pipeline gate independently checks start spacing,
in-flight capacity, waiting backlog, drain time and per-batch feedback deadlines
against declared conservative integer timing bounds. It preserves the existing
serial cycle gate. The synthetic five-batch examples demonstrate why meeting
throughput alone cannot establish deadline feasibility. Board-specific decoder
figures, measurement-transfer latency and decoder accuracy are not inferred
from these timing fixtures.

### Numerically stable constrained-mixer diagnostics (2026-12-28)

[The Expressive Power of Constrained QAOA](https://arxiv.org/abs/2609.18209)
distinguishes connectivity from controllability. The graph diagnostic now
normalizes duplicate support vertices and counts unique undirected edges.
Instead of accumulating exponentially large raw Krylov powers, it estimates
the cyclic-subspace dimension with an orthogonalized, normalized basis and
two-pass reorthogonalization. An analytic complete-graph uniform eigenstate
has a one-dimensional orbit even at larger graph sizes; a basis vertex has
dimension two, and a path endpoint spans the path. These are numerical
adjacency-orbit diagnostics, not proofs of full QAOA Lie controllability.

### Independently checked assignment benchmark witnesses (2026-12-28)

Before computing ma-QAOA benchmark gaps, the tests now validate the complete
allocation, recompute welfare and refuse a witness that exceeds the claimed
exact optimum. Only consistent finite objectives may be clamped at zero for
roundoff. The shared assignment predicate rejects fractional, nonfinite,
out-of-range and extra agent indices rather than mistaking them for valid
allocations. This is an evidence correction, not a speedup or advantage claim.

### Dependency-safe coverage reporting (2026-12-28)

The former c8 → test-exclude dependency chain pinned vulnerable glob and
minimatch releases. Rather than forcing incompatible overrides or waiving
advisories, the project-scoped runner invokes the same V8 merge and
v8-to-Istanbul conversion libraries directly, with explicit src path
selection, source-map handling, and failure propagation. The original
92/82/92/92 statements/branches/functions/lines gates and three report formats
remain; converter failures and missing coverage are not treated as passes.
On the same c7a8e9d raw V8 data, the candidate matched all 96 covered files
and all four covered/total metrics per file. This is a metric compatibility
check, not a claim that every benchmark in that scoped test run passed.
Compatible lint tool updates remove the remaining old minimatch consumers.

### Task-observable end-to-end error budgets (2026-12-28)

[Concolic End-to-end Error Budgeting for Fault-Tolerant Quantum Hamiltonian
Simulation](https://arxiv.org/abs/2612.09114) motivates accounting for systematic
and sampling error in the final observable, rather than treating unitary error
or resource counts in isolation. For a bounded observable, the range times a
TV/fault-probability bound (or capped operator-norm distance) bounds the
observable expectation shift. The new research gate composes stage errors by
the triangle inequality and stage confidence by the union bound; the sampling
term assumes independent bounded outcomes. It requires a complete predeclared
stage list and shared program/input/observable context, rejects uncertified
estimates for promotion, and computes a conservative shot-count requirement
from the remaining error share. It does not implement concolic extrapolation
or claim the paper's reported space-time savings.

The NISQ/FT routing admission path now validates safe discrete resource
counts before routing, not only when the FT estimator happens to run.

### Separate instrumented coverage from wall-clock and long-case regressions

The full local `npm test` and `npm run coverage` still execute the entire
suite. In CI, the long ma-QAOA p=2 quality regression has its own test file
and mandatory uninstrumented job on every existing OS/Node cell; the short
cases remain in scoped coverage. The two R17-A wall-clock parity assertions
run in the uninstrumented correctness shard on each cell, while their
arithmetic certificate stays in coverage. The scoped coverage runner
preserves the same four thresholds and refuses missing dedicated test files.
A deterministic mocked interval test verifies actual metrics reporting and
cancellation on shutdown, rather than relying on incidental timing.
The recursive OSV scanner is now a blocking check following its successful
dependency-remediation scan; no advisory waiver is introduced.

The observable budget now ranks only comparable, admissible resource plans by
the exact declared physical-qubit-cycle-shot product. Space-time volume is
serialized as a decimal integer to avoid rounding or overflow. A higher
per-shot cost can be cheaper overall when tighter systematic error allows
fewer shots; the regression uses declared synthetic profiles. It is a
finite-candidate selection contract, not a measured hardware performance claim.

### Fixed-shot error mitigation with signal-destruction control (2026-12-28)

The original studies [Benchmarking Error Mitigation: Artefactual Improvements
in Zero-Noise Extrapolation](https://arxiv.org/abs/2607.09360),
[Classically Augmented Zero-Noise Extrapolation](https://arxiv.org/abs/2607.25746),
and [Shot-Efficient Error Mitigation on IBM Quantum
Hardware](https://arxiv.org/abs/2608.28535) motivate separating bias from
variance and requiring a matched-shot negative control. Our narrow model uses
known population means of independent ±1 outcomes at noise scales 1 and
s > 1, with Richardson weights s/(s−1) and −1/(s−1).
It allocates the declared integer shot budget by minimizing the sum of
weighted sampling variances via discrete convex search, then evaluates
squared bias plus variance against a known ideal reference. The negative
control uses the same allocation and a zero-mean independent folded node;
it is not an implementation of hardware garbage-folding.

For an explicit synthetic fixture (ideal 0.8, raw 0.64, folded 0.4096,
s = 3), 64 shots favor raw MSE (0.034825 vs approximately 0.04244), whereas
128 shots favor extrapolation (approximately 0.03021 vs 0.02223). Improvement
must also beat the same-allocation negative control and have a physical
extrapolated mean. The tests exhaustively cross-check small-budget allocations,
including deterministic nodes. These are model-dependent examples, not
measured device thresholds, an equal-runtime comparison, or proof of a
quantum advantage.

### Below-threshold resource selection (2026-12-28)

[Fault-tolerant single-shot quantum error correction under general local
circuit noise](https://arxiv.org/abs/2612.22323) proves a sustainable threshold
under particular qLDPC confinement and local circuit-noise hypotheses. It
does not supply a universal numerical threshold for the surface or gross
catalogue. As a separate fail-closed engineering correction, our existing
below-threshold heuristic now refuses promotion at or above its declared
threshold, validates probability domains and exact integer resource counts,
and chooses only among feasible code estimates when any are available.
A synthetic regression found that the old selector could prefer a smaller
infeasible surface estimate (error bound 0.20) to a feasible gross estimate
(approximately 0.068) at a 0.1 error budget. This is a routing defect fix,
not a new QEC threshold or a single-shot decoder implementation.

### Repository-wide dependency remediation (2026-12-28)

After the research branch reconciled main and enabled the mandatory recursive
OSV check, 29 research package lockfiles (outside the active platform package)
reported 261 repeated hits for nine advisory IDs. All 29 independently
resolved compatible updates through npm without overrides or force flags:
ESLint 10.17.0, typescript-eslint 8.77.0, brace-expansion 5.1.6,
cross-spawn 7.1.2, minimatch 11.0.28 and semver 7.8.6. The existing declared
ranges, root versions, and lockfile integrity are preserved by npm. npm audit
reported zero advisories in all 31 tracked npm lockfile projects (including
the platform and archival document utility); OSV remains an independent gate.
Minor lint updates preserve null semantics in three research packages.

Separate pre-existing archival failures are not security exceptions: source
anchor files required by burial-record and one mutant-census test are missing
from the tracked repository, and a committed burial rendering differs from
its registry. Testing an unmodified HEAD archive with original dependencies
reproduced the exact same failing test names. These are not suppressed,
recreated, or claimed resolved by the toolchain update.

### Strong conflict colouring for modular syndrome extraction (2026-12-28)

[Real-time scheduling of probabilistic syndrome extraction in maximally-modular
quantum networks](https://arxiv.org/abs/2612.35472), Section III.1 and Appendix B,
partition each X/Z check family into sets of nonoverlapping supports using
strong hypergraph colouring. The project's static planner builds the
check-conflict graph, orders checks deterministically, and verifies that every
check appears once with no shared module in a group and all X groups preceding
Z groups. Maximum module degree and odd-cycle bounds certify some optima;
a bounded classical search can certify more. Exhausting the search budget
never manufactures proof: the valid incumbent and proven bounds are retained.
The tests independently enumerate every four-vertex conflict graph.

The reproducible [MILP comparison](experiments/syndrome-partition/README.md)
uses a separately formulated SciPy/HiGHS binary model and records solve status,
gap, and wall-clock for identical synthetic fixtures. All six nonempty
fixture-phases had zero group-count gap. The deliberately bounded clique is
still labelled feasible-unproven by our own planner. These groups count
static concurrent measurement sets; they do not model probabilistic Bell-pair
generation, LOCC buffers, decoder correctness, physical time, or a quantum
advantage.

### Fixed-cutoff probabilistic heralding (2026-12-28)

The same modular-QEC paper (arXiv:2612.35472, Appendix C) gives the all-links
CDF G, completion PMF H, and all-but-one CDF I, plus the independent
two-layer convolution (Eq. 11). We implement the weight-two, odd-weight
sequential, and even-weight sequential-v1 ring model, not the paper's
main v2 policy. A bounded integer cutoff search includes the local
measurement buffer and rejects impossible target certainty from finite
stochastic trials. Given a verified static partition, independent concurrent
checks share a group allocation equal to their maximum cutoff; the groups
consume slots sequentially. A modeled union bound reports all-check
acquisition success without assuming independence across checks. This is
not a hardware topology guarantee, a certified numerical interval, or a
logical-error estimate. Tests cover closed forms, an independent enumerated
finite-state process, minimum cutoffs, and round budget rejection.

### Routing-aware pruning with an explicit omission budget (2026-12-28)

[Quantum Circuit Pruning: From NISQ Architectures to Fault-Tolerant
Operations](https://arxiv.org/abs/2610.00669), Theorem 1, bounds the fidelity
of omitting a near-identity rotation. Our opt-in proposal uses the related
state trace-distance bound sin(|θ|/2) ≤ |θ|/2 for declared Pauli and controlled
Pauli rotations with as-executed angles within [-π, π]. The linear bound is
rounded upward and composed by the triangle inequality; measurement TV
cannot exceed the trace distance. The proposal uses a simple independent
route-fault event model only as a ranking heuristic. Prioritizing declared
route operation savings is not an optimum knapsack solution and is not a
claim of increased hardware fidelity. Gate and route-operation IDs must be
unique, attributable to the same compiler artifact and provenance, and
route-operation IDs cannot be double-purposed as savings. Angles are never
silently reduced modulo 2π (a controlled rotation can change relative phase).
No circuit is rewritten automatically; actual routing and task observable
equivalence still require separately verified compiler evidence.

For the fixed-cutoff model, the CDF convolution cost grows with the trial
cutoff. Exponential bracketing followed by cached binary search avoids
eagerly evaluating the full slot budget. With weight 4, trial probability
0.1, target 0.9, 3 buffer slots and a 100,000-slot budget, it returns the same
35-trial cutoff (modeled success 0.901474...) while probing at most 64 trial
slots in 13 distinct CDF evaluations. Independent small-budget exhaustive
search remains the correctness anchor. This is a classical planner-work
reduction, not a network-runtime speedup.

### Exact masked classical reference (2026-12-28)

The Hungarian baseline previously encoded forbidden edges using
m·max(|weight|)+1. With signed objectives this value is insufficient:
weights [[-10,10],[-10,-10]] and a forbidden row-1/column-0 edge have a
feasible matching of welfare -20, yet the old finite sentinel falsely
selected a forbidden edge and reported no feasible assignment. Forbidden
edges now never enter augmenting paths; previously reached eligible slack
remains available. Nonfinite numeric arithmetic is reported as such, not
mislabelled infeasibility. Greedy local search falls back to an exact linear
matching when a valid start was stranded. Tests cross-check all 1,296 signed
2x2 weight/mask combinations and 100 rectangular cases by independent
enumeration. Correcting a disadvantaged classical baseline increases the
honesty of quantum comparisons, not evidence of quantum advantage.

The independent small-instance reference now also converts every finite
binary64 weight into an exact integer multiple of 2^-1074 and solves a bounded
subset DP. This exposes a real cancellation example where the floating
Hungarian returns welfare 0 while a different assignment has exact positive
welfare 2·(the binary64 value 1e-100). The output serializes the integer
numerator and shared exponent, so neither solver comparisons nor tiny
objective gaps are lost to floating sums. It proves optimality or
infeasibility only within the completed bounded search; larger instances or
state-budget exhaustion remain unproven and must use other classical
evidence. The floating hot-path solver is not silently replaced.

Ordinary full-suite timing parity is now isolated as well: a concurrent
full run failed the large R17-A wall-clock parity in three seeds, while the
unchanged standalone test passed both parity cases and arithmetic
certification. The full test command still runs every discovered test file
exactly once, including the long ma-QAOA test. It then executes the R17-A and
benchmark-harness files separately, without concurrent application tests;
their original assertions and thresholds are unchanged. A preflight
negative control rejects missing or duplicated timing files. Any lane's
failure propagates to the command exit status.

### Fresh-probe sign-safe coherent correction (2026-12-28)

[Automating Coherent-Error Compensation with a Learned Quantum
Compiler](https://arxiv.org/abs/2612.41425), December 24, motivates bounded,
current-backend probes and fixed-policy deployment. The new model is a
narrow analytical admission gate, not a trained GNN or a replication of
the paper's device results. It requires a matching backend, mapped
Pauli-frame context, calibration epoch, evidence origin, probe identity,
recency, shot budget and declared confidence. For a declared set of aligned
Z or ZZ errors, signed per-occurrence angles compose. A correction is limited
to the minimum magnitude consistent with a definite-sign interval and the
legal correction angle budget, avoiding overshoot under those declared
assumptions. It refuses uncertain sign, stale/cross-device probes, out-of-domain
angles and cases where the added correction-error bound exceeds the modeled
benefit. The modeled trace-distance bounds are not certified numerical
intervals or proof of actual hardware fidelity; incoherent errors remain.

### Phase-exact local rewrite with replayable rules (2026-12-28)

[An Efficient, Universal and Scalable Quantum Compiler](https://arxiv.org/abs/2612.04231)
motivates an axiom-restricted, exact-equivalence compilation workflow. Our
narrow circuit-preserving rule set fuses adjacent rotations of the same
Pauli product and identical control condition, and removes only exact
identity rotations. Integer quarter-turns represent exp(-ikπP/8) modulo 16,
not modulo 8: the 2π rotation retains the global sign (relative phase when
controlled). Each rewrite has a replayable local rule and explicit operation
IDs; an independent linked-list verifier refuses invented rules, invalid
adjacency and altered opaque instructions. The tests compare exact integer
diagonal phases on every computational basis state of synthetic controlled
fixtures. This is not an implementation of LuWu's 17 ZX rules or a replication
of its optimization benchmarks.

The exact local phase replay also has an independently implemented dense
small-state oracle for X, Y and mixed controlled Pauli supports, tested over
every computational-basis input column. It rejects the noncommuting
Rx(π/2), Rz(π/2) order reversal, which changes an X-basis measurement from
certainty to one half on the declared |0⟩ fixture. This catches a
phase-sensitive error that identical gate counts would miss.

### Unambiguous routing topology evidence (2026-12-28)

The imported coupling graph and static lower-bound checker now use an
injective canonical tuple encoding. Distinct labels containing a separator
previously could make a nonexistent edge pass a routing certificate or
remove a real edge from a graph. The gap report additionally verifies that
the global bound is the maximum per-operation bound and that unreachable
indices are uniquely and consistently partitioned into unmapped and
disconnected operations before making any comparison. It is still a static
lower bound, not an optimal routing claim.

### Held-out learned compiler evidence with a matched shot budget (2026-12-28)

The December 24 learned coherent-error compensation paper (arXiv:2612.41425,
§5.1 and Appendix C.7) evaluates frozen policies on held-out circuits with
fresh probes; mirror outcomes admit a Bernoulli ideal-bitstring estimator.
Our separate study contract accepts only predeclared mirror-circuit fixtures
with disjoint declared training/validation/test identities, frozen policy,
same backend/epoch/evidence origin, matched evaluation shots, close paired
execution times, fresh distinct probe artifacts, and a complete equal total
shot account including attributed training, probe and extra shots. Unlike a
generic learned fidelity estimator, the mirror counts have a bounded
Bernoulli interpretation. Conditional on declared independent fixed shots,
a one-sided Hoeffding lower bound on the equal-weight mean gain for the
prespecified finite test set governs admission. It does not infer IID from
data, generalize to unseen devices, or establish quantum advantage. Missing
or incomparable evidence cannot produce a gain estimate. Synthetic tests
exercise unequal costs, leakage, stale probes, policy changes and
insufficient statistical evidence.

### Observed modular-QEC schedule trace diagnostics (2026-12-28)

The December 21 modular syndrome paper (arXiv:2612.35472 §IV.2 and Appendix
H.1) distinguishes temporal irregularity (sample coefficient of variation
of consecutive successful-check gaps), normalized Jain fairness, repeat
fraction and missed check-rounds. The new trace auditor requires the complete
valid static partition and every ordered, contiguous group window per round,
even windows with no successes. Completed-acquisition intervals must belong
to that window and cannot overlap for one check. It reports mean round time,
all four measures, boundary-inclusive maximum completion gap, and whether
the trace stops at the first completed round reaching its predeclared mean
success target. Undefined fairness/irregularity is represented as missing,
not perfection. Comparison requires the same context, evidence origin and
stopping target, and separately reports overshoot inequality. Equal
fairness and yield can hide bursty measurement timing; tests demonstrate
this as well as regularly spaced long idle intervals. These are schedule
diagnostics, not a decoder or logical error prediction.

### Bounded adaptive syndrome allocation directives (2026-12-28)

The same paper's §III.3.2 (Eqs. 2–4) defines a clipped target/yield ratio
and a damped update anchored to the fixed initial allocation. Our directive
planner implements that update on verified previous-round trace evidence,
so allocations cannot recursively drift. It also represents fixed,
gap-responsive and complete-subset policies; the last two are explicitly
hard-capped variants of the paper's potentially unbounded stopping rules.
A completed priority set may stop early; a hard-cap hit cannot be reported
as priority completion when checks are still missing. It refuses mismatched
trace context, subsequent rounds after the declared stopping target, invalid
buffer bounds, and group/global budget overruns without silently rescaling
the accepted policy. The fixed baseline is an explicit input (not a claim
to reproduce the paper's full repeated-yield calculation). These directives
consume acquisition evidence but do not execute hardware or predict
logical decodability.

### Spectral-range coordinate optimality gap (2026-12-28)

[Investigation of the Energy Landscape of QAOA](https://arxiv.org/abs/2612.26958),
December 16, characterizes finite spectra of expectation landscapes. The
new alternative to the existing two-eigenvalue cosine solver does not
require a common Fourier period or one oscillation frequency: for each fixed
parameter occurrence, subtract spectral midpoints from the generator and
conjugated observable, giving the commutator norm upper bound
Δ(generator)·Δ(observable)/2. For tied repeated coordinates these upper
bounds add by the product rule. A budgeted branch-and-bound search over a
declared finite interval uses nearest-endpoint Lipschitz cones, deterministic
observation-error intervals, and directed floating-point rounding. It
returns a conditional lower/upper objective interval and a status that
distinguishes a tolerance certificate, exhausted evaluation budget and
unresolvable floating interval. Contradictory observations are rejected
rather than fit to a false landscape. Tests cover multiple and
noncommensurate frequencies and a tied Pauli-generator fixture. The
certificate assumes the supplied spectral ranges and deterministic sample
bounds are sound; it does not apply to CVaR/nonlinear objectives, infer
confidence from arbitrary shots or prove a global multilayer optimum.

### Resource-certified adaptive depth and nested circuit initialization (2026-12-28)

[The Power of Depth in QAOA, arXiv:2612.17208v1](https://arxiv.org/abs/2612.17208) proves a depth hierarchy for a particular oracle-query ensemble. It does not imply that deeper circuits improve arbitrary scheduling instances or that depth alone measures hardware cost. The public adaptive-depth controller now optionally accepts a declared upper resource bound **before** running the evaluator, records blocked proposals separately, and rejects post-evaluation evidence contradicting that bound. A rejected upper bound is conservative, not a proof that no feasible implementation exists. The legacy post-evaluation budget and repeat-last transfer remain available. The optional identity-append initialization sets the added gamma and beta to zero: for the same cost and mixer operators, the appended ideal layer is exactly the identity. Independent basis-state comparisons in the actual state-vector engine check the full complex state. This preserves the parent circuit as a variational candidate, not the quality of arbitrary noisy hardware execution, and does not certify an optimal depth.

The preceding identity transfer is now usable by the actual full-space and constraint-subspace QAOA solvers through `initialLayerAngles`. This is a validated replacement for the first restart (not an additional optimization attempt); it also flows through the layer baseline in multi-angle mode. [Wintersperger et al., arXiv:2612.27536v1](https://arxiv.org/abs/2612.27536) studies parameter transfer across instance sizes with a MILP benchmark, reporting that its hardware results remain insufficient. Our same-problem identity extension is narrower: for fixed normalized Hamiltonians and deterministic simulation, the existing descent only accepts improvements over this seed. Tests check both engines against their own parent and multi-angle layers against their layer baseline. The claim is about the optimized objective only; CVaR does not imply monotonic mean energy, and a different instance, mixer, or noisy execution need not preserve the parent value.

### Signed reconstruction sampling cost (2026-12-28)

[Langer et al., Trading qubit count for runtime in fermionic quantum computation and simulation, arXiv:2612.41324v1](https://arxiv.org/abs/2612.41324), §IV.2, bounds each branch outcome by `Γ_max`, the maximum product of coefficient one-norms, and derives the two-sided Hoeffding failure bound `2 exp(-K ε²/(2 Γ_max²))` for normalized observables. A weighted sample is not bounded by the original observable interval. `evaluateObservableErrorBudget` now supports an explicit signed-sampling envelope tied to the same context and a mandatory absolute population-reconstruction bias stage; a final estimator must be clipped to the known physical observable interval. It uses the whole signed outcome width in the sampling radius and searches for the minimal safe-integer shot count passing the numeric gate. This exposes the quadratic shot overhead rather than rewarding a low-width plan with an undercounted cost. The reference test compares width/space-time tradeoffs with and without the signed weight budget. It is an evidence-accounting adaptation, not an implementation of fermionic matchgate compression or a proof that the supplied decomposition or bias bound is correct.

The companion `estimateBoundedObservable` processes the actual complete sample batch, rejects observations outside the declared observable/weight envelope, and returns the clipped estimate with its separate eligibility decision. Observations can falsify an envelope; they do not prove that all unseen branches obey it or that samples are IID.

### Quality-constrained distributed execution planning (2026-12-28)

[Howe et al., Resource-Aware Scheduling for Distributed Quantum Computing, arXiv:2610.30482v1](https://arxiv.org/abs/2610.30482) models quantum, communication, queue and reconstruction time separately and evaluates hardware-informed simulation, not a universal hardware speedup. Combining its runtime plan selection with the signed estimator range above, `selectDistributedExecutionPlan` now offers an opt-in common observable error/confidence contract. A plan must declare a matched program/input/observable, required bias stages, and the fixed shot count underlying its latency. Missing, incomparable, malformed or insufficient-quality evidence cannot enter the feasible set; the observable decision remains inspectable. The supplied timing estimates are not independently measured by this function. In addition, duplicate candidate identities now invalidate all rows bearing that identity, eliminating the prior contradiction where an ID could be both selected and rejected. The legacy latency-only mode is preserved and does not establish equivalence or accuracy.

### Hard optimization-evaluation accounting in both QAOA engines (2026-12-28)

The evaluation-cost concern in [arXiv:2612.27536v1](https://arxiv.org/abs/2612.27536) and the explicit oracle-query accounting in [arXiv:2612.17208v1](https://arxiv.org/abs/2612.17208) motivate a direct cap on the existing full-space and subspace solvers. `maxOptimizationEvaluations` applies across all layer restarts and subsequent multi-angle refinement, stopping before the next objective call and retaining the best accepted angles even when stopped mid-sweep. If no budget remains for multi refinement, the exact expanded layer angles are returned and the report records zero multi evaluations. The opt-in report separates layer/multi counts and whether the limit was reached. Final state reconstruction and Born measurement are outside this optimization-only count; these are classical simulator objective evaluations, not hardware QPU calls or a total oracle-query budget. The uncapped path retains its historical trajectory; this does not certify convergence or an optimal variational depth.

### Exact small CSS logical diagonal-action certificates (2026-12-28)

[Hsin, Kobayashi and Zhu, arXiv:2612.41411v1](https://arxiv.org/abs/2612.41411), submitted Dec. 24, classifies code/topology-dependent diagonal logical operations and constructs specific symmetric-product qLDPC families. Our new `certifyCssDiagonalAction` implements a separate, finite verifier for positive CSS stabilizers: it validates commuting independent checks and a complete logical-X quotient basis, then exhaustively checks that an integer-modulus diagonal phase polynomial is constant on every X-stabilizer coset in `ker(Z)`. This is necessary and sufficient for the declared ideal diagonal circuit to act on the encoded computational basis. It returns the exact logical phase table up to global phase or a counterexample, and refuses work exceeding either basis-state or phase-term-check budgets. Single-qubit transversal products are distinguished from multi-qubit diagonal circuits. Tests include Steane S vs. T (the latter fails), the 15-qubit Reed–Muller transversal T giving logical T-dagger, and a two-logical-qubit phase table. This is not an implementation of the paper's cohomological classification or its asymptotic code construction; it does not certify code distance, fault propagation, a physical gate schedule or magic-state costs.

### Global classical bound reconciliation (2026-12-28)

The [OR-Tools CP-SAT response contract](https://github.com/google/or-tools/blob/stable/ortools/sat/cp_model.proto) distinguishes the incumbent objective from a global best-objective bound (lower for minimization, upper for maximization). A feasible quantum result violating that bound is inconsistent even if the classical incumbent was not proven optimal. The scheduling comparison now explicitly rejects such contradictions in both senses, validates runtime feasibility/optimality flags and any supplied common problem digest, and exposes the conditional additive gap to a reported global bound separately from relative gap to the incumbent. A bound must come from an actual same-problem solver, and this diagnostic does not validate the proof artifact or authorize an advantage claim. Infeasible candidates and unrepresentable gap differences remain without a certified numeric gap.

### Exact artifact lineage and modular network count safety (2026-12-28)

[McCaskey et al., CUDA-Q Logical, arXiv:2609.13388](https://arxiv.org/abs/2609.13388) emphasizes compiler-derived resource artifacts and provenance. Cross-compiler comparability intentionally allows different compiler versions, but a ledger's claimed initial artifact cannot: `compareQuantumArtifactIdentity` now additionally checks compiler identity/version, generation timestamp and execution ID exactly. The ledger validates this stricter identity when imported; it still compares final artifacts across different compatible compilers. Provenance timestamps require explicit timezone-bearing ISO calendar values. This checks declared metadata, not a cryptographic signature of the artifact.

[Jacinto et al., Network Requirements for Distributed Quantum Computation, arXiv:2504.08891v2](https://arxiv.org/abs/2504.08891v2) motivates preserving Bell-pair capacity separately from fidelity. The modular FT gate rejects a per-cycle product outside exact safe-integer count range and explicitly reports an undefined positive-demand/zero-capacity ratio as `null` rather than a non-serializable infinity. It remains a declared capacity/fidelity check, not a network error or logical-failure model.

Routing-aware pruning consumes the same exact artifact-identity predicate, so even a changed generation timestamp cannot reuse route savings under an unchanged execution ID. The FT cycle gate also rejects overflow of derived classical latency or total runtime rather than allowing `Infinity` to become `null` only during serialization.

The production scheduling facade now forwards `scheduling.quantum.maxOptimizationEvaluationsPerSolve` into both full-space fallback and constraint-subspace QAOA invocations and preserves the layer/multi budget report in each `BatchQuantumReport.solutions` entry. The limit applies independently to each solver invocation (chunk/round), not to the aggregate batch, QPU execution, or annealing. A pair of scheduler-level regression fixtures forces both representations under a one-evaluation cap. Problem-specific transferred angles remain a direct solver API rather than being automatically reused across different scheduling chunks.

### Exact interaction restriction on declared affine computational support (2026-12-28)

[Gadge and Jha, The Interaction Geometry of Many-Body Quantum Magic, arXiv:2612.39792v1](https://arxiv.org/abs/2612.39792), Dec. 23 (Supplement Eq. S38), describes the affine computational support of pure stabilizer states undergoing commuting Ising-type interactions. For a declared affine support `x = offset XOR R y`, a Z-string mask `s` restricts to the character of `Rᵀs` multiplied by the sign `(-1)^(s·offset)`. `reduceAffineZPhases` computes this exact binary identity, combines integer π/8 rotations with the same restricted character modulo 16, and separates retained scalar phase. A coefficient of eight quarter-turns is scalar −1, not identity. Different characters can also have modular cancellations, so a bounded exhaustive phase table returns `global-only`, `non-global` with a witness, or `undetermined-budget` without pretending to certify an unenumerated case. The scope is explicitly the declared support and unconditional commuting Z rotations; controlled terms are rejected, because a scalar i on odd-parity support becomes a relative control phase (X-basis plus probability 1/2 instead of 1 if erased). Shared exact GF(2) helpers serve the earlier CSS logical certificate. This is not a general magic monotone, stabilizer-state classifier, arbitrary-circuit compiler, or claim of hardware advantage. Support must remain valid in the intended context.

#### Algebraic conditional stabilizer-preservation certificate

The same original paper's Supplement Eq. S41 expresses the amplitudes of a pure stabilizer state on affine support as a linear fourth-root phase and a binary quadratic sign. Hence the added phase function in units of π/8 must have relative linear coefficients divisible by four, quadratic coefficients divisible by eight, and no cubic or higher terms modulo 16. Expanding each restricted Z character as a product of `(1-2y_j)` gives coefficients `-2k`, `4k`, and `-8k` of degrees one, two, and three; higher degrees vanish modulo 16. Unique multilinear coefficients on the Boolean cube follow from subset Möbius inversion. `classifyAffineZStabilizerAction` checks those conditions exactly under an explicit monomial-update budget, with a fast sufficient certificate for even (Clifford) rotations and a concrete violating monomial when the action is nonstabilizer-generating. No exponential support enumeration is necessary. Independent small-instance amplitude comparisons, linear/quadratic/cubic counterexamples, and the cancellation of the 15 nonzero parity characters on four free bits test the invariant. This is a conditional ideal-state classification for an actual pure stabilizer initial state with the supplied support, not a measure of how much magic exists, a certificate that the initial state is stabilizer, or a hardware resource estimate.

#### From a signed stabilizer tableau to verified affine support

The original paper's Supplement Eqs. S36–S41 supplies the construction rather than assuming the occupied support. The new `certifyPureStabilizerAffineSupport` validates exactly n independent commuting Hermitian signed Pauli vectors, eliminates X-flip components using phase-aware Pauli multiplication, solves the remaining signed Z constraints over GF(2), and exposes the independent support generators and linear/quadratic amplitude phase description. A wrapper validates this ideal pure stabilizer input before invoking the modular Z-action classifier. Bell states with both parity signs, the relative-i Bell state, graph states, and fixed computational states are checked by enumerating every occupied amplitude and applying every original signed generator. This certifies the ideal state described by a complete tableau, not an arbitrary measured or noisy physical preparation; no QPU data is inferred.

#### Exact ideal second stabilizer Rényi entropy under bounded discrete affine phases

Eq. (2) of the same paper defines stabilizer purity `P₂ = 2^{-N} Σ_P |⟨P⟩|⁴` and `M₂ = −log₂ P₂`. Clifford invariance removes the affine encoding, the initial stabilizer linear/quadratic phase, and fixed ancillary basis bits, leaving a uniform pure phase state on the free coordinates. Its Pauli expectations are character transforms of XOR-shift correlations. For the declared π/8 Z rotations, relative exponents differ by even integers, so each unnormalized correlation lies in the eighth-root integer ring. `evaluateAffineZStabilizerPurity` evaluates the four integral basis coefficients by exact Walsh butterflies; squared magnitudes lie in `Z[√2]`, and fourth moments are accumulated with BigInt. It returns the exact symbolic numerator and denominator plus a floating entropy presentation, with explicit basis, phase, transform and moment budgets. The integer sign check enforces the pure-state purity bounds. A separate stabilizer-preservation proof may certify P₂=1 without exponential work. Direct independent small-state Pauli expectations, one/two independent T-type rotations (P₂=3/4 and 9/16), and odd-Bell support fixtures validate the calculation. The result is conditional on the declared ideal pure stabilizer input (or the validated signed tableau wrapper); it is not a measured hardware magic estimate, and unavailable budgets are reported without a fabricated value.

For this particular discrete commuting π/8 family, the symbolic radical coefficient additionally must be exactly zero. The ζ₈→ζ₈³ Galois conjugation of the XOR correlation fourth moment maps every rotation coefficient k to 3k and √2 to −√2. Tripling the commuting angles amounts to applying the original evolution followed by its square, a Clifford product because every doubled π/8 rotation is Clifford. Clifford invariance of P₂ therefore forces equality of the value and its conjugate. We verify this algebraic invariant with the exact integer accumulator before numeric presentation; a fixture explicitly compares original and tripled circuits. This rationality check is specific to the supplied ideal discrete commuting family.

The XOR/Walsh computational structure is also established in [Huang et al., arXiv:2512.24685](https://arxiv.org/abs/2512.24685), published in [Physical Review Research](https://journals.aps.org/prresearch/abstract/10.1103/f7ss-6tl1) in 2026 for general statevectors at numerical precision. Our narrower integer implementation uses affine support, restricted discrete phases, signed tableau validation and a separate exact Galois consistency check rather than claiming a novel general Walsh transform algorithm.

### Confidence-calibrated fixed Pauli purity intervals (2026-12-28)

The ideal exact purity above does not replace actual finite-shot evidence. Using Eq. (2) of [arXiv:2612.39792](https://arxiv.org/abs/2612.39792), `boundPauliStabilizerPurity` accepts fixed, distinct same-context Pauli observables and raw signed counts, applies a simultaneous two-sided Hoeffding bound, then propagates magnitude intervals to fourth moments. Identity is exactly one. Unmeasured observables are not zero-filled: their total fourth moment is bounded using `Σ_P μ_P² = 2^n Tr(ρ²) ≤ 2^n` and `μ⁴ ≤ μ²`, with the unmeasured count as a separate cap. This gives an analytically conservative interval for the purity and corresponding moment entropy under the fixed-set identically prepared IID ideal-readout assumptions; numeric endpoints are outward-adjusted in binary64. An impossible lower squared-moment sum or a negative identity outcome is reported as inconsistent evidence, not an entropy value. Tests compare synthetic complete T-state shot counts against the independent exact 3/4 reference, cover partial Bell measurements, and reject cross-context and malformed evidence. The entropy is a pure-state M₂ interval only with an independent purity assumption, not a standalone mixed-state magic witness or real hardware measurement.

### Deterministic residual scan accounting off the relaxation hot path (2026-12-28)

The SPFA-based `MinCostFlowPotentials` originally increments the residual scan counter for every eligible edge inside the relaxation loop. Since capacities do not change during a shortest-path phase, the count can be accumulated once per dequeued node from its current positive-residual adjacency count. Initialize those counts after dirty/Bellman–Ford repair; update them on each augmentation when forward capacity crosses to zero and reverse capacity becomes positive. This restores the same relaxation branch shape as `MinCostFlow` while retaining the original exact metric semantics. Cold, zero-flow repeat, negative-cycle incremental repair, and fractional-capacity snapshots of flow, cost, metrics and potentials agree with the prior version; all WDP reference families also agreed bit-for-bit in a direct before/after run. Three paired large-family seeds gave median after/before ratios 0.942, 0.932, 0.956 (95% intervals [0.764,1.056], [0.835,1.022], [0.812,1.036]); small-family medians 0.890, 1.040, 1.020 also had intervals containing 1. Both A/A controls passed. These are inconclusive wall-clock differences, not proof of a speedup or a quantum advantage; the structural instrumentation reduction and identical deterministic counts are the demonstrated change. No performance threshold was relaxed.

The residual-graph audit also found a self-loop index collision: forward and reverse arcs share one adjacency array, but the previous index calculation returned the reverse arc and pointed the forward arc at itself. Both min-cost flow engines now preserve the actual forward index and reciprocal residual link. The SPFA-only engine rejects an improving self-loop rather than enter an unbounded negative-cycle relaxation; the cycle-repair engine rejects a negative loop on a fresh graph as before, but correctly cancels a newly inserted negative self-loop after an existing solve. Regression fixtures check stable arc references, exact cost improvement, and idempotence. This is a classical scheduling-network correctness improvement, independent of quantum-speedup claims.

### Exact cross-layer Pauli reordering and fusion (2026-12-28)

[Du et al., CASCO, arXiv:2612.40270v1](https://arxiv.org/abs/2612.40270) (Dec. 24) motivates moving communication gates before fixed hardware placement/layering. We implement a restricted, phase-exact adjacent commutation rule for the project's existing integer π/8 Pauli-rotation compiler, not the paper's complete ZX library or zoned atom backend. For uncontrolled generators, commutation is even anticommutation parity on shared Pauli coordinates. A controlled rotation has generator `(P - Z_control P)/2`; requiring every component of two such generators to commute is sufficient for exact exponential commutation. This avoids falsely ignoring the control projector and protects a controlled 2π relative phase. The bounded `fuseCommutingPauliPhases` planner only moves a rotation across proven commuting predecessors to expose a fusion. The original linked-list verifier replays each adjacent swap as well as identity/fusion rules; opaque operations block motion and exhausted budgets cannot authorize a move. Dense independent matrix-column tests cover mixed X/Y/Z, controlled operations, random circuits and negative reorders. This proves equality of the declared gates, not native Rydberg costs or universal optimality.

### Communication-aware schedule with replayed semantic equivalence

`planPhaseCommunicationSchedule` carries the CASCO-inspired exact commutation condition into the existing discrete-event scheduler. Under one explicit timing model, the baseline preserves input order for overlapping qubits, while a candidate relaxes only shared-resource precedences with a sufficient exact Pauli commutation proof. Both reserve identical exclusive qubit resources; opaque operations are global barriers and unchecked pairs preserve their precedence. Each result independently replays all inversions as adjacent exact commutations before the comparison. The lexicographic decision considers declared communication-active interval union, total makespan, and communication start stages. A fixture reduces two communication intervals to one by moving a commuting two-qubit rotation before a long single-qubit operation; a noncommuting projector case cannot do so. Durations and communication classification are supplied, and the model is a bounded greedy scheduling proposal, not actual neutral-atom movement, native pulse timing or an optimal schedule proof.

A separate `verifyEventDrivenSchedule` now checks supplied resource schedules independently of the greedy construction: exact safe-integer intervals and durations, complete one-to-one operation coverage, matching resource sets, dependency completion, exclusive half-open resource occupancy, and recomputed makespan. The communication planner requires both this timing witness and exact adjacent-commutation replay. Invalid identities and duplicated dependency declarations are rejected consistently. Verification is feasibility only, not an optimality proof; tests deliberately forge overlap, early dependencies, duration, resources, operation IDs and makespan while accepting a deliberately delayed feasible schedule.

### Branch-aware real-time error-decoding component and timing evidence

[Venere et al., Real-Time Dynamic Decoding for Fast Transversal Architectures, arXiv:2612.40740v1](https://arxiv.org/abs/2612.40740) (Dec. 24) composes operation-specific detector error model (DEM) components and selects gate-specific experts in the TRAQ decoder following actual decoded outcomes. `verifyDynamicDecoderTrace` adapts this concern as a finite acyclic single-decoder-stream validation contract: the realized logical path must follow the selected decoded bit, each event must bind the matching context, operation, DEM component and expert, and prefetch is distinguishable from selecting the actual adaptive component. Decode start follows syndrome/data and component readiness; adaptive gate start follows applied feedback, dependencies cannot be hidden by an overlapping decoder, and response and total duration budgets are explicit safe ticks. Cached components and static gate overlap are allowed. Synthetic tests falsify stale experts, wrong branches, early adaptive selection, missing feedback, latency overruns and incomplete traces. This checks execution evidence only, not the paper's FPGA implementation, DEM generation, decoder accuracy or logical error rate.

#### Exact parity composition of declared independent detector-model fragments

Inspired by the operation-specific component assembly in [arXiv:2612.40740](https://arxiv.org/abs/2612.40740), `composeDetectorModel` models a narrow but explicit case: a pinned manifest of component instances contributes detector and logical parity fragments of global Bernoulli fault events. Fragments bearing the **same** physical fault identity are XORed first, preserving correlations across component boundaries. Only distinct declared-independent Bernoulli faults with identical final effect signatures may be combined via the odd-parity probability `p+q−2pq`, using reduced BigInt fractions and a rational bit budget. A zero net effect is recorded separately; missing components or fault fragments, stale identities, duplicate effects and unknown labels cannot silently enter the model. Tests cover a shared fault cancelling detector/logical effects across components and independent 1/10 and 1/5 faults combining to exactly 13/50. It does not establish physical independence, model mutually exclusive Pauli outcomes, build the full paper's DEM compiler or simulate logical failure. The independence assumption must be justified by the caller's fault model.

Canonical fault-ID order makes the exact rational work limit independent of input ordering. The composed model includes sorted declared detector/logical universes and a SHA-256 digest of the normalized model body; a dynamic decoder program can bind its expected component identity directly to that digest. A trace fixture verifies the bound model and rejects a changed detector universe even when its nonzero mechanisms are unchanged. The digest identifies the declared composed artifact, not a trusted signature or independent validation of physical probabilities.

### Native multi-qubit gate logical-failure break-even evidence

[Zheng, Yu and Gao, arXiv:2612.40682v1](https://arxiv.org/abs/2612.40682) (Dec. 24), §IV.3 and Appendix E.2, distinguishes circuit compression from reduced logical failure, and compares native CZZ with reference CZ at a fixed subthreshold CZ rate and matched auxiliary noise. The reported crossings depend on architecture and erasure decoding; they are not universal. `evaluateNativeGateBreakEven` requires a declared common code/program/decoder/operating context and evidence origin, unique execution IDs and fixed equal trial counts. It inverts one-sided binomial KL Chernoff bounds with a simultaneous Bonferroni allocation to all arms; zero failures still have a positive upper confidence bound. It reports native logical failure comparisons independently from entangling, auxiliary-operation and exposure deltas. Tested better/worse ratio points form only a discrete bracket conditional on monotonicity, never an interpolated threshold; conflicting supported ordering is explicit. Small-binomial enumeration cross-checks interval coverage, including rare events. No synthetic fixture is a hardware experiment, and fewer gates alone cannot authorize a logical advantage claim.

#### Exact joint erasure–Pauli channel parity and screening

The native-Rydberg study (arXiv:2612.40682v1 §III, IV.2, App C) emphasizes joint erasures and correlated target phase errors: a decoder may see cancellation of correlated flips in a measured parity, and screening changes which events survive. `analyzeJointErasurePauliChannel` accepts a complete mutually exclusive joint categorical model, checks exact probability normalization and surviving-site Pauli support, and computes actual joint erasure/fault masses, screening acceptance, flagged/unflagged parity, and conditional parity-flip probability with exact reduced fractions. A correlated pair of Z errors on an X⊗X parity cancels before probabilities are aggregated; a single Z flips it. The module distinguishes undefined conditional probability when no parity is available. Shared exact-probability arithmetic now serves both this categorical channel and the earlier independent Bernoulli DEM model without conflating their assumptions. No site-independent factorization, physical channel reconstruction or logical-error claim is made.

### Exact ideal CSS Hadamard and site-permutation certificate

[Steffan, Choe and Eberhardt, arXiv:2612.40645v1](https://arxiv.org/abs/2612.40645) (Dec. 24), Fig. 1 and the protocol description distinguish the transversal H and site-shift stage, which exchanges the X/Z stabilizers and boundaries, from subsequent code deformation and logical byproduct correction. `certifyCssHadamardPermutation` verifies the narrower stage for declared positive CSS codes: it requires independent commuting checks and complete symplectically paired logical X/Z quotient bases, verifies the two stabilizer-image spans after the site permutation, and computes the exact logical interchange matrices by binary pairing. An optional logical permutation is checked explicitly, so code-space preservation alone cannot authorize a specific logical Hadamard. Tests include the Steane code, a repetition-code/dual-code pair, nontrivial logical permutation, zero logical dimension and independently transformed encoded amplitudes for a general logical basis change. This is an ideal code-space isometry certificate, not the full tile-code deformation protocol, a distance proof, a physical connectivity schedule, or a fault-tolerance claim.

### Auditable joint channel identities and site marginals

The categorical report also exposes exact single-site erasure/X/Y/Z/clean marginals and a SHA-256 identity of the declared joint channel (including context and sorted normalized category records, independent of parity/screening query). Identical one-site marginals are not an equivalence certificate: for two physical phase-error marginals of 1/100, the independent, perfectly shared and mutually exclusive models have pair-fault masses 1/10000, 1/100 and 0 respectively, but X⊗X parity-flip masses 99/5000, 0 and 1/50. The analytic regression checks all three exact models, their distinct artifact identities, and representation-order invariance. These are declared categorical toy distributions, not measured logical failure rates.

### Two-time-point circular confidence evidence for a declared single-tone energy gap

[Scully et al., arXiv:2612.39794v1](https://arxiv.org/abs/2612.39794) (Dec. 23), §IV.3 and Appendix D, analyze direct vs. independent energy-difference measurements and the preservation of a small signed difference even when individual frequencies alias. `boundSingleToneEnergyGap` implements a narrower fixed-shot guard using two complex quadrature samples per series, at zero and a fixed positive time. Simultaneous two-sided Hoeffding bounds on raw ±1 means enclose each complex amplitude in a disk. If that disk excludes zero, its angular half-width is at most arcsin(radius/center magnitude); the initial phase cancels, and angular errors add under direct or independent-arm subtraction. The result is wrapped on the circle before applying the declared strict Nyquist gap prior. An arc crossing the ±π cut or an unresolved amplitude cannot pass as a unique linear energy interval. Tests include opposite-side aliasing of individual energies, a nonzero complex initial phase and low-contrast/inconsistent evidence. This assumes true single tones, fixed IID quadrature shots, ideal readout and a justified gap prior; it neither validates those assumptions nor implements MUSIC/ESPRIT, demonstrates their scaling, or infers an empirical direct-estimation advantage.

The single-tone gate binds every raw count to its series, quadrature, time, context and unique execution identity. Nonintersecting magnitude confidence intervals between the two times refute the constant-amplitude premise at the stated simultaneous confidence level; intersecting intervals do not establish the premise.

### Ideal degree-one energy-filter reference using a two-dimensional Ritz projection

[Suzuki et al., arXiv:2612.39799v1](https://arxiv.org/abs/2612.39799) (Dec. 23), Propositions 2–3 and §III.C, relate one-step optimal geodesic descent to linear polynomial filtering. We implement a classical reference for the ideal declared finite spectral distribution: rescale occupied energies to [0,1], construct the two-dimensional Krylov compression in the normalized initial state and centered-energy direction, and compute the higher Ritz eigenvalue as the annihilating root. The lower Ritz value is the degree-one minimum; we independently reweight the original probabilities and require numerical agreement with it and observable decrease. Stable eigenvalue evaluation avoids division by a noisy skewness. Zero occupied variance is stationary; poorly resolved variance or noncredible numeric progress is explicitly unresolved. Tests compare a dense independent angular scan, exact two-level annihilation, affine energy rescaling, and unoccupied levels. The conditional ideal distribution cannot invent population at an unoccupied eigenvalue; lower mean energy is not a proof of global ground-state fidelity. This does not implement a hardware filter, estimate its shot cost, or reproduce a quantum speedup.

#### Bounded greedy versus coordinate-adapted polynomial roots

The same paper §III.C (Eq. 45 and subsequent root-adaptation procedure) motivates revisiting independent linear factors rather than assuming sequential one-step optima produce a globally optimal polynomial. `planAdaptiveSpectralFilter` uses the ideal one-step reference, with explicit moment-evaluation and conservative factor-evaluation limits, to build a greedy filter and perform bounded root-coordinate sweeps. Each leave-one-root-out distribution is rebuilt from the initial support in log space: dividing the current weights by a removed root would irreversibly discard exactly annihilated components. A candidate is independently reweighted before accepting strictly decreasing energy; numerical underflow of a positive weight refuses the candidate. On an independently generated five-level example, the degree-two greedy normalized mean is 0.047853244399 and one coordinate sweep lowers it to 0.009251527814; direct polynomial products verify the final probabilities. This is an ideal classical, problem-specific comparison, not global degree-two optimality, noise robustness, resource-equivalent hardware performance, or quantum advantage.

### Event scheduling makespan lower bounds with explicit resource-subset witnesses

For the event-driven FTQC scheduler motivated by [Bharadwaj et al., arXiv:2605.14042v3](https://arxiv.org/abs/2605.14042), `evaluateEventScheduleGap` now first verifies the proposed feasible timeline and independently constructs a weighted precedence critical path and exclusive-resource workload lower bounds. For any subset sharing a resource, every start is at least the minimum precedence head, every finish is at most the makespan minus its own mandatory successor tail, and the exclusive intervals have total duration equal to subset work. Therefore minimum head + work + minimum tail lower-bounds makespan. Descending head and tail prefixes provide additional valid bounds with deterministic witnesses without exponential subset search. Exact BigInt bounds are compared to the verified safe-integer makespan; equality certifies makespan optimality **only** in the declared fixed resource/precedence model. A positive residual gap is to the bound, not the unknown optimum. An independent exhaustive order enumeration checks 80 small resource DAGs; an analytic fixture tightens precedence-only 14 cycles to a proved 18-cycle optimum. The phase-communication planner now reports separate makespan evidence for each semantic-replay-verified precedence graph, without extending the proof to its different communication objective or physical backend.

#### Bounded exact classical event-scheduling baseline

`solveExactEventSchedule` augments the greedy list scheduler and static lower-bound witness with a small-instance deterministic branch-and-bound reference (up to 12 operations, 64 resources per operation, and a declared node cap). Every feasible schedule induces a nondecreasing start-time order; the earliest placement of each job in that order cannot be later than the corresponding feasible placement. Consequently enumerating all precedence-respecting serial orders suffices for makespan optimality in this fixed exclusive-resource model. Pruning uses the verified incumbent, current makespan, and each resource's current release plus remaining mandatory work. Every retained incumbent is independently checked; an exhausted node budget returns a feasible schedule and the static lower bound rather than a false optimality proof. The independent exhaustive oracle agrees across 80 small DAGs, including a fixture improved from greedy 11 to optimum 9 cycles and a 16-cycle optimum not attained by the elementary lower bound. This supplements, but does not replace, strong CP-SAT/MILP baselines at realistic scale; it makes no quantum-advantage or hardware claim.

#### Actual independent MILP backend and cross-language validation

The optional `scripts/event-schedule-milp.py` uses [SciPy's documented MILP interface](https://docs.scipy.org/doc/scipy/reference/generated/scipy.optimize.milp.html) to HiGHS, rather than relabeling the custom branch-and-bound as MILP. It builds integer start/makespan variables, precedence constraints, and one binary disjunction per pair sharing an exclusive resource; a bounded serial horizon supplies the big-M coefficient. Numerical incumbents undergo independent integer duration/precedence/resource/makespan verification. Numerical solver status and dual bound remain separate from an exact elementary lower-bound proof. The SHA-256 model identity is shared with TypeScript's `eventScheduleProblemDigest`, including canonical Unicode identifiers and excluding greedy priorities. In an existing Python environment with SciPy 1.17.0, 24 seeded five-operation MILPs agreed with independent exhaustive optima, plus the 9- and 16-cycle fixtures. Run `python scripts/event-schedule-milp-test.py` and `node --import tsx scripts/event-schedule-milp-crosscheck.ts` to reproduce; choose `PYTHON` for the latter if necessary. No auto-installation or npm production dependency is introduced. The optional crosscheck verifies the MILP schedule and model digest in TypeScript, then independently proves the small-instance optimum. The external solver's reported gap and wall-clock cost alone cannot promote a quantum-advantage claim.

### Qubit Bures fidelity dynamics with interior-trajectory variation

[Isa, Majtey and Osán, arXiv:2612.39783v1](https://arxiv.org/abs/2612.39783) (Dec. 23), §II Eq. 3 and §VI Eqs. 43–55, distinguish fidelity backtracking from loss in spectral/norm rate inequalities. `evaluateQubitBuresRate` computes the qubit's regular sensitivity using the Bloch vector and determinant ratio, the three Schatten bounds and their qubit ordering; subtracting the sensitivity operator's scalar part from a traceless tangent gives the direct tighter bound |r0−a r| |dr/dt|/2. The pure-reference linear derivative is separate from a mixed-reference current-rank boundary, for which no regular derivative is manufactured. In `evaluateQubitBuresTrajectory`, the *declared piecewise-linear* Bloch path has concave fidelity on each segment. Its maximum is determined by projecting the fixed reference onto the segment direction and solving the one-dimensional stationarity condition; thus total variation counts interior returns even when sampled endpoints have identical fidelity. Infidelity uses squared distance between the corresponding four-dimensional hemisphere lifts to reduce cancellation. A maximally mixed reference and a path through +0.8 to −0.8 have endpoint infidelity 0.2 and total variation 0.6, yielding the trajectory benchmark 2/3 for duration 2. Finite differences and dense independent sampling check noncommuting paths; rank-changing endpoints remain continuous. The formulas are evaluated at binary64 precision for an explicitly declared interpolation and admissible tangent, not a certified interval for an unknown measured trajectory, a control design or a hardware speed claim.

#### Commuting high-dimensional signed-spectrum fidelity-rate diagnostic

The same paper §IV Eq. 39 provides the diagonal-state sensitivity eigenvalues and distinguishes level-indexed exact rate from the independently descending singular-value pairing. `evaluateDiagonalBuresRate` numerically evaluates both, plus the three Schatten majorants, for bounded declared diagonal density distributions and trace-preserving tangents. It additionally computes the extremal absolute pairing of the *signed* tangent eigenvalues and sensitivity eigenvalues by the same/reversed-order rearrangement inequality. This is the tight orientation-free bound among permutations of the two diagonal spectra and retains information lost by absolute singular values. Six qutrit permutations verify the extremum. On the original cascade parameters (Eq. 41), independent trapezoidal integration of 8,000 intervals reproduces the four reported QSL numbers within 2e-5 and the monotone-fidelity time of 2; the signed bound is stronger than the singular-value parent on this synthetic path. Numerical quadrature is a replication diagnostic, not a rigorous enclosure of an unknown trajectory, and no universal mutual ordering of the three Schatten descendants is assumed above dimension two.

#### Analytic integrated qubit spectral-parent and traceless envelope

For each nonconstant declared linear Bloch segment, write its position as r_perp + x u with |u|=1 and cap²=1−|r_perp|². The spectral-parent integrand from Eq. 52 integrates to (segment length + s0 Δθ)/2, where θ=atan2(x,sqrt(cap²−x²)) and s0=sqrt(1−|r0|²). The angle change remains finite at pure endpoints, avoiding numerical quadrature of a divergent instantaneous determinant ratio. Bounding |r0−a r| by |r0|+a max(|r_start|,|r_end|) gives a no-weaker traceless-tangent envelope integral by the same formula with the respective norm factors. The path evaluator reports both trajectory speed-limit ratios separately from the exact fidelity-variation ratio, declines unresolved numeric integrals, and applies a small outward numerical guard (not interval-certified transcendental arithmetic). The pure-endpoint crossing from a maximally mixed reference has analytic parent integral 1.5+3π/4 and traceless envelope 3π/4; an independent regular-path midpoint quadrature corroborates the integrated formula. No assumption is made that an arbitrary physical control path agrees with the declared interpolation.

### Delayed atom-loss exclusivity factor with exact local message algebra

[Liu et al., arXiv:2612.40386v1](https://arxiv.org/abs/2612.40386) (Dec. 24), §3.1–3.2 Eqs. 5 and 10, groups alternative first-loss times into classes and assigns one class per raised flag, with independent fair flips only inside the selected envelope. `evaluateLossExclusivityFactor` evaluates this local mixture's exact sum-product algebra in the log domain, rather than treating per-mechanism marginal probabilities as independent. For each class it accumulates finite log factors and the count of exact zero factors; removing one target's own factor can therefore recover a valid extrinsic message even under hard conflicting evidence, without dividing by zero. Class posteriors and extrinsic messages remain separate, and a zero joint evidence is explicit. A null log probability indicates zero model support, not an underflowed rounded numeric probability. Work is bounded by the class-mechanism product rather than enumerating all configurations. The overlapping three-class example excludes simultaneous flips of mechanisms 1 and 2 despite nonzero individual marginals; 60 independently enumerated small models and a 2,048-mechanism underflow stress case test the rule. This is the declared uniform-envelope local factor, not the paper's full merged loopy BP/MWPM decoder, a proof of uniform physical envelope distributions, or measured logical-error improvement.

#### Exact chronological loss-location priors with imperfect readout

Appendix B.1 Eq. 14 of [arXiv:2612.40386](https://arxiv.org/abs/2612.40386) conditions the first-loss distribution on the observed readout. `deriveDelayedLossPriors` computes each survival-weighted hazard as a reduced BigInt rational, groups equivalent mechanism supports, includes the empty envelope of surviving atoms, and conditions using independently declared true-positive and false-positive readout probabilities (for either observed flag value). It reports the exact survival posterior separately even if its envelope merges with a loss location; impossible readouts never generate a fake posterior. Compatible log probabilities feed the local exclusivity factor directly, preserving a positive exact class whose numeric probability underflows; class posterior logs remain explicit. Two hazards 1/10 and 1/5 yield first-loss masses 1/10 and 9/50, not independent simultaneous losses. An 1,100-location survival stress case preserves the log of 2⁻¹¹⁰⁰ even though its binary64 probability rounds to zero. Hazards and readout sensitivity are declared model inputs, not inferred calibration data.

#### Bounded exact syndrome posterior oracle for categorical loss envelopes

Equation 6 of [arXiv:2612.40386](https://arxiv.org/abs/2612.40386) combines background Bernoulli errors and distinct flag contributions by XOR before conditioning on detector parity. `evaluateExactLossSyndrome` is an independent small-model oracle: a class of fair binary generators induces a uniform distribution over the GF(2) span of its detector/logical signatures, because each image has equally many preimages. It computes the basis, rather than enumerating dependent generator assignments, and expands only the bounded image. A mixture over exact rational class priors is combined with background and distinct declared-independent flags by BigInt common-denominator XOR convolution. Complete model identity is hashed with a supplied source DEM identity; the detector observation is reported separately. State, work and rational limits return no partial posterior. An impossible syndrome cannot be promoted; a feasible one yields the exact conditional logical distribution, all MAP ties and conditional MAP decision risk, which must not be conflated with a measured logical failure rate. Thirty independently enumerated small models verify the calculation, including forbidden joint loss classes, dependent generator images and cancellation across separate flags. The input can use the exact first-loss class priors above. This is a classical exact reference for small declared envelope models, not a scalable physical decoder, a proof of loss-independence assumptions or a hardware performance claim.

### Revocable decoder trace with retiring-check and causal feedback witnesses

[Wang and Mueller, TimeLeap, arXiv:2612.41187v1](https://arxiv.org/abs/2612.41187) (Dec. 24), §4.1–4.2, permits reopening the last committed round if a newly retiring check is inconsistent, with one retry and explicit unsolved outcomes. `verifyRevocableDecoderTrace` checks a narrow declared hard-decision trace independently: it derives the last check round for every variable, the round in which each check actually retires, and recomputes every retiring XOR parity before accepting a commit. A failed first proposal may revise exactly the most recent tentative committed round, once; failed retries may terminate as unsolved. Model identity, round readiness, exact proposal coverage and parity-audit work limits are explicit. For adaptive operations consuming a decoder result, the verifier additionally requires an irrevocable round, a canonical digest of the current hard decisions and a declared finite feedback latency budget. It cannot silently rewrite a correction already released to an external consumer. Tests show a retiring check forcing a previous bit to change, rejection of speculative or stale feedback, forged acceptance, second retry, early seal and excess latency. This validates a causal evidence contract for the declared trace; it is not the actual GPU BP kernel, proof of decoder accuracy or hardware throughput.

### Verified event-scheduling evidence facade

The event makespan lower-bound and exact-search reports now carry the canonical model digest used by the independent SciPy/HiGHS MILP; the phase communication baseline and its relaxed graph receive distinct digests when their constraints differ. `compareEventQuantumSchedule` joins the existing publication-safe scheduling comparison contract to this concrete event model: the candidate is independently verified, its own makespan bound is recorded, an actual bounded classical solve supplies its measured cold-run latency and proof/gap, and both are compared only on their matching minimization model. A budget-limited exact baseline is not marked proved, even when the candidate's independent resource bound itself certifies optimality. Tests cover the 11-vs-9-cycle fixture, a candidate matching the optimum, an exhausted classical budget and a forged timeline. Quantum timing/resources and evidence origin remain supplied declarations, so the result never authorizes a quantum advantage claim.

#### External MILP evidence verification and measured-vs-proved distinction

`verifyEventMilpBaseline` accepts the actual optional SciPy/HiGHS artifact and independently reconstructs the problem identity, feasible timeline, objective and static exact lower bound in TypeScript. An optional bounded exact cross-check can prove the incumbent or expose a numerical solver's alleged optimum as contradicted by a better feasible schedule. A timed-out feasible MILP remains a classical baseline with an independent gap, but a reported numerical optimal status is retained only as metadata until an integer proof is available. The actual cross-language script now exercises this verifier, and synthetic fixtures reject a forged digest or timeline and differentiate a solver-optimal 16-cycle case requiring further proof from a contradicted 11-cycle claim. The resulting baseline conforms to the existing scheduling comparison evidence contract without granting advantage on declared or uncontrolled timings.

### Evidence-bound exact decoder decision crosscheck

`evaluateLossDecoderDecision` recomputes the independent bounded syndrome posterior instead of trusting a decoder's asserted optimum. Every prediction binds a unique execution identity, exact declared model digest, detector observation and ordered logical labels. A model-matched decision is compared with the exact MAP set, carrying its own conditional risk and the excess conditional risk as reduced rationals; impossible syndromes and exhausted budgets cannot authorize a decision. A direct integration test runs the chronological first-loss prior through the syndrome oracle and the decision comparison: the alternative class masses conditioned on a loss flag are 5/14 and 9/14; after a common detector event the less probable logical decision has conditional risk 9/14 versus MAP risk 5/14, excess 2/7. Separate tests reject stale model and logical labeling or a missing posterior. These are model-conditional small-instance checks, not measured physical logical error rates or a claim of BP accuracy at scale.

### Keep wall-clock X1 evidence uninstrumented during the coverage workflow

GitHub CI on ee5b34e, Ubuntu/Node 24 (run 52318840542, job 161808056825), passed the original X1 hot-path timing file in the sequential uninstrumented shard and all 169 shard files. The same assertion failed only in the concurrent V8-instrumented coverage invocation (upper confidence endpoint 0.852 versus the unchanged 0.850 threshold), with no production core diff in the batch. The coverage instrumentation is not a valid wall-clock measurement context. The runner now executes the entire X1 file independently with V8 coverage disabled **before** the instrumented coverage pass; failure still sets the coverage command's nonzero exit. Only the two specifically named timing assertions are suppressed in the instrumented pass, while numerical equality remains instrumented. The sequential full test runner isolates X1 as well. Pure planning tests require the timing file, prove that each discovered full-test file runs once, and verify the coverage plan and exact skip scope. The old numerical thresholds, A/A controls, shard gate, coverage thresholds and security checks remain unchanged. A local R17 timing failure was also retained in the evidence: arithmetic passed and the isolated retest was 3/3 after reference-load drift rejection; the complete rerun was 1626 pass / 4 skip / 0 fail before this runner change. No wall-clock improvement is claimed.

Both coverage commands also run the file/topology planning regression tests as preflight in addition to the existing coverage-reporter checks. This makes the isolation contract a recurring CI gate rather than a local-only assertion.

### Forest-only loss belief propagation with exact support in log messages

[Liu et al., arXiv:2612.40386v1](https://arxiv.org/abs/2612.40386) (Dec. 24), Appendix A.1, establishes exact sum-product marginals on the acyclic merged factor graph. `evaluateTreeLossBeliefs` verifies the bipartite graph is a forest before performing upward and downward extrinsic messages through binary priors, XOR constraints and the local loss-class factors. Prefix/suffix XOR and pointwise products avoid quadratic per-factor message recomputation. Direct log-likelihood inputs to the existing exclusivity factor preserve support even when a positive numerical probability rounds to zero. A zero joint component, graph cycle or work-budget exhaustion returns no purported marginals. The forest fixture agrees with the independent exact categorical syndrome oracle; 50 further small parity forests agree with brute-force joint enumeration. Per-variable posterior probabilities are not a joint logical distribution; the method does not claim exactness on loopy surface-code or qLDPC Tanner graphs, reproduce the full BMPE/MWPM decoder or infer hardware speed.

#### Compile the declared loss model into merged-variable forest factors

The paper's Eq. 6 and Appendix A.1 establish that detector observations depend on the XOR of background and per-flag contributions; our forest reference now has a constructor from the same exact declared model used by the syndrome oracle. `evaluateMergedLossForest` creates separate background, flag and merged variables, one XOR equality per mechanism, one loss exclusivity factor per flag, and detector parity factors on the merged variables only. Exact rational priors enter as logs using a shared bounded-integer representation, not a floating probability round-trip. It evaluates individual merged marginals only when the resulting graph is a forest, rejects an extra overlapping flag that induces a cycle, and crosschecks both the single-flag and independent-background cases against the exact syndrome posterior. Empty contradictory detector checks remain impossible. This is a model-construction and small-graph inference reference; it does not infer joint logical parity from independent marginals or claim loopy BP accuracy.

### Exact structural identifiability of patch noise parameters

[Cao et al., arXiv:2602.19722v4](https://arxiv.org/abs/2602.19722) (revision Dec. 24), §III.1–III.3, establishes that for declared independent mechanism probabilities below 1/2, exact patch marginals identify their vector iff the restricted-support incidence matrix has full column rank; with tied parameters, the incidence entries count multiplicity. `evaluatePatchNoiseIdentifiability` constructs rows for each nonempty restricted detector support within each patch, using tied parameter IDs as columns, and performs bounded sparse elimination modulo the 31-bit prime 2³¹−1. Full modular rank certifies full rational rank. A lower modular rank does not imply rational deficiency: for bounded small matrices an exact integer elimination fallback either certifies rank or constructs a nonzero integer kernel vector and verifies it against every row. Operation, row, storage and integer-size limits return undetermined, never a false deficiency. The three single-detector patches for pair mechanisms ab, ac and bc give determinant magnitude 2: full rational rank **despite** rank deficiency over GF(2). Tests independently enumerate integer minors on 40 small random layouts, check tied multiplicity and a detector-invisible parameter, and verify canonical ordering. This is identifiability from exact population marginals under the declared independent model, not finite-shot numerical stability, likelihood fitting, logical-effect inference, or a hardware advantage claim.

#### Fixed-patch finite-shot confidence for the Walsh log-rate inversion

Equations 8–9 of [arXiv:2602.19722v4](https://arxiv.org/abs/2602.19722) invert positive parity expectations to nonempty restricted-support transformed noise rates. `boundPatchNoiseMoments` constructs every parity count from a declared raw syndrome histogram using an exact BigInt Walsh transform. A simultaneous Hoeffding allocation over the fixed nontrivial parities requires no independence between parity statistics computed from the same shots. Nonpositive or sign-unresolved moment intervals block logarithmic inversion; positive log intervals are propagated through the signed Walsh inversion before intersecting the nonnegative effective-rate domain. The program refuses inconsistent negative effective-rate evidence, and maps the resulting intervals to effective probabilities with expm1. A directly enumerated two-detector distribution with three overlapping independent faults verifies intervals containing the reference 0.1, 0.2 and 0.05; additional cases cover impossible negative parity, unresolved contrast and zero fault rates. Confidence is local to one fixed patch, not an automatic simultaneous guarantee over adaptively selected patches. This does not fit the original global tied parameter vector, prove model independence, infer logical effects from syndrome counts, or substitute for actual held-out measurements.

#### Joint-confidence enclosure for tied global noise parameters

The same paper's patch incidence relation y=BAξ is now used with raw fixed-patch counts instead of only exact population rank. `boundPatchNoiseParameters` requires one observation for every declared patch, allocates a single confidence budget over all patches, obtains conservative positive-moment log-rate intervals, and constructs the nonnegative coefficient rows including tied multiplicities. It propagates upper and lower bounds through each nonnegative sum using all other parameter bounds, with explicit numerical outward margins and bounded work/pass counts; it checks row consistency, rejects unmodeled restricted supports that are demonstrably nonzero, and leaves unobserved parameters unbounded in log rate. Layout and histogram digests bind the result. Structural full rank remains distinct from finite-shot enclosure width. Tests contain known three-mechanism parameters, constrain a twofold tied rate, retain a detector-invisible parameter's open physical upper limit, and reject unmatched, inconsistent, unresolved or budget-exhausted data. The enclosure is conservative under the declared fixed independent DEM and sampling assumptions, not a tight linear optimization, a dMLE fit or an empirical logical-error result.

### Correct simulated FIFO decoder service and unserved-block semantics

The repository-wide review found a separate defect in `ft-qaoa`'s decoder fleet simulation: queued windows could only restart on the next arrival rather than at an intervening service completion, and waiting work at the end of the observed prefix contributed no final latency. Motivated by the need for explicit decoder latency accounting in [TimeLeap, arXiv:2612.41187v1](https://arxiv.org/abs/2612.41187), the simulator now assigns each incoming window to the earliest-free server in its static block fleet using a min-heap, tracks all prefix completions and unserved blocks, and reports the fleet's latency as unknown when any block lacks service. The utilization ceiling stays unchanged; it is a capacity criterion, not a hardware deadline proof. The independent scanning FIFO reference and deterministic tail regression check the scheduler; the secondary package's 82 tests, typecheck, lint and build pass. The regenerated seeded exp3 JSON/Markdown reports explicitly distinguish modeled service and unserved capacity. This is a correction of the project's queue model, not an implementation or replication of TimeLeap's GPU decoder.

### Spectral-band evidence for gap-agnostic ground-state and energy-PAC preparation

[Gap-Agnostic Ground-State Preparation via Quantum Bandits, arXiv:2612.40272v1](https://arxiv.org/abs/2612.40272) (Dec. 24), Theorems 1.1–1.3, distinguishes unique ground-state fidelity, unguided energy-PAC and guided energy-PAC criteria. `evaluateSpectralBanditProfile` computes the distinct leading scaling terms using declared excitation energy intervals and eigenspace multiplicities. It uses log-domain inverse-gap sums, treats a zero lower gap as unresolved, and computes bounds on the weighted clipped guided sum by allocating probability within the supplied mass boxes. A declared lower bound on ground amplitude is required to price the guided term. The paper's leading-factor form gives about 223.6 for the example with ground mass 0.0001, tolerance 0.01 and other support at gap 0.5, versus the worst-case guided expression 10000; the separate unguided PAC term is about 173.2, so this fixture does not demonstrate guided dominance. The report excludes constants, logarithms, oracle construction, guide preparation and implementation costs; numeric enclosures have outward guards, not certified transcendental interval arithmetic. An independent grid over feasible mass allocations and endpoint gaps checks the enclosure. Controlled oracle access is declared, never inferred from spectral data. These factors are planning diagnostics, not realized query budgets, hardware speedups or algorithm implementations.

#### Exact bounded phase-oracle error ledger

The same paper's phase-oracle model uses exact controlled evolution and its inverse; the expected query bound is not automatically a deterministic execution cap. `evaluatePhaseOraclePrecision` accounts for declared approximate calls through a finite DAG of classically exclusive paths, including explicitly unrolled retries, in common-denominator integer error units. The telescoping bound applies to fixed unitary sequences with uniform per-call error certificates; this ledger does not establish the error of a full adaptive measurement instrument or a renormalized postselected state. Two independent longest-path dynamic programs record complete witnesses for worst query count and worst accumulated error; these may be different branches. Cycle/unreachable-stage and invalid error-unit checks prevent silently excluding a path; the program and canonical ledger identities bind the result. Tests verify the 115-query/220-unit independent witnesses, exact totals beyond binary64's safe integer range, complete terminal witnesses and digest stability; 40 small DAGs are independently enumerated. Coherent variable-time branches are explicitly excluded; their branch depths cannot be substituted for physically executed query counts. This is budget auditing, not validation of the caller's oracle error certificates or an actual ground-state preparation algorithm.

#### Secondary fault-tolerance estimator representability and model-domain guard

[Nasir and Ahmad, arXiv:2610.10490v1](https://arxiv.org/abs/2610.10490) highlights representability failures in resource estimates under realistic workloads. The separate `ft-qaoa` estimator now rejects unsafe count products, malformed code dimensions, invalid probability/timing/factory declarations and nonfinite model scores with stable error codes. It uses an exact integer ceiling for block allocation and avoids the reciprocal overflow for positive subnormal synthesis precision. A zero declared T count requires no factory. The below-threshold power-law model may provide a diagnostic above threshold but cannot pass the fault-score budget there; the nominal sum of synthesis targets is explicit and separate from the heuristic channel-plus-distillation score, not a certified fidelity bound. Eighty-six secondary-package tests, typecheck, lint and build passed, and the two seeded exp2/exp3 report pairs regenerated with no tracked-byte changes. This does not infer a logical failure model or hardware uncertainty distribution from assumed constants.

### Observable-specific zero-noise extrapolation and fold susceptibility

[Shen and Zhao, arXiv:2612.41114v1](https://arxiv.org/abs/2612.41114) (Dec. 24), Eq. 2, 7, 35–36, derives a shared first-order residual for complete odd-fold Richardson extrapolation under stationary independent post-gate Pauli noise, and the quadratic folding susceptibility from the three-fold coefficient difference. `evaluatePauliFoldingStudy` implements a bounded Pauli-transfer reference for an explicitly declared computational-basis input, sequence of arbitrary Pauli rotations and post-visit Pauli mixtures. On each visit it rotates every Pauli expectation, then applies the channel's scalar attenuation. It propagates the coefficients of p^0, p^1 and p^2 algebraically alongside the finite-p state; no finite differences or noisy fit are needed to recover the susceptibility. It builds both local and global odd folds, computes Richardson coefficients for orders 1–4, validates noise domains and work limits, and reports each observable and its weighted components. A synthetic three-axis circuit has global aggregate bias ~0.00285 versus local ~0.02968 while its weighted Z component worsens, exposing cancellation rather than uniform mitigation improvement. The exact model's finite-p output agrees with independent Rodrigues/Bloch calculations and exhaustive two-qubit pure-state fault histories; order 2–4 tests verify the shared linear term and order-independent quadratic difference, with a Clifford-only zero-susceptibility control. The reference uses binary64, ideal SPAM, declared stationary independent faults, and at most eight wires under an explicit work cap; it neither fits hardware data nor reproduces the paper's larger physical instances or proves a measured quantum advantage.

#### Equal folded-circuit work instead of equal shots for grouped Richardson comparisons

Equations 54–55 of [arXiv:2612.41114v1](https://arxiv.org/abs/2612.41114) account for covariance within jointly measured observable terms and variance across independent group/scale shots. `evaluateRichardsonGroupBudget` takes complete declared joint weighted-outcome populations (positive integer masses), a single common scale-one population per group, and both local/global populations at each higher odd scale. Each shot costs its fold factor in native-circuit passes. A bounded integer dynamic program independently minimizes the variance objective subject to the identical exact total pass budget and at least one shot per cell; raw uses the same budget instead of an artificially smaller shot count. It reconstructs every shot allocation and reports exact total native gate visits as a decimal integer, numeric variance, bias/MSE and a matched-allocation negative control that independently randomizes the signs of folded-node joint outcomes (zero mean, same second moment). This accounts for group covariance without pretending marginal term measurements are independent; it does not include measurement overhead, wall time, state preparation, calibration costs or prove population provenance. The optimization is exact in its discrete search space, with binary64 objective arithmetic rather than a certified rational comparison. Exhaustive small integer allocations verify the DP, correlated/anticorrelated fixtures separate joint variance from marginal variance, and the rational single-Pauli population is crosschecked against the Pauli transfer reference at every fold scale. No hardware performance or quantum advantage is inferred from these synthetic/model populations.

#### Explicit symmetric half-strength Pauli placement

The same paper's Eq. 37 identifies equality of the forward/inverse linear generators as the reason the first-order residual disappears under symmetric noise. The model now distinguishes default post-visit noise from a physically valid declared variant with independent half-strength (p/2) Pauli channels before and after each gate visit. This is not a claim that taking the square root of an arbitrary Pauli channel is completely positive or that the finite-p channel equals the paper's exact half-channel convention. A separate placement-bound digest and work estimate account for both channel applications. The independent Bloch reference verifies each finite-p node, and the algebraic test verifies that both linear residuals vanish while the three-fold quadratic displacement remains unchanged from the post-placement model. No finite-noise preference is extrapolated from the weak-noise coefficient alone.

### Scenario-specific code and factory joint selection

The full-project audit found the secondary FT-QAOA exp2 report selected a code under the default 100 ns/T factory and reused that code for the slower factory scenarios. `selectFtRoute` now evaluates the same 16 declared code routes separately for each actual scenario, restricts selection to modeled below-threshold error-budget feasibility and an optional serial deadline, minimizes physical qubits, and returns the nondominated qubit/time points. If none is feasible it returns no selected route; a diagnostic estimate is not a passing recommendation. Of the 48 seeded experiment rows, 30 change code under the corrected scenario selection. For L=12, p=8, 10 µs/T, the former gross route used 270,288 modeled physical qubits at 5.76 ms; the footprint-minimizing surface-d31 alternative uses 128,052 at 14.88 ms. Both lie on the modeled tradeoff front, so the footprint reduction is not a wall-time improvement. Exhaustive independent catalog comparisons, deadline and no-feasible-route regressions pass; all 89 FT-QAOA tests, typecheck, lint and build pass, exp2 regenerates byte-identically on repeated runs and exp3 is unchanged. This is a correction within a declared heuristic resource catalog, not hardware evidence, a general optimal code proof or a quantum speedup.

### Research control-plane numeric and directional evidence repair

The internal `FrontierResearchEngine` previously accepted a NaN/fractional sample size, permitted malformed promotion thresholds, multiplied an already standardized z-score by an additional square root of sample size, and lost cumulative evidence whenever the rounded probability saturated. Its new versioned, explicitly **uncalibrated** bounded-z score caps rather than multiplies by sample size; positive effects that miss the declared success criterion are inconclusive, contradictory success with a negative signed effect is rejected, and malformed evidence cannot mutate the ledger. Evidence log odds are retained independently of the rounded display, ID lookup is indexed, and prior score alone cannot promote a claim. Ten strong supporting and ten equally strong opposing observations return exactly to the original neutral score instead of incorrectly retaining saturation-dependent history. A new proposed ZNE observable-stability hypothesis is registered for future independent matched-work experiments, motivated by arXiv:2612.41114v1; it is not marked resolved on the basis of the synthetic fixture. The compatibility likelihood ratio field is exp(logEvidence), not an estimated statistical Bayes factor or independent provenance proof.

### Frozen feature-bank kernel geometry without target-label selection

[Sonawane, Choe, and Tamil, arXiv:2612.41253v1](https://arxiv.org/abs/2612.41253) (Dec. 24), §3.4 Eq. 1–2 and §3.7 Eq. 5, studies bandwidth mismatch under distribution shift; it explicitly treats target-optimal bandwidth as retrospective. `evaluateKernelGeometry` computes the closed-form product RY and coherent-state Gaussian fidelity Grams for a declared frozen feature bank and preprocessing identity. It reports mean off-diagonal similarity and participation ratio independently from the paper's entropy effective rank. A bounded cyclic symmetric Jacobi calculation checks residual, finite spectrum and PSD consistency before exposing entropy rank; exhausted or numerically unresolved spectra yield no such rank, and excessive RY phase arguments are rejected rather than hiding unstable argument reduction. Identical samples yield rank one, orthogonal RY features rank two, 2π-periodic RY aliases remain rank one while the corresponding Gaussian features separate; the three equidistant phases have the analytic eigenvalues 1.5, 0.75, 0.75. Twenty-four small seeded spectra also check trace and the independent Frobenius participation rank. The source paper's empirical medical-image benchmark is not reproduced or used for decisions; the module is a generic unlabeled representation diagnostic for frozen scheduling/learning features, not a target label inference, generalization guarantee, deployment bandwidth selection, or quantum-advantage claim.

#### Frozen bandwidth sweep: source selection versus retrospective target regret

The original study's §3.1 and §5.2 makes a strict distinction between source-only model selection and a retrospective best target point. `auditFrozenBandwidthSweep` strengthens that separation for the platform's declared frozen-feature experiments: all declared scales must have one frozen model, source-training preprocessing and independent declared group splits; source-validation scoring precedes selection freeze while source holdout and target scoring follow it, with matching model and split digests. Source-selected bandwidth and source-only shortlist use no target scores; the retrospective target optimum retains all ties, so an ambiguous tie cannot manufacture overshoot. Tests change target scores without changing source selection, reject group overlap, stale model identity, early target scoring and missing scales, and retain ties. This is an artifact-consistency gate for normalized higher-is-better model metrics, not a proof that declared group IDs cover every related input or that timestamps/artifact claims are true, not a model training run or target-informed deployment procedure. Classical baselines and uncertainty remain required for advantage evaluation.

### Production scheduler: refresh the available agent pool between fullspace chunks

A concrete regression in the actual platform, not just a standalone research model, reproduced 1/2 assigned tasks despite an idle eligible agent: two single-task fullspace chunks both optimized over the initial pool, so the second solution could choose the agent already occupied by the first. The application guard then correctly skipped the stale assignment, but never considered the alternative. The original report misleadingly showed a 100% round-local solution ratio. Fullspace fallback now re-reads current idle agents from the original candidate-ID set, revalidates pending tasks and dependencies, applies existing qubit and eligibility checks to that live model, and excludes brute-force references with no feasible complete assignment. Under the identical seed the sync and async test both assign T1 to a and T2 to b (2/2), while the original implementation assigned only T1 to a. Twenty-two targeted integration/baseline tests and typecheck/lint/format passed. This repairs operational feasibility; it is not a claim that sequential chunks globally optimize the complete scheduling instance.

#### Application evidence versus frozen solver objectives

The batch scheduler now rechecks authoritative task and agent registry records, dependencies, current capability and the real concurrent limit for each proposed application, including after QPU waits and synchronous callbacks. The solved objective is deliberately kept distinct from application: each solved round records whether its complete witness is valid, how many task slots were planned and applied, and the welfare of the applied partial assignment **on that solved model**. The aggregate evidence is explicitly scoped to solved-round local objectives and never claims a batch-global optimum. The legacy solver optimality ratio remains a backward-compatible local reference, not an actual throughput or achieved-utility proof. A simulated backend regression replaces an agent's capabilities during the await: the frozen solver witness remains valid for its original model but the invalid assignment is not applied, and the resulting partial welfare is recorded separately. This is an operational feasibility and evidence-scope repair, not a hardware improvement claim.

### Shared observed-shot histogram and signed optimum evidence

Production QPU validation previously accepted non-binary unselected spin symbols, used a fabricated count default for mismatched arrays, could produce frequency 3 from counts [3,-2], and chose an unobserved zero-count high-welfare row. With one task and weights [0,-1], a measured -1 welfare against a proved zero optimum also incorrectly reported ratio 1. Single-run decoding, cross-backend consensus and readout mitigation now share a strict nonempty matched histogram validator: nonnegative safe integer occurrences, conserved positive safe total, zero-count rows excluded from candidate support, non-binary/wrong-length rows quarantined by the raw decoding paths. Hamming-likelihood mitigation continues to reject undefined spin symbols. The D-Wave wire adapter also rejects fractional, negative and unsafe counts and overflowing totals while retaining the explicitly documented absent-count single-record convention. Declared execution origin must match the backend; nonpositive optimum comparisons distinguish exact match, lower objective and contradiction instead of using a misleading division. The four original malformed fixtures and new signed negative-optimum/wire regressions exercise the actual solver and adapter; 62 targeted QPU/consensus/mitigation tests and typecheck/lint/format passed. These are evidence integrity gates, not a measured performance claim.

#### Execution provenance follows the backend that actually ran

The platform's routing fixture showed that a declared real backend was never called (the resource gate selected a local classical fallback), yet its scheduling history and logs advertised real QPU execution. The batch report now records requested and executed backend separately, backend-declared hardware status, solver and execution-tier route where supplied. Assignment reasoning and log labels use the result's execution identity rather than the originally requested engine. The simulated real-backend stub fails if called; the regression verifies a classical fallback actually returns local-subspace, false hardware declaration, and no real-QPU claim in reasoning. Thirty-nine targeted QPU, runtime and routing tests, typecheck, lint and formatting pass. The hardware flag remains the backend's declaration, not independent measurement provenance.

### Same-QUBO MILP baseline and full-space/Ising eligibility parity

[Wintersperger et al., arXiv:2612.27536v1](https://arxiv.org/abs/2612.27536) (Dec. 16), §III-B Eq. 9–12, uses the exact binary-product linearization of the **same finite-penalty QUBO** rather than substituting a hard-constraint formulation. Applying this discipline exposed a real platform mismatch: `toIsing` gave every selected ineligible cell a linear penalty of 2λ, but the full-space simulator's `computeEnergies` omitted this term, so invalid-state phases and the optimizer's landscape differed between simulator and hardware export. The hardware-aligned full-space objective now applies the shared qualification penalty using a precomputed bit mask, with valid-state energy arithmetic unchanged. The previous all-state reference fixture is extended to independently verify both explicit modes; a 16-state integer example independently agrees across QUBO, hardware-aligned simulated energies and Ising, including illegal bitstrings. **Promotion decision:** making the aligned model the default immediately caused three established empirical performance gates to fail: 3×3 CVaR gap 0.3970 versus mean 0.3878, 3×4 paired CVaR wins 36 versus mean wins 39, and 3×4 multi+CVaR gap 0.3990 versus layer 0.3738. Those scientific claims do not transfer automatically. Their original gates and legacy default remain intact; objectiveModel: hardware-qubo is an explicit opt-in for full-space solver/scheduler experiments, with the actual model recorded in results and the cache identity. The discrepancy is now visible and controllable, not misleadingly presented as globally promoted.

`toAssignmentQubo` exposes the source polynomial used by Ising lowering, preserving coefficient order. `prepareAssignmentQuboMilp` binds the actual binary64 coefficient bits and the original hard assignment identities to a canonical digest. The optional `scripts/assignment-qubo-milp.py` uses SciPy/HiGHS with binary x and continuous product auxiliaries constrained by all three inequalities; it independently checks rounded bits, every product and the exact dyadic objective. The TypeScript verifier recomputes that integer numerator at exponent −1074, validates model digest and numerical incumbent metadata, and only certifies optimality using bounded independent exhaustive enumeration. It separately reports hard assignment feasibility, the least **hard-feasible soft-model energy** and the exact separation from the unconstrained soft optimum. Numerical solver status/dual bounds are not independent proofs; large instances can be explicitly unproven. This is a same-encoding model comparison; floating-point Ising lowering can still introduce roundoff on general non-integer coefficients, and the hard-feasible soft energy is not asserted to be a separate exact native objective.

Actual optional command `npm run bench:assignment-qubo-milp` (requires independently installed SciPy; never installs implicitly) ran 24 seeded synthetic assignment problems with SciPy 1.17.0/HiGHS: all 24 MILP optima independently proved; all 12 strong-penalty optima hard-feasible, 10/12 weak-penalty optima infeasible. The hardware-QUBO-mode local QAOA simulator returned 24/24 hard-feasible solutions, 15/24 matching the best hard-feasible soft energy and 9/24 matching the unconstrained soft optimum. Solver elapsed and simulator elapsed/evaluations are reported separately, not a controlled equal-runtime hardware experiment. These results show why validity and objective scope matter; they are not the paper's energy-dispatch data, a hardware-speed claim or a quantum advantage. The parity and QUBO evidence regression set passed 73/74 with one existing environment skip, and typecheck/lint/format passed.

The source encoding now additionally rejects non-boolean eligibility cells, non-integer coupling keys and nonfinite generated state energies/coefficients. The new numeric negative controls and the existing second-pass core regressions pass 24/24. The explicit package benchmark command was rerun successfully against the same installed SciPy backend.

### Exact cache identity, coarse scheduling lift, and penalty separation

The full-space energy memo formerly relied on a 32-bit rolling hash whose binary64 conversion XORed the two IEEE words. A reproducible collision between weight 1 and weight 2.000000953208655 returned the same stale energy array (energy −1 rather than −2.000000953208655). Cached entries now retain a complete exact snapshot of energy-defining shape, coefficient bits (including signed zero), all eligibility positions, coupling keys/values in accumulation order, both penalties and objective mode. Cache hits compare the snapshot without allocating; unchanged input still reuses the same result. The same collision regression also applies to coupling coefficients. This is a core numerical correctness repair, not a quantum speed claim.

Inspired by [Wintersperger et al., arXiv:2612.27536v1](https://arxiv.org/abs/2612.27536), §IV-B, temporal aggregation, the bounded coarse-slot lift validates declared task work and bucket quantities, then uses integral bipartite max flow to enforce the actual fine-slot capacity, one unit per task/slot and release/deadline windows. A feasible result includes a directly checkable fine schedule; infeasibility after the coarse checks includes a partial primal flow and a cut of equal capacity, with explicit deficit. The independent certificate verifier does not rerun the flow algorithm. Budget exhaustion is not a proof. This is restricted to preemptive interchangeable capacity, not nonpreemptive jobs, precedence, heterogeneous resources or the paper's actual energy-dispatch experiment. In 80 seeded small cases it agreed with independent exhaustive search. The optional SciPy 1.17.0/HiGHS binary MILP command `npm run bench:coarse-slot-milp` independently agreed in all 24 cases: 9 feasible, 6 fine-infeasible despite coarse checks, 9 coarse-infeasible. No hardware measurements or advantage claim.

The finite-penalty model also admits a bounded exact separation certificate. For each invalid bitstring, let a be one-hot squared violations plus twice the forbidden-cell count, b the number of repeated-agent pairs, W its primitive welfare, and W* the best hard-feasible primitive welfare. Strict separation requires p1*a + pCapacity*b > W − W*. Grouping by (a,b) preserves the highest RHS of each class; the largest exact rational (W−W*)/(a+b) is the strict uniform penalty threshold with a directly inspectable witness. A tie cannot certify exclusively feasible ground states. The primitive coefficients are interpreted as exact binary64 dyadic rationals; a separate bounded enumeration checks the actual rounded compiled polynomial margin, which need not equal the primitive margin on arbitrary real inputs. A hard-infeasible instance or exhausted enumeration cannot produce a promotion certificate. This engineering derivation is motivated by the same paper's finite-penalty QUBO (§III-B, Eq. 9–12); it is not a guarantee that a variational optimizer can reach the ground state. The integer fixtures independently check 30 seeded margins against the hardware-aligned full-space energy table.

### Hardware-QUBO Qiskit export and approximate process verification

Executing the old generated Python module's AST (removing only unavailable optional Qiskit imports) exposed `NameError: name 'null' is not defined` during module initialization. After temporarily supplying the JSON null alias, its decoder also accepted a selected forbidden assignment as valid. In addition, its normalization referred to the legacy objective while its Ising coefficients came from the hardware QUBO, and six-decimal serialization discarded precision. The exporter now uses explicit hardware-QUBO energy span for enumerable problems, with a labeled Ising range upper bound for larger instances, preserves round-trip binary64 angles and coefficients, rejects nonfinite or inconsistent input, includes the actual eligibility mask and valid JSON fixture literals, and reports angle-training origin, normalization and executed Aer backend separately. The example explicitly trains the hardware-QUBO option. A Python execution test validates the actual generated self-check and decoder on all 16 states of a two-task/two-agent case; this does not run physical hardware or claim that a legacy-angle experiment is equivalent. The exported phase polynomial is independently checked against all 16 hardware-aligned energies up to constant offset.

[Tremba et al., arXiv:2612.13462v1](https://arxiv.org/abs/2612.13462), Dec. 8, §IV theorem IV.1 and Eq. 11–17, motivates a global process-infidelity bracket from the mismatch of the complete 2n Pauli-generator images. The new sparse propagation verifier operates on rational conjugation coefficients and Clifford+T integer eighth-turn Pauli-product rotations, using exact BigInt arithmetic on a fixed grid. The square root of one-half has a provable integer-grid enclosure; coefficient rounding and discarded Pauli terms charge conservative L1 upper bounds on L2 error. Integer square-root bounds yield exact rational lower and upper process-infidelity endpoints. The verifier accepts only when the full upper bound fits the declared rational tolerance, rejects when a computed lower bound exceeds it, and otherwise returns inconclusive. It never claims an incomplete or exhausted bound is a proof of equivalence. The verification-guided selection function chooses only strictly smaller rotation-count candidates whose process bound passes, against a deterministic shared work cap, with the original circuit retained as fallback. Independent dense trace calculations on 48 seeded one-/two-qubit pairs and analytic Clifford+T, global-phase, truncation and budget fixtures exercise these claims. Scope is unitary Pauli-product rotations only and rotation count—not arbitrary noise channels, gate-set lowering, wall-clock speedup or the paper's large-scale experiments.

### Commutation- and magic-state-supply-aware logical batch scheduling

[Anand et al., arXiv:2612.14103v1](https://arxiv.org/abs/2612.14103), Dec. 8, §II Steps 4–5, motivates topological scheduling of commuting T-like Pauli rotations under periodic magic-state delivery. The new scheduler preserves input order of every anticommuting pair and packs ready commuting operations into at most F rotations per delivery, with no unused-state carryover. Two deterministic (FIFO and critical-path) heuristics and a bounded exact subset-state breadth-first search are compared. Longest dependency chain and ceil(N/F) are both valid batch-count lower bounds. Equality with the combined lower bound or complete bounded search proves optimality within the declared abstraction; a budget-limited heuristic result carries no optimality claim. The independent schedule verifier checks identities, completeness, causal order, periodic timing and capacity. All 80 seeded small instances agree with an exhaustive all-subset dynamic-programming implementation. This model assumes equal measurement duration not exceeding the factory period, identical periodic synchronized deliveries and no storage; it does not certify geometry, surgery ancilla layout, magic-state yield, detailed feedback, logical error or physical wall time.

The optional independent SciPy 1.17.0/HiGHS assignment MILP command `npm run bench:magic-batch-milp` agreed with proved optimal batch counts and independently validated the external witness in 16/16 seeded instances. One instance strictly improved on FIFO and required exact search beyond the analytic lower-bound certificate. This is a model-level classical comparison, not a quantum advantage or measured hardware result.

#### Coverage timing-lane correction

The extra local instrumented coverage run after the exact-cache and coarse-lift commits reached 97.44% line coverage, but failed an unchanged benchmark-harness +25% workload sensitivity assertion (measured effect below its artifact floor). The identical full uninstrumented suite had passed. Coverage now explicitly executes the entire benchmark-harness file in its own uninstrumented process, as the ordinary test lane already does, while skipping only four named real-clock assertions from the duplicate instrumented run. All deterministic numerical and synthetic-clock tests remain instrumented; original assertions, thresholds, and required coverage/security gates are unchanged. The lane-plan preflight checks every moved assertion and rejects missing timing files.

#### Signed joint-measurement generator restructuring and supply slack

[Anand et al., arXiv:2612.14103v1](https://arxiv.org/abs/2612.14103), Step 6, introduces equivalent generating sets for commuting Pauli-product measurements and Clifford basis changes within idle factory cycles. The new bounded restructuring module implements reversible row replacement on commuting **signed** Pauli measurement operators. It tracks exact phases (e.g., XX·ZZ = −YY), forward and inverse binary outcome parity maps, and a direct witness verifier. A signed-dependency elimination rejects impossible measurement outcome combinations, including incorrect deterministic identity outcomes. Greedy weight reduction is an engineering heuristic, not optimal physical surgery space or direct replacement of a product of unitary rotations. Independent dense joint-projector calculations on all outcomes of 28 seeded small commuting sets verify exact equality and the inverse decoder, including signed dependent generators. A separate integer-cycle budget evaluates the cost of a Clifford basis change plus its inverse against the final occupied factory period, consistent with Eq. 6. It distinguishes the reserved period window from actual elapsed time for the last batch, which may have no trailing elapsed slack. The candidate measurement duration is explicit, and exact period boundary and overflow regressions prevent false zero-time transformations. Both are verifiable abstract compilation components, not a complete qLDPC surgery compiler or measurements on hardware.

Windows Node 22/24 CI at `cf25a3b` isolated one cross-language regression: Python's redirected text stdin used a legacy Windows encoding for the generated UTF-8 source, producing a surrogate character and `UnicodeEncodeError` before AST parsing. The cross-language test now sends explicit UTF-8 bytes and performs strict UTF-8 decoding of the binary input stream, including a forced cp1252 text-encoding negative control. Both original and forced-encoding executions check the exact generated module and all 16 bitstrings, not an emulated Python implementation. The original error is retained as a failing CI observation until the fixed commit has its own Windows results. The local uninstrumented R17 large-flow timing gate also once reported a three-seed slowdown; an independent unchanged full R17 rerun returned 1.003× on each family and passed 3/3. The subsequent whole-suite run recorded one existing A/A environment-quarantine skip; all other tests and the unchanged coverage thresholds passed. Neither benchmark thresholds nor test assertions were weakened.
### Code-structured LR-QAOA benchmark with exact parity references

[Montañez-Barrera and Michielsen, arXiv:2610.05928v1](https://arxiv.org/abs/2610.05928), §II.1–II.4 and §III.4, motivates constructing multibody Pauli-Z cost Hamiltonians from a code's check incidence, applying a fixed linear-ramp schedule, and comparing a direct realization with a mid-circuit ancilla measurement and classical correction. The new bounded implementation operates on signed integer-weight parity supports. GF(2) elimination represents the syndrome image with explicit data-bit preimages, then bounded Gray-code enumeration independently proves the actual energy extrema, optimal-syndrome multiplicity, and uniform-random approximation ratio. The uniform mean and variance are exact for arbitrary repeated supports (combine equal parity characters before squaring); identity support is a constant. A dependent frustrated triangle is an important counterexample to assuming a universal random ratio of 1/2: the actual uniform ratio is 3/4. The paper's 1/2 observation is for its specific studied instances. Exhausted bounds do not fabricate an optimum or ratio. Fifty seeded signed/dependent models agree with independent data-bit exhaustive energy moments.

A small noiseless statevector LR-QAOA diagnostic applies the published ramp form, with an explicit mixer sign convention. The direct phase implementation and an explicit ancilla CNOT, RZ, H, mid-circuit measurement and conditional Pauli parity correction path are independently compared. Both MCM branches must conserve probability and agree after correction; the maximum branch difference is logged, and the full output distribution is checked across 24 seeded signed instances. The canonical logical-protocol digest binds model, ramp, depth, mixer, and measurement basis, not the direct/MCM implementation. The optional independent SciPy 1.17.0/HiGHS XOR MILP verifies both min and max via integer parity equations (32/32 proved extrema on 16 seeded models); every external witness is independently evaluated. The maximum noiseless total variation discrepancy was approximately 4.12e-16 in this synthetic benchmark, and 10/16 nonflat models had a non-1/2 uniform ratio. These are simulated/classical checks only, not measured device or logical-error performance.

The finite-shot evidence function checks model identity and conserved shot counts and uses whole-shot bounded Hoeffding intervals, rather than treating multiple checks inside a single bitstring as independent observations. An optional normalized ideal/random overlap follows Eq. 12; it is withheld when the ideal signal cannot exceed the uniform limit. A comparison gate enforces matching protocol, basis, evidence origin, and equal shot budget with distinct execution IDs and computes simultaneous difference bounds by a union bound. The shot plan is a conservative interval-resolution target, not a promise of device ranking or a physical gate-error estimate. These checks are statistical evidence for the modeled benchmark, not hardware or quantum advantage.

Finally, motivated by §III.4's ancilla-space and data-collision constraints, a separate small-instance scheduler assigns nonidentity parity checks to disjoint-data batches of bounded ancilla capacity. It compares a deterministic first-fit heuristic against lower bounds (maximum per-data-qubit incidence and ceil(checks/ancillas)) and a bounded exact subset DP. Sixty seeded cases agree with independent all-subset DP. A direct witness verifier checks check identities, disjoint data support, capacity and integer ticks. The minimum **batch count** is proved only where the bound or exhaustive search completes; variable check weights are recorded in actual modeled CNOT rounds and elapsed ticks but are not a proof of minimum wall time or hardware feasibility.

### Exact binary-QUBO normalization moments and raw-angle scale transport

[Chernyavskiy et al., arXiv:2509.19035v3](https://arxiv.org/abs/2509.19035), Aug. 28, §III.3, Eq. 11–13, describes positive cost scaling, inverse gamma transport, and Frobenius normalization for their zero-diagonal spin ensembles. Their empirical finite-size shot-complexity observation is not a general worst-case result. Assignment QUBOs contain linear and quadratic binary terms and possibly qualification penalties, so a raw binary-matrix norm is not automatically the uniform cost-energy variance. Expanding the actual compiled polynomial by x=(1−z)/2 gives exact dyadic uniform mean and variance (the sum of squares of the nonidentity spin coefficients) by character orthogonality. Integer-square-root nearest-even conversion retains representable subnormal standard deviations. The transport test compares all actual nonconstant coefficients with an exact positive rational scale, checks that variable identity and hard eligibility interpretation match, and reports the independent additive offset. It rounds each raw cost angle after inverse scaling using integer nearest-even arithmetic; nonrepresentable or overflowed angles do not claim exact transport. An exact dyadic L1 coefficient phase-residual bound per layer and in total bounds the diagonal phase discrepancy ignoring global offset; it is not a statement about subsequent hardware noise. The certificate is for **raw compiled-polynomial cost angles**, not angles already trained on a separately normalized spectrum. Twenty-four seeded integer models independently verify moments and every bitstring's phase residual; additional tests cover nonproportional coefficients, changed eligibility, subnormal/overflow transport, and flat cost landscapes. No general parameter-transfer, optimizer performance or constant-shot scaling claim is made.

#### Layer and multi-angle circuit provenance, including tiny energy spans

The full-space ma-QAOA optimizer stores p shared cost angles followed by p×NQ layer-major mixer angles. The previous Qiskit exporter inferred p from an even vector length and could silently reinterpret a valid multi-angle solution as a different-depth layer circuit. It also floored tiny, nonzero cost spans to 1e-12 despite the simulator using the actual span. Full-space QAOA solutions now include exact source problem and logical angle-circuit digests, angle layout, dimensions, layer count and the true normalization span. The explicitly verified export route checks hardware-QUBO objective identity, source problem, angle bit patterns and layout before exporting, and rejects stale or legacy-filtered solutions rather than promising parity. The generic experimental exporter accepts declared multi-angle layout and checks layer count; small nonflat spectra use their true span, flat spectra are labeled separately, and large-instance normalization remains a labeled upper bound unless a hardware-QUBO training span is supplied. The shared spectrum helper rejects nonfinite/overflowed ranges, nonflat zero scales and inconsistent energy values in both full-space and subspace, preserving valid historical arithmetic. The hardware example uses the verified solution entry point. The generated Python program's recorded actual RZ/CX/RX operations were independently simulated and agree with the full complex multi-angle reference up to global phase; small nonzero span, mutated angle/problem identity and invalid-spectrum regressions are included. This verifies the declared logical circuit in a bounded simulation, not physical QPU execution.

### Fixed-budget stochastic optimization with held-out assignment evidence

[Wintersperger et al., arXiv:2612.27536v1](https://arxiv.org/abs/2612.27536), §V-B, motivates coupling simultaneous perturbation gradients (two objective evaluations independent of angle dimension) with Adam bias-corrected moments. The opt-in asynchronous optimizer implements Adam-SPSA, pure SPSA and central finite-difference Adam against explicit evaluation and shot quotas. A complete gradient is budgeted before the first probe; held-out initial/final validation calls are reserved, probes respect symmetric interior bounds, and every attempted call is conservatively charged. Unique artifact IDs, exact normalized shot histograms, nonfinite checks, distinct deterministic seeds, cancellation and failed-evaluation accounting are explicit. The final iterate is scored on held-out shots, not selected as an unusually good noisy training probe. Under the declared independent bounded-shot assumption, simultaneous Hoeffding intervals give an improvement verdict; inconclusive means no statistically supported promotion.

The actual opt-in full-space assignment simulator API returns exact source-circuit identity, observed held-out feasible bitstring counts, the best **observed** hard-feasible assignment (or null, without pretending an invalid measurement was repaired), and separately labeled offline noiseless statevector diagnostics plus the enumerated hard-feasible energy minimum. It accepts the verified layer/multi Qiskit export route; the production coordinate-descent default is unchanged. In a seeded 16-instance simulated matched-budget comparison (80 calls and 20,480 shots per method, fixed two layers, published-motivated learning rates), median offline normalized-loss improvement was approximately 0.0370 for Adam-SPSA, 0.0269 for SPSA and 0.0136 for finite-difference Adam. Crucially, no arm obtained a held-out improvement certificate under these conservative intervals; median final feasible probability was only about 0.0885, 0.0852 and 0.0804, respectively. Thus the evidence does **not** support promoting this optimizer as a generally superior production policy or claiming quantum advantage. The optional benchmark `npm run bench:budgeted-variational` records all seeds, matched calls and shots, exact offline scores, feasible mass, and held-out intervals; its offline scoring is not counted as quantum shots.

The actual repository's fixed-budget benchmark reproduced the isolated numerical results. The original full test run passed its ordinary correctness lane but again produced an R17 large-WDP timing rejection (one inconclusive seed, two slow seeds); the first independent retry quarantined the large family for A/A drift. A later unchanged isolated run passed all three R17 tests, with large ratio 1.035 (95% CI [0.931, 1.262]) and small ratio 1.077 ([0.888, 1.153]). These unfavorable first observations are not deleted or counted as proof of parity; the successful independent timing lane and coverage gate are recorded separately. No cost-flow implementation, timing assertion, or threshold was changed.

### Hard-feasible shots-to-target and complete solution cost

[Chernyavskiy et al., arXiv:2509.19035v3](https://arxiv.org/abs/2509.19035), Eq. 14 and Appendix D Eq. 24–27, distinguishes expected shots to the first target result (STS = 1/p) from the number of repeated shots needed for a prescribed probability of reaching a target. Their finite-size empirical observations are not an O(1) worst-case theorem. For assignment, the new bounded target certificate proves min and max of the actual binary64 compiled polynomial **among hard-feasible assignments** by exact dyadic enumeration, then tests a rational approximation threshold on that range. Raw bitstrings with appealing penalty-soft energies but invalid task/capability assignments never count as success. Flat feasible references and impossible/exhausted models have explicit semantics. Twenty-four seeded targets were compared with independent exact bitstring enumeration.

The evidence report estimates independent stationary-shot success probability with numerical outward KL-Chernoff confidence bounds, keeps expected STS separate from fixed-run-confidence shot estimates, and withholds a conservative finite estimate when the success lower bound is zero. The inclusive modeled runtime includes declared preprocessing, compilation, training, validation, per-batch overhead/queue and per-shot runtime, while reporting the marginal repeated-shot component separately. Validation shots cannot disappear from the cost ledger. The opt-in budgeted assignment experiment now preserves the complete raw final held-out histogram, bound to the simulated source-circuit/evaluation sequence by a deterministic integrity digest. Its adapter checks matching source identity, raw histogram/count integrity, training/validation shot accounting, and the hard-feasible target certificate. Numerical simulator evidence and declared cost assumptions are not measured device performance, a logical-error estimate or quantum advantage.

An additional independent numerical check of the public shot-solution interface evaluated all 665 sample-count combinations for n=1…35, covering 1,260 one-sided finite binomial tails; each returned numerical KL-bound endpoint met the corresponding alpha/2 tail bound in this check. The report continues to state the independent stationary-shot assumption. The full local test lanes and coverage passed after the target integration. The earlier remote `6e2b50d` run was 12/13: its Ubuntu Node 24 R17 small-family **same-arm A/A** control produced three false differences; numerical equality, all other platform checks, long QAOA, FT-QAOA and OSV passed. This is a recorded measurement-instrument failure, not evidence for a speed claim. The original gate remains active; a balanced four-call crossover and bounded queue performance candidates are under independent evaluation, not promoted.

### R17 balanced crossover measurement reliability

The R17 small-family A/A failure on remote 6e2b50d was an identical-arm measurement artifact, not a demonstrated solver regression. A four-call ABBA/BAAB crossover now places each arm symmetrically within every block; geometric means cancel multiplicative drift that is log-linear in **call position**. The existing stratified bootstrap still receives one paired observation per block, not four inflated independent samples. This design does not cancel arbitrary drift or cache carryover. The legacy AB/BA measurement remains the default elsewhere; R17 explicitly requests the crossover and discloses its design and two calls per arm per block. No seed, acceptance threshold, A/A hard-failure rule or reference-drift guard was weakened. Deterministic adversarial-clock tests distinguish an old false A/A difference from an exact crossover null and preserve genuine +25% and -20% effects. Invalid clock observations fail closed. In the full isolated timing lanes, both R17 A/A controls passed, and the large and small families met the existing parity gate (large: two inconclusive drift seeds followed by ratio 0.807, CI [0.678, 0.999]; small: 1.011, [0.877, 1.177]). These isolated observations are not a solver speedup claim. Full suite: 1,764 passed, three environmental skips, zero failures.

### Fixed-point direct/cut measurement dispatch under shared occupancy

[Tsymbalista and Katernyak, arXiv:2612.40957v1](https://arxiv.org/abs/2612.40957), Sec. 3.2–3.3, motivates selecting recipes across measurement groups using signed aggregate bias and the variance of each **complete** independent attempt. The bounded exact reference `planSharedMeasurementBudget` accepts a declared finite recipe menu and fixed-point forecast moments. The squared bias is computed after summing signed group biases, so cancellation and amplification are represented correctly. Each cut attempt is charged every fragment's declared occupancy (including repeat delay if present), and a separate physical execution count avoids confusing paired fragments with statistical samples. Joint weighted-score variance must already include covariance between terms measured together; streams and attempts are assumed independent.

The integer optimizer enumerates all recipe combinations and globally optimizes counts by exact BigInt DP using a common denominator for all admissible reciprocals. It returns a globally optimal forecast plan within the bounded menu, best homogeneous-mode comparator, and independently declared fixed recipe comparator; infeasible plans and exhausted work budgets cannot masquerade as optima. Caps, positive attempt counts, occupancy, target identity and forecast identity are bound to the result. Float RMSE is display-only; decisions use exact rational comparisons. This is not the unconstrained continuous relaxation, does not select an identity from retrospective target outcomes and does not infer physical speed, time-to-solution, calibration validity or hardware benefit from modeled occupancy. Forty deterministic small menus match an independent exhaustive rational oracle. The optional `scripts/shared-measurement-milp-crosscheck.ts` exercises a genuinely independent SciPy/HiGHS one-hot integer allocation formulation over 24 menus (23 feasible and one infeasible), all exact risk fractions agree.

### Fixed CNOT exchange-class logical depth certificate

[Kim et al., arXiv:2612.40562v1](https://arxiv.org/abs/2612.40562), Appendix B Eq. 12–16, separates strict precedence for noncommuting CNOT pairs from exclusive qubit use for any pair sharing an endpoint. The general-purpose fixed CNOT rescheduler converts each occurrence to a unit-time event with a unique source index, uses the existing independently verified event scheduling model, and obtains a bounded exact optimum or a feasible schedule with an explicit lower bound/gap. Unlike syntactic gate-count comparison, a standalone verifier checks the whole occurrence set, layer resource exclusivity, every required precedence and the entire GF(2) linear transformation via exact BigInt row replay. Its certificate binds the source sequence, logical linear map, layer assignment and scheduling model. It makes no claim about minimum depth over alternative decompositions, physical connectivity or hardware gate durations.

The paper's five-gate Appendix B fixture improves from greedy depth 5 to proven exchange-class depth 3 at unchanged gate count. Sixty seeded small general-purpose circuits match an independent exhaustive ready-subset scheduler and complete computational-basis truth-table replay. The optional `scripts/fixed-cnot-milp-crosscheck.ts` invokes the existing external SciPy/HiGHS integer scheduling reference on 16 circuits, independently verifies each optimal objective, layer feasibility and exact linear map. This is a logical compiler certificate, not physical quantum acceleration.

### Bounded FIFO classical assignment hot path

The production potential-carrying min-cost-flow solver previously kept the whole history of every enqueue in a dynamically grown array until an augmentation phase ended. A fixed-capacity typed FIFO ring now retains at most one pending entry per node, using the existing queue-membership invariant. It preserves FIFO ordering and binary64 distances, while local accumulation of Bellman–Ford relaxations preserves existing counter semantics. One hundred seeded networks with two incremental reoptimizations each were compared against the original implementation, including exact flow/cost, potential vectors and all counters; the regression fixture also compares cumulative cost with the independent cold SPFA reference. A three-seed isolated crossover comparison (passed A/A control) against the original gave B/A 0.900, 0.906, 0.971, with the third interval including one. The deterministic bounded pending-queue storage is the reason for the change; these measurements do not establish a universal speedup or justify weakened timing gates.

### Conditional sine-window QPE degree and exact logical cost accounting

[Wu and Shang, arXiv:2612.41007v1](https://arxiv.org/abs/2612.41007), Eq. 3 and 12, use a certified energy window to tighten the phase-estimation degree. The conditional planner fixes a common integer energy unit, requires matched Hamiltonian/witness identities and restricts the monotone endpoint-slope formula to 0 ≤ g ≤ Λ. It computes the smallest sufficient degree under the exact rational upper bound π < 355/113 with BigInt squared inequalities, not floating-point rounding at the query boundary. The phase register must fit J+2 outcomes. Using rounded parameters printed in the paper reproduces the two reference degrees 67,125 and 64,472; the latter alone fits 16 bits, while the older degree needs 17 and the paper uses the common 17-bit register. This is a conditional arithmetic replication, not a replay of their Lean proof or a proof that rounded molecular parameters are rigorous bounds.

The residual risk gate implements the conditional added-loss bound in Eq. 2 and 10: only under an independently established common ideal outcome contribution and nonnegative orthogonal residual decomposition does a residual amplitude δ add at most δ²g² capped MSE. It binds the two circuit identities and declared proof identity, computes exact rational total MSE and the false-low tail bound for true energies at or above cutoff, and refuses to label a generic coherent-error bound this way. The untruncated resource ledger checks the matched planned degree, actual sum of declared query groups, register capacity and all overhead groups. It distinguishes query T costs from separate joins/folds and state preparation/readout overhead. The Appendix C grouped counts reproduce total 2,498,773,056 T gates and 1,834,099,423,104 logical-qubit-T volume using 734 logical qubits. No physical runtime, factory output or independent machine-checked molecular proof is inferred.

### Repeated-pair CZ temporal context and identifiable local correction

[Pérez Uribe and Moreno Fdz de Leceta, arXiv:2612.40853v1](https://arxiv.org/abs/2612.40853), Sec. II.3–II.4, provides the context-dependent gate model and makes its endpoint identifiability limitation explicit. A reduced fixed-point diagonal model for uninterrupted zero-gap repeated CZ gates on one declared pair uses depth 0 to count SPAM once, depth 1 for the isolated gate, depth 2 for the first-plus-last sum, and depth 3 minus depth 2 for the middle contribution. The endpoint sum is identifiable; individually splitting it is a gauge choice, not a measured separate endpoint angle. Half-unit exact numerators implement an equal split without rounding odd sums, canceling only the modeled local Z terms and preserving the ZZ term. This construction deliberately excludes arbitrary interleaved noncommuting gates, context gaps, unknown phase wrapping and arbitrary noise channels.

Depth 4+ held-out prediction scoring requires the same declared calibration/layout/pair, later acquisition, unique artifact identity, matched phase units and the frozen training model. It compares exact descriptive squared phase prediction errors against the isolated-depth extrapolation, rather than claiming a physical correction gain from observations on uncorrected circuits. Independent diagonal basis-phase tests cover 100 run depths and retain the conditional phase exactly. No hardware was used, and a calibration digest is an integrity identifier rather than independent attestation.

### Prime-field CWS support-space distance certificates and diagonal gate range

[Xiao et al., arXiv:2612.40885v1](https://arxiv.org/abs/2612.40885), Eq. 3–4 and Theorem 2, separates normalizer logicals into graph and classical sectors. The implementation verifies a finite weighted graph over a declared prime field, independent classical generator rows and exact Pauli witness membership. For a support S, solve for x,z restricted to S: classical membership is the dual-code constraint on c=z−xΓ; nonzero c gives a classical-sector logical, while c=0 and nonzero x·C gives a graph-sector logical. A modular nullspace basis decides witness existence without enumerating all prime^(2|S|) labels. Increasing support search advances the lower bound only after complete smaller supports, with explicit support and elimination work caps, independent witness replay and constructive local upper bounds. The graph bandwidth and the original diagonal circuit gate range are distinguished even if weights cancel. For one-dimensional classical label space, the classical distance is exactly its generator weight, so the paper's locality-based lower bound is also used. Finite search and bounds are not an asymptotic distance proof.

The paper's four-layer qutrit brickwall uses **one** global repeated label (011)^N, not N independent block labels. Finite fixtures at 3, 4, 5 and 8 blocks certify distance 4 and gate range 2, hence the general range upper bound 5. An important negative control deliberately replaces the global label with independent block labels: its exact distance falls to 2, despite the same quantum gate graph. Forty small prime-field models agree sector-by-sector with an independent exhaustive CWS enumeration. Budget exhaustion retains the gap and verified witness, not a false code-distance guarantee. This is a finite logical code certificate, not a physical decoder or threshold result.

Full validation of the QPE/CZ/CWS batch: 1,786 passed, six environmental skips, zero failures; 97.64% line coverage. The first isolated R17 run had both A/A reference-drift skips. Independent unchanged reruns verified the large family (ratio 1.055, 95% CI [0.961, 1.164]) and the small family separately, with both original acceptance gates retained. The skipped initial observations remain recorded and are not speedup evidence.

### Exact load-variance and current-batch admission certificates

A project-wide boundary audit reproduced three false quantum-refinement authorizations in the previous exported hybrid gate: equal extreme finite loads overflowed the naive mean and serialized the resulting variance as null; a NaN minimum variance admitted perfectly balanced loads; zero quantum variables were treated as a viable refinement. The revised gate computes exact population variance from binary64 dyadic integer moments with a shifted anchor, compares the exact result with the configured threshold, and rounds only for finite display. It rejects invalid configuration, nonrepresentable overflow and malformed load arrays, refuses a zero-variable refinement and reports the declared classical/reject fallback explicitly. Eighty independently enumerated integer populations verify the pairwise-difference variance identity. The shared finite binary64 conversion and rational ties-to-even rounding helper is reused by the QUBO MILP/evidence transport paths; nonfinite bit patterns can no longer masquerade as exact real units.

A second independent audit reproduced a more consequential certificate bug in shadow-price admission. After a saturated price-10 reading and a later genuinely empty/dual-return-edge-valid flow graph, α=0.5 retained smoothed price 5. A score-3 task on the released agent was rejected as 'dual-certified' without invoking its exact reoptimization callback, even though rebuilding the actual flow network gave +3 welfare. The controller now retains the complete latest raw report independently of the EWMA policy signal, and conditional rejection certification requires that each candidate in the current report satisfies its unsmoothed rent inequality. Missing or stale agents cannot inherit a current batch's flag. The extraction gate uses strict saturation and return-edge comparisons, distinct agent/source/sink nodes and downward-rounded finite rent bounds. It still assumes a caller-verified residual-feasible WDP snapshot; the return-edge check alone is not a full LP proof.

A borderline rejection invokes the exact callback when provided; the measured welfare delta must strictly exceed the configured reserve price, with exact binary64 comparison. Positive reserve is a policy gate, not proof of zero welfare loss, and α=1 now directly copies the latest price instead of cancellation-prone subtraction. In the actual released-agent regression the callback really solves the augmented flow, restores the +3 admission and records the exact verification. No production scheduler is claimed to automatically consume these optional public policy gates; the verified behavior is their exported API.

Both boundary repairs passed 82 targeted checks, 1,799 full-suite tests with three environmental skips and zero failures, isolated R17 3/3, and 97.63% line coverage. The same source exact helpers remain compatible with existing QUBO, penalty and shot-focus tests.

### Independent free-disposal capacity-assignment primal/dual proof

The stronger linear assignment route verifies a full primal allocation and nonnegative capacity/task prices. Every hard-forbidden edge, per-agent capacity, task cardinality and eligible-edge inequality ρ_a+σ_t≥score_ta is checked independently in exact binary64 units. The primal welfare and the dual upper bound Σ cap_a ρ_a + Σ σ_t must be exactly equal before a capacity price report is produced; a sub-ULP nonzero gap is still a gap, even when both display numbers coincide. A new candidate admits a direct zero-incremental-welfare proof only if its every eligible score is at most the corresponding **verified** capacity price (the original dual extends with new task price zero). Otherwise the extension is unresolved, not proven positive. This supplies a stronger evidence route than a caller's bare terminal-potential flag, while leaving the separately validated optional controller API available. Twenty-four actual SciPy/HiGHS linear programs and their twenty-four augmented problems independently supply reconstructed integer primal/dual witnesses; all 48 pass exact verification and the zero-gain extension objective remains unchanged.

### Arbitrary identifier safety in market and compound scheduling

Actual pre-fix executions revealed that a NUL-delimited batch-value cache collided across distinct (agent, capability) tuples, incorrectly reporting welfare 16 instead of 13; the compound scheduler's pipe-delimited cache had the same collision. An agent ID '__proto__' could lose its payment or throw during allocation because a plain object assignment invoked an inherited setter. A missing credential under capability 'constructor' silently became an inherited function, produced NaN and dropped an otherwise positive task. The batch value cache is now a nested Map keyed by agent runtime and capability; compound memo uses nested maps keyed by agent runtime, capability and capital. A shared own-key record helper preserves plain Record serialization and writes all literal labels as own data properties. Exact/affine/myopic VCG, reserve-price VCG and compound allocations now use it, and reserve/credential/true-quality/simulation capital reads no longer consume inherited members. The shared market estimator now rejects nonfinite quality, history and market values instead of corrupting graph weights. Independent execution of the corrected NUL and pipe cases gives welfare 13, payment 15; '__proto__' retains its payment, and missing 'constructor' credentials use the declared prior.

The primal-dual and identifier-safety batch passed 1,810 full-suite tests, two environmental skips, zero failures. R17 unchanged gates passed both families (large ratio 0.940, 95% CI [0.867, 1.024], small 1.003 [0.903, 1.022]); these measure parity, not universal superiority.

### Conservative finite arithmetic envelope for both flow engines

Actual previous-engine reproduction with finite capacity Number.MAX_VALUE and cost −2 produced a nonfinite cost in both min-cost-flow implementations after consuming the edge, while the legacy engine also accepted NaN cost and silently returned no assignment. A shared preflight now requires finite nonnegative capacities, finite costs, bounded safe integer node counts and valid distinct endpoints. Before either residual arc is appended it checks conservative aggregate capacity, absolute cost-capacity contribution and initialization-path headroom. The declared supported numeric envelope intentionally uses a large safety margin; it catches the reproduced single-edge and aggregate overflow, not a formal proof that arbitrary iterative floating-point potentials can never overflow. It refuses unsupported scales rather than silently dropping or returning invalid flow evidence. The potential injection API also rejects extreme finite gauges. The original layered WDP hot path remains free of cycle scanning; only legacy graphs containing positive backward arcs use a bounded exact super-source negative-cycle check before their initial solve, rejecting invalid cyclic topology without modifying residual arcs. Backward-index acyclic graphs still solve correctly. Existing numerical and timing gates must pass unchanged before promotion.

### Fixed-record certainty transfer in exact finite quantum channels

[Mordarski and Akhalwaya, arXiv:2612.39952v1](https://arxiv.org/abs/2612.39952), Criterion 1–2 and Supplement S4.5, distinguishes the loss of a specified quantum record from arbitrary recoverability and from universal channel preservation. The exact bounded rational-amplitude channel model (Gaussian integer Kraus matrices over a common square-root denominator) checks complete positivity by construction and trace preservation by direct exact K†K summation before use. Density propagation and a fixed computational-basis projector yield exact rational record deficit, state-specific certainty, one-sided worst-case zero leakage, and the stronger two-sided adjoint fixed-projector criterion. Positive leakage spectral bounds are the maximum diagonal and capped trace of the positive semidefinite leakage operator: those are not a claim to have numerically diagonalized the channel.

For selective instruments the record-conditioned probability, weighted deficit, and conditional deficit of each positive-probability Kraus group are accounted for separately; zero-probability branches have no defined conditional state. Across a chain the signed decrements telescope, including recoveries, and final certainty cannot retroactively license an intermediate import that leaked. A finite declared menu of alternative cuts is evaluated against exactly the same initial state and prescribed readout. Tests reproduce complementary-record leakage 1/2, amplitude damping as one-sided preservation without a fixed projector, coherent recovery (decrements +1/2 and −1/2), the canonical coherent Frauchiger–Renner trigger 1/6 and terminal joint probability 1/12, and the refused selective complementary measurement's record-conditioned branch mass and leakage both 1/2. These distinct probability assignments are never conflated. This is an exact finite mathematical channel model, not an implementation of arbitrary quantum observers or device-certified certainty.

### Exact charge-sector phase obstructions and symmetric diamond-distance floors

[Kurganskiy, arXiv:2612.39981v1](https://arxiv.org/abs/2612.39981), Theorems 2.1, 4.1–4.2 and Proposition 3.1, gives ancilla-free multi-pulse symmetry-restricted approximation floors in terms of alternating charge-sector determinants. A bounded exact rational phase representation derives each sector determinant without unstable complex determinants: compact controlled-phase polynomials use combinatorial binomial counts, explicit monomial targets verify a weight-preserving permutation and include its cycle signs. The alternating principal phase and all requisite Krawtchouk invariants are computed modulo 2π in BigInt units. The output separates necessary obstructions at k-locality from the theorem's exact (n−1)-local multi-pulse result. The special two-qubit non-diagonal exchange is handled explicitly: iSWAP has zero alternating defect but one-local symmetric channels cannot move its basis population, yielding distance two.

The theorem's symbolic coherent floor 2sin(α) and randomized mixed-unitary floor 2sin(α)sin(β) are retained alongside explicitly approximate numerical displays, with α=|Φ|/2^n and β=(2π−|Φ|)/2^n. Both asymmetric chord components' determinant invariants are checked by exact sector-phase recomposition; the mixture probability is numerical. CCZ and a three-qubit π/4 controlled phase reproduce the distinct coherent/mixed formulas, a lower-locality counterexample has zero alternating defect but violates a Krawtchouk law, and 30 seeded compact circuits match independent explicit basis determinant enumeration. A 100-qubit compact fixture needs no exponentially sized basis. The single-pulse codimension is scoped to the determinant kernel, and neither the formulas nor the symbolic mixture assert hardware gate count, arbitrary ancilla restrictions or practical quantum advantage.

The combined record/symmetry batch passed 1,826 full-suite tests with three reported skips and no failures, and its initially drift-skipped small R17 timing test passed an isolated unchanged-threshold retry. Coverage statements/branches/functions were 97.66/89.80/98.67 percent.

### Directed rational trigonometric certificates for symmetry budgets

The symbolic charge-sector obstructions now have rigorous fixed-point enclosures instead of relying on binary64 sine evaluations for a budget decision. Machin's identity and directed alternating arctangent remainders enclose π; first-octant Taylor intervals and exact quadrant reduction enclose sine and cosine at rational multiples of π using integer units of 2^-224. Cardinal values are exact. The mixed-unitary floor and chord mixture propagate integer products and positive-denominator bounds, including tiny floors for compact 128-qubit targets. A rational budget is refuted only if the lower endpoint exceeds it; an upper endpoint within budget certifies a theorem optimum only in the theorem's exact scope. The optional independent cross-check `node --import tsx scripts/trig-interval-crosscheck.mts | python scripts/trig-interval-crosscheck.py` matched all 512 sine/cosine enclosures across 256 seeded angles against mpmath 1.3.0 at 150 decimal digits. The high-precision comparison is corroborating evidence, while the directed remainder and arithmetic supply the enclosure.

### Generalized Gaussian normal forms and Clifford hierarchy compatibility

[arXiv:2612.39927v1](https://arxiv.org/abs/2612.39927), Theorem 1 and Corollaries 1–3, characterize generalized Gaussian Clifford-hierarchy elements by dressed disjoint dyadic Majorana rotations. The symbolic certificate validates both signed permutations, gives the minimum hierarchy level by the exact dyadic denominator (including the Pauli diagonal-transfer distinction), identifies parity through determinant signs, and tests particle preservation by exact canonical phase comparison of RΩ and ΩR. At level three the odd π/4 rotations give a constructive T-count upper bound and T-depth at most one in the abstract Clifford+T model, not a device-dependent resource estimate.

A separate finite-precision compatibility gate reconstructs the disjoint 1×1 or complete 2×2 support components only when a proven lower bound on nonzero entries separates them under a caller-justified entrywise uncertainty. It searches the dyadic first-quadrant grid by monotone directed interval binary search, checks the signs and all four entries, reconstructs a symbolic normal form and distinguishes an enclosure-overlap candidate from a candidate proven inside the declared error box. Compatibility is not proof that an unknown physical operation exactly belongs to the hierarchy. Thirty independent seeded dressed normal forms, non-dyadic and dense negative controls, exact cardinal/irrational distinctions, particle preservation, and a level-30 grid verify the restricted algorithm without exponentially enumerating angles.

The directed-interval and Gaussian batch passed 1,837 full-suite tests with three skips and no failures; coverage statements/branches/functions were 97.68/89.81/98.68 percent. Both R17 timing gates passed in their uninstrumented lane under the unchanged thresholds.

### Noncommuting mixed-state Bures residual certificates

[arXiv:2612.39783v1](https://arxiv.org/abs/2612.39783), Eqs. (5)–(9), extends the fidelity-rate spectral hierarchy to general mixed states. For bounded real symmetric strictly positive density matrices we use the equivalent positive geometric factor K satisfying KρK=ρ₀, with g=tr(ρK), F=g² and instantaneous rate g tr(K dρ/dt). A candidate rational H is checked with exact fraction-free shifted positivity and the residual HρH−ρ₀. A Sylvester equation in the two positive eigenbases gives a conservative Frobenius error bound, which propagates to exact rational fidelity and signed-rate intervals. The numerical Cholesky/congruence Jacobi square-root candidate is never trusted without this independent residual proof; unresolved precision or a factor-error budget failure withholds a certificate.

Exact integer congruence inertia handles zero-diagonal two-by-two blocks and repeated eigenvalues, with Gershgorin initialization and dyadic bisection. Weyl perturbation bounds the true sensitivity eigenvalues, and directed rational products bound the spectral parent, all three Schatten branches and the signed Hermitian orientation-free estimate. A noncommuting three-level rational fixture gives exact fidelity 81/100 and rate −9/20; 36 seeded dimensions 2–8 matched independent NumPy 2.3.5 matrix-root and spectral calculations (maximum certified factor error 4.66e-6 across the declared fixtures). Replay with `OPENBLAS_NUM_THREADS=1 python scripts/bures-residual-crosscheck.py`. This certifies an instantaneous full-rank real model, not arbitrary complex states, a rank-boundary derivative or an integrated quantum speed limit.

### Measurement-overhead tradeoffs with exact repetition-code MAP baselines

[Liou, Yao and Lai, arXiv:2612.36532v1](https://arxiv.org/abs/2612.36532), Sections II–III, compares reset-free parity extraction with temporal ancilla records against terminal-only majority decoding. The code evaluates odd-fault parity and exact Poisson-binomial majority risk for both layouts; a terminal-data projection of a bounded full-record XOR distribution must exactly match the analytic measured-circuit marginal. Each depolarizing gate is a single categorical fault with correlated data/ancilla bit components, not two independent Bernoulli errors. Backward linear propagation constructs output signatures for the exact full-record decoder; ancilla readout flips change only recorded bits, while nonfinal measurement stages add data idle flips. Equal-prior MAP is exactly the paired likelihood overlap. The same measured circuit's data-only MAP is reported separately, and full-record MAP must not be worse than that control.

For the paper's d=3, R=3 fixture, no-idle full-record MAP risk is about 0.0017781 versus terminal majority 0.0018533; with per-stage idle bit-flip probability 0.001 the full-record risk becomes 0.0020560. The d=9, R=9 terminal model reproduces approximately 1.116e-5 with 17 physical qubits and 144 entangling gates. Eight independent forward latent-state dynamic-programming cases match the exact rational full-record risk; replay with `python scripts/repetition-measurement-crosscheck.py`. The full-record computation reports budget exhaustion instead of claiming a large-code MAP result. Removed intermediate measurements and aggregate idle qubit-time are resource counts, not a hardware acceleration or fault-tolerant threshold claim; terminal-only repetition is not active error correction.

The Bures and repetition-code batch passed 1,847 full-suite tests with three reported skips and no failures. Coverage statements/branches/functions: 97.69/89.81/98.71 percent. Both R17 timing gates passed without changing their thresholds.

### Exact admission ranking and cancellation-safe shadow-price updates

The previous production controller rejected a strictly positive represented margin when score=1, rent=3×2^-55 and reserve=1−2^-53, because it rounded the intermediate score-minus-rent to the reserve. A second fixture selected the wrong agent on a rounded tie, and EWMA with α=1/2 repeatedly retained the smallest subnormal rent instead of rounding its half to zero. The revised controller computes the decision and ordering in exact binary64 units, rounds the displayed effective margin once, and uses a single ties-to-even rounding of the convex EWMA update. This does not convert a smoothed policy price into a dual optimum certificate; the current raw-rent and counterfactual proof restrictions remain unchanged.

### Bounded and stable noise-aware posterior selection

The original production readout formula returned 1 for one task, 2^52 agents and f=2^-55, although the analytic retention is near exp(−1/8). Log1p evaluation now preserves the accumulated loss without claiming device feasibility for such a shape. The selector rejects unsupported rule labels and unsafe or over-budget posterior counts before mutation. Its integer-shape Beta advantage formula is evaluated via a bounded, normalized beta-binomial adjacent-log-weight recurrence instead of subtracting large log-gamma values; the finite-sum formula is mathematically exact but the binary64 evaluation is numerical. Thirty-five independent SciPy 1.17.0 cases (shape sums through 100,000) agreed within 4.1e-12 absolute error in these fixtures; replay `OPENBLAS_NUM_THREADS=1 python scripts/backend-probability-crosscheck.py`. The count cap is a declared computational limit, not an empirical data limit or claim of posterior calibration.

### Tail-safe shared Beta distribution kernel

The previous inverse CDF returned 5.684e-14 for a uniform quantile at p=1e-20, and 2.384e-7 instead of 1e-50 for Beta(2,1) at p=1e-100. The revised implementation uses analytic unit-shape branches, retains subnormal-scale log-gamma values, evaluates continued fractions in a stable log-probability form and explicitly refuses nonconvergence. It searches ordered nonnegative binary64 encodings in at most 62 steps instead of applying a scale-blind absolute CDF stopping tolerance. It searches the original x even at high p to avoid losing tiny positive quantiles of heavily skewed distributions by reflecting around one. On 51 independent SciPy/mpmath cases (one SciPy unresolved extreme evaluated at 90 decimal digits with mpmath), maximum absolute difference was 3.54e-14 and maximum relative difference over 23 small nonzero reference quantiles was 1.58e-12. Replay `OPENBLAS_NUM_THREADS=1 python scripts/beta-tail-crosscheck.py`. These comparisons are numerical evidence, not an interval proof of the Beta implementation.

The production numeric batch passed 1,857 full-suite tests, five reported skips and zero failures; both drift-skipped bench-harness checks passed the separate unchanged-threshold 9/9 rerun, and the R17 lane passed 3/3. Coverage statements/branches/functions were 97.69/89.75/98.71 percent.

### Calibrated repetition-code layout search and structural compiler workload audit

[arXiv:2612.36532v1](https://arxiv.org/abs/2612.36532), Section V, Eqs. (14)–(18) and Algorithm 1, uses a calibration/geometry objective for alternating data-ancilla paths. The implementation freezes a sorted graph and role-aware integer-ppm calibration model, checks distinct qubits, native-connected consecutive edges, quality cutoff, unique coordinates and valid weights, and evaluates the proxy exactly as a rational number. The geometric contribution is the maximum sensitivity of nonconsecutive Manhattan-neighbor contacts per extension, not their sum; the immediate predecessor is excluded. The paper-style beam baseline retains only its bounded-width heap and does not turn empty retained paths into an infeasibility proof.

An independent bounded branch-and-bound reference expands ordered prefixes, using the optimistic sum of unused role minima and cheapest remaining edge costs while omitting nonnegative future bend penalties. If the frontier remains, its minimum admissible bound quantifies the absolute objective gap; only exhaustion or a closed gap certifies optimum, and only full no-solution exhaustion certifies infeasibility. A cheap disconnected pair defeats width-one beam while the exact search finds the valid chain. Twenty-four independent exhaustive rational-path problems (19 feasible) match every full-search optimum or infeasible verdict and all budget-limited lower bounds; replay `python scripts/repetition-layout-crosscheck.py`. A structural compiled trace audit binds the selected path digest and verifies physical qubit set and exact R CZ gates on each path edge, rejecting zero-CZ simplification and wrong-edge traces even when the count matches. It does not establish unitary equivalence or authenticity of externally supplied compiled records.

### Nonuniform layout risk and terminal dependence diagnostics

The same paper's Eq. (20) and Section VI-D distinguish a depolarizing calibration surrogate from relevant data-bit error probabilities. With declared matched layout identity, independent local bit-component probabilities and data-readout rates, the implementation computes exact heterogeneous parity probabilities and Poisson-binomial majority risk. The alternate CZ-average-fidelity conversion is explicitly labeled a surrogate, checks the depolarizing probability domain, and cannot stand in for a measured bit-component model. Twelve nonuniform small models matched independent enumeration of every terminal data word. The histogram diagnostic separately evaluates the observed joint majority tail and the product of the same shot marginals in exact rational arithmetic, retaining logical-input and layout context. One common-mode error in 100 shots yields empirical risk 1/100 versus same-marginal product 149/500000: this is a descriptive dependence diagnostic, not a significance test, independent validation or hardware performance claim.

The layout and nonuniform risk batch passed 1,869 full-suite tests, two reported skips and zero failures. The isolated bench lane was 9/9 and R17 was 3/3. Coverage statements/branches/functions was 97.68/89.57/98.72 percent.

### Held-out finite-shot repetition-code independence test

The same-sample marginal diagnostic is extended with a separately identified, later non-overlapping held-out shot batch sharing the declared stationary context and logical input. For iid shots, a simultaneous Hoeffding family bound covers the d fit marginals and the held-out majority risk. The radius uses an exact directed rational square-root bound: choose k with 2(d+1)2^-k no larger than the declared error probability, then use ln(2)<7/10 and epsilon²≥7k/(20N). Monotonicity of independent Bernoulli majority risk propagates the fit intervals through exact rational product-model calculations. Disjoint risk bands can refute the independent model in either direction, conditional on the declared sampling and stationarity assumptions. Common-mode and mutually exclusive error examples refute the model with enough samples; small samples and matched product counts remain inconclusive, never a proof of within-shot independence. Batch identities, time windows and histogram digests bind the evidence, but cannot independently authenticate the sampling process.

### Intrinsic syndrome extraction cut entanglement and depth certificates

[Chu and Jiang, arXiv:2609.39705v3](https://arxiv.org/abs/2609.39705), Lemma 5, Theorem 9, Corollary 10, Theorem 13, Remark 14 and Corollary 15, characterize the nondestructive joint syndrome and retained-state channel through the binary symplectic stabilizer row-space cut rank χ=rank(H_U)+rank(H_Uc)−rank(H). We validate isotropy and bind the unsigned row space by canonical reduced pivots, so redundant generators or invertible generator changes cannot change the cost. Across each declared physical cut, an exact matching and independently checked equal-cardinality Kőnig vertex cover certify the per-layer disjoint-edge capacity. With product ancillas the exact CNOT/CZ-rank-two versus arbitrary-two-qubit lower bounds are ceil(χ/ν) and ceil(χ/(2ν)); a disconnected positive cut rules out exact extraction. A rational required reference fidelity gives an exact integer deficit allowance without floating logarithms, and a separate shared-Bell-only free-local model reports its optimal half-diamond floor 1−2^-missing and reference fidelity ceiling 2^-missing.

A Bell-basis syndrome with retained state requires χ=2, even though destructive output-only readout has different requirements. The paper's 12×6 bivariate-bicycle torus half-cut gives full rank 132, restricted ranks 96 and 96, χ=60 exactly; 55 pre-shared Bell pairs yield half-diamond floor 31/32 in the stated LOCC model. Thirty small seeded cut ranks and matchings matched independent subset enumeration; budget exhaustion is explicit. A passing cut lower bound does not certify a realizable global routing schedule, and the depth and shared-only resource models are not conflated.

The held-out and syndrome-cut batch passed 1,876 full-suite tests, four reported skips and zero failures. The initially drift-skipped bench assertion passed the isolated 9/9 repeat and the R17 lane passed 3/3. Coverage statements/branches/functions was 97.69/89.51/98.73 percent.

### Simultaneous weighted-cut syndrome depth lower bounds

[Chu and Jiang, arXiv:2609.39705v3](https://arxiv.org/abs/2609.39705), Eq. (22) and Lemma S1, combine exact-branch inequalities across several regions that compete for the same physical vertices. The weighted certificate sums each cut's required cross operations and bounds per-layer weighted matching capacity via a directly verified nonnegative fractional vertex-price cover; a bounded exact matching search further tightens small graphs, including nonbipartite ones. Budget exhaustion retains the verified dual upper bound rather than claiming exact matching. Approximate per-cut fidelity statements are not combined across potentially different branches. On 3×3, 5×5 and 5×7 rotated surface fixtures, the paper's even/odd row cuts have total intrinsic requirement 4w−2 and matching capacity w, proving at least four CNOT/CZ-class layers although either individual cut is weaker. An independent SciPy 1.17.0/HiGHS integer maximum-weight matching oracle matched all 32 seeded graph optima with zero MIP gaps; replay `OPENBLAS_NUM_THREADS=1 python scripts/syndrome-weighted-cut-crosscheck.py`.

### Fixed-branch spacetime tensor-cut certificates for arbitrary two-qubit operations

The same paper (Appendix F, Eq. 123) gives a stronger tensor-network argument allowing different input and output reference-leg subsets. We construct a general unsigned projector Choi stabilizer basis from the input stabilizer group and its exact GF(2) symplectic centralizer; the required logarithmic Schmidt rank is obtained from restricted binary rank. A fixed native-edge matching schedule is converted to a tensor graph with one unit of cut capacity per qubit wire, including terminal legs. An exact integral max-flow/min-cut calculation returns a replayable cut partition and wire IDs; the matching flow and cut capacity are checked. A cut below the required exponent rules out that schedule on every nonzero branch under the stated product-ancilla model. Exhausted work is unresolved, and a passing necessary test is not a certificate of unitary equivalence.

An independently written integer C++ oracle reproduced all 361 maximal matchings and 47,045,881 ordered triples for the paper's 3×3 rotated surface-code Tanner graph. Exactly 104 passed the static-cut test; all 104 were excluded by the eight asymmetric cuts (required exponent four). The generic tensor min-cut verifier independently excluded all 104 and checked 832 asymmetric-cut bounds against the direct counting oracle. The four-layer corner-order positive control was not excluded by any of 885 static/asymmetric cuts. Replay: `c++ -std=c++20 -O3 scripts/surface-three-layer-oracle.cpp -o /tmp/surface-three-layer-oracle && /tmp/surface-three-layer-oracle | node --import tsx scripts/surface-spacetime-crosscheck.mts`. The finite exhaustive result uses the paper's maximal-matching extension argument for that specific graph; the generic verifier alone does not establish sufficiency.

The simultaneous-cut and spacetime batch passed 1,884 full-suite tests, four reported skips and zero failures. The initially drift-skipped R17 large test passed its isolated unchanged-threshold repeat (ratio 0.975, CI [0.819,1.127]); no speedup is claimed. Coverage statements/branches/functions was 97.71/89.50/98.74 percent.

### Canonical CSS code decomposition and exact known module-erasure certificates

[He and Wang, arXiv:2612.40289v1](https://arxiv.org/abs/2612.40289), Appendix C.2 and C.3, distinguishes code distance from the spatial support of logical operators across modules. The verifier canonicalizes X/Z row spaces, checks commutation, and joins canonical basis supports to recover the finest common direct-sum components (rather than trusting raw generator connectivity). For each declared whole-module erasure it computes the X and Z logical quotient dimensions by restricted ranks, reconstructs explicit independent logical witnesses, and computes the symplectic pairing rank. A commuting supported logical algebra is not misreported as a number of lost quantum bits. Bounded universal erasure search reports only fully completed subset sizes, and a separate rank-work cap makes partial searches explicit.

Two independent [[4,2,2]] components with different module partitions have identical code digest yet different single-module protection. Thirty small randomized CSS codes matched independently enumerated stabilizer and normalizer support and finest partitions. The unequal-module Singleton entropy bound chooses two disjoint largest module sets; for equal-size modules at exact saturation the paper's necessary stabilizer-support condition can further reduce the universal tolerance upper bound. These are ideal known-erasure recovery certificates, not claims about physical loss rates or decoder threshold.

### Exact twisted-period Laurent bicycle construction

Appendix A.2 and C.2 of [arXiv:2612.40289v1](https://arxiv.org/abs/2612.40289) describes constituent generalized bicycle codes on nonrectangular period lattices. The compiler enumerates the quotient of Z² by its two declared period vectors using exact adjugate residues modulo the determinant. It cancels repeated monomials, including after periodic identifications, constructs the X polynomial pair and swapped/reversed Z pair, and verifies the actual binary commutation and rank. An independent integer fundamental-parallelogram reduction matched every stabilizer support and rank for 32 seeded lattices; replay `python scripts/twisted-bicycle-crosscheck.py`. The paper's twisted periods (8,−3),(3,8) give n=146, k=36 and ranks 55+55, and (14,−1),(1,9) give n=254, k=42 and ranks 106+106. The rectangular gross code gives n=144, k=12. These independently reproduced ranks do not claim the published distances or a physical hyperbolic embedding.

### Ordered dart polynomial compiler for declared tile geometries

Appendix B, Eq. (B6)–(B7) of [arXiv:2612.40289v1](https://arxiv.org/abs/2612.40289) describes position factors followed by noncommuting oriented-edge operators. A bounded compiler accepts a finite combinatorial map, declared quadrilateral transition permutations, local coordinate charts, reference darts and tile placements. It verifies orientation-reversal involution, one rotation cycle per vertex, one inverse-rotation-after-reversal face cycle, and preserved local Pauli parity. Group words act left to right before local translations; oriented-edge operators act right to left. Every physical edge is represented by two darts and duplicate selections cancel in GF(2). Repeated periodic locus placements must agree, every declared vertex and face must receive a stabilizer, and final X/Z commutation and rank are checked. The 2×2 periodic square-map fixture reproduces the [[8,2]] toric CSS ranks, while reversed operator words change supports and inconsistent alias placement is rejected. This is a compiler for supplied finite geometries; it does not reconstruct an unspecified hyperbolic lattice or certify code distance.

### Scheduler lifecycle transactional boundaries

Seven production regressions were independently reproduced against the previous code: a late completion after cancel released a second occupied agent and bypassed the concurrency limit; a bare public pending→assigned status manufactured an in-flight task without reserving capacity; initial nonpending or already-assigned metadata was accepted; retention GC removed a completed dependency still needed by a live child; a newly submitted child missed the cascade of an already-failed/cancelled parent; caller-owned capability requirements were aliased; and a synchronous failure listener could register a matching agent during fail-fast sweep while a stale capability snapshot still condemned the next task. The fixes use the terminal transition table for idempotence, enforce real agent reservation, snapshot requirements, pin terminal dependencies via the live dependency graph and refresh the opt-in fail-fast snapshot after synchronous callbacks. The invariant checker now explicitly flags in-flight entries without assignment metadata and pending entries carrying assignments. Tests exercise both production and invariant-assertion modes, eventual retention cleanup, and reentrant capability registration; no scheduling performance claim is made.

The tile, modular CSS and production lifecycle batch passed 1,908 full-suite tests, two reported skips and zero failures. Both bench (9/9) and R17 (3/3) lanes passed. Coverage statements/branches/functions was 97.76/89.47/98.76 percent.

### Verified low-weight CSS distance search and information-set upper witnesses

The semi-hyperbolic tile-code study (arXiv:2612.40289v1, Appendix C.1–C.2) motivates low-weight logical guided co-design. A separate exact bounded distance search computes the opposite-check syndrome and logical characters derived from the full CSS quotients. For each weight, meet-in-the-middle searches equal syndromes with different logical characters. Two distinct characters per syndrome suffice to detect a nontrivial pair; every returned word is independently checked in the kernel and outside the same-type stabilizer row space. Verified qubit automorphisms preserve both row spaces and allow one support anchor per orbit, reducing the exhaustive search without removing an unseen logical class. Memory and combination caps preserve only completed-weight lower bounds. A separate deterministic random-information-set and stabilizer-coset descent heuristic contributes validated upper witnesses only, never a lower-bound or optimality proof.

The implementation matches exact small-code distances from 30 independent exhaustive Pauli-support cases and 38 directional SciPy 1.17.0/HiGHS parity-constrained MILP optima on 19 codes, all zero MIP gaps. Replay `OPENBLAS_NUM_THREADS=1 python scripts/css-distance-milp-crosscheck.py`. On the published twisted-146, twisted-254 and gross-144 bicycles, translation automorphisms were verified and the bounded searches certify distance intervals [8,14], [7,18], and [8,12], respectively, including verified upper logical witnesses; they do not establish the published exact distances. Replay `node --import tsx scripts/css-bicycle-distance-crosscheck.mts` with the declared memory/combination/trial budgets and deterministic seeds.

### Conditional-correction sinking and dependency-preserving logical scheduling

[Cicero et al., arXiv:2611.36028v1](https://arxiv.org/abs/2611.36028), Section III, supplies compiler-level transformations that defer a classical-decoder-dependent S/S†. Under the declared logical branch semantics, the implementation sinks diagonal commuting gates and control-side CNOTs (not target-side), flips the conditional exponent through Pauli X/Y, and replaces H followed by S/S† with the correct conditional H and conditional Pauli-frame update for either exponent. A correction can disappear only at an explicit destructive Z measurement of its own wire, not at an unmodeled CNOT or teleportation gadget. Decoder evidence is bound to an external ready cycle or the exact prior measurement producer and latency; the deterministic qubit-resource schedule is recomputed and a rewrite is retained only for a strict lexicographic improvement of reserved makespan then total local decoder wait.

Forty seeded logical contexts compare all dense matrix columns up to one global phase per classical outcome, and an entangled destructive-measurement fixture checks every postselected Kraus column. A declared fixture reduces reserved makespan 17→11 cycles using commuting operations, while the H/S branch transformation yields 15→13 only under its declared feedback latency and correction costs. These are verified logical schedule examples, not measured hardware improvements or a replacement for a physical fault-tolerant decoder.

### Iterative dependency closure, cascade and finite timer sweeps

The production scheduler's actual 5,000-task dependency chain overflowed the JavaScript stack in recursive failure cascade, and a 12,000-node live dependency closure overflowed its recursive cycle detector. Explicit DFS frames preserve depth-first failure events and postorder rescheduling without internal recursion; the cycle check maintains gray/black sets iteratively. Terminal listener errors are collected during cleanup and rethrown to the explicit API caller only after dependent state has been settled. Timer sweeps log such errors and continue over a finite snapshot, so synchronous failure listeners submitting new tasks cannot keep one sweep open indefinitely. Tests reproduce both original stack overflows, preserve cycle rejection and event-driven recovery, and verify that a listener exception cannot strand dependency state.

The distance, correction-sinking and iterative lifecycle batch passed 1,923 full-suite tests, three reported skips and zero failures, with benchmark 9/9, X1 3/3 and R17 3/3. Coverage statements/branches/functions was 97.74/89.41/98.77 percent.

### Agent reservation ownership and stale quantum-solver evidence

Five production defects were reproduced independently: unregistering an agent left old ownership live across a same-ID registration; an external idle update could admit a second task while the first was still reserved; a stale capability-index entry could override the actual agent capability; a frozen QPU assignment could bind to a newly registered agent with the very same object and ID; and a capability-infeasible batch still invoked the backend. The lifecycle now maintains reciprocal authoritative single-agent reservations, finalizes the actual owner's assignment when the agent is removed, and rejects stale idle/capability/capacity claims at application. The scheduler invalidates ephemeral model revisions at registration, update and reservation/release, and every batch's applied assignment checks the revision of its solved agent. The engine records actual applied assignments only after the reservation succeeds, and infeasible rounds return without a backend solve. Reentrant pending-bucket rebuilding reconciles the scanned snapshot with newly appended IDs. This does not claim an untrusted device's solver-local optimum was realized after any input model change.

Validation: all eight focused ownership regressions pass, as do 26 targeted cross-checks. Full suite 1,929 passed, five reported skips (including one A/A machine-drift non-verdict), zero failures; CI coverage 97.73/89.37/98.78 percent statements/branches/functions.

### Numeric and runtime admission boundaries

Five independent regression cases failed against the previously validated scheduler: unsupported runtime priority creates an unreachable bucket; invalid durations or overflowing requirement weights enter objective construction; NaN, negative and out-of-domain agent loads contaminate probabilities; NaN capacity and invalid interval lengths are accepted; and a caller can mutate an originally valid restriction after construction. The scheduler now validates limits before creating timers and captures its configuration by value, preserves explicit zero capacity/history and disabled pending/retention timeouts, rejects malformed priority/duration/requirements before publication, validates registration and updates before changing indexes, and excludes invalid live loads at both solver candidate and assignment boundaries. Six focused cases and 42 targeted scheduler/platform tests passed. These are runtime-safety changes, not a performance or hardware-advantage claim.

### Verified CSS X-Z duality eliminates duplicate distance enumeration

The original [semi-hyperbolic tile-code paper](https://arxiv.org/html/2612.40289v1), Appendices B.3 and C.2, motivates exploiting X–Z exchange rather than assuming equal distances from ranks alone. For the declared twisted quotient bicycle matrices, inverting each quotient coordinate and swapping the two polynomial blocks exchanges both binary CSS stabilizer spaces. The distance verifier checks a bijection and both row-space inclusions at equal rank, transports and independently rechecks the nontrivial logical witness, and transfers only the completed lower-bound layers. A supplied Z witness is checked in the original Z space and inverse-mapped; invalid X or Z witnesses cannot be hidden by the other. The derived Z certificate records zero enumerations and zero heuristic work, not a second measured search. Negative controls reject a rank-matched non-exchange and malformed permutations. Four targeted duality cases include 24 small twisted codes with both directional exact searches independently checked. The real 146-, 254-, and 144-qubit examples reproduce the previous intervals [8,14], [7,18], [8,12] with no second-direction combination enumeration; these remain bounded distances, not exact-distance or hardware-speedup claims.

### Workload-level commit-deadline tail and logical-risk admission

The architecture roadmap [arXiv:2612.40529v1](https://arxiv.org/html/2612.40529v1), S5 equations (S9–S10), separates sustained decoder throughput, conditional commit-point latency and workload failure. The new public `evaluateCommitDeadlineCohort` accepts complete workload executions with a fixed policy, model, timing endpoint and unit, explicit required/nonrequired decisions, and declared held-out collection chronology. A required result that never arrives is a miss; equality at the declared deadline succeeds. Correlated missed decisions count once in the observed combined workload failure endpoint, while wrong/discarded outcomes on runs without misses form the separate logical-failure term. All conditional decision tails and both workload endpoints receive simultaneous one-sided Hoeffding bounds under the declared iid stationary whole-workload assumption, using integer-directed square roots with a dyadic family bound (ln 2 < 0.7) and exact rational comparisons. A decision never observed as required is not treated as zero-risk. The allocation gate enforces the predeclared union budget without assuming independent within-run decisions; the direct combined bound is separately reported. Five targeted cases passed, including sparse required-decision exposure, correlated misses, duplicate/incomplete rows, chronology and independent floating-reference conservatism. The synthetic 2,000-run clean fixture passes its deliberately broad declared budgets; the two-run clean fixture does not. These are not hardware, throughput, or decoder correctness certificates.

### Causal fast/slow decoder arbitration at an irreversible commit point

Following S2 C/D of [the fault-tolerant systems roadmap](https://arxiv.org/html/2612.40529v1), the new public arbitration trace uses a frozen prefer-slow-at-dispatch policy, optional explicit fast fallback, exact syndrome record identity/readiness, decoder identity and monotonically increasing revisions. An actual branch dispatch binds the immutable estimate digest and bit to its execution and decision identity. Same-tick ordering is explicit, future results cannot select a past action, stale revisions and replay across executions fail, and late disagreements are diagnostic rather than permission to rewrite an already consumed branch. Missing/aborted decisions are misses; late actions are either disallowed by a fail-closed policy or marked missed. Five focused cases (36 timing-policy combinations) and 13 combined workload/revocable/arbitration tests pass. Selection validity alone is not a calibrated fast/slow accuracy claim; the whole frozen policy must be evaluated on complete held-out workloads.

### Bind complete held-out workload certification to actual replayed commit traces

The new `evaluateCommitTraceCohort` recomputes every required decision's timing from the causal arbitration verifier rather than accepting separately reported latency. Each trace must match its declared execution, decision, frozen per-decision policy, hardware-model identity and time unit. The workload-policy digest canonically binds all decision policies; the evidence digest binds all replayed traces and the declared complete outcomes. Required missing/aborted decisions remain misses, nonrequired observations cannot carry traces, and an aborted required commit cannot be relabeled as a successful workload. The three focused cases include 2,000 synthetic complete workloads with 4,000 replayed decisions, equal fast/slow selection counts and 2,000 post-commit disagreements. No selected-path accuracy is inferred from agreement or disagreement; timing and outcome budgets are evaluated at the frozen workload level. The combined 13 tests across trace, arbitration and deadline endpoints pass.

### Agent manager runtime identity, load and health boundaries

Five independent regression fixtures failed against the actual preceding code: runtime ID injection could sever the registry/heartbeat identity, signed and NaN deltas poisoned or reversed load, explicit offline state was reported healthy and a load increment could revive it, caller-owned metadata and unknown entanglement targets leaked into registration, and invalid heartbeat intervals or thresholds were accepted. The manager now validates timer bounds before setup, snapshots configuration, validates and copies registration metadata, rejects uncreated/self entanglement edges, applies only allowed update fields without identity/prototype mutation, retains the existing nonfinite-load-update ignore contract, rejects invalid deltas atomically, and preserves offline until explicit heartbeat recovery. Health counts explicit offline immediately. All five focused regressions and 68 manager/platform/quality tests passed.

### Shared platform registry and QPU model invalidation

Six independent old-code failures were reproduced in the actual platform: capability updates left the scheduler index stale, heartbeat recovery stranded pending work, scheduler updates replaced the object shared with AgentManager, and in-flight QPU solutions still applied after manager load mutation, offline/online ABA, or new entanglement. Platform event wiring now synchronizes manager updates and availability to the live scheduler object, refreshes indexed capabilities from an authoritative per-agent index record, reconsiders pending work only when available, preserves reservation ownership, and invalidates frozen model revisions on actual state/load/entanglement changes (including removal). The scheduler updates only declared fields in place, so manager and scheduling metrics share identity. Eight focused regressions and 40 targeted tests pass, including changed/removal QPU traces and externally requested idle while reserved.

### Deterministic platform startup, stop cancellation and restart

Five independent tests failed on the old actual platform: concurrent start calls registered duplicate system agents and leaked intervals, stop during startup did not prevent later activation, restart duplicated agents without resuming sweeps/heartbeats, pre-start disposal failed to close live constructor/registration timers, and a partially initialized DSH stage escaped rollback. Startup now shares a single in-flight generation, checks cancellation after every async boundary, closes every component on failure, rolls back only newly registered system agents, reuses stable system identities and existing entanglement edges, resumes exactly one scheduler/heartbeat timer per entity, and rejects reuse after disposal. Stop closes resources even before startup. Lifecycle observer errors cannot strand bound startup promises, stale WebSocket server events cannot mutate a replacement server, and the typed platform config exposes the scheduler's existing pending timeout and fail-fast controls. Eight focused lifecycle cases and 58 platform/bus/coverage cross-checks passed; the old concurrent-start test process required explicit termination because its leaked metrics intervals prevented exit.

### Exact signed H-VEC repetition map including uncorrectable cross terms

Using the December 24 revision [arXiv:2510.05008v4](https://arxiv.org/html/2510.05008v4), Appendices B/C.2, the public H-VEC repetition evaluator computes exact integer weight distributions under independent heterogeneous Pauli-site noise and ideal controlled-H/check circuits. Pure I/Y errors with majority-correctable support contribute the identity; uncorrectable pure-Y terms retain a signed logical-Y contribution; all-X/Z terms with identical repetition syndrome contribute an X–Z cross-map rather than being silently discarded. For odd distance, syndrome phase correction gives the signed map (A\rho-BY\rho Y+C(Z\rho X+X\rho Z)/2), with exact normalizer (A-B), not the retained-mass upper bound. A nonpositive normalizer refuses a normalized transfer or sampling scale. The ratio may exceed the physical observable range and is not a positive-channel probability. The exact unmitigated comparator reports bit-majority failure and logical phase **parity** failure, not the probability of any phase event. Four focused tests include 36 independent physical Pauli-branch enumerations for distances 1,3,5 and both phase policies. For distance 3 and local depolarizing p=.03, correctable pure mass 940900/1e6, uncorrectable 292/1e6, cross 8/1e6, actual signed normalizer 940608/1e6, ideal logical-Z signed ratio 941192/940608, conventional bit-majority failure 1184/1e6. These are exact declared code-capacity calculations, not physical postselection or device-level performance.

### Joint H-VEC ratio confidence and matched-model falsification

The public finite-shot evaluator retains all four joint syndrome-phase-adjusted control/observable outcome counts. It calculates exact signed means and shared outcome covariance and simultaneous two-sided Hoeffding intervals under the declared iid joint-shot assumption, using conservative dyadic/integer-directed arithmetic. No separate independence assumption is imposed on the numerator and denominator, and no finite ratio certificate is issued unless the denominator's entire confidence interval is positive. Ratio extrema are calculated from the four exact corner quotients without physical-range clipping. The same frozen code-capacity model, input Pauli eigenstate, and observable predict raw numerator/denominator for a separate conditional falsification check; compatible data are not proof of accuracy. Four focused cases passed, including matched synthetic signed ratios above +1 and below -1, insufficient exposure and zero normalization, incorrect-model rejection and unsafe count rejection. Eight model/estimator tests pass jointly.

### Equal raw-execution H-VEC versus classical repetition

The public comparison evaluates the same logical Z+ input and Z observable at the same raw execution count, not the same accepted or virtual shots. It separates exact ideal-model bias and conservative simultaneous finite-sampling error, uses the ratio perturbation bound with positive normalizer lower endpoint, and enforces physical data/control qubit, controlled-H count, and predeclared total-error budgets. The three endpoint bands (one conventional mean and two joint signed means) share a simultaneous confidence allocation without assuming independence. For the declared distance-3, p=.03 independent depolarizing model, baseline systematic bias is .002368 and H-VEC signed absolute bias .0006208750. The actual implemented error upper bounds cross over: at 1,000,000 raw executions, baseline .005498496 versus H-VEC .0073015000; at 100,000,000, baseline .002681050 versus H-VEC .0012869366. The smaller upper-bound choice changes from ordinary repetition to H-VEC; extra control and controlled-H budgets can still exclude H-VEC. No hardware acceleration or real-device error benefit follows from these ideal-model comparisons. Three focused tests, including corner-perturbation verification and hard resource rejection, pass; all 11 H-VEC tests pass jointly.

### Frozen solver witnesses also cover mutable public task and agent objects

Five actual old-code failures were reproduced after the registry synchronization work: direct changes to a returned agent's load, a returned task's priority, requirement weight or quantum position during a QPU await still permitted the old solution, and invalid live task metadata was scheduled. The scheduler now observes a canonical live agent-model signature at solver capture/application (heartbeat alone is deliberately not a model change), while retaining the independent authoritative reservation revision against occupancy ABA. Each batch records per-task objective/dependency/position fingerprints at model construction and rechecks them before applying a solved assignment. Single-task, batch candidate, actual assignment and fail-fast paths refuse invalid live objective metadata; malformed live dependencies conservatively defer retention deletion rather than silently dropping a potentially needed predecessor. Seven focused tests pass, including heartbeat-only positive control and finite corrupted-metadata sweeps, plus 34 combined lifecycle/manager/fullspace/subspace/QPU concurrency tests. This guards solver evidence; it does not introduce a public arbitrary dependency-edit API.

### Stronger H-VEC two-basis portfolio and exact resource frontier

The same-budget comparison now also handles X+ input/X observable using the correct conventional phase-parity error. A public bounded portfolio enumerates all declared odd distances for **both** methods with a fixed total number of raw shots split between X and Z bases, one confidence allocation across all candidate-axis windows, physical qubit and controlled-H limits, exact maximum-axis error selection and a resource/error Pareto frontier. This prevents a single weak fixed-distance baseline from creating an artificial advantage. In the declared p=.03 independent model, 200 million total executions (100 million per basis), candidates d=1,3,5,7,9, at most ten qubits and 18 controlled-H per run, the actual code chooses H-VEC d=5 with six qubits and ten controlled-H gates and worst-axis bound 4018866/4517547263 ≈ .0008896124. The best feasible conventional repetition is d=1 with worst-axis bound .040392429; higher conventional distances improve Z but worsen X. Restricting controlled-H to six selects virtual d=3. Four nondominated resource/error alternatives remain. Three new portfolio tests and six combined tests passed. This is a two-basis ideal model comparison, not full-state fidelity, device advantage, or measured runtime.

### Correlated categorical H-VEC, same marginals and off-axis falsification

The public exact correlated repetition evaluator accepts a complete bounded categorical distribution of Pauli words, rather than reconstructing a joint channel from site marginals. It shares the verified signed transfer assembly with the independent DP and computes actual outcome contributions, exact marginals, conventional bit/phase parity and model digest. Full product categorical enumeration matches the independent DP exactly for both syndrome phase policies. In the distance-three example with identical 1% Y marginal at every site, perfectly shared Y errors give signed normalizer .98, independent errors .999404, and mutually exclusive single-site errors 1; these are different logical effects despite identical rates. A correlated all-X fault can leave the same-axis Z signed ratio exactly one yet generate nonzero off-axis X transfer. The joint estimator now matches either a declared independent or correlated model, preserving this off-axis falsification target. Four new cases including canonical outcome order, duplicate/invalid mass rejection and exact matched cross-axis evidence pass; all 18 H-VEC tests pass together. The results are conditional on the declared joint code-capacity model, not measured hardware reliability.

### Finite stabilizer measurement-menu visibility and adaptive copy lower bound

Motivated by the December 24 revision [arXiv:2407.19499v3](https://arxiv.org/html/2407.19499v3), Sec. V, the public verifier certifies complete commuting independent Pauli generator bases and exact signed subgroup characters. A Walsh transform gives the complete diagonal visibility spectrum's peak and mean square with an independent Parseval invariant; an observable term invisible to every declared basis yields the exact distinguishability counterexample `(I±P)/2^n` when its magnitude exceeds the requested precision. For the finite menu, the independently derived perturbation states `(I±a H0)/2^n`, with a=2ε/sum h² and a·L1≤1/2, give each adaptive single-copy KL step at most 8a² times the maximum mean-square diagonal; chain rule and Pinsker yield T≥1/(36a² Smax) for success≥2/3. This explicitly does not cover continuous ansatz families or measurements outside the supplied menu. For H=XX+YY+ZZ and ε=.01, the separate product bases give 625 copies as a lower bound, Bell basis gives 209 (peak-only version 70). Four focused tests including 24 independent direct product-basis spectra pass; rank-dependent/noncommuting bases cannot be admitted. This is a mathematical lower bound for the declared menu, not measured speedup.

### Exact diagonal reconstruction and balanced integer measurement allocation

As a bounded stabilizer-basis special case of [arXiv:2407.19499v3](https://arxiv.org/html/2407.19499v3), Sec. VIII, the public diagonal planner independently reconstructs each supplied setting table using exact Walsh characters and signed Pauli subgroup products. It handles scalar offsets, merges identical ordered measurement bases before variance calculation, removes zero-range settings from shot allocation, and explicitly retains the full-space residual with arbitrary-state L1 spectral-bias bound. The paper's feasible largest-remainder rule is preserved as a baseline. Exact discrete convex marginal transfers with a monotonic batched exchange search either certify the selected integer variance minimum or report bounded feasible work exhaustion; candidate MSE is only the declared bias-squared plus state-independent variance upper proxy. Four new tests include 36 exhaustive independent integer allocation comparisons. A two-setting range [2,4], four-shot negative control gives largest-remainder [2,2], variance upper 2.5, but the verified optimum [1,3] gives 7/3. The Bell/product decomposition fixture reconstructs exactly with explicit constant contribution, while truncating a Pauli term exposes its residual bias. Eight combined measurement tests pass.

### Exact bounded minimum-setting synthesis with independently replayed diagonals

The finite measurement-menu synthesis now converts verified subgroup membership into actual integer diagonal score tables, assigning each nonidentity target term exactly once while preserving its known scalar offset. A deterministic greedy cover provides a feasible baseline; increasing-cardinality bounded search with suffix-union pruning certifies minimum setting count when completed and otherwise retains the greedy feasible candidate and a lower bound. A real three-qubit Pauli-product fixture with seven available settings and eight target terms gives greedy five settings versus exact optimum four. Replaying the four synthesized tables through the independent diagonal reconstruction planner proves zero residual. A one-node budget keeps the five-setting feasible candidate without claiming exactness; Bell subgroup signs and invisible terms are checked separately. Three new tests and all 11 measurement tests pass. This minimizes count within the declared finite menu, not general SRDD, compiled depth, or hardware time.

### Independent binary MILP setting-cover cross-check

The optional `node --import tsx scripts/stabilizer-menu-milp-crosscheck.ts` executes SciPy 1.17.0/HiGHS on separately constructed product-Pauli visibility matrices with binary setting choices and one exact cover constraint per target term. The real run produced 32 fixtures, 31 proven optima with zero solver gap, one infeasibility, and two strictly suboptimal greedy covers. Every finite result matched the TypeScript exact cardinality and independently replayed synthesized score tables at zero reconstruction residual. The adversarial fixture reports 5 greedy, 4 exact, 4 MILP primal and dual. This validates finite set-cover count, not measurement variance or quantum-hardware advantage.

### Frozen transport safety configuration and strict date admission

Eight independent regression fixtures failed against the actual prior runtime: unsafe unauthenticated nonloopback hosting and out-of-range timer/port/limits were accepted; external config mutation could relax queue and authentication admission; allowlist arrays remained caller-owned; QPU endpoint restriction did not use a parsed URL identity; token-bearing submission/poll/cancellation transports lacked redirect refusal; and invalid Date instances or non-date runtime values could enter timestamp evidence. The implementation snapshots validated bus limits/authentication and copies token allowlists, requires nonempty authentication on nonloopback binds, validates safe port/timer/limit ranges, and validates exact parsed TLS or explicitly loopback HTTP endpoints without embedded URL credentials/query/fragment. All token-bearing fetch paths refuse redirects; legitimate mock and loopback flows remain supported. Date revival accepts valid Date instances idempotently and rejects invalid ones and non-date runtime types. All eight focused tests and 64 combined bus, QPU, date and boundary tests pass. All verification used synthetic credentials, local mocks or local-loopback sockets; no real external credentials or service actions were involved.

### Equal-time stabilizer measurement allocation under declared compilation costs

Extending the hardware-weighted direction of [arXiv:2407.19499v3](https://arxiv.org/html/2407.19499v3), the timed measurement planner replays every diagonal decomposition and shares one target digest across candidates. It charges setup once per active ordered basis, refuses conflicting merged resource profiles, caps per-run two-qubit gate count and depth, and optimizes the exact finite integer time budget with the existing complete-attempt DP. The objective is a state-independent upper proxy (residual L1 squared plus independent range-squared shot variance), not measured hardware error. For XX+YY+ZZ under 100 ticks, separate product measurements beat one Bell setting when the latter has five setup ticks and ten ticks per shot; with matched unit setup and shot costs the Bell setting wins. Five tests include 24 independent exhaustive capped allocation cases. Constant scores need no shots; infeasible candidates cannot be selected.

### Retrospective exact pooled-hit covariance of fixed stabilizer schedules

[arXiv:2407.19499v3](https://arxiv.org/html/2407.19499v3), Appendix IX (S34), evaluates fixed pooled-hit schedules after candidate selection, accounting for shared measurement covariance. The stabilizer extension verifies the frozen schedule digest and exact population setting identities, constructs complete signed per-shot scores via a common integer hit denominator and Walsh transform, and evaluates their exact first and second moments. Overlapping Pauli moments must agree (necessary but not sufficient for a globally physical density matrix). For ZI+2IZ and a fixed two- plus three-shot overlapping schedule, correlated joint outcomes give variance 3 versus the misleading diagonal-only 2.2; anticorrelated outcomes give 1.4. The state-conditioned mean and variance are retrospective, not input to deployment selection; missing target terms retain a worst-case bias bound. Four tests include 36 independent direct pair-covariance comparisons on diagonal states. The declared populations and independent-copy assumption are explicit; no finite-shot hardware accuracy or global positivity claim is made.

### Submission callback failure cannot orphan pending scheduling work

Three old-source regression fixtures reproduced lost pending records after a throwing submission listener or pre-reservation solver error, and a child of an already failed parent bypassed the dependency failure gate when the submission event threw. Submission now preserves the first callback error while finishing dependency admission and ensuring every still-pending committed record is indexed exactly once. A fourth fixture confirms post-reservation event failure cannot requeue an assigned task. Quiescent invariant checks independently compare actual pending records with both the tracking set and their priority-bucket identities, not merely two derived counts. All four new and 25 combined lifecycle and reservation tests pass.

### Signed centered QUBO decomposition and exact warm-start gap bounds

[arXiv:2612.40045v1](https://arxiv.org/html/2612.40045v1), Propositions 1–3, treats the errors from independent block solves separately from discarded cut interactions. The bounded exact classical reference preserves half of every signed crossing coefficient at both endpoints and evaluates the concatenated complete bitstrings on the original QUBO. Twice-binary64 integer units represent half of even the smallest subnormal exactly, without silently rounding the centered field. For exact selected blocks, the induced gap bound is T0+W and the centered bound is T0+(W+B0)/2 when residual variables remain unsolved; conditional block regret is bounded by B or B/2. The improvement is only half the selected-to-selected cut mass. The actual assignment-QUBO bridge independently decodes both complete bitstrings against original qualifications and capacities. A tighter structural bound does not guarantee lower actual energy: h=[-2,0], J=4 gives induced energy -2 and centered 0 while the legal bounds shrink from 4 to 2. Five tests include 80 independent exhaustive full-QUBO and local-regret checks. Soft energy, hard feasibility, and any actual hardware execution are explicitly separate.

### Independent minor-embedding topology certificate

The extension verifies every proposed physical chain against a declared working graph, including chain connectedness, disjointness within a block, all required nonzero retained logical interactions, chain and physical-qubit budgets, and an explicit witness physical coupling for every retained interaction. Physical qubits can be reused between sequential blocks, never aliased within one block. The example uses peak three physical qubits and total sequential footprint five, with the centered cut-gap bound two. This is only topology verification; it does not infer calibrated chain strength, embedding optimality, or QPU execution. Two focused tests cover valid reuse and disconnected/overlapping/missing-coupler and resource violations.

### Independent assignment-QUBO MILP warm-start benchmark

The optional `node --import tsx scripts/centered-assignment-milp-crosscheck.ts` runs 24 seeded actual compiled assignment soft QUBOs through SciPy 1.17.0/HiGHS, independently checks each reported optimum by the existing exact dyadic verifier, and compares task-row, agent-column and unsolved-last-row partitions (72 total). Every reported full-objective gap is nonnegative and no larger than its corresponding certified upper bound; all 24 solver primal/dual objectives match. Centering gives a strictly tighter structural bound in 60/72 partitions, but actually improves 25, ties 33 and worsens 14 warm-start energies. Induced and centered satisfy original assignment hard constraints in only 7/72 and 8/72 respectively: even exact independent block minimization is not a substitute for globally feasible assignment. The benchmark retains these negative results, exact objective identities, work counts and separate wall times. No equal-budget quantum hardware claim.

### Absolute QPU polling deadline and retry admission

Two actual prior-runtime mock-clock regressions demonstrate a rate-limit retry could start after the absolute time budget and a late completed answer could still be admitted. The transport now recomputes remaining time before every attempt and after every reply, refuses late completion, validates positive bounded timeout/read counts, and keeps best-effort cancellation separate from the execution budget. The old final-at-deadline regression now asserts no late GET, preserving its backoff timing. A successful transient retry with time remaining is retained as a positive control. All tests use synthetic credentials and injected transports only.

### Official SAPI qp working-graph wire codec

The [official D-Wave REST reference](https://docs.dwavequantum.com/en/latest/leap_sapi/sapi_rest.html) and [Ocean cloud-client codec](https://github.com/dwavesystems/dwave-cloud-client/blob/master/dwave/cloud/coders.py) show a different structured wire format from the legacy synthetic vector fixture. The independent qp codec binds the ordered declared working graph and logical-to-physical identity, writes little-endian binary64 biases (inactive slots NaN; active zeros remain zero), and emits the active-coupler sequence. The response decoder checks canonical base64, signed little-endian indices/counts, finite energies, exact dimensions and per-sample byte padding. Bit order and spin signs match the official Ocean decoder and public numeric example; missing/duplicate active qubits fail rather than receive invented spins. Three tests include the public numeric fixture, ordered graph packing and a multi-byte mapped histogram. This is a verified codec, not a claim to have executed a remote solver.

### Explicit structured SAPI v3 integration and hardware evidence classification

The structured backend now accepts a frozen explicit working graph and direct logical-to-physical placement. Its official v3 request uses the solver name/graph ID, one-problem array and qp data, while each poll verifies the same problem ID, solver/graph and Ising type. A mismatched reply is rejected; cleanup targets only the original submitted ID. Topology/placement validation occurs before sending, and the official histogram codec never fills missing spins. Injected transports, custom gateways and the historical triple/dictionary adapter no longer declare real-hardware evidence; a token alone cannot auto-promote the legacy adapter. The explicit official HTTPS structured backend declares capability, not measured hardware performance. The legacy adapter is still available by name for compatible custom gateways or injected transports; unsupported legacy requests to the official endpoint are refused before network submission. Official hybrid BQM multipart serialization remains a separate implementation requirement. Four tests use synthetic credentials and mock responses only; no real QPU request was issued.

### Exact minor-embedded Ising Hamiltonian and chain-ground-state certificate

Connect the Decoembedder topology proof to the actual qp compiler using the parameter-setting principle of [Choi, arXiv:0804.4884](https://arxiv.org/abs/0804.4884) and the [D-Wave embedding guidance](https://docs.dwavequantum.com/en/latest/quantum_research/embedding_guidance.html). The compiler places each logical field and coupling on a verified physical witness, uses a connected spanning tree per chain, and reports the exact constant that restores the logical energy for every aligned physical assignment. A strict chain penalty M greater than the total incident absolute logical coefficient mass B makes aligning any broken chain improve the ideal energy (at least 2M gain versus at most 2B external change). This sufficient condition is conservative; it does not guarantee finite-temperature or noisy sampling success. Broken chains are explicitly rejected rather than converted to invented logical spins. Three tests exhaustively check all aligned states, every ground state of 40 seeded physical models, and malformed embedding/penalty/spin controls.

### Exact physical coefficient scaling and signed hardware sum constraints

The [official solver range documentation](https://docs.dwavequantum.com/en/latest/quantum_research/solver_parameters.html) includes asymmetric h/J limits and per-qubit (Advantage) or per-group (Advantage2) signed coupling sums. The range planner checks the declared graph identity and complete active endpoint incidence manifest for group mode, then chooses the smallest nonnegative power-of-two downscale exponent satisfying every bound. It requires exact binary64 representability of each scaled coefficient, rejects subnormal erasure and declared minimum-magnitude violations, and retains the exact scaled coupling sum ledger. This preserves ideal ordering and strict chain margins, rather than silently rounding a weak logical coefficient to zero. The result states the requested auto-scale setting but does not itself submit a problem. Three tests distinguish group from per-qubit limits and reject incomplete manifests or lossy scaling.

### Official hybrid BQM v2 binary and SampleSet interoperability

The [SAPI multipart reference](https://docs.dwavequantum.com/en/latest/leap_sapi/sapi_rest.html) requires an uploaded DIMODBQM model rather than the legacy triple JSON. An independent SPIN serializer preserves dense integer labels, exact binary64 biases, symmetric adjacency, and the documented version-2 header. Snapshot-based multipart planning uses 5 MiB parts except the tail, individual base64 MD5 checksums and the combined checksum of their binary digests (protocol integrity only). The narrow JSON SampleSet 3.2.0 decoder validates explicit spin vartype, sample/label identities, exact shapes and positive counts; packed uint32 columns are LSB-first, not the structured qp bit convention. The optional `node --import tsx scripts/sapi-bqm-dimod-crosscheck.ts` requires local Python dimod. A real isolated dimod 0.12.24 run loaded all 32 independently serialized BQMs, recovered all biases/interactions/offsets and generated packed/unpacked samples with reversed variable labels. Both 1,680-row encodings matched the independent TypeScript energies, labels and counts, including 35- and 65-variable multiword cases. Three focused tests also pin multipart boundaries and malformed samples. This is actual local format interoperability, not remote execution.

### Explicit official hybrid multipart/ref execution path and provenance

The new opt-in `SapiHybridBqmBackend` follows the documented [SAPI upload and hybrid submission protocol](https://docs.dwavequantum.com/en/latest/leap_sapi/sapi_rest.html). It validates the explicit hybrid solver and time_limit, runs initiated upload, checksummed PUT parts, combine, confirmed UPLOAD_COMPLETED, and one ref-array submission with no fabricated num_reads. One absolute budget spans upload, submit and polling; exhausted/failed uploads cannot submit a job, and a late but identified pending submission is rejected and best-effort cancelled. Problem identity and solver/type are bound across polls; mismatched replies can only trigger cancellation of the original known job. Four deterministic mock tests cover correct wire flow, upload failure and incompatible read/time budgets, wrong poll identity, and late submission cleanup. Execution reporting now distinguishes local, injected, legacy gateway, declared structured provider and remote hybrid/unattributed origins, rejects contradictory hardware declarations and never calls a mocked or hybrid result measured quantum advantage. The earlier example is now offline by default; token alone cannot initiate live execution. No real provider call was issued in verification.

### End-to-end exact programmable minor embedding with retained failure denominator

The structured SAPI transport now binds an optional frozen declared programming-range profile to its actual submitted model and sends auto_scale=false only after exact range validation. Independently evaluated original-model energies are returned alongside the provider-reported scaled energies and range digest; caller mutation while the request is in flight cannot change the frozen model. Original-energy evaluation has an explicit work bound. The opt-in minor-embedded backend verifies each actual logical model's chains, topology, strong penalty and exact scaling before submission, then rejects broken physical chains as explicitly empty logical sample rows. Their original counts remain in the total-read denominator. The assignment solver and scheduler verify and expose range/embedding summaries (including physical qubits and chain broken occurrence count), refusing fabricated count evidence. A mock actual assignment fixture gives four aligned and six broken reads, so assignment frequency and valid mass are 0.4, not 1.0; hard-feasible assignment is independently verified. Four new end-to-end tests include range/unit restoration, pre-submission insufficient penalty, miscounted evidence and scheduling reporting. All requests were injected mocks only.

### Triorthogonal code length, classical redundancy and exact ideal distillation

[arXiv:2612.41005v1](https://arxiv.org/html/2612.41005v1), Theorem 1 and Proposition 1, strengthen necessary triorthogonal length bounds through binary linear redundancy and an extended rational-function pairing. The implementation computes exact Singleton, Griesmer and Hamming volume bounds, verifies every pair/triple row parity, independently checks a logical Z witness and only completed weight layers, and records a GF(256) specialization witness for the generic pairing rank lower bound. A nonzero specialized minor is valid evidence of generic rank; rank deficiency at a point is not an upper bound. The 15-qubit Reed–Muller fixture has exact Z distance 3; the 14-to-2 punctured affine-space fixture has exact Z distance 2 and meets the known 14-qubit lower bound.

The bounded systematic binary code multicover reference enumerates unordered parity-column multisets of [I|P], verifies every nonzero message, and distinguishes complete smaller-size infeasibility from work exhaustion. An actual independent SciPy 1.17.0/HiGHS cross-check (`scripts/classical-redundancy-milp-crosscheck.ts`) has exact minimum agreement for all 12 models and zero solver gap. For k=5,d=4, exact redundancy is 5 versus generic lower 4; the theorem's necessary triorthogonal length improves to 35. This is not a code construction promise. Ideal independent-input Z-error distillation uses exact syndrome/logical XOR convolution and reports acceptance, full joint postselected logical distribution, marginal/pair covariance and expected raw inputs per accepted output. Exhaustive 14-to-2 and 15-to-1 checks reproduce all exact probabilities, including positive correlated outputs in the 14-to-2 case. Zero-error 14-to-2 needs 7 raw inputs per output. No circuit-level thresholds or noise-independent factory cost are claimed.

### Davies qLDPC thermal mirror and exact finite quotient lower certificates

[arXiv:2612.40063v1](https://arxiv.org/html/2612.40063v1), Theorems A/B and Corollary 2.7, identify the uncharged classical sector and quantum Davies generator and bound the charged sector. For the declared unit-strength stabilizer Hamiltonian and single-site X/Z heat-bath jumps, the implementation verifies symplectic commutation and signed dependencies (rejecting minus identity), determines actual locality, uses rational thermal odds q=exp(2 beta), and brackets log(q) with exact atanh-series remainder. It tests the strict high-temperature condition rather than approximating it with rounded comparisons. The charged gap lower is rational and conservatively rounds a half-integer exponent upward. For bounded small models the classical stabilizer-coset quotient has independent exact detailed balance, rooted spanning-tree Poincare congestion witness and quotient digest. The global quantum lower is theorem-derived, not a hardware memory-life or decoder threshold claim; outside the sufficient condition without a finite quotient it remains unresolved. An actual independent SciPy full classical generator orthogonal-sector diagonalization in 21 cases verified all corresponding lower bounds, with max sector cross coupling below 6.7e-16 numerically. For one Z check and q=11/10, the exact charged/quantum lower is 50/231, the quotient tree lower is 11/21, while the numerical classical gap is 1. Eleven focused tests across both theory tracks pass.

### One observed-shot provenance gate for all statistical consumers

The same observed-shot evidence gate now validates hardware-origin declarations, exact-programmed coefficient summaries and chain-rejection counts before assignment selection, cross-backend consensus or readout mitigation. Consensus includes the explicit backend origin while preserving every rejected occurrence in the raw denominator; its four-aligned/six-broken fixture gives 0.4, not 1.0. Independent logical-bitflip mitigation explicitly refuses to impute physical-chain failures because that noise model cannot justify such a correction. Two focused tests confirm all three consumers reject forged hardware attribution or broken-chain counts and verify a consistent raw consensus. The earlier primary solver continues to require the sample hardware declaration match the selected backend.

### Exact fixed-probability DQI Pauli sign masks

[arXiv:2612.40258v1](https://arxiv.org/html/2612.40258v1), Proposition 1, groups signed real off-diagonal contributions by label XOR before optimizing Pauli signs. The fixed integer polynomial filter reference retains exact unnormalized amplitudes and norm, computes the diagonal penalty and L1/L-infinity relative-energy bounds, and constructs the conditional-expectation witness for the largest group with an efficient last-free-bit assignment. A rank-reduced Walsh spectrum independently certifies the exact minimum when the character-rank budget fits, even for 64-bit labels whose active character rank is small. Insufficient exact budget preserves the conditional witness rather than claiming an optimum. Three focused tests include 48 independent exhaustive mask comparisons, cancellation before sign selection and low-rank large-width controls. An actual optional `scripts/dqi-sign-mask-milp-crosscheck.ts` reuses the independent SciPy/HiGHS XOR integer model: all 16 seeded polynomial/real-Hamiltonian fixtures agree exactly with the matched objective and verified MILP bit witness. No molecular or hardware accuracy is inferred from these synthetic exact-model tests.

### HGP factor thermal reference, exact DQI grouping, and correlated distillation

The [Davies HGP comparison](https://arxiv.org/html/2612.40063v1) Corollary 2.8 now has an exact full-row-rank classical-factor interface, with rooted-path Poincare gap witnesses, graph dimensions and theorem charged bound. The actual SciPy 1.17.0 optional HGP oracle independently checks 48 factor spectra across 24 pairs; every numerical factor gap exceeds its certified lower bound. The [DQI grouping result](https://arxiv.org/html/2612.40258v1) Sec. 5–6 is implemented by exact sparse formal polynomial expansion, coherent parity-image grouping, exact projection acceptance and declared retry-adjusted cost; reversible preimage uniqueness does not supply a decoder circuit. Thirty-two independent Parseval fixtures validate the exact acceptance. The correlated triorthogonal input reference convolves independent groups of joint errors, not artificially independent marginals. For two physical inputs of the 14-to-2 code with equal individual 1% error rates, perfectly correlated errors give 1% conditional output error versus 1/9802 for independent errors, a 98.02-fold difference. Six singleton-group rates reproduce the independent-input evaluator. Eight focused tests pass across these additions. These are mathematical/declared-model certificates, not hardware execution or a circuit-level threshold.

### Cut-specific graph-state purity identifiability

[arXiv:2612.40278v1](https://arxiv.org/html/2612.40278v1), Theorem B and the graph-state support specialization in the supplement, motivate a bounded exact row-resolved measurement-geometry certificate. For a known graph state and a maximally mixed driven block (explicitly verified), binary kernel projection gives the available Pauli input coordinates and equal spectator-fiber multiplicities without enumerating the whole stabilizer group. Independent probe supports contribute a **union** of coordinate sets, not their binary span; output rows cannot borrow measurements from one another. In the 4x4 bulk fixture, the upper two rows expose four directions but miss two required directions, whereas the corner geometry covers all four. A rank-one CPTP perturbation of the depolarizing channel constructed for a missing direction certifies a nonzero purity difference, 8/1024 = 1/128 for the split cut. The separate-probe control measures ZI and XZ but not YZ. Independent exhaustive stabilizer enumeration verifies the 4x4 examples and 36 seeded smaller geometries. This is a regional purity identification certificate for the specified known graph-state input and arbitrary local channel, not general entanglement tomography, nor a claim of hardware measurement.

### Shared-model Ising coefficient uncertainty versus nominal programming

Exact digital programming does not establish physical analog accuracy. For a declared complete coefficient box in a single frozen Ising Hamiltonian, the pair-ordering reference computes the minimum and maximum energy difference by applying each interval to the difference of the two spin features. Unchanged features cancel before uncertainty is charged. Decisions use exact binary64 integer units, including subnormals, and bind the declared context and canonical coefficient list; floating displays do not serve as proof. In the two-bit control, the nominal gap is 0.24 and a generic independent-energy uncertainty bound is 0.46, while the matched-pair gap remains in [0.18,0.30]. Exhaustive vertices for 48 seeded interval models confirm exact extrema. This is a conditional certificate for one coefficient realization shared by both candidates, not a measurement of physical calibration or a bound on independent execution drift.

### Finite Dirac spectral evolution and branch diagnostics

[arXiv:2612.40265v1](https://arxiv.org/html/2612.40265v1), Sec. 3.3, 5.2 and 6.8, motivates a bounded classical one-dimensional periodic Dirac reference with frozen real coefficients. The analytic two-component Fourier free block combines kinetic and mass terms without splitting their noncommutation, while Lie and symmetric Strang steps split the scalar potential. The reference exposes initial and final positive/negative kinetic branch mass, retaining the zero-energy degeneracy as a separate category, and reports normalization drift, probabilities, and expected potential. The independent optional `scripts/dirac-grid-scipy-crosscheck.ts` constructs a full dense finite Hamiltonian with SciPy 1.17.0 and compares 16 seeded exact matrix exponentials: step doubling improves Lie error by 1.9946–2.0054 and Strang by 4.0001–4.0031; maximum normalization drift is below 2.9e-14, and 32-step Strang branch error is below 5.2e-5. These are fixed discretization numerical controls rather than a proof of the paper's time-varying optimization convergence; efficient state preparation, objective evaluation, readout, and end-to-end advantage are not demonstrated. Four focused tests cover analytic dispersion, constant-phase invariance, second-order temporal improvement, and bounded numerical admission.

### Monotonic elapsed QPU budgets

The D-Wave structured/legacy and explicit multipart hybrid transports share an elapsed deadline helper based on the monotonic platform clock. Remaining fractional milliseconds are rounded down for transport abort budgets; invalid or regressing injected clocks fail closed. The synthetic wall-clock tests independently force forward timestamps and reject late replies after rollback without making network requests. Both forward-jump regressions fail against the previous Date-based implementations and pass after the change. Deterministic fake-timer suites explicitly inject their matching clock; the real timeout, complete polling throttle and cancellation tests remain in place (38 focused tests). This protects admission and polling timing from wall-clock changes; it does not promise remote termination or eliminate best-effort cancellation cleanup time.

### Canonical sparse grid cuts and exact listed-path interference

[arXiv:2612.40068v1](https://arxiv.org/html/2612.40068v1), Lemma 3.1 and the paired-path application, motivate a sparse-shift certificate for explicitly supplied bounded local histories. It replays the fixed-H additive binary selection (inclusive left tie), counts simultaneous axes with identical residues only once, and restricts crossings to internal moves in the specified box. The 120 seeded path tuples are compared with an independent floor-based full shift census; a maximum-safe-integer width needs at most 53 selection tests. Stationary and oscillating six-step histories select exactly one shift each despite having different numbers of sparse shifts. In the listed complex-amplitude ledger, distinct labels are retained and amplitudes from different cuts with the same complete declared endpoint are combined before squaring: +1+i and -1-i cancel to zero, whereas the invalid per-cut squaring gives four. A 64-history control across four widths reproduces the exact independent endpoint sum. These are bounded explicit-history references, not an implementation or empirical space-complexity verification of the full paper's machine simulation theorem.

### Balanced random-oracle code gates and exact classical-query controls

[arXiv:2612.41299v1](https://arxiv.org/html/2612.41299v1), Lemmas 3.2–3.3 and the adaptive pattern premise, motivate a bounded exact finite block-code certificate. It verifies distinct balanced codewords and all partial query patterns shorter than the declared length, recording a refuting pattern when the exact membership inequality fails. It evaluates the explicit dual adversary block costs conditional on Bernoulli-biased nonmembership using rational arithmetic, and separately checks the stated composition bias domain. For the length-four complementary code under uniform bits, the positive cost is 2 and the conditional negative cost is 100/21; the two-query pattern requirement fails while the one-query requirement holds. The independent classical baseline computes the optimal bounded-depth uniform decision tree by exact posterior completion counts across all admissible next-bit queries, including stopping early. Tests compare with explicit truth-table recursion for 1–3 small blocks and full query depths; unbalanced and duplicate words are rejected. The paper's asymptotic superquadratic separation concerns a particular composed function in a random-oracle query model, not hardware wall-clock performance or an established advantage for this scheduling platform.

### Worker barrier admission and partial startup cleanup

Parallel subspace evolution now derives a fresh monotonic per-ticket deadline from the common evolution budget before sending a ticket; sync/async paths observe each barrier once, cap waits by the remaining budget, and refuse even a completed barrier observed after expiration. The parallel build path enforces the same deadline discipline. A real-Worker regression waits for the first actual DONE, advances both the legacy and injected elapsed clocks beyond the total budget, then checks no extra work is sent. The previous implementation dispatched two sync tickets and eight async tickets; both fixed paths stop after one. A separate injected postMessage startup failure previously propagated and left an already-created worker alive; the fixed implementation revokes partial startup and returns a serial-fallback signal. All 13 existing and new worker tests pass, including bitwise serial/parallel, sync/async, repeated-run equivalence, and source serialization integrity. No numerical kernel or performance-gate threshold was changed.

### Time-sampled Bregman Dirac evolution

The frozen reference is extended using [arXiv:2612.40265v1](https://arxiv.org/html/2612.40265v1), Eq. (26): each left-endpoint or midpoint sample of the three real scaling functions controls kinetic speed, mass energy and the scalar potential coefficient in units with hbar=1. The finite schedule records coefficient/branch diagnostics at the chosen sample times, original-objective expectation and ideal target mass against a same-grid uniform control. The independent optional SciPy DOP853 dense time-dependent integration compares 12 smooth scaling fixtures: step doubling yields Lie error ratios 1.9909–1.9982 and Strang 4.0009–4.0044, with max normalization drift below 3.9e-14. Three focused tests include an analytically integrable zero-momentum mass phase. These are numerical checks of a finite time-sampled model, not proof of global convergence, a positive-band reduction, hardware execution, or quantum advantage.

The same random-oracle construction now has an exact composition-bias ledger: a floating proposal for the number of blocks is accepted only after adjacent integer-power inequalities establish minimality, and each successive gate output is evaluated as a reduced exact rational. For the complementary length-four code the exact minimum is six blocks; three recursive levels agree with an independent unreduced integer calculation and remain inside the stated bias interval. A separately bounded large-width control explicitly returns incomplete when the denominator work would exceed the bit budget; it never substitutes a floating orbit. The two focused tests reaffirm finite evidence without extrapolating the theorem to scheduling.

### Exact dyadic modular solver and independent minimum support reference

The phase synthesis backend solves integer congruences over Z/(2^precision) by invertible row and column operations and minimum-valuation pivots. A nonunit pivot is not treated as a field element. Infeasibility produces a replayable row-combination/divisibility contradiction; feasible coefficients are checked in the original system. Bounded cardinality search proves minimum nonzero coefficient supports only after excluding all smaller supports, with a separate stopping budget and incumbent. Independent exhaustive comparison covers 120 small modular systems and 36 minimum-support models. An actual optional SciPy 1.17.0/HiGHS one-hot coefficient MILP with nonnegative modular quotients and presolve disabled agrees in all 24 cases (20 optima with zero solver gap, four infeasible). The explicit signed-quotient negative control has a known feasible support-one integer point: on this fixture SciPy/HiGHS reports infeasible with presolve enabled, but correctly finds objective one with presolve disabled. The script retains and checks the known primal point, reports the observed solver statuses, and uses the matched one-hot formulation for comparison; it does not claim a general solver defect. Cardinality measures declared nonzero phase terms, not hardware gate depth or physical circuit cost.

### Sparse CSS phase compiler and sector-specific hierarchy certificate

[arXiv:2612.41411v1](https://arxiv.org/html/2612.41411v1), Eq. (8) and Lemma 6, motivate replacing the small ideal diagonal-action verifier's basis enumeration with exact sparse Boolean polynomials modulo a power of two. Validate the full CSS generator and logical basis first, substitute each physical bit's parity into the phase function, and check every coefficient involving an X-stabilizer variable. Such a coefficient must vanish for code preservation; a minimal offending support constructs two physical basis words in the same logical coset with a nonzero phase difference. The exact logical monomial degree plus denominator phase bits determines the minimum diagonal hierarchy level modulo a common phase. A separate fixed-zero logical sector is explicitly restricted, never presented as the full code. The 128-physical-qubit, 64-logical Z example covers an implicit 2^128 basis states with sparse terms; independent exhaustive comparisons reproduce 64 small arbitrary phase polynomials, the Steane logical S dagger and Reed–Muller logical T dagger. Target mismatches include an exact logical basis and relative-exponent witness.

The compiler further restricts each declared physical phase monomial, forms the dyadic congruence system requiring logical target coefficients and cancellation of every stabilizer-dependent coefficient, and directly replays the resulting circuit through the sparse verifier. It synthesizes a logical S from the seven single-qubit Steane candidates (also verified by exhaustive cosets) and proves logical T infeasible within that same candidate menu. Missing triples cannot synthesize CCZ in a fixed diagonal menu; adding the triple permits exact synthesis. A 32-physical-qubit, 16-logical Z fixture covers an implicit 2^32 basis states; the optional exact support minimization certificate is available for small candidate menus. These tests do not establish asymptotic topological code construction, distance, fault propagation, or constant circuit depth. The two research modules pass 16 focused tests, including bounded exhaustion that withholds incomplete conclusions.

A subsequent full-suite run exposed a latent bitwise sync/async amplitude mismatch. The worker interpreted every wake as a new ticket even if the sequence number had not changed: a delayed notification could wake it after that ticket already finished. Evolution and build workers now wait until the sequence actually changes. The deterministic protocol-level two-state control waits for real completion and then notifies the same sequence while the worker is waiting. The previous source completes the ticket twice (DONE=2); the corrected source leaves DONE=1 and the once-evolved amplitude unchanged. The independent worker regression group, including the original bitwise equivalence tests, passes 14/14. This is idempotent ticket admission, not a change to the numerical kernels.

### Pure graph-state rank cuts versus classical edge partitioning

[arXiv:2612.40278v1](https://arxiv.org/html/2612.40278v1), supplement on cross-cut adjacency rank, motivates exact cut entanglement and rank-one edge-edit certificates. They compute the GF(2) cut rank, Schmidt rank and pure-state purity, independently verify row/column membership and pairing for a cross-cut toggle, and certify maximum bipartite matching (equal to rank for crossing forests). Deleting one edge of the alternating four-cycle decreases crossing edge count but increases entanglement from one to two ebits. Eighty seeded pure states and their edge edits match an independent explicit signed-state partial trace. The bounded balanced partition reference separately optimizes rank and edge count, supports required/excluded vertices, and reports incomplete search as budget exhaustion. Actual independent SciPy/HiGHS 24 edge-cut MILPs agree with exact optimal edge counts at zero gap; in eight models the rank-optimal partition has lower cut rank even compared with the best-rank edge optimum. The rank is a necessary pure-state entanglement resource across that cut, not a full execution-time prediction.

### Necessary Bell resource cuts for distributed graph-state preparation

Every bipartition of the declared network modules (including relay-only modules) imposes an exact pure graph-state ebit demand from its crossing adjacency rank. The capacity reference compares this with initial Bell inventory and the declared per-round upper envelope after each link startup, and computes a necessary lower bound on integer generation rounds. A disconnected required cut is infeasible; a missed declared deadline is a necessary contradiction; passing all cuts does not establish a feasible simultaneous route. Sixty seeded networks match independent cut/time enumeration, including the delayed-link lower bound of three generation rounds, initial inventory and local-only graph controls.

### Exact bounded edgewise Bell route and generation witness

For a declared ideal preparation protocol with one end-to-end Bell demand per cross-module graph edge, enumerate simple paths and optimize generation rounds, then elementary-pair count. A separate replay checks demand identity, route endpoint/edge incidence, each link's initial inventory and generated slots, and exact cost. Exhausted search provides no optimum; an infeasible edgewise protocol is not an impossibility theorem for every preparation circuit. The four-cycle rank-one cut needs four elementary pairs in this specific edgewise protocol, and alternate relay paths reduce its generation bound to two rounds in the declared network. Actual independent SciPy/HiGHS simple-path binary MILP checks 28 cases (16 proven optima at zero gap and 12 protocol infeasibilities), including per-link load caps and simultaneous module storage limits. The model permits relay-only modules and distinguishes initial inventory from generation, but does not claim timed swaps or CZ operations, fidelity, or latency for classical messages.

### Bell pair freshness and common-consumption storage constraints

A fixed-route common-consumption certificate allocates distinct initial or latest-generation elementary Bell slots, checks per-link maximum age including existing inventory age, and computes simultaneous module qubit peaks. A route that meets an aggregate generation deadline may still fail the freshness or memory policy. The route optimizer optionally derives fresh slot caps before searching, allowing rerouting away from stale inventory; a zero-round unconstrained route using four stale pairs is rejected, while the alternative relay route produces a valid batch at round one with eight relay storage qubits (seven is insufficient). Eighty seeded controls match explicit eligible slot enumeration, preserving distinct pair IDs. This is an exact declared common batch policy, not a general physical memory lifetime or swapping-schedule theorem.

### Independently dephased graph-state partial-transpose reference

[arXiv:2612.40278v1](https://arxiv.org/html/2612.40278v1), supplement Eq. (S1), yields a bounded exact Walsh partial-transpose spectrum for independent per-site rational Z-flip probabilities. Local CZ gates can be removed and disjoint crossing components factor under this declared independent noise model; exact trace and trace-norm identities are checked, and components beyond the budget return no partial claim. At independent p=0.1 on a Bell graph the trace norm is 81/50, while p=0.3 has PPT trace norm one; this is not a universal separability criterion for mixed states. Zero-noise fixtures recover 64 independent pure rank controls. Actual SciPy 1.17.0 dense noisy graph-state partial transposes in 24 seeded small graphs agree to at most 6.67e-16 in trace norm. No memory lifetime or hardware performance is inferred.

### Authoritative monotonic task lifecycle and retention

Task creation, assignment and terminal elapsed times now belong to a private monotonic lifecycle ledger; public wall-clock timestamps remain audit metadata. Timeout, pending TTL, measured execution duration and retention use the same elapsed authority, including deletion of ledger entries when the task is collected. A sweep uses its finite snapshot and never counts negative elapsed time for a task assigned during the sweep. The elapsed ledger is included in quiescent-state invariants. Tests force forward/backward wall-clock changes and mutate live Task timestamps: the previous implementation prematurely failed a live task, prematurely collected a terminal record, and reported -10,000 ms rather than 37 ms execution duration. All three negative controls fail the previous source and pass the corrected source. The existing default/disabled TTL regressions advance the deterministic elapsed clock instead of falsifying public timestamps; no TTL or retention threshold was changed. Fifty-five focused scheduler/lifecycle regressions pass.

### Joint graph-basis errors and Pauli stabilizer reduction

The independent graph-state partial-transpose evaluator is complemented by a bounded full-joint categorical Walsh reference. It verifies exact normalization, retains the complete joint error mask distribution and avoids invalid component factorization. The graph stabilizer maps a physical Pauli X mask to neighbor-parity Z errors; distinct classical physical Pauli categories can therefore merge into the same effective graph-basis label without adding entropy. For identical individual 10% error probabilities on a Bell graph, the exact trace norm is 9/5 for shared flips, 81/50 for independent flips, and 8/5 for exclusive flips. Twenty-four separately factorized input distributions reproduce the independent-component evaluator exactly, and actual SciPy 1.17.0 dense partial transpose comparisons on 24 arbitrary joint Z mixtures plus 12 physical Pauli mixtures agree to at most 6.67e-16. Four focused tests cover normalization, duplicate labels, bounded work and stabilizer-equivalent error merging. This is exact for the declared classical Pauli mixtures, not a claim about arbitrary coherent or time-correlated noise channels.

### Constructive diagonal realization of symmetry-corrected phase bounds

The existing exact, directed Diamond-floor certificate for [arXiv:2612.39981v1](https://arxiv.org/html/2612.39981v1), Theorems 2.1/4.1–4.2, is retained, including its non-diagonal two-qubit exception and smaller-locality limitations. The additive compiler now explicitly expands the parity correction into Boolean monomial phases on the exact extended rational phase grid for small diagonal targets. The full-support term must cancel modulo 2π; the remaining ideal phase gates are supported on at most n−1 qubits. Forty-eight seeded targets with varied rational phase denominators independently replay both corrected parity branches over every basis word, verify the alternating determinant invariant, and retain strict scope and expansion budgets. Independent SciPy 1.17.0 scalar chord minimization in 24 cases agrees with the theorem's mixture weight within 4.58e-9 and distance within 1.46e-16. This constructive expansion does not convert the ideal locality theorem into a finite hardware gate library or depth claim.

### Orthogonal IQP Gibbs reference and bounded alternating optimization

[arXiv:2612.40139v1](https://arxiv.org/html/2612.40139v1), Eq. 2–3 and 7–10, motivates a bounded IQP+single-qubit basis-state energy reference. Orthogonal output states share the input distribution eigenvalues, so for a fixed basis the unconstrained optimal weights are Boltzmann factors of the basis energy expectations. The evaluator reports free energy, entropy, candidate KL excess and numerical underflow rather than treating an arbitrary basis as the true Gibbs eigenbasis. Its alternating optimizer freezes the classical weights, fits the single-use Pauli rotation sinusoid from three values, directly recomputes the proposed angle, and then admits a new optimal distribution only on verified descent. Evaluations are capped before each complete coordinate step; a flat warm start is a negative control, not a guaranteed optimizer. A non-flat single-qubit case reaches the exact Gibbs free energy. Actual dense SciPy 1.17.0 matrix and spectral references for 12 fixtures reproduce basis energies within 2.0e-15, free energies within 1.12e-15, and distinguish positive variational gaps (0.0953–1.2898) from exact thermal-state preparation. Six focused tests pass. This is a bounded classical comparison baseline, not large autoregressive training or quantum sampling advantage.

The fixed-basis IQP energy evaluation is also extended to a sparse Heisenberg product-state reference, following the structure in Appendix A. A measured one-/two-site Pauli term is rotated through output gates and branches only at ZZ edges having exactly one X/Y endpoint; equal Pauli strings merge before contraction with the input Bloch vectors. The work and peak sparse-term budgets explicitly refuse partial energies, without allocating a statevector. Twenty-four seeded small circuit families reproduce every computational-input energy from the independent Schrödinger reference. A 96-qubit chain matches the analytic product contrast with no statevector allocation. The actual 12-case dense SciPy comparison additionally checks all sparse energies with maximum error 1.34e-15. These are classical evaluation controls for a bounded sparse ansatz, not proof of efficient unrestricted IQP sampling or device advantage.

### Frozen autoregressive IQP ensemble and finite gradient reference

[arXiv:2612.40139v1](https://arxiv.org/html/2612.40139v1), Eq. 28–29, motivates a triangular logistic belief network and a fixed-shot classical estimate of E + log(p)/β using the sparse product energy. The input ensemble entropy is not the output measurement entropy. A declared work budget caps the admitted sparse operations and belief-network parameter work; exhausting it returns no partial fixed-shot estimate or confidence interval. The conditional Hoeffding bound is for ideal independent Bernoulli draws and the declared Hamiltonian/log-probability range; seeded finite-precision pseudorandom experiments are reproducible controls, not a proof of independent hardware shots. A separate bounded exact-enumeration reference for at most eight qubits computes the centered score gradient in a frozen IQP basis and accepts only directly evaluated free-energy descent, with an explicit evaluation cap. The two-bit Gibbs example reaches the unconstrained fixed-basis optimum; centered finite-difference gradients and a nonuniform dense-ensemble control independently verify the formulas. The trainer is not a claim of general large-system convergence or quantum advantage. Six focused regressions include strict admitted work caps and invalid seeds.

### Exact Pauli channel diamond-norm and ancilla-assisted witness

The restricted compiler diamond-distance work is complemented by the exact declared Pauli-mixture certificate based on [arXiv:quant-ph/0506072](https://arxiv.org/abs/quant-ph/0506072). For the same ordered input register and context, the normalized Choi difference has the signed Pauli probability differences as its Bell-basis eigenvalues. Its trace norm equals the probability L1 difference, which also upper-bounds the full diamond norm by the triangle inequality. The half norm is reported separately. For identity versus complete single-qubit depolarization the full diamond norm is 3/2 (distance 3/4), whereas the best unassisted output trace norm is one. Identical single-site marginal error rates do not imply a matched multiqubit channel: shared versus exclusive 10% flips give distance 1/5. Sparse rational evidence supports large declared registers without enumerating the Choi matrix, hashes the ordered context and normalized distribution, and rejects malformed or unmatched models. Actual independent dense SciPy 1.17.0 verification on 36 seeded 1–3 qubit channel pairs gives maximum Choi eigenvalue error 2.23e-16, trace-norm error 4.45e-16 and single-qubit Bloch-map singular-value error 2.23e-16. This is exact for declared classical Pauli mixtures, not an upper bound for arbitrary observed channels or a hardware process-tomography claim.

### Monotonic market expiry, immutable settlement authority and serial annealing cancellation

The growth-market TTL sweep now uses a checked monotonic elapsed clock, and agent registration and returned assignment objects no longer alias the private authoritative identity, capability, quality or settlement state. A forward wall jump previously evicted a still-live task; a returned-object edit assigned learning credit to the wrong capability; a registered-spec edit changed the admitted cost and identity. The tests reproduce the previous failures, preserve the original configured TTL threshold and allocation rules, and verify that invalid/backward elapsed clocks cannot evict a task. The serial asynchronous annealing fallback measures busy time with the same monotonic time basis, resets the busy budget only after yielding, and checks the caller's abort signal at each yielded step. A frozen wall clock previously suppressed all scheduling heartbeats, and cancellation requested during the asynchronous trajectory was ignored; the corrected fallback yields and discards the cancelled trajectory without completing the remaining steps. An unchanged, noncancelled run remains bitwise equal to the synchronous kernel. This does not claim mid-worker cancellation for the existing parallel path.

### Cooperative parallel Worker cancellation without serial replay

The asynchronous parallel annealing path now observes caller cancellation before Worker creation, during handshake/dispatch wait ticks and before admitting a completed trajectory. Cancellation revokes the Worker group, waits for termination, and propagates AbortError rather than treating cancellation as a structural failure and launching a serial replay. The deterministic regression waits for a real first Worker barrier, then cancels: the previous source continued and returned a trajectory; the corrected source admits only the first ticket and rejects the result. The normal noncancelled sync/async bitwise trajectory and the deadline/notification regressions are preserved. The existing 50 ms wait polling bounds the observation opportunity, not a promise about operating-system Worker termination latency.

### Compound allocation observer isolation and monotonic backlog telemetry

The compound VCG scheduler now gives its allocation observers separate value snapshots instead of the returned assignments and payment report, copies registered identity/credentials/capabilities, and copies capabilities in its public state view. The production regressions reproduce an observer deleting the only returned task ID (leaving its committed record unsettled), a public capability array and caller registration object corrupting the market identity and cost, and a backwards wall-clock jump producing a negative 5,000 ms pending age. The corrected allocation remains settleable, preserves the admitted cost, and reports 17 ms then 20 ms with the elapsed clock. The policy, VCG payment calculation and configured warning thresholds are unchanged; explicit bid updates remain available.

### Finite exact spectral-gradient symmetry reconstruction

[arXiv:2612.40167v1](https://arxiv.org/html/2612.40167v1), Eq. 6, motivates a bounded rational nullspace certificate of the spectral-gradient constraints for declared exact gradients and directions. Fraction-free integer elimination constructs all finite-probe generators, independently replays every original constraint and checks closure under pairwise commutators, retaining an exact offending probe when closure fails. The digest binds context, ordered coordinates and the exact probe set. A complete quadratic invariant census in anisotropic coordinates recovers three G-skew generators; measuring only the three axes leaves six possible directions and a non-Lie kernel. Actual independent SymPy 1.14.0 checks 36 seeded rational models and verifies rank, nullity and commutator closure, with 20 non-Lie finite kernels. Arithmetic/work exhaustion supplies no rank or basis. Global rigidity requires the paper's complete-family and representation assumptions; a finite exact kernel is an upper envelope on globally preserving generators, not evidence that a noisy or restricted experiment identifies the Lie algebra.

### Physical admissibility of local bracket reversals

[arXiv:2612.40167v1](https://arxiv.org/html/2612.40167v1), Theorem 2 and supplemental Lemma S7, motivate exact positivity verification for two declared local spin factors. The local transpose reverses a bracket and maps the characteristic function together with its observables, but only physical positive density matrices are admitted. The complete rational Pauli declaration is trace-normalized and context-bound; a realification of each Hermitian density matrix duplicates its inertia and permits the existing exact integer congruence kernel to certify positivity. Bell-state independent reversal is excluded by a negative eigenvalue, while a product state permits all four orientations and the noisy Bell PPT boundary is resolved exactly. Equivalent scaled coefficient declarations hash identically. Actual dense SciPy 1.17.0 tests 32 states and 128 sign cases, rejects 28 nonphysical choices, and verifies the transposed-local characteristic equality to 5.89e-16. This is a two-spin exact-state reference, not noisy tomography or a positivity test inferred from finite observed marginals.

### Restricted observable ambiguity and exact distinguishing-line shot budget

[arXiv:2612.40167v1](https://arxiv.org/html/2612.40167v1), supplemental Proposition S14 and Eq. S45, gives a two-level mixed state and three-level pure state with identical characteristic functions on the original three directions. A declared extra observable tilt uncovers the third zero-frequency line; for integer couplings a,b, its exact weight is b²/(a²+b²). The evaluator provides the ideal minimum independent preparations to observe that line with requested failure probability by monotone rational integer-power comparison, including exact threshold equality and distinct arithmetic/shot budget refusal. For a=4,b=3, the zero-line probability is 9/25 and seven ideal shots suffice for a 5% miss bound. Sixty-four independent direct rational product controls validate the minimum; 32 actual dense SciPy 1.17.0 cases reproduce spectral weights to 1.23e-15, original restricted characteristic equality to 5.62e-16, and the differing ordered moment. Non-observation cannot prove that a system is two-dimensional; the result is for the declared ideal hypotheses and exact outcome resolution, not calibrated hardware leakage detection.

### VCG settlement snapshot and exactly-once history

All four real batch allocation paths (unconstrained, bisection, secant and affine) now retain private task/payment snapshots for settlement, independent of the report delivered to the caller. Registered agent identity, capabilities, cost and credential data are copied rather than remaining mutable caller aliases. The settlement preflight snapshots each result, rejects malformed non-Boolean outcomes before changing learning history, and records every real settlement in the same bounded history used by simulation; simulation no longer double-counts or leaves an empty batch pending. The earlier implementation loses a valid task when a caller edits the public task ID, can interpret a string outcome as success, and lets registered-spec mutation corrupt the admitted cost and identity. New tests reproduce these failures, cover all allocation paths and verify real/simulated history counts. The existing single-last-batch semantics and VCG arithmetic remain unchanged.

### Verified parallel FT partition, numeric capacity and subnormal error evidence

The public parallel FT estimator now replays actual groups against the declared edge/field census, exact matching incidence, claimed bound/gap and bipartiteness before reducing logical rounds. The execution-tier dual path supplies the actual problem graph, preventing substitution of a different same-size graph; count-only callers still declare their graph through the verified partition. The issued partition is a copied snapshot, and derived factory counts/footprints and runtime are range-checked independently of the serial estimate. Previous code accepted a forged zero group count, mismatched same-size interaction topology, shared-qubit groups and mutated evidence; a synthetic case with a valid serial footprint but unsafe parallel factory count is now rejected. The shared logical error model also accumulates subnormal channel errors before rounding: the older per-round calculation underflowed to zero and certified a circuit despite an aggregate error above its declared budget. Exact binary64 input fractions and bounded integer powers produce the smallest outward-rounded aggregate in the subnormal branch, including a positive minimum when the true result lies below binary64. Standard normal-range estimates retain the prior model. Two serial/parallel error regressions replay the exact rational comparison; three partition tests cover malformed evidence and numeric bounds. These remain declared logical-round heuristic estimates, not hardware reliability guarantees or a new parallel admission policy.

### Declared block-round exposure and dependence-aware circuit risk

An exact rational location-risk reference complements the logical-round FT heuristic without changing its routing policy. For each declared block × round or factory-event group, it preserves the integer location count and per-location marginal failure probability, and returns the dependence-agnostic lower bound max(p) and union upper bound min(1, sum(n·p)). Under an explicitly independent-location model it separately computes 1−Π(1−p)^n using bounded exact integer powers; excessive arithmetic gives no independent estimate, never a substitute independence assumption. Two locations at 10% marginal error have the arbitrary-dependence envelope [0.1,0.2], while independence gives exactly 0.19; a 19% target is therefore admitted only in the independent model. Counts beyond binary64 exact integer range remain exact strings. Forty seeded small mixed-group enumerations check the independent probability over every event configuration; three other focused controls check scope, large counts and arbitrary-dependence admission. Equal wall rounds alone do not imply equal physical exposure. Every bound refers explicitly to at least one declared location fault; the lower bound is not a lower bound on decoded logical failure when faults can cancel or be corrected. Neither model is a calibrated hardware error claim.

The first full-suite run caught a real compatibility gap in the stricter FT evidence gate: the existing valid Misra–Gries producer used an old cast because the consumer's algorithm union predated it. The consumer now accepts the typed Misra–Gries certificate, replays the same matching witness and additionally checks the declared Vizing upper bound Δ+1 and gap at most one. The former cast is removed and a forged Vizing bound is a negative control. The failure was not waived and no numeric threshold was weakened.

### Exact directed CNOT depth over alternative linear decompositions

The updated [arXiv:2607.24195v3](https://arxiv.org/abs/2607.24195v3) motivates a strong independent small-shard exact synthesis baseline, rather than replacing the fixed-occurrence rescheduler with an unverified heuristic. Complete breadth-first layers of legal endpoint-disjoint directed CNOT gates prove minimum depth over invertible GF(2) maps for at most five qubits under an explicit state/application budget. Unreachable graph influences have a direct witness and exhausted search retains only an honest depth lower bound. Each emitted layer is replayed against the exact target map and directed topology; gate count is reported without an optimality claim. The existing fixed-exchange reference proves depth four for a CNOT commutator circuit whose alternative exact synthesis needs one CNOT on a complete graph. An independent truth-table test verifies all 168 three-bit invertible maps. An actual separate Python truth-table enumeration visits all 20,160 four-bit maps on both a complete graph and a one-way cycle, gives maximal minimal depths six and fifteen respectively, and verifies 48 sampled depth optima against the TypeScript implementation. Four focused tests pass. This is a bounded independent reference, not a replication of STP parallel speedup or a hardware-compiled runtime claim.

### Hypergraph feature-map binary-span compression and label-free metric

The revised [arXiv:2612.20056v2](https://arxiv.org/html/2612.20056v2), Proposition 5 and Eq. 4–6, motivates a constructive compressed reference for repeated diagonal hypergraph phase layers. The exact binary support span has rank d; after odd repetitions the state is represented by coset-parity coordinates, after even repetitions by coefficient coordinates within the span. The normalized restricted Hadamard transforms between these dual coordinate bases, including the exact even-basis phase incidence. Hence the numerical ideal overlap uses 2^d components rather than 2^n; rank/work exhaustion returns no partial kernel. A 128-qubit declared rank-one fixture has two components and an individual overlap nearly zero, although the iid mean has a 1/2 lower floor. The r=1 signless hyperedge metric is reported separately; an optional compressed tangent differentiates every layer at zero bandwidth, giving a directional metric for higher repetitions without treating the r=1 expression as valid there. The label-free r=1 bandwidth fit uses the frozen empirical variance of the hyperedge coordinate sums, including off-diagonal covariance, not marginal variance alone; it reports a flat leading metric rather than asserting a flat finite-bandwidth kernel. Actual independent dense SciPy 1.17.0 Kronecker Hadamard runs on 36 models (15 rank-reduced) reproduce the overlaps to 8.33e-15 and centered finite-difference directional metrics to scaled error 1.24e-8. Five focused controls verify odd/even subspaces, leading metrics, covariance, budget refusal and the distinction between pairwise and mean floors. No patient data, hardware claim, held-out accuracy or advantage is inferred.

### Exact local-Haar random-circuit Pauli support moment

The revised [arXiv:2612.28380v2](https://arxiv.org/html/2612.28380v2), §1.1, distinguishes all-to-all random pair gates from complete alternating brickwall matchings and defines relative designs by a CP sandwich. A separate exact classical reference follows the diagonal Pauli second-moment support sector: a nonidentity local two-qubit Pauli spreads uniformly over 15 local nonidentity labels, giving exact support weights 1/5, 1/5 and 3/5. Integer numerators retain probability mass; the global Haar support distribution is proportional to 3^weight. The evaluator reports total variation, support-ratio extrema, gate count and matching-step count, refusing partial metrics at work/integer budget exhaustion. Independent explicit full Pauli-label enumeration validates the compressed recurrence for 2–4 qubits. At the same 12 two-qubit gates across all 15 nonempty four-site initial supports, the worst exact support-TV is approximately 0.04334494 for all-to-all random gates and 0.02467238 for eight brickwall layers. The result concerns this moment sector and finite fixture only, not full relative CP design, anticoncentration, general architectural superiority or quantum advantage. Four targeted tests pass.

### Exact one-qubit relative unitary-design CP sandwich

The strong relative design definition of [arXiv:2612.28380v2](https://arxiv.org/html/2612.28380v2), §1.1, is implemented as an exact small declared-ensemble reference at orders one and two. Normalized integer quaternions give rational Choi entries even when the unitary includes square roots. The Haar second-moment Choi uses the symmetric and antisymmetric representation sectors, and both relative inequalities are tested by exact complex Hermitian Schur complements without a floating eigenvalue tolerance. A 24-element projective Clifford ensemble equals the Haar order-two twirl exactly; the Pauli ensemble is an exact order-one design but fails the order-two sandwich. A one-percent identity admixture passes exactly at epsilon=0.09 and fails at 0.08, with distinct tolerance-bound gate digests. Actual independent SciPy 1.17.0 orthonormal representation-sector Choi calculations on 32 ensembles agree with both exact PSD decisions (18 accepted, 14 rejected). Arithmetic or work exhaustion gives no decision. Three focused tests pass. This verifies the full CP sandwich only for the explicitly declared one-qubit finite ensemble, not unobserved hardware randomness or the paper's many-qubit asymptotic mixing time.

### Complete small stabilizer-positive pseudo-state certification

The distinction in [arXiv:2612.40447v1](https://arxiv.org/html/2612.40447v1), Definition 6, is made executable for a declared complete one- or two-qubit rational Pauli operator. Exact signed generator products enumerate all six or sixty pure stabilizer projectors, retain the minimum expectation and a witness, and separately certify ordinary Hermitian PSD using a shared integer Pauli-inertia kernel also used by the existing local-bracket reversal certificate. A unit-trace Bloch cube operator gives nonnegative results for all Pauli tests but has a negative eigenvalue; a tensor of two such cube operators even fails an entangled stabilizer test despite individually valid marginals. The minimal uniform identity admixture shifts the exhaustive minimum precisely to zero if needed, and rechecks ordinary inertia instead of claiming physical-state reconstruction. Actual independent dense SciPy 1.17.0 on 36 operators verifies the full projector minima within 5.56e-17 and exact inertia, including 11 pseudo-state-only cases. Four focused tests and all existing local-bracket tests pass, with the prior independent 128 sign cases unchanged. This is mathematical validation of declared complete small Pauli data, not a hidden measurement protocol, cryptographic soundness proof or non-interactive verification of BQP.

### Exact dyadic Pauli-score sampler and declared gap trial budget

The coefficient and normalized-score arithmetic of [arXiv:2612.40447v1](https://arxiv.org/html/2612.40447v1), Eq. 3.3–3.4, is isolated from the unimplemented cryptographic protocol. A declared signed rational score is rounded toward zero onto a dyadic grid with exact L1 rounding error at most G/16; a power-of-two normalization B0 bounds coefficient mass, and the exact unused probability is assigned to the dummy event. The ledger binds the sorted terms and declared gap, computes normalized gamma=G/B0, the ideal prescribed J=ceil(64 lambda/gamma²) and the exact integer threshold ceil[J(1/2−3gamma/4)] without an overflowing float conversion. The unit-normalization G=1/4, lambda=1 example gives 1,024 trials and 320 minimum wins; a non-dyadic budget fixture cannot claim feasible completion under its trial cap. Three focused tests verify exact probability conservation, rounding, canonical identity and invalid inputs. The supplied gap must be justified separately: neither a history-state gap nor hidden Pauli measurement, LWE setup, adaptive soundness or cryptographic security is certified.

### Exact empirical covariance admission at numerical extremes

A follow-up negative control found that the initial numerical bandwidth fit could return Infinity after a subnormal variance, or call different input vectors flat when their hyperedge sums rounded to the same binary64 value. The fit now computes each empirical variance numerator N·sum(s²)−sum(s)² exactly from the binary64 input units before rounding, and uses log-domain weighted accumulation when the covariance is below normal range. Genuinely zero leading metrics are distinct from positive but unrepresentably small ones, and a bandwidth outside the bounded encoder domain is explicitly refused instead of emitting Infinity. Tiny requested losses no longer underflow prematurely before the square root. Seven focused controls include full direct covariance comparison, tiny nonzero triple coefficients, subnormal coordinate/sum differences and the unchanged compressed-kernel tests. This is stable arithmetic for a declared asymptotic metric, not a guarantee that a finite bandwidth lies inside a concentration window.

### Truthful VCG misreport evidence versus registered-bid comparison

A production counterexample exposed a mislabeled DSIC reference: an agent whose admitted markup was five lost under its registered strategic bid, but the experiment called that bid truthful and reported a gain of one from returning to zero markup. The default experimental baseline is now exactly the true cost (markup zero). Explicit registered-bid comparisons remain available and retain the historical R13 numeric fixture, but are labeled with the actual baseline and are not evidence of incentive compatibility unless that baseline is truthful. The experiment restores admitted markup, the pending settlement authority and task ID sequence on all paths. The new negative control reproduces the old false gain and verifies zero benefit from misreporting against the proper baseline, alongside the original registered-bid comparison. No allocation objective, budget tolerance or real payment formula was changed.

### Single authoritative proactive market lifecycle

A project-wide audit found the proactive growth adapter maintained a second, wall-clock one-hour open-task ledger even when the underlying scheduler was configured with a different TTL. The scheduler could expire a record and the wrapper still advertise it or throw while settling it, while a wall jump could independently erase a live wrapper record. The adapter now delegates submission, expiry, count and idempotent settlement to the scheduler's one checked monotonic ledger. Expiry preserves the strict configured boundary; equality remains settleable, and invalid TTL/outcome input is rejected. The Bayesian hire brain likewise uses a checked elapsed ledger, copies admitted identity/cost/credential data, and reads only own capability credentials, so inherited names do not become probabilities. Five new regressions reproduce mismatched counts, false expiry and inherited labels on the prior source, check genuine elapsed expiry and malformed outcomes, and preserve the registered cost and true settlement history. No market valuation or pricing formula was changed.

### Proactive generation ownership, monotonic cooldown, and defensive action admission

A whole-project production audit reproduced old queued work and already-awaited decisions executing after an immediate stop/restart. The plugin now binds each scheduled callback, awaited decision and action worker to one active run token; stale generations cannot consume new pending events, allocate tasks, launch actions or decrement the next generation's backlog. Flush uses validated monotonic elapsed time. Rule cooldowns retain copied wall metadata but make admission decisions from a private elapsed timestamp, imported historical ages are converted once, own labels cannot access inherited fields, and global/sticky regular expressions reset state for repeatable conditions.

The executor admission audit also reproduced a policy-boundary defect using only a harmless test callback: a mutable action-start observer could replace an already approved notification with a blocked custom action because policy and dispatch shared the same caller object. The corrected executor takes private plain-data action/config snapshots before policy admission, provides each observer a separate copy of execution evidence, copies public history/config lists, and continues other listeners when one fails. Decision observers and nested caller data likewise cannot erase admitted dispatch or its action audit record. Invalid timeout/concurrency/retry values are rejected before dispatch, and real execution duration uses a monotonic ledger. Explicit cancellation at the action-start boundary prevents the callback and retains one terminal record. Opaque custom capabilities/functions remain intentionally callable, not falsely deep-cloned. Fourteen focused regression cases include harmless negative controls for stale generations, Date aliasing, predicate determinism, blocked-action substitution, policy array aliasing, error observers and terminal evidence. No real shell command was executed to test the policy boundary.

The focused proactive integration initially exposed a compatibility regression in event extraction: returning null for an absent own metadata key prevented the established fallback to the event's data payload. Absence now remains undefined for fallback, while an explicitly present null is distinct and inherited keys remain absent. A dedicated regression verifies both branches; the full combined 70-test proactive/market group passes.

### Exact declared binary Markov block entropy and fixed Toeplitz projection

The simulated readout-memory and extraction study [arXiv:2612.40449v1](https://arxiv.org/abs/2612.40449v1) motivates a bounded mathematical reference that explicitly distinguishes marginal randomness from source block guessing probability. Exact rational Viterbi recurrence supplies the maximum probability path and a replay witness for a declared time-dependent binary Markov source; an integer whole-bit lower bound on min entropy avoids claiming extra bits through floating rounding. Two four-bit sources have the same final fair marginal, but the symmetric 90%-persistence source has maximum path probability 729/2000, compared with 1/16 for iid fair bits. For a fixed declared Toeplitz seed, bounded exact projection enumerates the output mass and TV from uniform. An identity seed preserves an iid fair input, while the all-zero seed is deterministic, TV=15/16, even with ideal input. Forty independent small Markov outcome censuses and a nontrivial matrix multiplication crosscheck verify the exact results. Four focused tests pass; incomplete work/integer budgets attach no projection metric. This does not estimate unknown physical entropy, certify seed independence, implement a secure QRNG or provide a cryptographic extraction guarantee.

### Bounded paired-fermion particle negativity

[arXiv:2612.41374v1](https://arxiv.org/abs/2612.41374v1), Eq. 40–49 and Theorems 2 and 4, motivates an exact-arithmetic reference for a declared fixed-particle-number pair-state ensemble. Occupations and pair-transfer coherences are accumulated as rational Gaussian-integer products, and directed inertia bounds enclose the partial-transpose spectrum. The normalized two-particle density operator measures particle 1+1 negativity, not mode negativity; the Slater mixture threshold is 1/N. A coherent two-pair superposition has negativity 1.5 versus 0.5 for its incoherent occupation mixture despite identical marginals. A four-particle Slater determinant itself has negativity 0.25. For a pure input the full particle partition is reported separately from its diagonal one-particle density matrix. A projective occupation test compares the weighted output upper bound to the input lower bound. Work and integer budgets are explicit. Four focused tests and 32 independent dense Fock-space annihilation calculations in SciPy crosscheck the declared finite model (maximum interval width below 7e-13); these are theoretical particle-witness checks, not hardware entanglement measurements.

### Authoritative proactive monitoring window

A whole-project implementation audit reproduced incorrect live counts in the lazy-prefix event buffer, wall-clock changes influencing retention, and mutable event observers corrupting authoritative evidence. Capacity is now computed from live entries only, retention and recent counts use monotonic elapsed time (including quiescent reads), and caller, history, latest-index and observer snapshots are independent for plain data. Each observer receives its own snapshot and a failed listener cannot erase the admitted event. Generated IDs and timestamps cannot be overridden by an incoming object. Own-label counters, finite retention and safe integral capacity are checked. Five focused regressions cover these conditions; the latest-by-type index intentionally remains independent of the live retention window.

### Communication liveness and elapsed-time accounting

The communication implementation now uses the process monotonic clock for elapsed liveness, traffic-window expiry and uptime while retaining wall time on externally displayed records. Heartbeat liveness is private and independent of the mutable display timestamp. Existing rate and heartbeat limits are unchanged. Three deterministic local loopback regressions exercise ordinary traffic, expiry boundaries and elapsed metrics; the broader bus and proactive regression group remains green. No external target was used.

### Exact finite interference observability and static-gate replay

[arXiv:2612.41205v1](https://arxiv.org/abs/2612.41205v1), Eqs. 3–4 and S1.1–S1.3, motivates a rational hopping reference. Cayley–Hamilton bounds the census of transfer moments by dimension minus one; a signed diamond has identically vanishing bare interarm resolvent, not merely a zero at one energy or a disconnected graph. A rank-one source or opposite-hub shift restores a third-order transfer with opposite signs, while an arm shift need not restore transfer. The independently replayed gated powers must agree with the rank-one restoration criterion. Source reach and adjacency are distinguished: the complete-spectrum thermal Gaussian theorem has the latter assumption, and a bare resolvent test alone neither estimates unknown cross spectra nor certifies finite-shot inversion. Exact work and integer budgets bound execution. Four tests and 99 independently inverted SymPy resolvent variants across 33 finite matrices crosscheck leading orders and coefficients.

### Directed pure-dephasing visibility and exact revival

The hopping-off part of [arXiv:2612.41205v1](https://arxiv.org/abs/2612.41205v1), supplement S1.5, gives a separate finite symmetrized spectral measure reference. Each frequency's local and signed cross masses must form a PSD matrix. The nonnegative differential mass is integrated against the exact bounded rational-angle cosine enclosure, including the static-line zero-frequency limit, to enclose minus log visibility. Exact modular phase checks distinguish genuine perfect revival from loss too small to represent in binary64. In the paper's two-link vacuum fixture the local spectra and equal-time cross moment match, but derivative moments differ and at the first half-period visibility is unity versus approximately 0.402435; both revive at the full period. Three tests and 40 independent 110-decimal-digit mpmath time-domain quadratures (maximum enclosure width about 6.3e-62) verify the finite model. Neither detector visibility nor finite-shot spectral reconstruction is certified.

### Atomic agent topology removal and edge-event evidence

A production topology regression allowed synchronous model-change observers to recreate an edge while an agent was being unregistered, leaving a dangling graph entry. Removal now detaches topology, cleans raw peer references and removes the registry entry before notifying observers. Initial-edge reentrancy cannot advertise a ghost registration. Entanglement getters and creation evidence copy metadata and shared resource arrays, and each model-change observer receives an independent committed ID set; later observers still run when one fails. Reentrant strengthening no longer changes the earlier creation event's reported strength. The platform's intentionally shared Agent object remains unchanged. Five focused regressions distinguish the old dangling-edge and observer paths from the fixed behavior.

### Single-owner offline delivery and communication metadata

A deterministic fixture exposed duplicate delivery when an explicit offline flush crossed the slow-consumer recovery boundary and recursively flushed the same entries. A per-agent captured-drain owner now prevents recursion; same-agent reentrant submissions stay in the bounded tail bucket, and only unsent captured entries merge ahead of that tail. The capacity applies to the combined remainder and shutdown invalidates stale drain ownership. Recovery diagnostics receive separate copies and cannot interrupt the drain; connection identity is rechecked after synchronous observers. Connection inspection returns copies of display metadata while retaining the existing opaque WebSocket handle. Four local mock regressions verify once-only delivery, FIFO retention, bounded reentrancy, and isolation of metadata. No external traffic or limit changes are involved.

### Arbitrary-width Qiskit decoder witnesses

The exported Python decoder already handled unbounded integers, but its embedded tests above 31 qubits previously covered only trivial invalid states. The established small simulator witnesses remain unchanged; a separate exact hexadecimal witness table now exercises large positive complete assignments and negative bounds, empty rows, multiple selections, reuse and forbidden cells. A deterministic augmenting-path matcher finds an eligible distinct-agent assignment when one exists, independently of the QAOA objective; ascending and descending choice orders exercise high bits. The TypeScript oracle uses BigInt row extraction and the shared eligibility/capacity predicate, with Python int(hex,16) preserving the full width. Three focused tests include a 72-qubit forced augmenting match, a 64-qubit singleton at bit 63, an infeasible 48-qubit problem, and actual generated Python execution without invoking a hardware backend. No solver advantage or hardware performance is inferred.

### Scalable ancilla-free directed CNOT reference

[arXiv:2612.40562v1](https://arxiv.org/abs/2612.40562v1), Section 3, motivates competing common-state layer preprocessing with a classical elimination baseline. A bounded 64-wire reference uses exact GF(2) row elimination, directed shortest paths and a four-sweep remote CNOT identity that restores all intermediate wires (4k−4 native gates for path length k≥2). A second candidate applies disjoint positive Hamming-gain row operations selected from a common matrix, then falls back to the same routed elimination. Endpoint-order scheduling, directed incidence and exact target-map replay certify both candidates, with lexicographic depth/gate selection. Static missing influence paths are distinct from heuristic stalls and budget exhaustion. The directed path and support lower bounds are separate from actual depth. The five focused tests include 128 seeded maps independently replayed on every input basis bit, 24 small exact BFS optima bracketing the reference's depth, and a 64-wire disjoint transformation realized in one layer with 32 gates. This is a verified heuristic baseline, not a replication of LOWER's reported improvements or a global optimality or device-speed claim.

### Sector-resolved positive Bogoliubov geometry

[arXiv:2612.39829v1](https://arxiv.org/abs/2612.39829v1), Eqs. 4–6, 12–13 and S57–S60, motivates a finite exact transition-block reference. A complete declared sparse pair of derivative directions in a stable quasiparticle basis supplies positive distinct rational energies and Hermitian number-conserving/symmetric pairing blocks. Exact gap scaling and sector Grams retain the signed symplectic tensor and its curvature while separately constructing the positive metric. The local determinant and trace curvature bounds are checked without floating subtraction. Occupation-weighted many-body metrics distinguish the vacuum, one added quasiparticle and a declared Fock occupation; vacuum subtraction must equal the selected positive metric. A single-mode squeeze gives symplectic xx=-1, positive xx=1, vacuum xx=1/2 and single-particle xx=3/2. Equal number and pairing sector strengths can cancel the signed metric without erasing the positive metric. Three tests and 24 independent SciPy dynamical-projector and dense bosonic Fock transition references (20 indefinite examples, maximum numerical difference below 7e-13) certify the finite declared model. This does not diagonalize an external Hamiltonian, establish its physical stability, or infer a global Chern number from a local tensor.

### Reservation-committed scheduling evidence

A production scheduling audit reproduced successful reservations without corresponding decision history when a synchronous task-assigned listener threw. A reentrant completion could similarly observe the occupied task before the decision denominator was recorded. The admitted scheduling decision is now captured and counted at the actual lifecycle commit, before any externally visible assignment notification, preserving the established observer exception propagation. History reads, caller results and each scheduling-event payload receive independent decision and alternative snapshots. Three focused regressions demonstrate that successful reservation evidence survives the original listener error, reentrant completion sees the correct counter and efficiency, and caller or event mutation cannot rewrite the audit record. No scheduling objective or reservation eligibility was changed.

### Quantum metrics at reservation commit and distinct batch identities

A trivial single-candidate quantum decision was reported with probability one but added only to the aggregate denominator, giving mean probability zero. An interrupted batch notification also left a committed assignment absent from the quantum engine counters. Both single and batch assignment metrics now update at the reservation's actual commit, from the admitted decision probability; the completed batch-run counter remains separate. Finalization no longer counts the same assignment twice. Explicit duplicate task IDs are deduplicated in stable first-seen order before creating solver slots, removing phantom partial-application evidence in synchronous and asynchronous batches. Four focused controls cover trivial probability, interrupted reservations, successful aggregates and repeated task identities; no quantum origin or hardware advantage is inferred from a reported decision statistic.

### Exact fault-tolerant model-disagreement budget

The FT model comparison previously compared rounded floating ratios, allowing a true 4/3 count ratio to pass against a rounded-down binary64 budget of 4/3. Count-ratio selection and threshold admission now use exact integer cross-products and the exact declared binary64 budget. The rounded value is display-only, with a separate rational certificate; positive over zero is explicitly unbounded with affected resource keys and JSON-safe null, rather than an unserializable Infinity. Per-metric extrema are accumulated without argument spreading. Model identities must be nonblank, and the envelope decision returns a copy of its validated conservative cost. Three regressions reproduce the rounded-boundary error, unbounded serialization and post-validation mutation; no FT noise model or resource estimate was changed.

### Exact finite Werner-state Bell and locality evidence

The December 24 preprint [arXiv:2612.41286v1](https://arxiv.org/abs/2612.41286v1), Eqs. 3–8, motivates an independently testable finite measurement reference. Rational Bloch effects must be positive and complete per setting. Joint Born probabilities, Bell scores and deterministic classical maxima use exact integer arithmetic; a complete census of the smaller response space maximizes the opposite side independently per setting. Digests bind the scenario, Bell functional and supplied local mixture. A rational CHSH construction has classical limit two, score 2.1 at visibility 3/4 and crossing 5/7. Nonviolation at a lower visibility is not classified as locality. A separate explicit setting-independent mixture certificate checks every finite joint probability, including probabilities outside a Bell functional. Four tests, 48 independent full deterministic response censuses and 36 actual SciPy density-matrix evaluations (maximum score error below 3e-15) crosscheck the finite result. This does not independently verify the paper's continuum geometric proof, evaluate the universal Grothendieck constant, or identify the state from hardware measurements.

### Stable admitted communication wire evidence

The offline queue previously retained the caller's mutable message object, so return-value changes and queue observers could rewrite an admitted payload; a reentrant multicast observer could also change later recipients' data. The queue now owns serialized wire bytes, shared across all recipients of the same admitted operation, with a private parsed snapshot for online dispatch and independent per-observer views (including local Date display semantics). Invalid nonserializable content fails before a new bucket is reserved. Target arrays are copied, and failed queue observers cannot undo committed admission. The same single-owner drain model replays captured bytes without changing FIFO or configured limits. Three focused local mock regressions reproduce payload mutation, multicast drift and invalid serialization; all work uses benign fixtures and does not contact an external endpoint.

### Fixed-depth Grover amplitude confidence with global alias retention

The December 24 revision [arXiv:2405.14697v3](https://arxiv.org/abs/2405.14697v3), Eqs. 1–4 and Sec. 4, motivates a bounded independent fixed-depth confidence reference. Simultaneous Hoeffding observation bands are rounded outward in exact integer arithmetic. Directed rational-angle cosine ranges include interior extrema over each dyadic phase cell, preserving every compatible alias; unfinished cells remain in the reported outer set on work exhaustion. One fully successful depth-one setting permits amplitudes 1/2 and 1, whereas added depth-zero and depth-two counts isolate the former in the declared ideal fixture. Amplitude and success probability are distinct intervals. The fixed plan digest binds program, depths and shot counts; resource accounting separately reports the paper's query convention, actual preparation/inverse calls, maximum Grover depth and fixed-processor lower bound. Four tests include independent interior compatibility checks over 20 direct grid models. These are conservative ideal Bernoulli confidence sets, not an ESPRIT replication or physical device performance guarantee.

### Verified parallel Grover query assignment

The fixed independent-circuit discussion in [arXiv:2405.14697v3](https://arxiv.org/abs/2405.14697v3), Sec. 4.3, motivates a concrete finite processor assignment rather than treating maximum circuit depth as wall-clock time. The LPT heap baseline and bounded exact small branch-and-bound use a declared accounting convention (paper Grover queries or preparation/inverse calls). Per-processor counts and both total query metrics are replayed exactly. A two-processor workload of depths 3,3,2,2,2 has LPT makespan seven and certified optimum six, demonstrating why a feasible greedy schedule is not itself optimality proof. Exhausted search retains a lower bound and a valid witnessed assignment. Forty independent full processor assignments verify the small optima; a cross-module plan digest proves that observed fixed-depth records and the placement refer to the same program and shot plan, independent of placement order or accounting. Four focused tests pass. Query units do not establish physical duration, hardware efficiency or advantage.

### Depth-resolved continuous-variable simulability certificate

The December 24 revision [arXiv:2604.07804v2](https://arxiv.org/abs/2604.07804v2), Theorems 6, 9 and 10 / Eqs. 207, 227–229, gives a finite sufficient classical-simulability condition for its specified even-mode universal brickwork MBLO and calibrated uniform homodyne feed-forward. A directed algebraic enclosure of the irrational spectral-floor constant is combined with rational squeezing variance and detector efficiency. The detector alone certifies every squeezing level at efficiency no greater than (t+2)/(t+3). For ideal detection, a near-boundary approximate simulation bound is evaluated without floating logs or inverse hyperbolic functions via the equivalent exact power of 4g/(1+g)^2, within a declared integer-work cap. The exact, approximate and outside-ideal-detection domains remain distinct; failing a sufficient easiness bound is never labeled hardness. Four focused tests, including 80 independently evaluated finite configurations, verify monotonicity and thresholds. This does not implement a Gaussian sampler, validate the physical architecture or claim a hardware advantage.

### Exact centered Gaussian displacement and covariance easiness

[arXiv:2604.07804v2](https://arxiv.org/abs/2604.07804v2), Lemma 14 (Eq. 231) and the P-classical criterion, motivate a separate bounded rational covariance reference. The declared positive input must satisfy the exact pure Gaussian symplectic identity in vacuum-variance-half units; the centered displacement matrix R must be PSD. The inverse is obtained exactly as minus four times the symplectic conjugation, so the TV upper bound linear in Tr(V^-1 R) is directed without numerical inversion. A separate congruence inertia test checks P-classicality of the noisy covariance V+R/2−I/2. In one squeezed fixture sufficient added noise crosses the P-classical threshold exactly; a vacuum thermal output supplies an analytic probability-distance control. Three tests and 32 independent SciPy inverse/spectrum comparisons (12 strictly P-classical, 19 strictly nonclassical, one boundary; maximum trace error below 1.2e-12) validate the declared finite model. The result is a TV bound for the same measurement on the ideal and displaced states, not a GBS hardness or quantum-advantage proof.

### Frozen QPU model and exact welfare evidence

A delayed synthetic QPU fixture reproduced objective drift when the caller changed weights, eligibility or options after Ising submission. The bridge now snapshots the admitted problem and plain routing options, binds the hardware-QUBO objective digest and retains the backend's declared identity at dispatch. Sample ranking uses exact dyadic coefficient sums, with occurrence counts and then a deterministic lexicographic tie only for equal exact welfare. A one-ULP advantage and a cancellation-hidden 1e16+1 versus 1e16 objective remain distinguishable even when rounded display values coincide. Bounded small exact enumeration uses the same dyadic objective; larger floating subspace comparisons are explicitly identified and unrepresentable or contradictory ratios are not emitted as optimality proof. Cross-backend consensus shares the same candidate ordering and objective identity. The scheduler report retains this objective evidence separately from execution origin. Six focused synthetic-backend tests exercise delayed mutation, near ties, cancellation, exact reference, consensus and report provenance; no real QPU or paid execution is invoked.

### Scalable exact cross-backend pairwise count evidence

The prior quadratic Kendall pairwise consensus census is replaced by an exact integer rank-group/Fenwick prefix algorithm with O(K log K) work on a bounded observed support. Equal-count groups are excluded from strict pair counts before insertion; concordant, discordant and both tie counts are independently reportable and undefined ranks remain null. The total variation numerator is now the sum of exact occurrence cross-product differences, avoiding cancellation between two almost identical large empirical frequencies. Four tests include 100 independent exhaustive tied-count comparisons, a 20,000-candidate reverse-rank case with 199,990,000 discordant pairs, and an adjacent-large-count fused report. This optimizes and validates observed evidence processing, not a speedup on physical quantum hardware.

### Communication diagnostic isolation and protocol accounting

A local communication regression found that failing telemetry listeners could interrupt an already-determined protocol outcome or subsequent queued delivery. Diagnostic dispatch now isolates each listener and preserves the established admission and rejection decisions. Wire parsing and root-shape admission are separated from internal handler failures so a handler exception is not counted as malformed wire evidence. Metrics count open connections and online identities directly rather than materializing public connection metadata snapshots. Four local loopback regressions verify diagnostic isolation, normal delivery, invalid frame classification and counter consistency with existing controls unchanged. These are defensive local reliability tests, not external security assessments.

### Frozen Bayesian backend selection evidence

An injected Thompson RNG callback could synchronously record an observation while an arm was being scored, allowing one decision to compare different posterior generations. Selection now freezes all admitted arm parameters before invoking the RNG and returns that independent posterior snapshot. New observations update the live model for the next decision. A private name index gives actual constant-time posterior lookup while preserving registration-order ties. The focused reentrant control verifies equal scores for equal admitted priors despite a callback updating one arm, and confirms the subsequent greedy selection sees the new evidence. No QPU runs are scheduled or charged by this selection module.

### Global injective readout retention rather than block validity

Independent symmetric bit flips preserve a task's one-hot block without necessarily preserving capacity or eligibility across tasks. An exact fixed-point inclusion-exclusion census for complete eligibility and a bounded occupied-agent dynamic program for masked eligibility account separately for original-assignment mass, global legal mass and block-only mass. The complete census supports up to 128 agents without enumerating assignments. A model-based Bayesian selector prior can now bind the exact global retention probability and its context; an exhausted masked computation is not admitted as a complete prior. Thirty-six independent finite bit-string censuses and focused selector controls exercise this distinction. These probabilities are conditional on the declared independent symmetric noise model, not measured hardware or welfare success.

### Objective-bound cross-backend consensus

Matching task and agent dimensions alone cannot establish that samples came from the same optimization problem. A shared frozen admission helper binds eligibility, coefficients and the existing objective context before ranking. Consensus now rejects any contradictory declared digest and offers a strict matched-digest policy; the legacy partially unbound path is explicitly identified. A matching declaration is not independent provider authentication. Focused regressions distinguish same-shape opposing objectives and incomplete legacy provenance.

### Ancillary-frequency Bell outcome and conditioning reference

[arXiv:2612.41202v1](https://arxiv.org/abs/2612.41202v1), Protocol 1, Eqs. 35–36, motivates an exact rational joint-outcome reference for declared separable-mode overlap and delivery. The ideal fixture has conclusive joint probability 1/16 and conditional CHSH −14/5, without an unconditional full-outcome violation. Unequal delivery can change the conditioning distribution; a zero-overlap control can give more conclusive events while carrying no information. Three tests and 32 independent SciPy dense POVM comparisons distinguish these effects. Postselected correlations are not presented as a loophole-free experimental Bell test.

### Replayable directed CNOT physical-resource schedule

The existing directed CNOT synthesis witness is now composable with a separate declared per-arc physical resource ledger. The original layer-barrier placement and weighted shared-wire ASAP placement preserve the same per-wire gate order, replay dependencies and nonoverlap, and report exact integer qubit-cycle volume and physical gate counts with a rational union-bound error ledger. The finite control improves four to three cycles under fixed wire ordering, with fifty declared physical qubits and twelve physical gates; this is not an optimality proof over alternative circuits or an observed hardware improvement. Three focused tests cover the resource limits and exact large-integer arithmetic.

### Validated matching universes and outward fault-tolerant error ledgers

Independent controls reproduced a matching verifier accepting duplicate reference edges and an out-of-domain endpoint; the prior dense degree array also failed on a sparse, large declared idle register. The verifier now validates the simple graph and every group payload before comparing incidence, and computes the degree lower bound using only actual fields and endpoints. Separately, the existing FT power-law heuristic is accumulated as an exact rational for both normal and subnormal values before upward binary64 rounding. Distillation and the ledger sum are also directed. Estimates identify their stochastic-only scope unless an independently declared per-rotation channel-distance synthesis bound is supplied; the optional strict ledger adds that bound over all original rotations, not parallel groups. The synthesis target used to estimate T count is not a measured or certified synthesis error. Fifty finite normal-range controls verify the power and directed ledger against exact arithmetic, and the unchanged serial-versus-parallel correctness tests cover the common budget. These are model-based admission checks, not hardware reliability claims.

### Exact conditional posterior over all legal assignment support

The existing reverse-likelihood estimator reports mass recovered by a finite candidate support; this is not a posterior conditioned on uniform legal assignments. A separate bounded weighted injective DP now calculates the full legal likelihood normalization for every distinct observed row, including masked capacity and eligibility. Under a uniform legal prior the complete support sums to one at flip probability one-half, while the reverse-likelihood mass can be one-eighth in the same two-task fixture. Zero-likelihood observations contradict the declared model and remain in the raw-shot denominator. Partial support, compatible-shot posterior mass, model contradiction, and row identity are explicit, and exhausted work is never reported as complete. Four focused tests include 48 independent complete likelihood censuses. No inferred assignment replaces observed hardware evidence.

### Photonic passage incoherence, filter throughput and conditional accuracy

[arXiv:2612.39931v1](https://arxiv.org/abs/2612.39931v1), Sec. VI, Eqs. 16–17, motivates a finite interval ledger based on the paper's approximate two-sector model, not a full scattering solution. Heterogeneous independent passages use the exact product of no-event probabilities, while unspecified dependence uses the marginal-only union envelope. Declared sector-specific filter transmission and accepted-sector correctness are analyzed separately from unfiltered correctness. Multi-affine and linear-fractional corner evaluation bounds delivery, correct-and-delivered mass and postselected accuracy without substituting the latter for unconditional performance. A zero-delivery possibility blocks promotion. Four tests include 40 independent event censuses. No measured emitter properties or experimental advantage are inferred.

### Reconfigurable time-bin swapping and GHZ fusion evidence

[arXiv:2612.39941v1](https://arxiv.org/abs/2612.39941v1), Eqs. 5–7 and S17–19, motivates a declared two-independent-pair, two-branch reference distinguishing static antisymmetric Bell projection from active equal-bin routing. The ideal acceptance probabilities are respectively one quarter and one half. A common four-fifths early-bin population cancels in the swapped Bell state's imbalance but lowers the phase-optimized GHZ fidelity to 25/34. Distinguishability is a declared mode-specific coherence-retention parameter, and incoherent false heralds add separately to the accepted population and overall delivery. Exact squared coherence checks the strict one-half witness; directed dyadic square-root arithmetic encloses phase-optimized fidelity. Four focused tests, including 40 independent direct density-block comparisons, verify the model. This is postselected model evidence rather than a reproduction of experimental tomography or a multipair optical simulation.

### Seeded benchmark matrix and exact replay integrity

The benchmark runner previously accepted a missing cell replaced with a coherent but unplanned instance and exposed its scoring problem to solver mutation; an invalid capacity assignment could be scored as valid welfare. The admitted plan now identifies every instance and solver declaration, with bounded exact dyadic enumeration and independent solver problem copies. Each row preserves its declared cap, successful feasible assignment and replayable welfare/gap, or an explicit invalid/error/skipped status with null metrics. JSON and Markdown both validate the entire planned cross-product and exact assignment evidence; summaries distinguish measured gap counts from attempted cells and never replace undefined gaps with zero. The plan digest detects mismatches against the declared plan, not arbitrary rewriting of the whole artifact. Three focused controls failed against the prior implementation and now pass; all 200 cells of the 50-instance four-classical-opponent family were independently replayed with round-trip identical rendered output. Archived historical benchmark files remain unchanged. These are classical/simulator evidence integrity improvements, not hardware advantage.

### Exact factory mean-throughput and T synthesis count boundaries

A direct regression at a 0.1-microsecond declared cycle and 14.062500000000002-nanosecond factory rate found three factories reported although exact average-demand arithmetic requires four. A separate next-smaller-than-one-quarter synthesis target rounded its logarithm across an integer boundary and undercounted T gates. Serial and parallel ledgers now share the exact dyadic demand/supply ceiling, upward runtime accounting, exact block ceilings, and the integer criterion 2^k epsilon^3 >= 1 for the existing T-count heuristic. The factory count is explicitly an average-rate lower bound, not a constructed factory startup or burst schedule. Three tests include 80 exact integer capacity and logarithm threshold cross-checks.

### Shared calibration uncertainty in fixed latent-hypothesis classification

A distinct finite beta-Bernoulli model integrates the likelihood of observations sharing one uncertain calibration probability before normalization. Repeated rows with the same calibration context aggregate; different contexts are conditionally independent by declaration. It does not substitute for the prior fixed-flip, shot-varying assignment posterior. With equal prior weights, Beta(1,4) and Beta(4,1) and ten positive reads, the integrated target posterior is exactly 286/287, below a 0.999 gate, while the mean plug-in calculation passes. Exact rising-factorial products, a bounded rational work domain and 40 direct factorial comparisons preserve that distinction. Three focused tests pass; no physical calibration or actual QPU sample is claimed.

### Exact Gaussian replica three-positivity witness verification

[arXiv:2612.39863v1](https://arxiv.org/abs/2612.39863v1), Eqs. 23–26, gives algebraic reality and invertibility witnesses for all four triplets of bounded signed replica permutations, including the exterior identity. Exact rational orthogonality, simultaneous transpose equality, and integer congruence inertia verify each declared positive symmetric-part margin. The squared lower bound on the least singular value uses the Frobenius upper bound for the witness matrix norm. A two-replica quarter-turn/identity example certifies all four triplets with a squared bound of 1/4. Minus identity has a positive individual determinant but fails the supplied common interpolation margin. Three focused tests pass. Failure of a supplied witness is not a proof of nonexistence; interacting three-positivity is not assessed.

### Exact finite pure-Gaussian replica expectation

[arXiv:2612.39863v1](https://arxiv.org/abs/2612.39863v1), Eqs. 10–15, motivates a separate finite complex-rational correlation-projector determinant. Hermiticity and exact idempotence are checked before a bounded Gaussian-integer Bareiss calculation of the replicated expectation; signed permutation orientation, zero expectation and hence undefined phase remain explicit. A quarter-turn/identity interpolation gives expectation one-half, minus identity at the midpoint gives exactly zero, and a fully occupied signed swap gives the Fock determinant sign. Four focused tests and 32 independent SciPy dense and exterior-Fock comparisons (6,441 Fock terms) produce maximum discrepancy below 5e-16. No finite-state calculation is extrapolated to chiral central charge or an interacting invariant.

### Atomic market settlement generations and numeric history-domain admission

Local regressions reproduced an outer VCG settlement consuming stale assignments after a result getter replaced the batch, and a nested settlement leaving the outer path on an invalid state. A captured allocation identity is checked after result admission; staged per-agent ledger copies are validated before any committed mutation, preserving the newer allocation and rejecting invalid/overflowing counts, reputation and profit without partial updates. Shared settlement history now requires integer capacity and indices, maintains exact full-window success count in constant time, and rejects malformed outcomes. The learning expression uses expm1 to preserve tiny positive exposure previously rounded to zero. The six new controls failed before the patch; independent circular histories and the existing market and atomic-settlement suites verify the behavior.

### Shifted Fourier interpolation with explicit sparse input and phase budget

The December 24 revision [arXiv:2511.15674v2](https://arxiv.org/abs/2511.15674v2), Fig. 9, motivates a replayable shifted QFT gate plan over a declared zero-padded coefficient subspace. Signed rational grid and mode shifts, input known-zero bits, output reversed significance and the global phase are recorded explicitly. Dropped controlled phases have an exact sum of rational turns; using an outward rational upper bound on pi encloses the state-norm error even for entangled coefficient inputs across planned axes. A 64-bit grid with two active wave-number bits has 125 nontrivial ideal controlled phases and 22 retained with exponent cap 12. Three focused tests directly replay ideal small complex Fourier columns and truncated state-norm controls. This is a declared circuit plan, not a hardware-native cost or coefficient-loading advantage claim.

### Sparse multivariate Chebyshev interpolation and mirror folding

[arXiv:2511.15674v2](https://arxiv.org/abs/2511.15674v2), Eq. 15 and Fig. 9, motivate exact sparse coefficient conversion to paired signed Fourier modes on doubled Chebyshev grids. Degree, grid aliasing, expansion and integer-work bounds are enforced. Orthogonality gives exact coefficient and sampled function norms; the no-swap Fourier plan is followed by explicit mirror controlled-NOTs and a redundant-qubit Hadamard. The ideal fold disentangles that qubit, while truncated phase leakage into its nonzero output is bounded by the square of the state-norm envelope. Four focused tests include actual small gate replay, direct multidimensional complex-polynomial checks and expansion refusal. Loading the declared coefficient state is a separate requirement and not counted as free.

### Exact comb-network chain overlap without grid enumeration

[arXiv:2511.15674v2](https://arxiv.org/abs/2511.15674v2), Supplement I, Eqs. S1–S10, motivates a bond-two chain amplitude reference with a dimension-three doubled exponent transfer for real overlap and norms. Each binary equidistant grid contributes exact closed polynomial moments through degree four; common-denominator integer contraction reduces shared factors per step. The exact normalized fidelity supports a declared interpolation-step budget without sampling or enumerating amplitudes. Forty independently enumerated small chains cross-check the contraction, and a 48-dimensional, 32-grid-bit-per-axis reference certifies unit overlap on a formal 2^1536-amplitude domain using only the bounded transfer. Three focused tests pass. This is classical contraction for the structured chain, not a claim of general exponential advantage or physical state preparation.

### Finite factory startup, buffer and deadline witness

[arXiv:2612.40529v1](https://arxiv.org/abs/2612.40529v1), Stage 1 and joint timing/resource criteria, motivate explicit cohort production and demand rather than only mean throughput. The declared homogeneous periodic FIFO model includes initial stock, first release, bounded leftover storage, same-tick direct consumption and exact idle-period advancement without enumerating time. Every demand receives a completion/deadline record and the trace conserves produced, consumed, stored and discarded states. An integer cohort search replays the neighboring smaller cohort under monotone periodic supply. Three focused tests include 80 independent per-tick and exhaustive-cohort cases plus a maximum-safe-integer idle interval. This is not a physical factory or burst-latency measurement.

### Independent accepted-state stochastic factory deadlines

The same FT workload framework [arXiv:2612.40529v1](https://arxiv.org/abs/2612.40529v1) distinguishes factory attempts from accepted states and deadline reliability. An exact bounded integer DP now tracks served FIFO prefixes and stored states under independent binomial acceptance per periodic cohort. Release, direct consumption, buffer truncation, and all deadline checks have an explicit event order; first misses and surviving probability share a conserved exact denominator. Two factories over two attempts each at acceptance one-fifth supply at least two requested states by the deadline with probability 113/625, which falls to 25/625 if the early output is discarded before a delayed release. Forty-eight independent bitstring censuses and probability-one deterministic equivalence verify the model; an incomplete DP never certifies reliability. This is conditional model evidence, not measured factory statistics.

### Joint FT profile, stochastic magic deadlines and physical footprint

A declared program-linked demand trace now composes a freshly evaluated FT profile with exact accepted-state deadline survival. The trace must consume precisely the original estimated T count within the declared syndrome-round horizon, and the factory period must be at least the declared per-state service time. The selected footprint includes the actual cohort rather than the mean-rate estimate; logical error and any deadline miss probability are joined by a conservative union ledger. The strict option requires a declared per-rotation synthesis bound. A small fixture requires seven factories to meet a burst despite a smaller average-rate estimate, while a low-acceptance case rejects under the same reliability budget. Three focused tests plus the supply-model controls pass. A digest binds declared inputs but does not independently verify the compiler schedule or establish physical-machine accuracy.

### Fixed-input entropy recombination with disjoint-overlap witnesses

The December 23 revision [arXiv:2510.08537v4](https://arxiv.org/abs/2510.08537v4), Proposition 10 and its proof, motivate a finite constructive interval-evidence reference. Directed lower production and upper target entropy admit each base inequality; directed child lower entropies and union upper entropy admit each proposed overlap merge. Weighted interval selection maximizes the average over verified disjoint overlap pairs, records every chosen interval witness and rejects unavailable root proofs instead of inserting a local rate. A separate brute subset census up to six blocks verifies the finite dynamic program, and a 24-block declared fixture admits all 12,650 candidate merges. Three focused tests pass. The reference consumes fixed-input scalar evidence and establishes neither a universal CSDPI constant nor a unitary design claim.

### Market registration identity and growth settlement boundaries

Growth, batch and compound registration now share a single admitted field snapshot before authoritative duplicate-ID checks. A getter returning different names at different reads formerly mismatched stored identity, and an externally mutated growth credential record could reverse the selected winner. The admitted registration copies capability and public/private quality data, and compound capability initialization uses that same snapshot. Growth settlement now validates scalar count and reputation updates before committing its shared history, and unsuccessful simulation removes its own orphan reservation rather than leaving an unexecuted task pending. Five focused controls include repeated getter identity, nested registration, late invalid reputation and invalid calibration; existing market compatibility tests remain active.

### Compound concurrent learning and transactional allocation/settlement

Independent old-code regressions reproduced sequentially increasing capital for two tasks assigned in the same batch, calibration failure partially committing welfare and observations before a retry, a nonboolean outcome being treated as success, repeated task getters changing the WDP objective, a failed solver leaving a value EWMA modified, and a second timestamp read leaving a half-created batch. Simulation now reads the authoritative pending assignment-time facts before drawing any result. Settlement fits a staged capability state and commits all numeric ledgers only after validation, preserving retryability; allocation snapshots task input and a single clock, rolls back provisional value EWMAs on solver failure, and commits staged shares and pending rows together. Diagnostic failures cannot interrupt an already committed operation. The six new controls reproduce the previous problems, while the existing compound calibration cache and golden simulation controls remain intact in the focused suite. Same-batch learning now reflects actual allocation-time evidence, not processing order.

### Directed entropic uncertainty with structured quantum memory

[arXiv:2612.40590v1](https://arxiv.org/abs/2612.40590v1), Theorems 1–2, motivates a finite structured-state reference for a pure bipartite qubit, Bell-diagonal mixtures, and generalized distributed GHZ memories. The admitted Bloch ball and Bell populations are exact rational constraints; directed dyadic square-root and atanh-log series enclose the binary and spectral entropies. Marginal, Holevo and conditional terms, pairwise and state-dependent bounds are distinct fields. A pure product state strengthens the three-pair baseline from 1.5 to 2 bits; a maximally entangled single-memory state permits zero total conditional uncertainty, whereas the structured distributed GHZ reference has two uncertain axes. Three focused tests, including 40 Bell-diagonal and pure-state independent entropy computations, verify these cases. This is not arbitrary-state tomography or a physical memory guarantee.

### Paired mediation rank and transport identifiability diagnostics

The December 24 revision [arXiv:2603.16321v2](https://arxiv.org/abs/2603.16321v2), Sec. III.1, Lemmas S1/S2 and Proposition S1, emphasizes that reconstruction of the total effect by a least-squares model validates nothing causally. A finite exact Frisch–Waugh–Lovell reference centers each arm and solves integer Gram equations with rational elimination. The nullspace decides whether the transported aggregate and each individual contribution are invariant across least-squares solutions. Collinear spectral mediators may identify the aggregate without identifying their individual contributions; an arm-constant mediator with a between-arm shift does not identify even the aggregate. Coordinate-wise observed support overlap is diagnostic only, not multivariate positivity. Three focused synthetic tests preserve these distinctions and bind declared test set and pipeline identities. No nonparametric causal or quantum advantage claim is made.

### Exact readout envelope, focusing and orientation contrast

[arXiv:2603.16321v2](https://arxiv.org/abs/2603.16321v2), Eqs. 5–7 and Theorem S2/Proposition S2, provide a distinct structured mathematical attribution through the Born-rule factors of spectral envelope, readout focusing and orientation. This bounded rational reference admits normalized sorted eigenvalues and a verified rational Bloch norm within the spectrum-constrained ball. Averaging all six factor replacement orders exactly conserves the label outcome contrast. Identical spectra and radii can reverse the probability entirely through orientation; a separate fixture distinguishes focusing without spectral change. Zero radius makes factors non-unique and withholds an arbitrary attribution. Three focused tests pass. Input spectra and Bloch coordinates are declared model evidence, not authenticated state tomography or evidence of hardware advantage.

### Matched coherent and incoherent quantum-interaction controls

[arXiv:2603.16321v2](https://arxiv.org/abs/2603.16321v2), Sec. III.3 and Supplement S4, motivates an exact small declared quantum channel intervention distinct from a gap between two architectures. Complex integer density evolution replays coherent CNOT, dephased-control CNOT and bypass with the same initial state and local gates. A phase-kickback fixture obtains label probabilities 1, one-half and 0; a computational-basis transfer obtains 1, 1 and 0, showing why removing interactions cannot isolate coherence from classical transfer. Three focused tests and 40 independent SciPy/NumPy unitary and Kraus cases (120 outcome comparisons, maximum discrepancy below 6e-16) validate the finite circuits. No model training, hardware execution or general classical learner advantage claim is made.

### Strong hard-quadratic assignment branch bound and external MILP evidence

The hard feasible coupled scheduling objective now has a dedicated bounded exact dyadic reference distinct from the soft penalty QUBO. Each partial assignment adds assigned couplings exactly and relaxes unresolved pair scores by per-endpoint maxima in doubled integer units. An exact rectangular matching algorithm replays primal feasibility, eligible reduced costs and dual equality to upper-bound that relaxation; feasible matching completions strengthen the incumbent. Exhausted node/work budgets preserve an unresolved frontier upper bound rather than label a heuristic as optimal. The external MILP/CP-SAT contract separately binds model identity, witnessed feasibility, exact and numerical objective, solver declaration, independent optimum/contradiction and exact gap. Five tests include 40 independent complete small assignment censuses, tiny budgets and false external declarations. Actual SciPy/HiGHS independently solved 25 hard signed quadratic instances and all 25 optima were verified exactly; the 8-task/10-agent fixture has objective 12.625, zero exact gap, 321 exact reference search nodes and 324,576 counted relaxation operations. These are real classical baseline calculations, not a quantum or hardware speed-up claim.

### Observable-specific digital coherent-core propagation

The December 24 revision [arXiv:2612.39709v2](https://arxiv.org/abs/2612.39709v2) motivates quantity-specific classical simulation. A separate finite digital Pauli-rotation reference propagates a specified observable backwards in the Heisenberg picture using exact rational unit-circle sine and cosine pairs, signed symplectic Pauli products and commuting-gate elimination. Product input Bloch vectors are physically bounded, and coefficient cancellation is exact. A deterministic term cap drops the least-magnitude Pauli coefficients and accumulates their exact operator-norm triangle bound; a nonzero omitted mass remains explicitly approximate. Three tests include correct signed rotation and cancellation. Forty independent dense SciPy evolutions agree below 9e-16 and all 40 intentionally truncated estimates enclose the dense observable. The retained core is specific to this digital quantity and declared initial product state, not a reproduction of the analog CCS compressed bath or D-Wave performance.

### Signed digital coherent-core observable energy

Independent observable contractions now feed a signed rational linear energy ledger, merging duplicate Pauli coefficients and orienting every interval according to its signed weight. Total contraction work is admitted before every replay, and even a canceled operator requires valid program/input evidence. A separate sum of absolute weighted operator errors bounds the estimate; the tighter physical observable intervals remain explicit. Three focused controls cover exact energy, truncation and duplicate cancellation. This ledger does not prove hard scheduling feasibility or optimize the circuit; it establishes only a finite digital observable estimate and its certified uncertainty.

### Weighted coherent-core budget allocation

A finite per-observable cap grid now replays actual coherent-core candidates, and an exact sparse work-indexed dynamic program selects the minimum weighted operator-error envelope within the stated replay budget. Dominance pruning preserves every error-improving choice and explicit limits bound state count, transitions and aggregate candidate analysis. The selected signed energy interval and total candidate-analysis work are reported separately, preventing an expensive retrospective search from being presented as an end-to-end saving. Two focused tests cross-check all combinations over forty budgets and reject inadequate analysis/transition budgets. The proof is restricted to the declared cap grid.

### Calibration-specific dual-target CNOT lowering

The December 24 revision [arXiv:2612.38518v2](https://arxiv.org/abs/2612.38518v2), Secs. II and IV, motivates a bounded serial compiler pass for calibrated shared-control CNOT pairs. Exact ideal GF(2) transformations are replayed, every original gate is covered once, and a Pareto dynamic program minimizes declared duration while separately bounding cumulative conditional leakage and absolute mixed-target rotation. A common calibration identity and evidence origin are required. Unlike average infidelity, the supplied conditional leakage and angle envelopes are explicit inputs rather than inferred hardware guarantees. Forty-five independent exhaustive tilings verify the finite search; a declared three-CNOT fixture changes 1536 ticks to 1024, or 1152 under stricter rotation/leakage budgets. The pass does not reorder arbitrary circuits or assert hardware acceleration.

### Finite qubit weak-Schur projection and latent source mixture

[arXiv:2612.39635v2](https://arxiv.org/abs/2612.39635v2), Sec. 3.1, motivates an exact two-row finite qubit Schur reference. The dimension of each spin block and its probability under a declared IID spectrum are computed independently of any basis, then mixed with exact rational source weights drawn once per block. A contiguous low-minor-row projector admits the largest prefix within a declared rank and row budget, reports exact rejected mass, and refuses to treat the average spectrum as the latent mixture. For two copies, equal weights on pure and half-mixed spectra give antisymmetric mass 1/8 rather than the 3/16 of the averaged aligned spectrum. Three focused tests include 72 separate small multiplicity calculations; 30 independent SciPy total-spin eigenspace projections agree below 4e-16. No universal asymptotic rate or general non-IID compression theorem is claimed by the finite reference.

### Correlated coherent versus independently twirled dual-target errors

[arXiv:2612.38518v2](https://arxiv.org/abs/2612.38518v2), Eq. 5 and Sec. IV.2, motivate an explicit finite declared model of residual mixed-target XX rotations. Ideal CNOT or CNOTNOT propagation permutes X-string supports; exact Gaussian-integer amplitudes retain coherent path interference. The matched independently twirled model instead evolves nonnegative integer probabilities. Repeating the rational half-angle (3/5, 4/5) yields coherent nonidentity probability 576/625 versus independently twirled 288/625; reversing the second rotation gives zero coherent error while the twirled value is unchanged. Three tests include correlated support propagation, and 40 independent dense statevector and probability replays agree below 5e-16. This exact finite model is not an inferred measured-device error or independence guarantee.

### Stronger hard-feasible classical benchmark opponents

The old single-move annealer strands a feasible signed assignment after greedy initialization, and cannot move at all on a full square assignment. The versioned swap-based opponent starts from a complete eligible matching (Hungarian fallback), admits reciprocal swaps and free-agent moves, and compares best-ever welfare in exact dyadic units. Only the Metropolis probability is converted to floating point. An opt-in `npm run bench -- run-strong` writes a separate 250-cell classical matrix with a bounded hard-quadratic branch-and-bound opponent, retaining the original seeded family and independent exact referee without overwriting historical benchmark artifacts. Both new regression fixtures fail the old implementation; the strengthened solver and exact BnB each hit all 25 linear and 25 coupled optima in the actual seeded matrix, with all 250 cells valid. This is classical evidence, not a quantum advantage claim.

### Exact held-out QAOA recommendation and immutable problem evidence

A reproducible binary64 cancellation fixture gives two feasible held-out energies both -10^16, even though one hard assignment is exactly one welfare unit better. The budgeted simulator formerly selected the lower bit index and counted both states as hard-optimal. It now freezes the objective/request at admission, ranks observed feasible bitstrings and offline hard-optimal mass using exact original dyadic welfare, and reports the floating circuit energy separately. The simulation work preflight reserves the extra offline state evaluation and bounded objective scan. Six focused tests include the exact welfare tie and asynchronous caller mutation; the same frozen model binds circuit provenance and the observed recommendation.

### Separate exact hard-welfare shot targets from compiled penalty energy

A one-ULP assignment coefficient difference disappears when a large one-hot penalty is combined into binary64 compiled coefficients. The old hard-feasible shot target counted both states as optimal. The versioned quality target now defaults to exact negative original welfare on complete feasible bitstrings, with a separately declared compiled-energy comparison retained. Target digests bind the chosen basis and the original hard objective, so a penalty-only change cannot alter the hard target and compiled artifacts cannot masquerade as hard-welfare evidence. Five focused tests include a penalty-induced tie and a raw histogram in which only five of fifteen feasible observations meet the exact hard optimum. No heuristic or soft-energy optimum is labeled a hard solution.

### Complete held-out population and exact best-witness replay

A recomputed digest alone cannot prove a full evaluation population: deleting a histogram count and adjusting the reported count previously preserved acceptance. The budgeted shot ledger now reconciles unique chronological evaluations, charged shots, both held-out arms, reserved circuit parameters and the actual final histogram. It independently reconstructs the best feasible observed bitstring and exact hard objective, and checks the reported enumerated hard optimum against the target reference. A new mutation test rejects a rehashed shortened population, a forged best witness and a forged exact optimum. The content digest remains an integrity identifier rather than an authentication guarantee.

### Windows generated-Python correctness replay reliability

GitHub CI on commit 5ae65d8 reported one Windows Node 22 shard failure, a 10-second Python process startup timeout in the layer-major recorder, while the remaining 373 shards and all other matrix jobs succeeded. The redundant invocation of the same generated module is now combined into the complete gate-trace replay, retaining the explicit mixer layout assertion as well as full amplitude/global-phase checks. Standard-library-only runners use Python's no-site-startup option; bounded child deadlines fit the existing 45-second shard limit, including the two distinct encoding controls. All 11 local cross-language tests pass. No correctness, error or wall-clock performance assertion was disabled; the Windows CI retest remains the decisive confirmation.

### Immutable stochastic optimizer budget and measurement identity

The evaluator runs across asynchronous boundaries; previously a caller could mutate the same request after the first call, altering subsequent shot counts, seeds, bounds and validation reservations after admission. The optimizer now snapshots scalar configuration and nested bound/initial arrays, while retaining the intentional cancellation signal. Each objective artifact identity and outcome row is read once and the admitted population length is checked. Two focused controls verify unchanged charged/requested shots and an exact single-read evidence identity, preserving the existing finite-budget and cancellation controls.

### Deterministic held-out simulator replay

Even a complete, digest-consistent histogram can be forged by moving counts among bitstrings. For the explicitly simulated budgeted QAOA path, the verifier now rebuilds the final circuit and uses the recorded independent seed and shot allocations to reproduce the complete histogram under a bounded replay budget. Evaluation phases must be chronological, with complete iterations and alternating fixed-parameter held-out pairs; the circuit normalization and declared layout are checked before replay. An equal-count rehashed mutation is rejected. This is deterministic model consistency rather than authentication of a hardware run or proof the seeds were precommitted.

### Isospectral local conservation constraints under Clifford transport

The December 24 revision [arXiv:2508.19556v2](https://arxiv.org/abs/2508.19556v2), especially Eq. 11, motivates exact diagonal conserved-charge transport through CNOT conjugations. Pauli supports are conjugated invertibly; the local equality becomes a finite interval whose half-width is the norm of the omitted wide component. A GF(2) rank-compressed spectrum census computes that norm exactly when admitted, otherwise uses a conservative triangle bound. For one signed five-term charge the exact norm is 3 rather than the triangle sum 5; a one-site equality becomes a two-site constraint without changing the spectrum. Forty independent direct basis censuses verify the finite construction. No relaxation, Haar typicality or chaos theorem is inferred.

### Exact finite Krylov characteristic and spectral recurrence

The December 24 revision [arXiv:2607.10921v3](https://arxiv.org/abs/2607.10921v3), Secs. II–III, links the Krylov distribution to the angular Loschmidt characteristic. A finite declared discrete rational spectral measure now generates the exact monic orthogonal-polynomial recurrence and squared Lanczos coefficients. Rational unit-circle time and complexity phases yield exact probabilities, moments and derivative at zero without numerical reorthogonalization. The finite support recurrence must close and the probability mass must normalize. Forty independent numerical Lanczos trajectories agree below 8e-15; the two-level case gives complexity 16/25 and variance 144/625. This is finite exact spectral evidence, not an asymptotic regime or quantum-chaos classification.

### Production QPU hard-objective reference bounds

The scheduler and direct backend bridge now accept an explicit bounded hard-reference option. The original frozen hard assignment is analyzed locally before execution, never sent as an opaque option to the backend. An independently impossible model or invalid proof budget prevents backend submission; feasible observed samples are compared against exact signed upper and incumbent bounds in binary64 dyadic units. A bounded search never substitutes a floating subspace optimum, while an observed feasible witness equal to the independently certified upper bound closes the optimum even if the search itself exhausted its budget. The five regressions include a larger-than-small-cutoff reference, a one-operation budget, exact local and scheduler reporting, and a pre-submission infeasibility refusal. Scope remains the frozen solver round rather than the subsequently realized batch.

### Matched cross-backend hard-target populations

When an explicit hard-quality bound is requested, every contributing backend must declare the same original objective digest. Feasible observations are compared to an exact independent hard-objective interval and an absolute dyadic welfare-gap tolerance. The upper endpoint gives guaranteed successes, and the best known feasible lower endpoint gives possible successes; both count occurrences over all shots including invalid rows. A declared fixture proves 3 of 14 raw outcomes optimal and 9 of 14 within one welfare unit; a one-operation reference can only certify zero guaranteed and three possible optimal outcomes. Two focused controls pass. These are population counts under the matched declared model, not pooled IID confidence or a hardware advantage claim.

### Native coverage population completeness

An executor reconnection interrupted one instrumented run after only 379 of 383 expected test-file artifacts had arrived; its separate uninstrumented full suite had passed, but no complete coverage result was claimed. The reporter now explicitly checks every planned instrumented test file against actual raw V8 script identities before publishing coverage, rejects duplicate expected manifests, and logs the verified population. Three reporter preflight tests include real native V8 fixtures with an absent expected file. No coverage percentage or test requirement is reduced, and the subsequent complete 298 run independently contained all 385 expected test files.

### Fixed backend retry portfolios under shared latent calibration

The workload reliability/resource separation in [arXiv:2612.40529v1](https://arxiv.org/abs/2612.40529v1) motivates a separate finite allocation reference using declared serial attempt time, shot limits and matched hard-target identity. Conditional IID attempts share one latent calibration scenario, so the exact mixture of products is calculated rather than multiplying averaged probabilities. A bounded exhaustive search minimizes declared failure probability over feasible fixed count portfolios and reports the plug-in independent-mean negative control. Complementary backends admit one attempt each with success one versus the plug-in three-quarters; two attempts on only one backend remain at one-half. Forty independently censused budget pairs and two focused tests pass. The calibration probabilities are supplied assumptions, not fitted or measured hardware guarantees.

### Exact early-stop backend retry ordering

For the selected fixed shared-calibration portfolio, a bounded mixed-radix count dynamic program minimizes expected serial time until first success, then expected shots, without changing the worst-case resource budget or exact success probability. Each reached attempt reports its unconditional reach probability, conditional success and scenario posterior after previous failures. Thirty independent complete permutation censuses verify the time optimum; complementary calibration yields posterior mass one on the remaining successful backend after the first failure. Three focused tests pass. The result is conditional on the declared calibration model and is not a live backend selection or hardware guarantee.

### Fixed-cycle SIMD quantum controller packet lowering

[arXiv:2612.05937v1](https://arxiv.org/abs/2612.05937v1), Sec. 3.1, describes vector quantum instructions with SEW/VLEN/LMUL addressing and a 32-bit scalar measurement destination. A finite controller packet ledger groups only same-opcode, same-predicate operations sharing no physical qubits, with explicit lane-to-operand and readout-bit maps. Earlier readout producers are mandatory for conditional operations. Minimum packet count is exact within the declared fixed cycles and groups; operand loads, vector-length changes and readout capacity remain separate. A fixture with 129 operations has four vector packets, including three measurement packets at 32/32/1 lanes despite wider vector registers. Two targeted tests pass. This is not executable RISC-V assembly or a reproduction of gem5 speedup.

### Explicit vector controller host/readout/decoder timelines

The cycle-level motivation in [arXiv:2612.05937v1](https://arxiv.org/abs/2612.05937v1) now composes the vector ledger with an explicit declared serial host issue queue and separate serial readout and decoder queues. Vector-length setup, operand loads, issue and readout unpack work are counted; a feed-forward instruction cannot issue before its measurement is decoded. Late physical launches propagate on the fixed cadence, and timing feasibility is kept distinct from packet and readout capacity. A declared fixture has a readout ready at tick 47 and an on-time launch at 60; reducing the cycle period gives launch 50 against deadline 30. The scalar packet profile misses first-cycle issue under the same assumptions. Two focused tests pass, without asserting real hardware timing.

### Independent vector packet source witness

A separate verifier accepts alternative packet sequences and replays each occurrence exactly once against the admitted fixed-cycle source model. Operand lanes, classical predicate, readout destination and chronology are verified; each cycle's packet count is compared with the fixed-group lower bound and declared resource caps. A correctly split measurement packet is feasible but nonminimal; swapped readout destinations, swapped qubit lanes and missing operations are rejected. Two focused tests pass. A content digest binds the witness, not a physical execution.

### Stable hard target identity across proof budgets

Matched consensus now provides a separate versioned digest of the exact hard assignment model and absolute binary64-dyadic welfare-gap tolerance. The target identity is unchanged when independent proof effort is exhausted or enlarged, but a change of tolerance necessarily changes the digest. This gives downstream calibration and retries an exact comparison identity rather than treating a transient optimum-bound endpoint as the task itself. The new regression certifies both invariance and separation.

### Exact calibration fractions and robust retry criteria

Retry probabilities and scenario weights can now enter as canonical bounded decimal integers, preserving exact posterior fractions beyond binary64's safe integer range. The default posterior-mean objective remains distinct from an optional worst-positive-weight-scenario minimax objective. Both mean and worst-scenario success are reported; a declared 0.9-average plan has zero success in the rare scenario, whereas the robust alternative attains 0.8 in each. Four focused tests verify exact big integers, rejection of malformed input and the reliability tradeoff. The guarantee is only over the declared positive-weight scenario support.

### Matched exact target counts to finite latent calibration

The proven hard-target consensus population can now be converted into declared calibration observations, refusing ambiguous target counts, duplicate evidence or incompatible target/context/origin. Exact Bayesian scenario weights retain a shared latent calibration across all conditional independent trials; per-shot success converts to exact at-least-one batch success before the retry planner consumes it. Equal prior weights on success 0.1 and 0.9 become 1/730 and 729/730 after three successes; two-shot probabilities are 19/100 and 99/100. Two focused tests include raw count extraction and rejection of unsupported hardware attribution. The likelihood normalizer excludes binomial factors that cancel between scenarios; these remain declared model predictions and not an authenticated calibration.

### Matched alternative vector packet timing

The declared controller timeline now accepts an optional independently verified alternative packet witness under the exact same source and cadence. Timing evidence binds its witness digest and cannot silently substitute the minimal canonical packetization. Splitting a 32-lane measurement into two valid 16-lane packets changes the declared first launch from tick 3 to tick 5 and loses the deadline, while retaining all original operations. The additional targeted regression passes; no measured speed claim is made.

### Max-plus controller service-time uncertainty envelope

A fixed packet witness and cadence now admit independent declared service-time intervals for host issue, vector loads and setup, measurement, readout and decoding. The causal max-plus timeline is monotone in all six costs, so two endpoint replays bound every point in the box, distinguish all/conditional/none admission, and report per-cycle and per-packet bounds. All 64 corners in the finite fixture independently fall inside the envelopes. These intervals cover only the stated service-time model, not actual device jitter or a statistical calibration.

### Exact Goldilocks current translation islands

The December 24 paper [arXiv:2612.40850v1](https://arxiv.org/abs/2612.40850v1), Eqs. 26–29 and Appendix C, proves current islands when the reduced ring is an odd prime power. The exact finite reference computes translation character dimensions without enumerating spin states and represents current eigenvalues by integer sine-sum coefficients modulo the prime-power cyclotomic polynomial. The derivative checksum proves a consistent island label on both parity grids; odd reduced distances fold opposite residues. The N=12 examples reproduce dimensions 1376/2720 and 1376/1360/1360, and a 1200-site ring remains exact. Complete small Fock-grid censuses verify identical signatures never cross labels. Two focused tests pass. The certificate requires two-site translation and does not claim generic Hilbert-space fragmentation.

### Sufficient homogeneous quantum cellular automaton symmetry witness

[arXiv:2612.40850v1](https://arxiv.org/abs/2612.40850v1) motivates checking the actual declared alternating-parity update orbit instead of simply assuming translation symmetry. Same-parity target gates under rational conditional X rotations commute, so complete homogeneous two-site translation orbits certify the premise. Goldilocks-only updates preserve domain-wall count; genuine PXP flips can break that constraint while retaining translation islands. An incomplete or inhomogeneous orbit withholds the symmetry proof, and mixed active target/control parities are refused. Two focused tests pass; this is a sufficient structured-circuit proof, not a universal symmetry checker.

### Symmetry-conditioned island postselection ledger

The symmetry-check proposal in [arXiv:2612.40850v1](https://arxiv.org/abs/2612.40850v1), Sec. V.3, is now a finite matched-circuit label ledger. A proved homogeneous orbit and definite initial Fock label are required; classified outcomes outside that island and unclassified outcomes remain distinct in the full occurrence denominator. A simultaneous conditional-IID Hoeffding envelope encloses the violation rate with invalid readout uncertainty. In the declared fixture, 70 of 100 remain inside, 20 are confirmed outside, and ten unclassified, giving an observed violation interval 0.2–0.3. Stale circuit identity or incomplete symmetry is rejected. Two focused controls pass; postselected observable fidelity is not inferred.

### Deterministic monitor retention regression under instrumentation

The 314 full uninstrumented suite passed, but coverage reproduced a one-millisecond test race: separate event and statistics reads happened on opposite sides of the expiry boundary. Production retention already follows monotonic time, so the regression now freezes the same monotonic instant for both readouts, then advances to the exact expiry boundary and checks both live and cumulative counters separately. The original 1 ms retention remains, assertions are stronger, no wall-clock or coverage threshold is relaxed, and no production behavior is changed.

### Composed matched calibration and retry planning

A pure end-to-end entrypoint connects proven matched hard-target consensus counts, exact finite calibration, mean/robust fixed allocation and optimal expected early-stop ordering. It binds both the hard target and frozen original hardware-QUBO objective: a penalty change leaves the hard objective target unchanged but is not identical calibration context. Reused artifacts and unmatched objectives are refused. Two focused tests use actual consensus output, obtaining posterior 1/5 and 4/5 and a complete retry plan without contacting any backend.

### Exact actually applied assignment ledger

Committed partial task assignments now retain independent dyadic welfare units on the frozen round model, counting only applied cells and coupling pairs whose endpoints were both applied. Unapplied tasks use an explicit -1 sentinel; invalid or repeated assignment cells are refused. Exact units and their exponent aggregate across solved rounds separately from legacy numeric displays, without implying a batch-global optimum. A signed cancellation fixture gives exactly 1.75, and the existing QPU stale-eligibility control confirms realized welfare is strictly below the frozen complete solution while two fullspace rounds sum their own realized evidence exactly.

### Frozen solver identities through asynchronous application

A reproduced QPU callback changed a task's live ID and the backend's name during the await; the old report incorrectly substituted the changed task identity into the frozen solver record. Application now uses the admitted problem's task and agent coordinates, solver records retain its original names, and requested backend identity is captured before execution. The new regression fails on the old implementation and verifies the stale task is not applied, the other remains eligible, and both requested and executed names remain original.

### Exact small local solver reference in the scheduling facade

Fullspace and subspace rounds now independently score the selected legal assignment in original dyadic welfare and certify the small feasible optimum by exact enumeration rather than floating accumulation. Every round exposes an exact selected/reference/gap record when available; invalid witnesses withhold a comparison. Larger subspace evidence remains explicitly floating and contradictory or unrepresentable ratios are withheld. Exact small comparisons aggregate only over solved rounds with the same exact units, independent of the actually applied partial ledger. Small fullspace and subspace production regressions verify the evidence without claiming a batch-global optimum.

### Exact bounded tied-parameter patch composite likelihood

The December 24 revision [arXiv:2602.19722v4](https://arxiv.org/abs/2602.19722v4), Secs. II–III, motivates a finite exact reference for constrained noise fitting. Each candidate tied sub-half rational probability vector generates exact XOR-convolved syndrome marginals for the declared patches, and their composite likelihood is compared in bounded rational arithmetic. Held-out populations have distinct declared identities and are scored only after selecting the training maximizer. Structural identifiability, grid ties, impossible models and work limits remain explicit. A single-detector rate of 0.2 and a twofold tied rate of 0.1 are recovered in focused controls; 24 independent exact fault-bit censuses over 16 candidates each agree on all maxima and ties. This is a finite composite-grid reference, not continuous dMLE, independent overlapping-patch likelihood, or empirical decoder improvement.

### Exact logical decoder transfer counterexample

[arXiv:2602.19722v4](https://arxiv.org/abs/2602.19722v4), Sec. VIII, separates syndrome likelihood and logical decoding. The finite independent DEM reference now replays the fitted and baseline logical decisions against an explicitly declared truth model using complete joint detector/logical XOR distributions. Equal syndrome likelihood can be nonidentifiable: swapping two mechanism rates 0.1 and 0.2 preserves the observed syndrome distribution but doubles exact logical MAP risk from 0.10 to 0.20 in the declared counterexample. Abstention is separate from misclassification and state bounds are enforced. Two focused tests pass. No empirical logical improvement is inferred.

### Execution-fixture lifetime and filtered test hygiene

A filtered correctness run previously created a top-level child-process script even when the owning cancellation test was not selected, leaving a generated file in the worktree. Cancellation, timeout and argv fixtures now create unique per-test relative temporary directories only when actually executing, and clean them in finally with bounded transient Windows retries. Existing process-cancellation timing thresholds and security assertions remain unchanged. Six focused tests pass, including the exact expiry regression and both cancellation/timeout paths.

### Complete finite-grid likelihood tie witnesses

The exact patch likelihood reference now exposes a bounded set of tied maximum parameter vectors with explicit completeness. The search still inspects the entire declared grid even when the returned witness cap is reached, records the true tie count, and never labels a truncated tie population complete. Four focused tests include a nonidentifiable two-mechanism example with two exact maxima and a one-witness cap.

### Binary conditional minimax decoding over complete tied models

When every finite-grid likelihood maximizer is available, the binary logical decoder can retain the conditional posterior interval across all tied models. The exact pointwise minimax randomized decision is deterministic when the posterior interval lies on one side of one-half, or a fair coin when it crosses one-half. In the declared nonidentifiable counterexample, exact risk on the truth model improves from 0.20 for the arbitrary fitted tie to 0.15 for the conditional minimax decision, while the truth MAP oracle is 0.10. Missing tied witnesses block this certificate. Three targeted tests pass; this is not a global multi-syndrome minimax optimization or hardware result.

### Matched paired held-out logical decoder evidence

The deterministic fitted and baseline decisions are now replayed against the same separately identified joint syndrome/logical holdout, including predictions at syndromes of zero declared truth mass. Exact paired counts distinguish wins, losses, ties, invalid logical readouts and abstention. A bounded exact conditional-binomial McNemar test and paired Hoeffding difference interval apply only under declared independent paired trials; abstention and invalid labels remain failures under the shared population metric. A synthetic 80/100 versus 90/100 comparison has eight fitted-only and eighteen baseline-only successes and is not significant at 0.05; the tenfold count control is. Two targeted tests pass. No hardware or independence assertion follows from declared identities alone.

### Exact fixed-vector-packet issue ordering

Under the declared Q-CAST-inspired controller model, bounded exhaustive within-cycle packet permutations optimize maximum lateness, late cycles, decoder completion and host completion lexicographically without changing packet membership or physical cycles. Every alternative replays independently. Issuing the critical measurement packet ahead of an irrelevant one closes a seven-tick missed feed-forward deadline in the declared fixture while preserving all operations and packet counts. Candidate-width and work limits fail closed. Two targeted tests pass, with no claim about globally optimal packet regrouping or measured controller speed.

### Critical readout splitting versus instruction count

The fixed-cycle vector control model now searches every bounded contiguous split of declared readout packets, preserving lane identities and all physical operations. Capacity-admitted candidates are selected before lexicographic deadline cost; packet count and decoder completion remain distinct. A four-lane measurement whose first bit controls the next cycle can meet its deadline by splitting into two packets despite the increased instruction count. Tightening packet capacity rejects that route. Two targeted tests pass. The optimum is only over fixed-order contiguous readout splits in the declared timing model.

### Joint readout grouping and packet permutation counterexample

The bounded controller compiler now combines exact contiguous readout splitting with within-cycle packet permutation. Independent capacity proofs prune impossible packetizations and the complete admitted candidate population is budgeted before timing replay. A declared four-lane packet with its critical readout last misses the next deadline under both isolated passes: packet ordering alone has nothing to reorder, and fixed-order splitting cannot move the last packet forward. Joint splitting and ordering brings the critical readout first and closes the deadline with three total packets. Two targeted tests pass, including explicit no-capacity-admitted and exhausted-search outcomes. This is a finite co-design counterexample, not a general physical speedup or global circuit optimum.

### Exact polynomial-state homogeneous readout deadline packing

Under the restricted common-release, homogeneous per-bit unpack and fixed per-packet decoder model, packet completion times are monotone. Exchanging earlier deadlines into earlier packets preserves feasibility; a deadline-sorted dynamic program stores the earliest decoder completion for each processed-bit and packet-count state. It proves the minimum packet count (subject to declared caps), with independent exact integer replay and explicit state/work exhaustion. Forty exhaustive small permutation/partition populations independently match the result. This does not prove host launch feasibility or extend to heterogeneous bit durations.

### Priority-preserving joint feasibility in production scheduling

The individually eligible priority prefix can violate Hall's condition (two high-priority tasks require the same agent while a later task could use the other idle agent). The former QPU scheduler submitted the impossible model and failed all sample validation; sync/async subspace fell back to fullspace. The production scheduler now performs ordered augmenting-path admission, exploiting the transversal matroid of injectively matchable task sets. Earlier accepted tasks can be rematched, not dropped; the admitted task set is maximum cardinality up to the cap and lexicographically first in the declared priority order, not necessarily maximum welfare. Fullspace now admits against the live pool, current qubit and concurrency limits, and frozen candidate IDs, with one attempt per selected task and actual solved-chunk counts. Exhaustive independent reference checks all 4,096 four-task/three-agent eligibility matrices at four caps. QPU, synchronous/asynchronous subspace, fullspace fallback, stale-pool and application evidence tests pass. This classical constraint preprocessor is not a quantum advantage.

Direct QPU bridge calls independently check complete eligibility matching before any backend submission or routing, even with no optional hard-objective reference. The regression first reproduced the impossible request reaching the backend; it now verifies zero calls, and a feasible negative control still reaches the backend. This is a hard feasibility certificate, not a sampled solver-quality guarantee.

The homogeneous DP now constructs a source-replayable two-cycle vector packet plan for one unconditional measurement cycle and one conditional nonmeasurement packet with zero vector-length setup cost. First-cycle host capacity and next-cycle readiness supply exact integer caps. A 32-lane critical-last feedback case changes from a late baseline to three on-time packets, with the minimum count proved in this restricted family and independent full-controller replay. Thirty independently enumerated small cases match. This does not establish arbitrary multi-cycle optimum or measured controller speed.

### Continuous three-dimensional atom routing geometry

The December 24 revision [arXiv:2612.17313v2](https://arxiv.org/html/2612.17313v2) motivates a declared 3D routing verifier: synchronized integer breakpoints and piecewise-linear paths permit exact rational interior closest approach, independently limited speed, work preflight and collision interval counting. A planar exchange has safe endpoints but an exact interior collision; an axial bypass is certified continuously separated. One fixture has minimum squared separation 16/13 at tick 12/13. One hundred independent discriminant controls match the collision predicates. This is geometry only; optical trap dynamics, phase stability and coherence remain unproved.

A bounded exact coloring of the continuous planar conflict graph now constructs a lift / synchronized horizontal transport / lower witness, using nonnegative height levels spaced by the declared separation. The minimum level count is proved only in this restricted three-phase family. All 24 four-site permutations agree with an independent coloring census, and full 3D speed and clearance replay is mandatory. A three-way crossing takes exactly three levels with the prescribed spacing; two levels are infeasible in that family. This is not a hardware reconfiguration or coherence demonstration.

The shared assignment model validator now rejects duplicate or blank task/agent IDs within each namespace. Before this fix, a direct QPU model with two columns bearing the same agent ID could treat both as independent capacity and return a formally valid indexed assignment. The reproduced case now fails before backend I/O, digest construction and Ising conversion; distinct namespaces may still contain the same literal IDs.

Failed augmenting-path searches retain the first explicit Hall-deficient task set and its complete neighbor set, with cardinality strictly smaller than the task set. Direct impossible QPU requests independently replay the witness against the frozen eligibility mask before returning a structured cause with the objective digest and relevant IDs; capacity-only pigeonhole cases also receive complete neighborhood witnesses. All 4,096 masks at four caps validate every emitted witness against an independent neighborhood check.

The four-phase echo measurement design of [arXiv:2612.17313v2](https://arxiv.org/html/2612.17313v2), Fig. 2, motivates a matched-time static/moving operational return-contrast comparison. All declared shots remain in each phase's denominator, loss is separately bounded, and 32 simultaneous Hoeffding tails produce exact outward integer-grid contrast and ratio intervals. A static contrast unresolved from zero withholds the ratio. A million-shot synthetic phase series with 0.76 versus 0.80 contrast admits a declared 0.90 ratio while a loss-sensitive control does not. This is an unconditional return-contrast endpoint, not an intrinsic coherence measurement or hardware claim.

### Complete neutral-atom AOD worldline planning and matched log-loss accounting

[arXiv:2612.37364v1](https://arxiv.org/html/2612.37364v1), Sections II–IV, models whole atom worldlines, not only individual placement costs. Simultaneous AOD movement now has an independently replayable planar stroke verifier: common rows/columns must remain common and their order must be preserved, while all stationary and carried atoms enter continuous clearance and speed checks. A geometrically safe column split or reversal fails the AOD constraint, and a stationary obstacle is detected separately. Two focused tests pass.

An exact completed-subset dynamic program searches all bounded nonempty simultaneous direct-move subsets for fixed destinations and no intermediate waypoints. Each transition checks current occupancy, whole-array continuous geometry, line order and exact speed-derived duration, with declared stroke overhead. Initial/final and optimum path replay count toward the work budget. Two incompatible same-column moves need four ticks versus two for aligned moves, both with four transfers. Twenty-four independent ordered set-partition censuses match the time optimum. Infeasibility is confined to this restricted transport family.

The complete-worldline ledger enforces frozen native CZ/CCZ stage order and pulse durations, pickup/drop each stroke, declared pre-motion transfer overhead, contiguous time, full atom identity and endpoint cleanup, active-zone group membership and no additional declared interactions. Eq. 1 motivates integer negative-log costs: every atom, including idle storage atoms, is charged throughout the declared device time; gate cost and transfer cost are separate. Incomplete traces receive no cost. The model-bound shared calibration box compares only identical native programs and cost/geometry assumptions. A declared candidate trades four additional transfers for 18 saved atom-ticks: nominal gain 24 units, robust gain interval [2,46], with a wider transfer box crossing zero. The fixed-stage compiler combines exact direct transport DP with native pulse and cleanup replay; a finite explicit placement bank evaluates every candidate and retains objective ties. A synthetic three-tick worldline costs 49 log units, compared with 61 at five ticks after adding transfer overhead. Six focused tests pass. This is a finite declared-model compiler/reference, not a trained neural policy, globally optimal layout, real hardware fidelity or speedup claim.

Declared rational transfer/native-gate fidelity and coherence-time boxes now convert to outward integer negative-log cost bounds without binary64 logarithms. Power-of-two reduction makes the atanh argument at most one third, with an exact geometric tail enclosure and integer-directed terms. Unity fidelity is exact zero; an independently evaluated set of 100 rational fidelity ranges, including tiny probabilities, lies within the declared enclosure. These are parameter conversions, not measurements.

### Capacitated mandatory-task Hall min-cut

The hard all-task eligibility diagnostic extends the unit-capacity quantum admission proof without creating fictitious agent IDs. Alternating augmentation retains real integer capacities; exhaustive residual reachability from every unmatched task gives the complete neighbor union and a Hall min-cut upper bound equaling the matched cardinality. Two agents with capacity two each and four individually eligible tasks can still fail: three require the first agent, so that subset has deficiency one. All 128 small independent subset censuses match, including negative eligible scores and zero capacities. The existing free-disposal welfare LP remains distinct.

### Exact restricted streaming QEC recurrence

[arXiv:2607.13351v1](https://arxiv.org/html/2607.13351v1), Sections 3 and 5, motivate an exact five-stage homogeneous periodic FIFO reference with distinct serial readout, transfer, decoder, feedback and controller resources. Max-plus stage completion strides are the maximum of cadence and upstream service times. Closed-form queue waits, peak response, end-to-end outstanding rounds and deadline misses match 128 independent explicit trace censuses. A 1.22-billion-round declared profile accounts for 6.1 billion stage service events without round enumeration. This does not certify shared-resource backpressure, stochastic durations or hardware decoder accuracy.

Varying positive stage durations and arrival gaps within a repeated finite pattern now admit exact max-plus matrix powering with six frontiers (next release plus five resources). Eighty independent explicit heterogeneous traces verify final frontiers and stage busy times; a trillion-round homogeneous control gives final completion tick 5,000,000,000,006 with fewer than 100 matrix products. This narrower metric contract intentionally does not claim queue distributions, per-round latency or deadline misses.

For the deterministic distinct-resource FIFO family, an identical signed normalized frontier at a full periodic boundary certifies translation-equivalent future blocks. Exact accumulated queue wait, busy time, deadline-miss deltas and within-cycle peak metrics are preserved; unmatched or overloaded nonrepeating state exhausts the explicit budget rather than asserting recurrence. A trillion-round stable fixture contracts with fewer than 20 explicit rounds, and sixty complete independent smaller traces match every retained metric. Pending queue census outside this sufficient state abstraction is not claimed.

### Exact finite-prefix QEC early-abort efficiency

[arXiv:2602.16929v1](https://arxiv.org/html/2602.16929v1) frames syndrome-dependent abort as an optimal-stopping problem. A finite trie of declared complete fixed-depth trajectories supports exact rational Dinkelbach optimization of correctly decoded outcomes per consumed tick: decisions use only observed prefixes, all setup/measurement/decode costs are charged, and heldout trajectories remain separate after the training policy is frozen. Forty exhaustive seven-prefix policy populations match the exact training optimum. In a synthetic fixture the same 60 training successes cost 1,100 versus 1,700 ticks; the distinct holdout reveals 10 potentially recoverable outcomes aborted, rather than silently counting them as logical improvement. Training optimum is not heldout optimality or hardware evidence.

Matched complete heldout trajectories for the frozen early-abort rule now receive simultaneous eight-tail Hoeffding bounds on candidate/baseline success, normalized candidate time, and potentially correct false-abort probability. Directed integer arithmetic yields conservative correct-per-tick ratio intervals; the same synthetic proportions are unresolved at 100 shots but support the declared efficiency improvement at one million shots. This assumes declared IID complete fixed-depth trajectories and does not establish intrinsic controller deployment causality or hardware gain.

### Rapids-inspired hardware-aware decoder banking and integer execution

[arXiv:2611.26447v1](https://arxiv.org/html/2611.26447v1), Fig. 2–3, separates decoder throughput, reaction latency, sparse read banking and integer execution. A bounded exact bank assignment now certifies minimum storage banks for simultaneous syndrome checks with declared read ports and entries per bank. Six concurrent checks require six one-port banks or three two-port banks, and 64 independent exhaustive small placement censuses agree. The proof does not estimate actual FPGA placement, LUTs or physical frequency.

When the available banks cannot meet every group in one cycle, a separate exact weighted read-cycle optimizer minimizes total serialized group cycles, then peak group cycles, using port-capacity lower bounds and independent bank/port witness replay. Two frequent pairs and one rare conflicting pair use two banks in 22 weighted cycles; 40 independent exhaustive assignments match the optimum. The model assumes serialized groups and parallel independent bank ports, not actual FPGA pipeline latency.

A declared two-block Monarch integer reference uses signed 4-bit weights, signed 8-bit activations, fixed channel permutation, exact shift-and-add products, arithmetic-floor right shifts and optional 1/8 leaky-ReLU before saturation. Every regrouped partial-sum magnitude is conservatively bounded for the input; an all-input static bound is separately reported. Sixty-four independent dense arithmetic controls match, including negative shifts and accumulator rejection. No quantization training or hardware synthesis claim is inferred.

The temporal window pipeline explicitly waits for each feature's actual future syndrome context and allows tail zero padding only after declared stream closure. FIFO starts respect initiation, in-flight resource limits and recurrent state dependencies. Exact half-open retained input lifetimes report buffering separately from deadline misses. Two layers of right-radius one use two-round lookahead; 80 explicit independent timing/buffer sweeps match all retained stage metrics.

Regular infinite-stream service capacity is now distinct from reaction delay: stage initiation and in-flight bounds (plus recurrence serialization when present) establish one-round-per-period feasibility; right-context and completion latency determine reaction time. In the declared regular independent FIFO model stable input retention requires left-plus-right rows. A one-tick cadence with twenty-tick reaction delay passes a twenty-tick deadline despite delay exceeding cadence; sixty finite causal controls match steady output times before the closed-stream tail. No hardware throughput assertion is made.

The existing matched patch decoder comparison now reuses a general paired binary inference gate with exact conditional-binomial McNemar arithmetic and directed signed integer-grid Hoeffding bounds. Confidence input is interpreted as the exact binary64 value; its dyadic tail and conservative rational square-root enclosure avoid an unverified floating logarithm. One hundred independent numeric Hoeffding checks are enclosed. Existing exact paired p-value and invalid-label regressions remain passing.

Frozen integer Monarch model pairs are now replayed from the same complete heldout feature vectors; model chronology and training-series separation are required, shared feature vectors are memoized without dropping counts, and tied logits abstain. Invalid labels and abstentions remain in both denominators. Synthetic paired counts (70 candidate-only, five baseline-only, 13 neither, including invalid and abstained shots) are independently conserved and passed to the exact confidence gate. No trained hardware model or deployment claim is made.

The Rapids-style deployment gate now jointly admits declared per-FPGA LUT/BRAM/DSP usage, code physical qubits, stable independent FIFO throughput, retained buffer, fixed reaction deadline and runtime. A matched workload/noise/endpoint/time-unit/decoder-artifact gate and simultaneous one-sided heldout logical-round bound precede the workload union-risk check; Pareto compares exact physical-qubit-ticks, FPGA-ticks, response latency and risk. A declared one-tick cadence with twenty-tick reaction delay can be feasible, while a ten-shot zero-failure baseline cannot certify the same logical-risk budget. Three targeted tests cover capacity and unmatched time/endpoint rejection. This model is conditional on declared IID heldout uniform round risks, not measured decoder reliability.

### Matched raw assignment target and complete benchmark time accounting

[arXiv:2603.13607v1](https://arxiv.org/html/2603.13607v1) distinguishes solver-service time from deployment overhead and defines a target from observed HSQC trials. The platform's stricter full-user elapsed gate requires an independently frozen target chronology, matched exact hard assignment objective digest, complete paired trial census and raw feasible witness scoring. The union of elapsed phase intervals (rather than their sum) accounts for overlaps, and gaps fail closed. A fast device interval may still miss the declared total budget because of queue and postprocessing. Timeouts before device execution also remain in the failure denominator. Service-only scope is separately labeled. Four focused tests pass, with no quantum-advantage claim.

The real QPU bridge now optionally admits results under a monotonic assignment-solve wall budget from model admission and compilation through provider execution and independent local verification. It clips the provider timeout to the remaining budget, rejects expired results before application, and applies the same boundary to local fallback. Noncooperative backend or CPU work is not forcibly cancelled. Optional monotonic preprocessing, backend-await and verification timing boundaries are scoped to this bridge, not the entire scheduler batch nor accelerator-only time. The deterministic test seam reproduces zero backend calls after pre-dispatch expiry, late backend and late post-verification rejection, explicit provider timeout clipping, local fallback and scheduler evidence. Five focused tests pass.

### Exact higher-order Boolean reduction and strong classical crosscheck

The higher-order objective setting in [arXiv:2603.13607v1](https://arxiv.org/html/2603.13607v1) motivates a hardware-QUBO encoding reference using the standard Rosenberg product substitution (see [Ishikawa's higher-order reduction](https://hfs.w.waseda.jp/HOCR.pdf)). A bounded exact pair cover minimizes the number of auxiliary variables within the pair-substitution family. After normalizing objective sense, each auxiliary's signed linear coefficient envelope is exactly the maximum of positive-sum and negative-sum magnitudes. A penalty one integer unit above that bound gives strict fixed-original-assignment equivalence. Mixed +5 and -7 terms sharing a pair need one auxiliary and penalty 8, rather than sum-absolute 13. Thirty-two independent pair-cover/all-auxiliary enumerations agree. Actual SciPy/HiGHS 1.17.0 solves both directly linearized original cubic and reduced quadratic objectives on 24 seeded models (48 solver calls); every reported solution, auxiliary consistency and exact enumeration optimum agrees. Solver times are logged as measurements, not speedup evidence; no hardware coefficient range or universal minimum quadratization claim.

The optional peak-penalty allocation pass now holds the selected minimum pair cover fixed and searches all bounded assignments of ambiguous cubic terms to eligible pairs, minimizing peak penalty and then their sum. On a shared-cover fixture it retains two auxiliary variables while reducing peak penalty from 31 to 21; all 128 original logical assignments retain exactly equivalent minimized energy. The original objective identity is independent of the allocation policy. This does not prove optimal penalty range among other minimum covers.

Integer nearest-even programming now independently verifies each auxiliary's conditional energy margin after rounding, with the exact scalar offset separate. Valid-subspace coefficient residuals are symbolically combined after substituting products, and exact signed bounds account for cancellations. Coefficients can fit the hardware range while strict auxiliary validity is lost (scale one-half in the mixed-sign fixture), unlike scale three-quarters. Forty-two exhaustive scale/basis checks match the exact margins and residual bounds. The bounded scale-grid optimizer prunes only the exact nearest-even range cap (including parity at half-integer ties), replays every remaining scale's nonmonotone auxiliary validity, and chooses the minimum original-unit error envelope. Ten independent full-grid censuses agree. This is a declared programming grid, not a physical QPU response.

Strict rounded auxiliary validity gives a logical-only exact enumeration reference for the programmed optimum, but does not itself preserve the original minimizers. The new bounded proof separately returns actual optimum-set containment and the sufficient uniform-distortion versus original distinct-energy-gap test. A two-variable all-zero-rounded control makes every programmed assignment optimal even though the original has one optimum. A mixed cubic control verifies exact and nontrivial rounded encodings. No unsupported ground-state claim follows from the programming-range gate alone.

### Exact closed-star parity synthesis

The fixed-target CNOT/phase formulation in [arXiv:1712.01859](https://arxiv.org/abs/1712.01859) and parity-network framework [arXiv:2104.00934](https://arxiv.org/abs/2104.00934) motivate weighted-Hamming Held-Karp synthesis of commuting Z phases with one fixed target and identity output. Exact integer angle units combine duplicate supports; the tour reuses computed parity and symbolic replay validates every rotation and final uncomputation. Two compatible cubic phases take six rather than eight CNOTs under the declared star. Thirty-two independent weighted order censuses agree. This is not an unrestricted global CNOT optimum.

The multi-target extension builds shared Held-Karp tables over all compatible subsets at each directed star, then exactly partitions the fused phase population into closed identity-output groups. The optimum is over that restricted partition family; every selected group independently replays. Three compatible cubic phases require cost eight rather than twelve independent CNOTs, and 24 independent exhaustive pivot assignment and order censuses agree. Missing directed-star support is reported as infeasible rather than inventing connectivity.

Both native cubic and pair-auxiliary normalized Boolean objectives now expand exactly under x=(I-Z)/2, with common eighth-unit Pauli coefficients and explicit scalar offset. A denominator-eight coefficient c corresponds to Rz angle gamma*c/4 for cost evolution; every basis state in both respective small encodings independently matches its exact Boolean energy. Native degree-three and auxiliary degree-two phase supports are distinguished. Equality after minimizing auxiliaries is not full quantum-unitary equivalence across enlarged state spaces.

### Exact public classical reference and subspace resource admission

The public exhaustive classical referee previously summed binary64 welfare during enumeration, so the exact 1e16+1 assignment lost to the first rounded 1e16 tie. It now ranks exact dyadic units, returning exact optimum and top-K units alongside finite rounded displays. The iterative enumeration has a bounded work cap and a bounded min-heap instead of storing every feasible welfare; incomplete work cannot claim an optimum. Sixty independent exact permutation censuses verify ranking, ties and cardinality across signed and cancellation-heavy coefficients, alongside 35 focused optimizer/QPU regression passes. The existing exact benchmark reference remains unchanged.

Direct subspace builds previously admitted NaN/fractional/infinite dimension caps, potentially bypassing termination and truncating typed basis arrays. Reproduced before the fix. The public builder now rejects nonpositive/noninteger/unsafe cap values, clamps valid requests to the supported hard dimension ceiling, and retains the separate finite integer memory-budget check. Two targeted tests preserve normal exact-cap and memory fallback semantics.

The end-to-end benchmark now distinguishes local simulator executions from declared QPU execution, requires a matching scope policy and excluded phase population, and supports descriptive matched trials without claiming IID confidence inference. Actual local bridge timing and exact classical references were exercised on 12 seeded instances, three trials each: 36/36 hits in both arms, with 36 simulator calls and zero hardware calls. The independently frozen exact targets, measured local monotonic interval coverage and scope assertions are reproduced; no hardware or statistical speedup claim is made.

The strict large-WDP R17 timing assertion intermittently failed after a long ordinary suite (366 three seed ratios 1.269/1.326/1.374) with no flow-engine source changes; an immediate independent isolated strict run on the same SHA passed 3/3 (large ratio 1.003, CI [.955,1.043]). A candidate scratch-array layout was tested against the existing typed-ring implementation in three direct matched A/B trials; intervals all included one, so no speculative solver performance change was committed. The full runner now executes the long isolated timing lanes before the large ordinary correctness population, preserving each test exactly once, all assertions, the original thresholds and failure propagation. This is measurement-order isolation, not a waiver or a speedup claim.

### Exact-centered constrained assignment spectrum (production opt-in)

A sum of representable binary64 coefficients may lose a genuine assignment gap before the phase separator is built. For example, feasible welfare `10^16 + 1` and `10^16` display identically, yet exact dyadic accumulation separates them. `objectivePrecision: 'exact-centered'` (scheduler: `subspaceObjectivePrecision`) now enumerates bounded legal states with exact dyadic energies, normalizes the difference from the exact minimum by the exact span, and rounds only the final phase coefficients. Shots-best ranks actually sampled states by exact energy, not by rounded display values. Both synchronous and asynchronous QAOA/annealing use the same declared spectrum. Exact selected/optimal welfare numerators use units of 2^-1074 and remain distinct from rounded display and expected welfare. Distinct phase levels that still collide after binary64 normalization are explicitly counted; this is not an assertion of exact physical phase synthesis. The legacy path remains default. Exact work and dimension are bounded and no implicit fallback to legacy phases is permitted when this mode is explicitly requested. No hardware advantage follows from this numerical correction.

### Complete compact fiber census and disconnected annealing

A production eligibility mask with two tasks and three agents produced three legal basis states, yet singleton fibers consumed both endpoints of interval buffers allocated with only `dimension` entries. The old kernel yielded the truncated `[0,1,1]` representation instead of `[1,3]` for a real two-state fiber. Such an omitted edge changes the implemented Hamiltonian. Singleton fibers have identity evolution, so only intervals containing at least two states are now stored; the full `order` permutation is preserved and interval length is at most the basis dimension. An independent pairwise census covers all 576 small 2×3 and 3×3 eligibility masks; the explicit path fixture transfers a basis amplitude across both edges. A three-task cyclic mask has two legal states but no move/swap edge. Exact-centered annealing now has a declared unit diagonal scale in that zero-width case; both solvers retain probability 1/2 per state and recover the physical mean energy. Uniform initialization is not generally a mixer ground state on an irregular masked graph, and no adiabatic guarantee is implied. The explicit exact-centered local scheduler option also applies to direct single-task scheduling, including beyond the fullspace qubit limit, with the same admission bound.

### Online entanglement dispatch under matched generation tapes

[arXiv:2612.12435v1](https://arxiv.org/html/2612.12435v1), §§2–4, Eq. (2), and §5.1 motivate a bounded discrete-event reference. The compiled DAG, exclusive resources, compatible physical link sets and packet release dependency are frozen. Each pair is generated, heralded, held until strict expiry or consumed atomically with the other required live pairs, and its link stays occupied through the specified release operation. FCFS and critical-path-minus-predicted-holding policies use the same readiness window and deterministic tie-breaking; no future herald times enter their decision features. Generation tapes are keyed by scenario, demand, link and cycle, so changing request order cannot change a matching physical event's draw. A separate keyed binary64 geometric sampler provides simulation inputs, not hardware calibration. A paired cohort retains incomplete/deadlocked/budget-exhausted trajectories; all-cohort means are reported only if every pair completes. Deadline outcomes distinguish unresolved runs. A three-operation fixture yields 17 versus 13 simulated ticks under identical tapes, not a hardware advantage claim. An independent unit-step replay cross-checks event jumps, expiry counts and pair ages on 80 seeded small scenarios. The reference does not train or reproduce the paper's RL agent nor establish its reported speedup.

### Exact uniform-state ground and connectivity certificate

The compact fibers supply integer weighted degrees without materializing dense adjacency. A normalized uniform state is an eigenstate of the sum adjacency exactly when its degree variance vanishes, with squared residual `(d Σ degree² − (Σ degree)²)/d²`. Equality of each group's degrees is checked separately. For the irregular three-state path the squared residual is exactly 2/9; even a connected feasible graph need not have uniform adjacency ground state. Union-find over fiber members gives the positive graph Laplacian ground-space multiplicity (one per connected component). In a connected graph with d≥2, Cauchy–Schwarz along simple paths of length at most d−1 gives the conservative lower bound `2/(d−1)²` on the Laplacian gap, not the exact gap or a full interpolation gap. In 293 nonempty small masked bases, separate dense NumPy spectra agree with the residual, ground-state classification, component multiplicity and gap lower bound.

### Opt-in feasible graph Laplacian QAOA and annealing

[arXiv:2609.18209v1](https://arxiv.org/html/2609.18209v1), Proposition III.7 and Remark III.9, distinguishes adjacency from a shifted graph Laplacian for independent-set reconfiguration. For the platform's assignment fibers, each clique has `L_k=kI−J`; its exponential fixes the uniform component and gives the orthogonal component phase `exp(−ikβ)`. The positive sum Laplacian therefore has uniform ground state even with unequal fiber sizes; uniqueness requires actual connectedness, which is not automatically inherited from the paper's MIS graph. `mixerHamiltonian: 'laplacian'` (scheduler `subspaceMixerHamiltonian`) now selects this mode in layer/multi QAOA and sync/async annealing, including actual Worker propagation via the same kernel, without implicit legacy fallback. The default adjacency trajectory is retained. Independent dense series for two- and four-state cliques cross-check phase and reversal, and 604,800-basis serial/sync Worker/async Worker amplitudes are bit-identical. Feasibility and variational comparison are tested, not hardware trainability or interpolated gap. Separately, the single-task scheduler's candidate list now excludes the actually sampled reservation even when it is not the modal state: legacy seed 2 and exact-centered seed 7 both previously reported their own selected agent as an alternative. Real candidate ordering and probability are preserved without invalid-index coercion.

### Matched initial-decision rollout with frozen holdout

The one-step planning idea in [arXiv:2612.12435v1](https://arxiv.org/html/2612.12435v1), §4.5 and §5.3, is independently implemented for a single initial causal decision: only actually offered actions may be forced, every fit action uses identical generation tapes and the same subsequent priority dispatch, and no action is selected if any fit candidate has incomplete outcomes. The selected initial action is frozen before held-out tapes are replayed, with disjoint scenario identities and raw tape digests. The finite two-link fixture selects A at 38 ticks versus priority B at 42 in fit; on a distinct held-out tape A loses 55 versus 50. That negative result is retained rather than retrospectively selecting B. The module is deliberately not a trained PPO agent or a full recurrent ADP procedure; it supplies descriptive paired evidence rather than a statistical or hardware advantage claim.

### Exact optical interconnect rate and communication-atom capacity

[arXiv:2612.41082v1](https://arxiv.org/html/2612.41082v1), §VII.2–3, Eq. 38–39, separates single shared-photon acceptance (once) from independent two-photon local preparation/detection factors (both). The exact rational ledger tracks all factors and rejects contradictory disjoint click probabilities; accepted qubit-return herald rate, total click rate, conditional accepted fraction and fidelity interval are separate. An optical memory can be free before its communication atom is reusable. In the declared deterministic periodic model, the resource period is the maximum of both optical sequence times, source interval, and integer ceiling of hold time divided by communication-atom capacity at each node. The paper's illustrative intrinsic 0.6748 / 508.3 ns is about 1.328 MHz, whereas a separate declared 10 µs hold with two atoms gives 134,960 accepted pairs/s even with ideal remaining optical factors. Fixed total atom allocation is solved exactly by monotone binary search over period; independent enumeration covers 693 small split budgets and 480 fixed-capacity fixtures. Both are resource-model predictions, not measured link throughput. The disconnected-basis unit phase-scale fix also now covers default binary64 and Laplacian annealing: a nonflat spectrum with zero mixing no longer throws, and probabilities remain unchanged.

### Exact collected-photon conditional Bell state ledger

For [arXiv:2612.41082v1](https://arxiv.org/html/2612.41082v1) Eq. 35–37, the accepted local empty and collected atom vectors are transformed to the +/- basis, kept as bounded Gaussian rationals, then combined as two coherent paths. Two balanced splitters contribute the correct per-port normalization. A complex residual coherence factor inside the unit disk captures declared mode overlap and residual phase; local return maps must be contractions. Per-port accepted mass and correct Bell mass are tracked, and weighted conditional fidelity is a ratio of summed masses, not the unweighted mean of port fidelities. A simple shared-plus leakage fixture gives port fidelities 1/3 and 1 but weighted fidelity 1/2; a nonideal symmetric empty-memory return with B0=-1/2 and t0=t1=1/2 gives local collection 1/4, empty return 5/8, shared-photon accepted mass 5/32 and weighted fidelity 9/10. No extra gate-acceptance factor is applied after optical collection. Two sets of 64 independent dense NumPy computations (ideal-empty and general transfer, the latter in the computational basis) agree within about 6e-17, excluding false clicks/decays; no detector click alone can verify qubit return. The common bounded-complex arithmetic accepts canonical integer strings to preserve exact chaining.

### Common phase mask versus irreversible optical mode loss

The finite exact spin-wave model inspired by [arXiv:2612.41082v1](https://arxiv.org/html/2612.41082v1), Eq. 28 and 34–36, projects each accepted branch onto a frozen collected mode. Written and readout norms, local contractions, a complete common unit-modulus phase mask, and a distinct compensation survival amplitude are enforced. Uncollected orthogonal-mode probability is kept separate from irreversible compensation loss. In the four-cell alternating-phase fixture, bare collection is zero despite unit local return; a matched common phase mask with survival amplitude 3/4 restores collection 9/16 and leaves irreversible loss 7/16. For orthogonal branch vectors Bessel's inequality limits their average collection by half the larger branch norm times readout norm and survival mass: branch-specific correction is not treated as one common optical pulse. Exact t0/t1 amplitudes are directly chained to the Bell-state ledger. A further 64 independent dense complex projections agree within 2e-18.

### Optical mode-to-link pipeline and exact probability interchange

The projected t0/t1 amplitudes, local empty return, detector-conditioned Bell masses and periodic resource ledger are now connected end-to-end for the declared single-shared-photon model. Bounded canonical integer strings prevent double rounding of the exact probabilities. Compensation duration is included precisely once in each photonic sequence and communication-atom hold; accepted source probability is multiplied only after the two-path calculation. Two corrected arms with collection 9/16 retain Bell fidelity 1 in the ideal-empty model and produce an operational 5.15 µs period with the stated atom budget. One uncorrected dark arm halves acceptance to 9/32 and reduces conditional fidelity to 1/2, while both dark arms cannot certify true Bell fidelity even if false detector clicks remain. Three end-to-end tests lock these distinctions.

### Robust finite optical operating-point selection

A complete declared scenario bank compares worst-case **operational** accepted herald rate subject to a lower bound on click-conditional Bell fidelity; it uses exact fraction comparisons and does not substitute intrinsic optical rate. Scenario identities and shared source/transmission/detector/communication-atom resources must agree across candidates, and a physical common phase command is frozen across uncertainty scenarios. Two masks that each attain unit collection in just one scenario are infeasible in the two-scenario fixture; a fixed third mask gives collection 1/4 in both and is chosen. Changing the mask based on hidden scenario, incomplete populations and unequal source resources fail admission. This is a descriptive robust finite model, not calibration or statistical evidence.

### Spectator-relative phase certificate for native three-qubit gates

[arXiv:2612.40177v1](https://arxiv.org/html/2612.40177v1), Eq. 9–22, reduces the resonant effective logical/auxiliary sector to a bright-state coupling. At π area the active logical block is the Householder reflection `I−2ggᵀ/||g||²`, with exact auxiliary return and six unaffected computational spectator states. Exact Q(√2) arithmetic certifies orthogonality, target equivalence and full eight-dimensional process overlap. The paper's positive equal couplings yield −X and positive CCH ratio yields −H. Those are opposite signs relative to spectators: a global π phase cannot correct them; an explicit CZ on the control pair does, with its extra gate counted. A phase-sensitive superposition distinguishes the mismatch (fidelity zero, process entanglement fidelity 1/4). Negative relative coupling choices can realize X or H directly in this abstract effective model. The corrected scope is necessary, not a claim that the paper's full physical pulse implementation is wrong or that its local correction is free.

### Leakage-aware effective auxiliary-gate perturbation ledger

The detuned bright/auxiliary two-level exponential separates worst-input leakage, mean computational acceptance, unconditional Choi fidelity and conditional Choi fidelity against the ideal reflection. A half-area pulse leaks the complete bright input while the eight-state mean acceptance is 7/8; the unnormalized Choi overlap is 49/64. Exact rational pulse-area and detuning give a Duhamel operator norm bound using π < 355/113, hence a directed worst-input leakage bound and pure-input fidelity lower bound, conditional on the declared effective Hamiltonian. Against 64 independently exponentiated SciPy matrices, analytic amplitude and leakage differ by at most about 1.2e-15, and all norm errors respect the directed bound within oracle roundoff. The previous full-map target certificate remains separate; good agreement with an ideal **incorrectly signed** reflection is not fidelity to the intended controlled gate. No physical rotating-wave or dissipation validation is claimed.

### Exact asymmetric asynchronous Bell renewal and fidelity-qualified windows

[arXiv:2609.21961v2](https://arxiv.org/html/2609.21961v2), Eq. 1–3, starts a memory window only after a known first herald. The exact renewal ledger distinguishes same-attempt completions, each one-first branch, independent second-herald attempts, raw unheralded interaction risk, readout and reset time. Both the paper's exponent-j conditional retention and a declared failed-attempt-only variant are explicit. Memory fidelity is a model value conditioned on observed delay, not an independently measured pair fidelity. With second-link herald 0.2 and retention 0.8, three wait attempts yield 0.488 completed and qualified after first herald; four yield 0.5904 completed, mean still above 0.75, but fourth-delay fidelity 0.7048 fails the threshold and qualified mass remains 0.488. Maximizing operational quality-qualified yield selects 3/3 windows; average-only admission selects 4/4. Exact prefix search is independently compared to full replay on 12 asymmetric fixtures and two criteria, and an external exact Bernoulli history enumeration agrees on 64 small parameter sets. A herald or average alone cannot certify every delay class.

### Exact primitive full-space objective and isolated energy cache

The opt-in `fullspaceObjectivePrecision: 'exact-primitive-centered'` computes all declared primitive welfare and penalty terms in exact dyadic units, including eligibility only for the declared hardware-style objective. Its bounded state census gives an exact hard-feasible reference distinct from the soft-penalty ground state. The original full-space seed-0 shots-best path selected [0,1] because both valid energies round to −10^16; exact ranks select [1,0] whose welfare is 10^16+1 even when binary64 centered phases still collide at 0.5. Such collisions are explicitly counted, not claimed to be resolved by a physical cost separator. A second fixture with endpoints ±MAX_VALUE has an unrepresentable binary64 span, but finite exact normalization [0.5,0,1,0.5]. An independent bitstring loop cross-checks both primitive objectives on 64 masked/coupled cases; exact solver evidence binds the spectrum and actual simulator parameters. The primitive arithmetic is not the exported rounded polynomial, so legacy bound hardware circuit export is refused. The production default remains unchanged. A separate reproduced bug allowed callers to mutate the `computeEnergies` cached public array and metadata or detach its buffer, thereby corrupting later genuine solver results. The trusted private spectrum is now isolated; unchanged public snapshots retain identity and corrupted ones renew, while the solver avoids full-spectrum publication/scans.

### Exact QUBO-to-Ising polynomial compilation audit

The assignment primitive Hamiltonian is lowered symbolically with QUBO coefficients in 2^-1074 units and Ising coefficients in 2^-1076 units, preserving division by four even at the binary64 subnormal boundary. The emitted exact polynomials satisfy pointwise equality; independently computed exact primitive bitstrings verify both forms across 40 masked/coupled fixtures. The actual binary64 QUBO and Ising exports are separate audited objects. Exact coefficient L1 bounds, bounded actual maximum state error, primitive versus rounded ground sets, hard-feasibility of actual minima and a strict-gap sufficient containment condition are reported. A real numerical counterexample uses a single weight equal to Number.MIN_VALUE: QUBO retains −1 unit while ordinary Ising conversion rounds both h and offset to zero, adding a spurious infeasible ground state. Exact Ising has h=2 and offset=−2 quarter-units. Another −10^16−1 coefficient loses one unit of value in floating compilation. Symbolic proof remains available even when the ordinary export exceeds finite binary64 range. No physical programming accuracy is asserted.

### Bound Qiskit export now certifies actual relative cost phases

Matching a problem digest and raw normalization span alone is not enough: the subnormal example above previously generated an empty ordinary Ising phase circuit despite a nonzero trained phase. The provenance-bound Qiskit export now verifies, for each basis state and each actual gamma layer, the exact dyadic difference between the binary64 simulator phase and the actual emitted RZ/RZZ angle arithmetic, subtracting a global anchor per layer. Their maxima sum into a telescoping upper bound on relative logical cost-unitary discrepancy; the explicit bound threshold is 1e-9 radians, with a bounded state/work admission. The pathological subnormal case gives a full 1-radian mismatch at gamma=1 and is rejected. A normal case passes and the generated Python header includes its audit. Unbound experimental exports are not represented as certified. This tests intended logical phase arithmetic, not quantum hardware execution or calibration. Broad existing Qiskit exports and budgeted QAOA regression tests also pass.

### Exact normalized Ising plan and explicit certified logical Python export

The separate exact-primitive QAOA export path binds the source, simulator circuit digest, layout and exact unrounded spectrum. It divides the symbolic quarter-unit Ising coefficients by the **exact** primitive energy span before rounding normalized coefficients to binary64. The same bounded relative phase audit must then pass; the old bound export continues to reject exact-primitive evidence rather than silently substituting the ordinary polynomial. The one-bit minimum-subnormal example now emits h=0.5 at zero relative phase error, whereas conventional raw Ising rounding erases the term. The ±MAX_VALUE finite endpoint example emits ±0.25 even though the raw span exceeds binary64 range. Changed angles/problem or legacy-filtered objective are refused. Actual generated exact-plan Python gates were recorded and independently replayed for the wide-spectrum multi-angle state, agreeing up to global phase. This certifies intended logical phases, not actual quantum hardware execution. Public state-vector boundary hardening also fixes independently reproduced 32-qubit bitshift wrap to dimension 1, out-of-range basis yielding zero norm, and short phase array poisoning amplitudes with NaN. Malformed public gates reject before mutation; trusted admitted solver cost phases preserve the hot kernel. Finite annealing tau with zero timestep or overflowed phase is rejected, not silently repaired.

### Exact control-free harmonic coupler and separate nonlinear idle evidence

[arXiv:2612.41267v1](https://arxiv.org/html/2612.41267v1), Eq. 1–8 gives the branch-current weighted mutual inductance and Schur complement after eliminating the control-free coupler. The finite exact rational calculation enforces positive definiteness, yields angular frequency squares and exchange magnitude fourth power (so threshold comparison does not need rounded square roots), and verifies exact destructive cancellation of weighted mutuals. A fixture gives effective L=[[7/4,1/4],[1/4,7/4]], det=3 and |g|⁴=1/112896; 64 independent 3×3 NumPy Schur complements agree within 9e-16. Harmonic zero does not establish nonlinear ZZ suppression. An idle admission gate therefore requires a separately declared residual ZZ interval tied to the identical harmonic bias digest; no evidence, mismatched context or out-of-budget ZZ does not pass. A declared simulated/calibration interval is not certification of device hardware.

The interval extension provides a conservative all-settings harmonic idle bound for positive branch-inductance intervals. Weighted mutual extrema occur at the finite corners of the positive-denominator linear-fractional weights; correlated quantities in the subsequent Schur complement are bounded independently. A positive determinant lower bound certifies the whole declared interval. Substituting the exact frequency squares gives |g|⁴=M_eff⁴/(16 Δ² C_A C_B L_Aeff L_Beff), enabling directed rational upper bounds without roots. Central exact cancellation with uncertain branch mutuals does not certify zero throughout the interval; inconclusive positive definiteness is not a claim of physical instability. Exact point calculations at 64 finite corner/midpoint settings are enclosed. Nonlinear ZZ remains a separate requirement.

### Global annealing discretization budget (2026-12-29)

The exact ideal-operator admission gate follows commutator bounds for product
formulas ([Childs et al., arXiv:1912.08854v3](https://arxiv.org/abs/1912.08854v3))
and the methodological warning that discretization can change dynamics
([Patnaik et al., arXiv:2612.40866v1](https://arxiv.org/abs/2612.40866v1)).
For the production right-endpoint affine path, exact rational arithmetic bounds
the time-sampling term, the aggregate mixer/cost commutator and the ordered
mixer-pair splitting errors over **all** steps. The bound is generally O(1/S),
not a fourfold global improvement on doubling S. Hypercube X terms commute;
masked subspace clique groups need not. Cost centering removes only a scalar
phase. The optional `anneal.maxTrotterOperatorError` gate uses the actual
normalized basis spectrum, model digest and specified tau/steps, rejects an
unmet budget before evolving, and reports a sufficient step count. A 48-case
independent dense SciPy DOP853 integration/product-exponential check found no
violation. This is an ideal continuous-path discretization certificate, not
a certificate of floating-point kernel rounding, adiabatic ground-state
preparation, or hardware advantage.

### Quasi-degenerate effective-Hamiltonian certificate (2026-12-29)

[Rose and Pattanayak, arXiv:2612.41250v1](https://arxiv.org/abs/2612.41250v1),
Appendix A, Eqs. 20–21, motivates a bounded exact real-symmetric Van Vleck
reference. It generates the dressed basis and reduced Hamiltonian through a
declared order, independently replays both formal orthogonality and block
equations, and rejects a zero target/external bare separation. At a declared
coupling scale, the full-model residual and Gram defect yield a rigorous
squared distance bound from each reduced eigenvalue to **some** full
eigenvalue when the Gram lower bound is positive. This establishes neither
one-to-one eigenvalue matching nor convergence of the series. The optional
ideal evolution time uses the Duhamel intertwiner and explicitly accounts
for bare-versus-dressed basis mismatch, taking the tighter of direct and
dressed transport bounds. Exact two-level series and matched three-level
resonance are tested. Independent SciPy checks on 48 spectra supported every
admitted proximity bound (36 admitted, 12 declined); another 48 dense unitary
comparisons found no transport-bound violation. There is no hardware or
nonperturbative accuracy claim outside these declared finite models.

The same finite reference now optionally constructs exact entrywise Padé
candidates from the formal coefficients, in the spirit of the resummation
discussion in [arXiv:2612.41250v1](https://arxiv.org/abs/2612.41250v1).
Every rational coefficient identity is replayed, rank-deficient denominator
systems reduce degree explicitly, and poles or integer-budget exhaustion
reject the candidate without discarding the verified Taylor baseline.
Candidate Gram, full-model residual, and transport bounds are recomputed
rather than inferred from the formal fit. In 48 independent SciPy checks,
22 candidates tightened the eigenvalue proximity bound, 15 did not, 8 had
no positive Gram lower bound, and 3 exceeded the fixed rational budget.
This is a matched finite arithmetic comparison, not evidence of universal
Padé improvement or series convergence.

### Short-time Ising matching and sampling reference (2026-12-29)

[Kang and Huh, arXiv:2612.40968v1](https://arxiv.org/abs/2612.40968v1),
Eqs. 1–4 and Theorem 2, motivate two separate bounded references. For an
explicit finite XX graph, exact weighted XOR propagation independently checks
the first possible Taylor coefficient against a perfect-matching recursion
(permanent for balanced bipartite graphs, hafnian otherwise), including
destructive signed cancellation. A unitary Taylor remainder yields rigorous
finite target-probability and window-mass intervals. The finite rescaling
explicitly omits the Gaussian damping factor; it is not the paper's
ensemble result. A separate rational squared-inequality check evaluates the
Gaussian theorem's time premise at the worst requested window endpoint,
without asserting the input matrix is i.i.d. Gaussian or the guarantee is
simultaneous over every output. All 64 independently enumerated matchings
and SciPy dense unitary probability/window comparisons agreed. No hardness,
quantum advantage, or experimental claim is inferred.

An independent commuting-edge product uses local unitary Taylor remainders
and a telescoping product error bound, rather than treating truncated
factors as exactly unitary. The exact rational product supplies intersecting
target and complete-window probability intervals. In 64 matched dense
SciPy checks the edge-product interval was tighter in 42 cases and not
tighter in 22; the maximum joint target interval width was 9.9543e-11.
Neither approximation is assumed unconditionally superior.

The equal-size Wick moment and overlap reductions in Appendix D of
[arXiv:2612.40968v1](https://arxiv.org/html/2612.40968v1), particularly
Eqs. 237 and 253, motivate an unequal-size extension for an entire weighted
matching window. Exact symmetric covariance is computed by falling
factorials and Vandermonde reductions rather than enumerating all
submatrices. The diagonal-only independence assumption is retained as a
negative control: for a two-row bipartite example summing size-one and
size-two terms the mean is 6, variance 44, versus 28 if cross-size
covariance is discarded. Exact Paley–Zygmund and Cantelli bounds apply only
to the nonnegative Gaussian matching proxy, not actual quantum output mass.
The unequal-size extension agrees with 100 independent full Wick moment
enumerations and 110 explicit overlap-count covariance checks across both
permanent and hafnian families.

A distinct finite ensemble certificate uses the actual XX output probabilities,
rather than just the leading matching proxy. Motivated by the Gaussian
average calculations in [arXiv:2612.40968v1](https://arxiv.org/html/2612.40968v1),
it derives exact integer Fourier polynomials in (q=e^{-2t^2}) for event
means and shared-realization two-copy cross moments. XOR relative masks reduce
the four-sign sum to a bounded three-mask census. Directed 224-bit intervals
enclose the Gaussian characteristic value, then the exact signed polynomial.
The covariance retains the same random graph in both copies; independent
averaging would erase it. Conditional ensemble threshold bounds are computed
from the actual ideal event moments, without reporting hardware results or
a per-instance sampler. Independent full four-sign enumeration gives 108
exact polynomial checks over 36 graphs, and 40 high-precision mpmath checks
verify the exponential intervals (maximum width 3.6722e-66).

### Dual-waveguide atomic-cavity spectroscopy (2026-12-29)

[Teng, Li and Nie, arXiv:2612.41097v1](https://arxiv.org/html/2612.41097v1),
Eqs. 26–29, motivate an exact rational intracavity scattering reference on the
declared quarter-pi position grid. The probe Green function is evaluated
as a block-polynomial resolvent; this avoids division by singular cavity
eigenvector projectors at exceptional points, removes inactive feedback
sectors, and resolves the zero-detuning dark-mode transparency by the orders
of its numerator and denominator. The passive reflection and transmission
probabilities plus probability outside auxiliary ports are separately
reported. In the ideal zero-free-loss fixture, moving from quarter-wavelength
to half-wavelength displacement changes transparent response to full
reflection. Four tests and 64 independent SciPy dense bare-basis 5×5
inversions verify the model (maximum complex discrepancy 2.25e-15).
A non-Hermitian pole splitting does not certify a measured doublet or
perform a hardware calibration.

The finite detection planner selects a single setting, a single event and
a fixed decision threshold across the entire declared parameter bank.
Positive pairwise contrast is not sufficient if the signal probabilities
from one scenario overlap the reference probabilities from another. The
robust gap is the minimum signal probability minus the maximum reference
probability. A strict auxiliary-click floor precedes any conditional
contrast. Exact one-sided Hoeffding error admission distinguishes accepted
click counts from tracked input attempts, and never substitutes an attempted
photon budget. Of 24 independent SciPy setting/event-bank comparisons, three
had an admitted robust fixed threshold; 105 individual settings were
excluded by the detection floor. No experiment was performed.

Arbitrary rational intracavity phases are now admitted by rigorous angular
intervals. The inverse probe response is affine in a single sin² coordinate;
cos² is its exact complement. Exact quadratic extrema then enclose
reflection, transmission and pointwise passive leakage. The active dark
pole remains transparent for arbitrarily small nonzero coupling, whereas
the exactly inactive sector is evaluated by its finite resolvent. Forty-eight
independent 110-digit mpmath dense-basis inversions verified every interval
(maximum probability enclosure width about 1.114e-64).

### Distinguish ground-state optimization from fair sampling

[Hitomi and Ohzeki, arXiv:2610.29035v1](https://arxiv.org/html/2610.29035v1),
Sec. II and III, motivate a separate exact ground-manifold audit. The
frustrated ring family reconstructs every ground state in the four N mod 4
classes, independently replaying its exact energy; full independent
enumerations agree for every N from 5 through 16, including the contrasting
odd/even defect structure. The N=83 analytic reference has 166 states in 83
spin-reversal sectors and ground energy −163/2. A bounded generic Ising
census uses exact dyadic primitive coefficients. The QPU histogram adapter
reuses the platform provenance validation, preserves every occurrence
(including malformed, broken and excited reads), and does not consult
provider-reported energies. Ground hit, coverage, conditional state TV,
conditional sector TV and within-sector spin-flip imbalance are distinct.
In a synthetic six-state frustrated triangle, counts 95/1/1/1/1/1 have 100%
ground hit and full coverage, but state TV 47/60 despite zero conditional
energy-histogram TV. Optional iid conditional confidence bounds retain
finite-sample uncertainty; optimization admission remains distinct from
uniformity, and no real hardware or population uniformity is claimed.

A matched-model two-run fairness ledger retains the raw read budgets and
allocates a joint confidence failure probability across both runs. A
synthetic equal-1000-read comparison independently certifies higher
optimization hit rate and worse conditional state fairness in the second
run; absence of ground hits leaves conditional comparison unavailable.
Equal reads alone do not establish runtime or resource equality.

The Windows Node 22 verification of the preceding branch revision ran all
instrumented tests successfully (2,745 pass, one skip, zero failures), then
encountered an incomplete native V8 JSON report. No coverage threshold or
expected population was relaxed. A malformed artifact is reread within a
short bound; if collection still fails after successful tests, a single
complete rerun of the identical instrumented population uses a distinct
raw attempt directory. Failed tests, source-remapping errors and threshold
failures cannot use this recovery. The actual short-lived parallel process
also independently revealed an earlier worker lifecycle defect (15 workers
started but only 12 or 9 exit events in two of three runs). Keeping workers
referenced until their close/exit path finished produced 15/15 in all three
repeats and a native-coverage child-process regression. This is evidence of
a lifecycle risk, not proof it alone caused the Windows artifact failure.

### FT-QAOA companion package: finite syndrome and magic-state supply

The FT decoder now accounts for the actual size and earlier causal arrival
of the final partial syndrome window, including exact round-weighted
queued tails and a separate full-horizon drain witness. The prefix-only
estimate is not promoted into a full correction deadline. Sixty-four
independently scanned seeded partial-window schedules match the event
simulator.

The FT resource estimator rounds declared syndrome duration and mean factory
capacity upward over exact binary64 input rationals. A concrete boundary
case requires (1277018825594696704/1277018825594696625) mean factories and
therefore two, although the earlier floating-rate quotient rounded to one.
Mean production is not a finite inventory certificate. Motivated by
[Harvest, arXiv:2608.03315v1](https://arxiv.org/abs/2608.03315v1) and
[Price and Payoff, arXiv:2605.07983v1](https://arxiv.org/abs/2605.07983v1),
the deterministic finite supply ledger prices staggered factory clocks,
atomic demand, buffer overflow, zero initial inventory, propagated stalls,
and a common declared distillation error bound. Its complete finite bank
reports a footprint/time Pareto comparison, not a globally optimal physical
layout. A declared rotation-start burst trace illustrates mean-throughput
provisioning versus a finite readiness deadline, explicitly distinct from
gate-by-gate extraction and stochastic production. Sixty-four independent
unit-time event censuses match the exact schedule. The FT-QAOA package
passed all 101 tests, and resources/decoder report JSON and Markdown
regenerated byte-identically.

The exact finite-horizon stochastic factory reference specializes Section III-A
of [Price and Payoff, arXiv:2605.07983v1](https://arxiv.org/html/2605.07983v1)
to independent, fixed-duration, one-output attempts with a declared common
rational success probability. A bounded state law tracks inventory, the next
atomic demand and propagated stall; binomial attempt mass is conserved at
every tick. Censored and conditional completion means are reported separately,
not as an unbounded mean. Exact probability and delivered-state error gates
precede finite-bank minimum-footprint selection. Forty-eight exhaustive
attempt-bit censuses independently agree with the entire completion law.
The exp2 synthetic 90%-yield, two-state burst fixture gives on-time
probabilities 81/100 and 9963/10000 for one and two factories respectively;
only the latter passes the declared 95% target. These are model outcomes,
not measured factory yields, layout results or hardware acceleration.

[CoD, arXiv:2612.34430v1](https://arxiv.org/html/2612.34430v1), Eq. 10 and
Section 3.2, motivates a verifier that thresholds a digest-bound posterior
vector, independently replays the entire DEM and performs bounded local
small-flip repair. Deterministic Bernoulli support is enforced, even when an
estimated posterior conflicts. For stochastic columns H and joint columns
[H;L], rank([H;L])-rank(H) gives the exact affine logical ambiguity dimension
of a possible syndrome; zero syndrome residual alone does not prove logical
correctness. Sixty-four exhaustive small support censuses independently match
the possible syndrome, logical class count and verified candidate. The
optional exact XOR-convolution reference distinguishes candidate conditional
risk from optimal logical MAP risk. With competing syndrome-identical fault
probabilities 1/5 and 4/5, the rare logical class has conditional risk 16/17,
while the dominant class has risk 1/17; only the latter passes a 1/10 gate.
A risk bound under a declared model is not empirical logical error evidence.

CoD Appendix D.3 compares pure and guided decoders on identical committed
and deferred subsets. A finite frozen posterior bank now precomputes route
identity before heldout truth; unlisted syndromes defer. The matched
evaluation requires complete expected-shot counts, heldout/training
separation and freeze chronology. Invalid labels and abstentions remain
failures. It reports overall/commit/defer paired intervals with a common
Bonferroni confidence budget, and raw unadjusted McNemar p-values separately.
A 200-shot synthetic fixture yields 100 avoided calls and a paired success
difference of 1/4, without turning call counts into wall time or hardware
advantage. No branch exposure is represented by null statistics.

Production resource admission now also protects the direct single-task
engine. Previously 31 eligible agents exceeded the hard fullspace limit,
and a configured two-qubit limit was ignored for three direct candidates.
Default over-cap direct solves use all candidates in their feasible
one-excitation subspace; explicit fullspace exact-primitive / hardware-QUBO
requests fail closed when that resource cap is exceeded, with no partial
pool or silently changed explicit model. Both QAOA and annealing regressions
reproduce the earlier failure and pass with the complete feasible basis.

Batch subspace admission also uses the smaller of the unrestricted
permutation bound P(n,k) and the product of row eligibility degrees, after
injective priority matching and the base-n tuple-key representation bound.
Neither is claimed to be an exact dimension; the built model is checked
against the admitted upper bound. Sixty-four small graphs were independently
enumerated. Four specialized tasks with four mutually exclusive capable
agents previously required four separate one-state rounds; both sync and
async now admit one joint dimension-one round with all four assignments and
the same cap, without claiming globally optimal quantum hardware execution.

[LA-CNN, arXiv:2612.16311v1](https://arxiv.org/html/2612.16311v1), Section
IV.1, motivates an exact finite causal reference for overlapping stateless
windows. Exclusive contiguous cores own logical events only once; left and
right buffers are read-only. The final short tail may be merged into the
last core. Every window waits for its latest actual syndrome and delayed
herald, not merely its latest round index. Independent stateless workers may
process ready windows out of order, but the core-order logical XOR commit
waits for predecessor results. A declared discrete worker/resource ledger
accounts raw retained rows, copies in flight, result backlog and deadline
misses. Forty-eight independently scanned small timelines match every peak.
A held-out reference seam event is owned by exactly one core; two wrong
local core decisions can cancel at terminal XOR, so terminal parity alone
does not certify local correctness. These are finite declared-model
scheduling and parity checks, not trained LA-CNN or measured GPU latency.

Overlapping window errors need not be independent. The exact rational joint
categorical window parity law computes the full terminal logical word and
per-bit risk, alongside a counterfactual independent-window marginal proxy.
Two windows with each marginal error 1/10 have terminal error 0 when both
errors always coincide, 1/5 when they are exclusive, and 9/50 under
independence. Sixty-four independent enumerated integer-law controls verify
the terminal word mass, per-bit and any-logical-error probabilities.

The same LA-CNN paper Section II.3 compares delayed heralds with an exact
loss-time oracle. A bounded exact joint latent-scenario law now computes
Bayes risk for each causal cutoff by grouping only actually available
features, including their observed delivery times. A matched oracle arm
adds the unavailable loss-time label at that same cutoff, not future causal
measurements. Full declared oracle risk is reported separately. The nested
causal and oracle information refinements must not increase average Bayes
risk. If two equiprobable logical alternatives share every delayed herald
but differ in exact loss time, the causal risk remains 1/2 while the oracle
risk is zero; a report arriving at tick two can distinguish an absent report
at that time, not before. Forty-eight independently partitioned finite
integer models validate the causal and same-cutoff oracle risks. This is a
declared-model information bound, not empirical LER or a learned decoder.

[Price and Payoff, arXiv:2605.07983v1](https://arxiv.org/html/2605.07983v1),
Sec. III-B, distinguishes variable-duration cultivation restarts from a
fixed-depth distillation abort. The bounded exact staged factory law
accounts conditional stage successes, immediate reset on failure, independent
homogeneous units with start offsets, finite inventory and propagated serial
stalls. A common integer probability denominator accounts trajectories with
different numbers of early aborts and conserves mass; independent active
state, work and arithmetic caps prevent uncontrolled state-map growth. A
single-unit renewal mean is computed from exact expected attempt duration
divided by attempt success probability, separately from the finite deadline
law. Thirty-two exhaustive labelled-unit path censuses independently match.
With identical synthetic 1/4 attempt yield and three-tick successful time,
early-stage restart reduces mean accepted-output time from twelve to eight
ticks and raises five-tick on-time probability from 1/4 to 7/16. The exp2
common 40% chance constraint admits only early restart at the same declared
reserved footprint; these are synthetic model conditions, not experimentally
validated cultivation yield, fidelity, dynamically reclaimed footprint, or
physical performance.

Local simulated QPU timeouts previously did not constrain direct
`solveProblem` and late CPU work was only rejected by the bridge.
A real monotonic cooperative deadline now covers build, parallel handshake
and dispatch waits, serial enumeration/fiber checkpoints, and asynchronous
evolution; invalid timeouts fail before computation. A caller timeout
releases build workers rather than poisoning the structural-failure cache,
and a subsequent independent build executes successfully. Noncooperative
native allocation may still cross a deadline, but no late result is admitted.
A long local evolution rejects on the caller deadline, with no hardware call.

The canonical feasible-basis key no longer requires n^m to fit binary64
integers in highly specialized eligibility graphs. When the existing
dense base-n representation would overflow, a separately bounded exact
mixed-radix encoding uses each row's sorted eligible-agent digit rank.
Canonical assignment labels are unchanged; fixed-coordinate fiber keys
are grouped and sorted exactly. Product, cells, task count and fiber work
have independent caps. A 10-task/64-agent product and a paired
16-task/16-agent swap model reproduce every independently enumerated
assignment, energy and fiber, including shared-row collisions; canonical
cloned model provenance survives a product upper bound larger than the
actual cardinality. Twelve mutually specialized tasks among 100 agents
now fit one dimension-one round (nominal fullspace 1,200 qubits) rather
than splitting at the dense tuple-key representation limit. Ineligible
coupling cells are skipped without changing ordered eligible edge semantics.
This is a sparse classical feasible-basis representation and not
execution of 1,200 physical qubits or quantum computational advantage.

The exact feasible basis is the rectangular permanent of the eligibility
matrix. A bounded independently matched component/subset census counts only
complete injections, saturating counts at cap+1 per identical used-agent
set (which has identical continuations). Disconnected factors multiply
because their agent sets are disjoint. A complete matching witness ensures
remaining factors cannot be empty when a product is above the cap.
One hundred twenty-eight independent exhaustive small graphs validate
exact, above-cap and infeasible verdicts; state/work exhaustion never
supplies a count proof. When cheap eligibility-product and permutation
bounds are pessimistic the live scheduler expands its ordered priority
prefix only on completed exact census. Four tasks in two overlapping
capability groups have product bound 16 but exact cardinality four; the
same cap now admits all four jointly. The model preallocates at the
verified bound and checks actual cardinality against a completed proof.
The subspace admission report distinguishes exact census, bounds, actual
dimension, sparse key use and proof work.

The [Decoembedder paper](https://arxiv.org/html/2612.40045v1), Section 2.2,
motivates exact zero-cut hard-objective factorization. Capacity constraints
join tasks sharing any eligible agent; every nonzero potentially active
objective coupling joins both endpoint tasks. Same-task, same-agent,
ineligible and zero interactions vanish identically on hard assignments,
not by coefficient threshold. The disconnected Cartesian factors are
enumerated in exact binary64 units, composed, and independently replayed on
the original model. Twenty disjoint pairs have 2^20 global feasible
assignments yet fewer than 200 factor-search nodes; 64 independent small
signed coupled exhaustive controls verify both cardinality and optimum.
Default QPU and local round references use the completed additive proof
when available, with fallback enumeration sharing the same node/work
budget. A hidden dyadic objective gap remains exact through both connected
enumeration and disconnected factorization even when the display optimality
ratio rounds to one. These are strong classical hard-objective certificates;
the scheduler's scope remains solved-round-local, not a batch-global
quantum advantage claim.

A sparse legal basis is not necessarily connected under the repository's
legacy rectangular move-only mixer. Twelve tasks among 100 agents with
the first two sharing only agents 0 and 1 have two feasible states but
zero legal movement edges. Their nonflat costs leave the uniformly
initialized Born probabilities unchanged under the legacy mixer. The
explicit opt-in move-and-swap topology appends only occupied-pair
transpositions: the unordered occupied agent pair is invariant, so a
fiber is a singleton or a two-state swap, never an arbitrary move into
two vacancies. The exact dense/sparse key replay preserves all assignments.
Memory preallocation, sparse fiber work and separate rectangular swap
work bounds include the appended groups. The compact graph diagnostic
unions clique members without materializing all edges. This example
becomes connected by one swap, but a three-cycle eligibility fixture
remains disconnected even with pair swaps; no general controllability
claim is made. Actual 532,170-state Worker evolution with the appended
fibers is bit-identical to serial, and cloned async provenance preserves
the explicit topology.

A proven additive assignment factorization also allows an ideal
factorized QAOA reference. The global uniform basis factors, and each
factor uses its exact centered energy divided by the same GLOBAL
spectral span; independently normalized local costs would change the
circuit. The legacy global rectangular move-only convention does not
substitute local swaps into fully occupied factors, while the explicit
move-and-swap topology is correctly carried into each factor. Thirty-two
bounded full-state numerical comparisons and a combined-topology control
agree with the product law. Twenty two-state factors represent 1,048,576
joint feasible states using 40 factor amplitudes (abstract classical
state representation, not a physical device result). Each shot takes
one draw from every factor, and best selection uses the exact original
joint objective and empirical full-assignment count, not independently
selected factor maxima. Optional common-angle mean-energy descent has a
hard evaluation/work cap and reserves a final replay and the entire
joint shot budget before training. One-evaluation admission retains the
initial angles; optimized angles are directly replayed. The reference
does not sum factor-local CVaRs, assert bitwise floating equivalence to a dense
phase normalization, or demonstrate quantum advantage.

There is now an explicit production `scheduling.quantum.factorizedQaoa`
batch configuration. The strict mean/common-layer, shots-best,
exact-centered entry admits one priority-matched round against all live
eligible agents, with independent task, agent, factor-state, proof,
evaluation and joint-shot work budgets. A nonadditive connected graph,
unsupported objective or oversized complete agent universe is rejected
before reservation rather than silently using a different model or
truncating candidates. Both synchronous and asynchronous entry points
return the explicit factorized-subspace representation and solver-local
exact reference, analytic log-probability and actual joint read counts.
A production fixture with 40 tasks and 40 agents represents 2^20 feasible
joint basis states in 40 factor states, uses 16 true joint simulated reads
and performs at most four objective evaluations. All 40 reservations are
verified. This is a classical product-state simulation, not 1,600 physical
qubits, and no batch-global optimization or device advantage is claimed.

For nonadditive tail objectives, exact normalized binary64 Born weights
are converted to bounded rational masses and convolved at exact dyadic
energy labels. The resulting global lower-tail CVaR is not a sum of local
tails: two equal Bernoulli zero/one-energy factors at alpha=1/2 have
global CVaR 1/2 versus local-tail sum zero. Signed cutoff fractions and
explicit probability/bin/arithmetic work limits are retained; sixty-four
independent finite joint integer ledgers reproduce the tail calculation.
This certifies the declared numerical product distribution, not exact
physical amplitudes. The strict factorized production route now also accepts explicitly bounded
global CVaR, evaluated as an exact product-law convolution, not a sum of
local CVaRs. Each evaluation reserves its declared convolution-work cap
plus evolution work, and a common final replay and joint-shot budget.
Excess bins, rational bits or convolution work cause a strict failure rather
than an approximate tail. The report distinguishes global objective energy,
mean energy and convolution work. Independent SciPy 1.17 dense evolution
and full-distribution CVaR on 24 signed-cost fixtures (both mixer modes and
fixed or optimized angles) agreed to 3.33e-16 maximum probability error
and 2.22e-16 maximum mean/CVaR error. Run the optional independent check
with `node --import tsx scripts/factorized-qaoa-scipy.ts` in an environment
with SciPy installed. No device-level acceleration is inferred.

### Required CI timing lane deadline and order

GitHub run 52472410249 (Windows Node 22, SHA e6d6b6b) completed 496
correctness shards but killed R17 at the generic 45-second deadline, while
the measured reference spread caused its pre-existing independent-seed
retry protocol to continue. This was a process timeout, not a reported
parity assertion. The required R17 shard now runs first, with an explicit
bounded 180-second default; both other timing suites follow before ordinary
shards. Every selected file still runs, generic shard deadlines remain 45
seconds, explicit user deadlines are authoritative, and R17's actual
performance acceptance thresholds and retry policy are unchanged. Windows
and POSIX path tests verify exact file selection and deadline assignment.

### Aggregate factor construction and storage admission

The additive factor proof supplies every component's exact feasible basis
cardinality before any subspace is built. The factorized reference had
previously passed the full exact-cost and rectangular-swap construction
caps separately to every component, and checked the evolution/shot budget
only after model allocation. This could multiply a requested construction
cap by the number of factors. The shared exact-cost work estimator and
rectangular-swap work estimate are now summed before allocation; the
aggregate reserved Int32 backing entries (order and runs) are separately
bounded by `factorizedQaoa.maxFiberEntries`. Mandatory final replay,
shots and one optimization evaluation (when requested) must also fit
before model build. Each actual constructed cardinality and group count
must match the independent proof. The report distinguishes construction
work estimates and storage entries from the evolution/shot work ledger.
Twenty two-state factors require 360 exact-cost work units and 80 reserved
fiber entries: 359 or 79 respectively fails before allocation, while the
exact boundary preserves all 2^20 joint feasible states. Production
reservation tests verify the same aggregate contract.

### Exact joint target-probability objective

Common-angle product simulation can optimize the inclusive global welfare
target probability P(W >= L), not a sum of local target probabilities and
not a threshold phase separator. Its loss is one minus the exact rational
global hit probability. The report separates the ideal one-read
probability, compressed no-hit probability (1-p)^shots under independent
simulated reads, and the actual hit count. An explicit required target
rejects reservation when the finite shot budget produces no qualifying
assignment. The original mean and CVaR contracts remain unchanged.
The signed-cost SciPy reference includes 24 target cases and 24 CVaR
cases, with independent dense matrices and inclusive target census.
This is an ideal simulation and not a hardware acceleration claim.

### Mandatory isolated market timing regression

The restored cloud run passed the complete uninstrumented suite but the instrumented R13 market/batch-learning wall-clock smoke failed: the 60-batch path measured 3492 ms against its unchanged 3000 ms threshold. A separate uninstrumented run passed all 13 R13 tests with the original 2500/3000 ms thresholds. The full-test and coverage plans now explicitly isolate this existing R13 file; instrumented coverage still executes its 12 correctness cases and only the named wall-clock assertion is excluded from instrumentation after its mandatory isolated execution. Plan tests require the file and preserve all ordinary test paths. No test threshold, coverage threshold, security scan, or correctness assertion has been relaxed.

### Verified synthesis availability after lowering

The independent [Verified synthesis recovery study, arXiv:2610.06142v1](https://arxiv.org/abs/2610.06142), motivates keeping requested, invoked, produced, verified, and applied synthesis distinct. An explicit contiguous CNOT region is bound to its original descriptor, ordered logical coordinates, source and delivered operation IDs, whole supplied program digests and region digests. BigInt row replay verifies the original and lowered regions before invoking the requested exact-depth or directed elimination routine. The verifier rejects changed IDs, opaque operations in the span, changed ordered bindings, out-of-region wires and stale descriptor identity. A candidate is independently replayed and can be applied only to the anchored span if it improves depth then gate count, or replaces an illegal directed implementation; otherwise the original is retained. In the three-wire cancellation fixture all three synthesis methods improve depth 3 to 1, and 32 independently simulated three-wire truth-table instances agree. Five targeted new tests include zero-operation identity recovery, opaque context preservation, topology, exhaustion and non-improvement. The digest binds supplied artifacts, not an authenticated upstream mapping; this does not parse QASM, certify surrounding-program equivalence, or claim measured hardware speedup.

### Matching-consistent layout transitions and exact local routing

The matching and feedback-vertex-set characterization in [arXiv:2612.24816v1](https://arxiv.org/abs/2612.24816), §§2.3–3.3, was implemented for complete-occupancy fixed boundaries. Adjacency-only permutations are not valid parallel SWAP layers: they must be involutions, and each transposition must be a coupling edge. A claimed feedback vertex set is independently verified to leave a forest. Bounded complete matching-layer BFS minimizes depth then total SWAP count, finishing each depth level before claiming the secondary optimum. The square rotation is adjacent but needs three layers and three SWAPs, while two disjoint exchanges need one layer. Complete independent edge-subset enumeration agrees for all 48 square/path permutations. An actual separate token-flow SciPy/HiGHS binary MILP agrees on 24 depth-and-count optima, also proving 48 lower horizons infeasible; each returned witness is replayed. A trace verifier checks exact initial/final logical occupancy, fixed ordered logical gate layers, gate incidence and concurrent SWAP matchings; it rejects cycles, stale layouts, early gates and shared-site conflicts. No fused native gates, free initial layouts, or full-circuit depth optimality are assumed.

### Flagged erasure and coherent logical-CNOT channel admissibility

[arXiv:2612.26230v1](https://arxiv.org/abs/2612.26230), Eq. 1 and §§II–IV, inspires an exact ideal [[4,1,2]] syndrome/flag decoder. Distinct syndrome classes or stabilizer-equivalent errors are correctable; a logical relative Pauli is an explicit ambiguity witness. The four single-site erasure menus and four declared unflagged error patterns pass independent dense encoded-basis recovery. Every pair of erased sites has a logical ambiguity, and missed flags can make Z on the first versus second site indistinguishable while changing logical Z. This is not a verification of the paper's noisy extraction or feedback circuit.

The grouped Kraus terms of Eq. 3 are also checked as an exact rational completeness effect. The identity coefficient is p_I+4c_1+2(c_2+c_3+c_4+c_5), while the XX and ZZ coefficients are 2(c_2-c_5) and 2(c_3-c_4). Bell eigenvalues give necessary and sufficient trace-nonincreasing and trace-preserving conditions. Unit average trace by itself is insufficient: p_I=.98,c_2=.01 produces Bell eigenvalues 1.02 and .98 and is inadmissible. A partial list with positive deficit can have a CP completion, but the missing physical channel is not identified. An exact complex rank-one probe compares coherent groups with their Pauli twirl without renormalizing away missing trace. For p_I=.96,c_1=.01, input |01> and probe |10>, the grouped event is .04 versus twirled .02. Thirty-two independently built NumPy dense channels agree with the exact rational spectra and probe masses to 3.34e-16. No empirical CNOT error rates, hardware-level break-even, or full diamond distance are inferred.

### Exact finite independent-shot target admission

Matched-confidence accounting in [arXiv:2612.35380v1](https://arxiv.org/abs/2612.35380) motivates separating ideal target probability from observed samples and making the requested tolerance an explicit scheduling gate. The exact product-law target calculation now supports optional maxIdealMissProbability as a canonical rational. Before applying any assignment the scheduler checks that the represented independent Bernoulli miss probability (1-p)^N is at most the requested tolerance; insufficient or unresolved evidence rejects the batch and leaves all tasks pending. The configured fraction is frozen independently of caller mutations. Bounded rational exponentiation or outward-rounded dyadic exponentiation-by-squaring avoids logarithmic rounding and enormous exact powers. A separate monotone budget optimizer certifies both the first admissible shot count and the preceding failure; it refuses a minimality claim if interval precision cannot distinguish the boundary. For p=1/1,000,000,000 and maximum miss probability 1/20, the certified minimum is 2,995,732,273 shots, without materializing the power. Forty-eight independent exact integer powers enclose/check the dyadic results, and actual scheduler tests verify hard refusal, deep snapshots and certain-target admission. These are conditional ideal-product-law statements, not physical device confidence or claims about statistical independence of the deterministic numerical PRNG.

### Exact cross-block erasure propagation and conditional event budgets

Section III.4.1 of [arXiv:2612.26230v1](https://arxiv.org/abs/2612.26230) motivates checking the remote flag rather than correcting independent single-block syndromes blindly. The full eight-qubit integer replay first verifies that all four transversal CNOTs implement the logical CNOT, then examines every one-loss location immediately before a skipped physical gate or after an ideal gate. Both reset Kraus outcomes and all six ideal syndrome projections are replayed on all four logical matrix columns. With the partner flag, all 16 single-loss cases recover scalar multiples of the same logical CNOT; a fixed syndrome representative without the remote flag differs in four pre-gate locations. All 16 two-block postgate loss locations (one known site in each block) also recover exactly, including entangled logical input. Independent complex dense NumPy replay agrees on all 32 cases.

A separate probability ledger enumerates all 81 independent, exclusive categorical postgate outcomes of four physical CNOT pairs. It certifies 21 histories that have at most one erased site in either block; all other histories are conservatively charged to the failure upper bound, not assumed to fail. For equal control and target loss probabilities 1/200 per ideal pair, the exact conditional upper bound is 149/500000 (0.000298), versus the count-only at-least-two-fault bound 59203/100000000 (0.00059203). These claims require noiseless gates, ideal known flags, ideal refill, ideal syndrome and recovery, and independent declared pair events. They do not validate the paper's full measurement-free feedback circuit, simultaneous pre-gate losses, real-device threshold or measured logical error rates.

### Exact singular-support Kraus extraction and maximality certificate

The sequential positive-semidefinite subtraction in Appendix C of [arXiv:2612.26230v1](https://arxiv.org/abs/2612.26230) is implemented with exact bounded complex-rational arithmetic. For PSD A and nonzero candidate v, a positive coefficient exists only if v lies in range(A). When Ax=v is consistent, the maximum subtraction coefficient is 1/(v†x); the residual annihilates x and remains PSD. If v is outside the range, an exact null-vector with nonzero overlap with v proves that the coefficient must be zero. Hermitian PSD is checked before extraction and after each subtraction. Singular support, malformed Hermitian matrices and indefinite tomographic fits fail closed. The two-direction example gives coefficients 2/3 then 0, or 2 then 0 in reverse order, explicitly demonstrating that sequential extraction is not simultaneous SDP optimization. Thirty-two independent dense spectral/pseudoinverse fixtures (96 extraction steps) agree within 1.60e-14. The result certifies CP residual algebra, not trace preservation, experimental process tomography, or an optimal global decomposition.

A separate simultaneous primal/dual verifier supplies the missing stronger classical reference: for nonnegative coefficients, a PSD residual and PSD dual Y satisfying v_i†Yv_i>=w_i, the exact dual bound is Tr(chi Y). The gap is independently decomposed into the residual/dual trace product plus coefficient-weighted dual slacks, both nonnegative. A zero rational gap proves global optimality for the declared objective. For chi=diag(2,1), directions (1,1) and (1,0) with unit weights, the greedy order gives 2/3, while a feasible coefficient (0,2) and dual diag(1,0) certify global optimum 2 and an exact greedy gap 4/3. A negative primal residual or violated dual direction is rejected rather than reporting an approximate optimum.

### Phase-calibrated projection: quality rather than raw herald rate

[arXiv:2612.40595v1](https://arxiv.org/abs/2612.40595), §§4–5 and 8, compares coherent compute-mark-uncompute projection with ancilla-assisted destructive interference. An exact complex-rational ledger separates the raw ancilla success, conditional residual, orthogonal joint mass and qualified output cost. With true overlap alpha and applied beta, the leakage numerator is |alpha-beta|², and ancilla acceptance is (1-|alpha|²+|alpha-beta|²)/(2(1+|beta|²)). The qualified output gate rejects nonzero apparent success with no ideal orthogonal component, and compares matched declared per-attempt costs including amortized calibration cost. For alpha=1/2, matched beta=1/2 gives raw acceptance 3/10 and fidelity 1; wrong phase beta=-1/2 raises acceptance to 7/10 while leaving joint orthogonal mass 3/10 and leakage 4/7. A raw herald rate increase is therefore not a projection improvement. Thirty-two independently rotated two-branch NumPy states verify the ledger.

Two distinct raw ancilla calibration cohorts at phases 0 and pi/2 yield a simultaneous confidence box for the relative overlap using exact outward Hoeffding bounds via exp(-x) <= (1+x/32)^-32. The box is propagated to a conservative leakage upper bound and success lower bound, rather than treating point phase estimates as exact. For known calibration amplitude 1/2, 10,000 fresh outcomes per setting (zero counts 3000 and 5000) with radius 1/50 certify real overlap [9/20,11/20], imaginary overlap [-1/20,1/20], and leakage <=1/140 at the declared stable frame. A weak amplitude or too-short cohort cannot certify the same fidelity. These conditional confidence statements require independent trials within each raw setting and stable controlled preparations; no physical advantage or access from arbitrary unknown state copies is claimed.

The strong-signal confidence box was additionally checked on all 121 rational grid points inside the admitted rectangle; every actual conditional residual is below its certified upper bound and every raw acceptance exceeds the certified lower bound. Already-orthogonal inputs report that projection can be bypassed.

### 2026-12-30: paired penalty ablation and public job-shop certificate

The previous 24-case assignment benchmark remains reproducible with
`npm run bench:assignment-qubo-milp`; its strong and zero-penalty groups were
different draws and are not a paired effect. The separate
`npm run bench:assignment-qubo-paired` isolates penalty choice on 12 identical
base-instance pairs (fixed RNG, base digest, QAOA seed, 128 shots, depth 1,
256 evaluation cap and 10-second MILP cap). It retains the actual SciPy/HiGHS
incumbent and exact dyadic enumeration, reporting both feasible and infeasible
minima, their signed gap, and exact multiplicities at the soft optimum. This
is a controlled synthetic follow-up to the feasibility-driven penalty
scheduling question in [arXiv:2606.25117](https://arxiv.org/abs/2606.25117),
not a reproduction of its variational schedule or an advantage claim.

Actual paired run (SciPy 1.17.0): 24/24 independently proven soft optima.
Strong penalty: 12/12 instances have exclusively feasible soft optima.
Zero penalty: 10/12 have exclusively infeasible soft optima and 2/12 have
mixed feasible/infeasible ties. The MILP-returned zero-penalty incumbent was
infeasible in 11/12, illustrating why optimum multiplicity matters. Local
QAOA's selected assignments were feasible in 24/24; wall-clock costs are not
matched and no hardware-speedup claim follows. The old benchmark and its
descriptive results are retained.

The bounded classical disjunctive search in
`src/research/job-shop-exact-feasibility.ts` branches on overlapping
same-resource operation pairs and prunes only precedence-cycle or horizon
contradictions. A node cap returns unknown, not infeasible. The public
[Fisher–Thompson ft06 fixture](https://people.brunel.ac.uk/~mastjjb/jeb/orlib/files/jobshop1.txt)
has 36 operations: H=54 retains 798 time-indexed start choices after local
window propagation but exact search exhausts all 2,043 nodes; H=55 yields a
witness verified by the separate production schedule validator. Forty small
seeded instances agree with exhaustive integer-start enumeration. This is a
classical correctness reference, not a QPU result.

Shard selection now explicitly separates file matching from legacy name
filtering when both are supplied; the existing parenthesized single-selector
expression was already correct. Timeout, external signal and exit status are
classified in that order, and every non-passing classification fails the
aggregate. A targeted actual shard invocation verified only the selected
file and named test, with no changes to required CI thresholds.

#### Color-code lattice surgery: phase-aware routing of fixed paths

The new 30 December listing includes Chen, Herzog and Wille's
[arXiv:2612.45424v1](https://arxiv.org/html/2612.45424v1), §III-B/C.
`color-code-two-phase-routing.ts` implements their static-path distinction
between simultaneous occupancy of complete paths and successive parity
measurement segments. It checks the declared coupling edges, exclusive
data endpoints, interior auxiliary placement and reserved patches. Paths
sharing a vertex may coexist only in opposite phases; an auxiliary occupies
both phases. Triple occupancy cannot fit. A compressed domain retains one
representative per shared-vertex phase signature, and a bounded search
returns unknown if the candidate budget is exhausted. Independent occupancy
replay validates its witness. Two fixed paths sharing an edge on a degree-three
graph fit two phases instead of two separate coarse layers (four phases).
Sixty-four seeded examples agree with independent uncompressed enumeration.
The model assumes declared feasible color-code parity boundaries; it does not
establish logical-channel fidelity, full movable routing or a physical speedup.

#### QEDO: exact incomplete-search audit mass

Dentelski's [arXiv:2612.45429v1](https://arxiv.org/html/2612.45429v1)
Eq. (3) establishes that a binary logical failure can be marked with
expected joint mass equal to the smaller of the two found class masses,
provided the search does not see the actual fault. The module
`decoder-found-mass-audit.ts` recomputes those masses over the declared
independent categorical groups in exact rational arithmetic: choose exactly
one outcome per group, XOR syndrome and logical effects, reject duplicates
and wrong-syndrome configurations. A stable model/plan digest identifies
the frozen found sets; the threshold is capped at one. Summing the smaller
mass over the searched syndromes bounds the coset-MAP risk from below even
with incomplete search. In a two-group example complete search gives 3/8,
while a partial found set gives 3/16 and a failure-mark threshold of 3/4.
Forty-eight seeded 27-state categorical examples agree with independent
integer enumeration for both full and incomplete sets. This is the
model-population bound and threshold, not a finite-shot confidence result,
an actual Stim circuit simulation, or the full QEDO multi-logical audit.

Independent ft06 cross-check: the optional
`npm run bench:job-shop-ft06-milp` constructs a separate unpruned time-indexed
MILP (SciPy 1.17.0/HiGHS). Actual solver status 2 (infeasible) at H=54,
1,783 binary variables/390 constraints; status 0 at H=55, 1,819 variables/
396 constraints. Its independently produced 36-start witness passes the
production TypeScript schedule validator at 55 and fails at 54. Neither
this classical solver nor the bounded disjunctive reference is a quantum
performance claim.

#### Twisted-ring first-harmonic angular compiler

The 30 December listing [arXiv:2612.45580v1](https://arxiv.org/html/2612.45580v1)
gives a frustrated ring with exactly 2n valid n-qubit words and a closed-form
linear phase readout. The new `twisted-ring-encoding.ts` implements the exact
discrete encoding/decoding and unsatisfied-bond count; all valid single-bit
neighbors comprise the cycle, not an unconstrained transverse-field walk.
The compiler covers first-harmonic fields and complex inter-register
couplers, not arbitrary single-angle cost tables. The stored ring term
is separate from rounded cost terms. Analytic codeword equality is tested
numerically, while the strict sufficient per-register margin
(4J_p-2C_a>0) is certified in exact binary64 units of the actual stored
coefficients. This conservative condition avoids claiming the analytic
any-positive-penalty result for rounded coefficients. Exhaustive checks for
n=3…9 and all 64 valid two-register angle pairs, plus all 256 raw states for
the n=4 example, pass. No fabricated circuit-depth improvement or quantum
hardware claim; a resource comparison must use the same logical mixer.

#### Heterogeneous magic-state distillation

[arXiv:2612.45627v1](https://arxiv.org/html/2612.45627v1) supplies a sharp
acceptance-only bound for punctured Reed–Muller protocols under independent
phase errors bounded by 1/2. `heterogeneous-rm-distillation.ts` wraps the
existing certified categorical triorthogonal convolution for individually
calibrated RM15 inputs, preserving the true minimum input error rather than
inventing a common rate. Formula (7) is bounded outward with an exact dyadic
square-root floor and rational arithmetic; an acceptance lower confidence
endpoint may be passed, but a raw observed acceptance fraction is not
itself a confidence certificate. For a three-site logical triple with
error 1/10 each and other inputs perfect, acceptance is 73/100 and
conditional output error 1/730. A single 27/100 bad input gives the same
acceptance but zero conditional error, establishing that pass rates do not
identify the output error. Fourteen 1/100 inputs and one 1/100,000,000 input
produce a state worse than the cleanest by more than 2,000-fold. Six full
2^15 weighted enumerations independently agree with the exact convolution;
24 seeded heterogeneous examples obey the outward acceptance bound.
This cannot certify correlated errors, arbitrary Clifford faults or device
independence.

#### Joint-error Knill–Laflamme certificates

Bao, Ferko and March's [arXiv:2612.45463v1](https://arxiv.org/html/2612.45463v1)
Eq. (1) requires all products between old and new errors to pass together.
`knill-laflamme-pauli-span.ts` verifies the full Gaussian-rational coherent
Pauli expansion on a declared signed independent stabilizer basis.
Anticommuting terms project to zero; commuting terms reduce under actual
signed stabilizers, with each remaining logical coset summed coherently.
Only a scalar survives for every pair. A repetition code corrects X on
qubit 1 and XX on qubits 2,3 separately, but fails their cross term (logical
XXX). A coherent ZI-IZ cancels on the +ZZ code and not on the -ZZ code;
splitting it into separate errors would change the problem. Eighty seeded
small coherent error sets match an independent dense complex matrix-column
oracle. Work exhaustion is unknown, not certification. The result certifies
a specified exact span on a stabilizer code, not optimal code discovery or
general arbitrary dense errors.

#### Fixed-population one-sided decoder audit confidence

The new `decoder-audit-confidence.ts` extends the QEDO lower-bound audit for
a declared fixed IID simulated-fault population with a frozen search plan.
Conditional on the number of failures, the unmarked count is binomial.
The one-sided Clopper–Pearson upper endpoint is enclosed from above by
exact integer binomial-tail inversion on a dyadic grid; no failure samples,
or all unmarked failures, give only the trivial 100% ceiling. When all 300
observed failures are marked, alpha=0.05 yields an upper headroom of about
0.994%. Fifty-five small finite-binomial cases cross-check both adjacent
grid points. Caller-supplied counts alone cannot verify frozen-plan
execution, independence or actual device behavior.

#### Perfect-readout path communication and protected crossing

In [arXiv:2612.45418v1](https://arxiv.org/html/2612.45418v1) §IV.3,
the parity of a fully measured path gives its endpoint sign but a
spanning measured path can destroy the protected correlation.
`measured-path-communication.ts` verifies exact cycle parity consistency,
constructs measured path witnesses, chooses a GF(2) basis of requested
endpoint parity rows, and replays all dependent queries from those basis
bits. Disconnected queries remain unavailable. It separately identifies
a measured path joining the declared protected boundaries; fewer message
bits do not certify preserved entanglement. Sixty-four seeded finite graphs
cross-check the basis size by exhaustive spin-output cardinality.
This is an exact finite known-graph parity-query protocol, not a claim
about Bell fidelity, physical noise or asymptotic percolation scaling.

#### Named-shard execution evidence

Node 24 can report one green synthetic file wrapper when an explicit
test-name pattern matches no test. The targeted-run reporter reads the
documented actual entry-file `test:summary` event, not the cumulative
text/count. No-match shards are reported separately, and zero actually
passing selected tests or missing/ambiguous execution evidence now fails
closed. Ordinary unfiltered CI continues on its unchanged execution path.

The simulation-only frozen marker adds operational separation: clone and
digest the syndrome-only search and categorical probabilities before
revealing real simulated faults; later derive only the actual syndrome,
logical failure and found membership, and admit an independent uniform
positive-grid ticket by exact rational threshold comparison. Discrete
rounding is downward, so the mark frequency cannot exceed the continuous
threshold. In the three-event leakage negative control, two distinct A
faults each have probability 2/5 and the B sector has probability 1/5.
The decoder predicts B, and the fixed search retains one A plus B. The
expected mark is 1/5, whereas a search that illicitly selects the actual
fault each time could mark 2/5 (above the true optimal risk 1/5).
Mutating the caller's found list after freeze does not change membership.
At alpha=0.05, 58 fully marked failures still permit headroom above 5%;
59 suffice for a single setting. With 20 Bonferroni settings the analogous
boundary is 116/117. These assume independent fixed-population simulation.

#### QShell virtual decoder reservation and re-admission

[arXiv:2612.46409v1](https://arxiv.org/abs/2612.46409), §4.7 and §5.3,
motivates reserving fallback capacity even while inactive and rechecking
existing stream deadlines when sharing a service. The
`qshell-reservation-admission.ts` reference checks loaded slot identities,
code/distance/schema/endpoint compatibility, context isolation, ready tick,
per-FPGA aggregate LUT/BRAM/DSP/CPU resources, and all primary/fallback
reservations. It explicitly uses a conservative serial round-robin
model with one outstanding record and guaranteed minimum service-arrival
gap, so n simultaneous contexts of bounded service duration S require a
service gap of at least nS. Each gets worst-case queue (n−1)S and the strict
deadline includes ingress, queue, decoding, egress and any fallback
activation cutoff. A new context that meets its own deadline but takes
an incumbent to equality is rejected. Sixty-four independent event
simulations cross-check the declared waiting/throughput bounds. This is
a bounded admission reference, not an FPGA implementation or measured
hardware latency.

#### Projective QPE: qualify joint success and charge rejected attempts

[arXiv:2612.47138v1](https://arxiv.org/html/2612.47138v1) notes that
symmetry projection raises conditional ground-state overlap by rejecting
unproductive runs before expensive phase estimation; it does not raise
ideal unconditional ground-state probability. The exact
`projective-qpe-cost-ledger.ts` reference preserves a declared diagonal
eigenlevel population through commuting filters, charges preparation
and each reached prefix, and counts qualified target readout events,
not raw acceptance. Expected tick and physical-qubit-tick costs divide
the charged expected attempt cost by joint target success under declared
independent restarts. In a small example conditional target success rises
from 1/10 to 1/2 while joint probability stays 1/10 and expected ticks per
qualified result fall from 1,020 to 250. Reordering two commuting filters
changes expected attempt ticks from 24.7 to 17 without changing joint
target success. A lossy filter may give perfect conditional success and
still cost more than baseline. Sixty-four seeded finite ticket histories
independently enumerate each prefix/rejection and match exact cost and
target probabilities. No hardware resource claim or Hamiltonian simulation
is implied.

#### Staged entanglement buffer trace

[arXiv:2612.47008v1](https://arxiv.org/html/2612.47008v1) §II-C/III-B motivates
a separate background purification stage and capped FIFO final-stage
reservations. The ent-sched subproject now has a bounded trace verifier at
`ent-sched/src/net/staged-buffer-trace.ts`. It tracks physical expiry and
logical memory-role swaps, prohibits double reservation, preserves G during
background purification or admission wait, and charges final-stage locks
until completion. The count of unreserved G slots is kept separate from the
count actually eligible for consumption. Four deterministic regression
scenarios cover mid-background consumption, failure isolation, competing
final reservations/waiting consumption, expiry/identity and FIFO promotion
ordering. Outcomes are declared; the proof does not claim hardware fidelity,
latency or reimplementation of the paper's SeQUeNCe evaluation.

#### Parallel-ZZ synthesis duration and fidelity admission

[arXiv:2612.47042v1](https://arxiv.org/html/2612.47042v1) Appendix D.5/D.6
derives the constant-strength three-qubit echo optimum and local Pauli
compensation. `three-qubit-echo.ts` uses exact rational angles in units
of pi, computes the minimum from four sign-vector inequalities,
and constructs a nonnegative at-most-three-interval schedule. Optional
pi/2 lifts include explicit local Z and scalar quarter-turn corrections,
replayed on all eight computational states; global phase does not vanish
silently in a controlled context. Ninety-six seeded angles are checked
against a wider independent integer-lift enumeration and signed interval
replay. Time is expressed as JT/pi for the declared equal-coupling,
instantaneous-pulse model, not wall-clock hardware speed.

The paired `czzd-resource-comparison.ts` implements the strict sufficient
conditions in Eq. D.1, D.4 and D.5 for the *declared* universal parallel-ZZ
and serial compiler comparison, using exact fractions. The serial pair
infidelity must first be normalized to full-register infidelity (10/9
factor); time includes all nine local layers, and compilation operator
error is charged in the fidelity bound. Depolarization and correlated
within-layer Pauli noise have separate valid domains; independence across
operations is assumed. Sixty-four numerical formula cross-checks agree
with exact arithmetic. The eight-layer count alone proves neither faster
execution nor higher fidelity, and this module does not synthesize SU(8)
or claim measured gate performance.

Optional `npm run bench:three-qubit-echo-lp` independently solves the
four-duration linear program for 48 raw and 48 compensated angle triples
with SciPy 1.17.0/HiGHS. Actual 96/96 optima agree, maximum objective
difference 3.56e-15 and equality residual 1.23e-15. Raw/lifted angle replay
and the discrete lift enumeration remain separate certificates; this
numerical LP does not certify the full SU(8) synthesis.

The exact job-shop reference now also offers monotone makespan bisection
from a verified incumbent. A proven infeasible horizon raises its lower
bound; a verified feasible horizon replaces the incumbent; an exhausted
node or horizon-check budget preserves the best verified schedule and
remaining gap. Starting with a plain serialized ft06 schedule, the new
bounded optimizer proves and returns 55, while a one-node-budget run
retains a valid incumbent without making an optimality claim.


#### Structured QPU smoke and direct-placement obstruction

The default example retains its 3×5 workload, whose nonzero one-hot
couplings require a logical K5 for each task. A direct injective mapping
would require a physical K5. For example, the published
[D-Wave Pegasus coordinate edges](https://docs.dwavequantum.com/en/latest/ocean/api_ref_graphs/generated/dwave.graphs.pegasus_graph.html)
admit the four-coloring (orientation, (minor-offset + parallel-offset)
mod 2), so no native K5 exists. The new `--check-direct` path verifies
a declared actual working graph using bounded exhaustive physical clique
search and the original logical Ising nonzero edges; absence proves
impossibility, search exhaustion is unknown, and finding a K5 is only
necessary, never a complete placement proof. Forty-eight graph cases
agree with independent exhaustive subset enumeration. A synthetic
four-partite graph fails actual CLI preflight without a token or request.
Chains are outside this obstruction: the repository's existing
MinorEmbeddedDWaveBackend validates declared minor embeddings separately.

For a distinct protocol link smoke, `npm run example:qpu -- --link-smoke`
uses an independently verified 1×2 assignment with a nonzero one-hot
edge, the actual structured SAPI wire encoder and explicit graph
provenance. The offline path was executed with all credentials removed
and made no hardware request. Deliberate real execution additionally
requires `--live`, credentials and a two-variable working-edge target.
Missing edge, aliased and larger reused mappings fail closed. It is not
the old 3×5 benchmark or evidence of a real device run.

CZZD Lemma D.7's closed six-call, three-control multiplexed-Z sequence is
now executable as `three-control-multiplexed-z.ts`. Exact integer Walsh
coefficients and the sign walk 1,C,ABC,AB,1 replay all 16 computational
branches without target flips or lost phase. Ninety-six angle tables match
independent numerical phase products. The six native calls are reported
only when simultaneous target couplings are declared; the same template
would require ten serial target-pair calls, so a serial device cannot
inherit the native count. The recursive count implements Eq. (5.1) and
the explicit phase-correction charge, reproduces 8/48/223/950/3917 for
3–7 qubits, and verifies the paper's closed-form upper bound through 128
qubits using exact integers. It is a high-level construction/count
certificate, not a calibrated pulse program, total circuit depth or a
claim to have synthesized arbitrary SU(8).

#### Replayable CSS distance lower-bound trees

[Distcert, arXiv:2612.45820v1](https://arxiv.org/html/2612.45820v1)
§2.2 distinguishes a verified logical upper witness from a replayable
proof that no lower-weight nontrivial operator exists. The bounded
`css-proof-producer.ts` emits a preorder tree over included/excluded
qubits with explicit weight, odd-empty, disjoint odd-check packing and
trivial-completion closures, and complete single-bit/odd-check splits.
`css-proof-checker.ts` independently checks those rules using explicit
sets and boolean elimination, without calling the producer's BigInt
search or pruning code. The certificate digest binds check/stabilizer
matrices and cutoff. Incomplete, trailing, false-rule and wrong-model
proofs are rejected; budget exhaustion never reports a proof. Steane's
weight-two exclusion is checked and a weight-three logical witness is
found; 48 seeded small sectors agree with exhaustive support enumeration.
This is a small certificate-language subset, not a replication of
Distcert's performance or a formal proof assistant.

#### Multi-sector QEDO with overlapping search directions

Appendix A.1 of [arXiv:2612.45429v1](https://arxiv.org/html/2612.45429v1)
extends the binary audit to whole logical sectors, not independent
logical bits. `multi-sector-decoder-audit.ts` freezes one/two fixed
syndrome-only search directions. The competitor is the largest found
sector (or the actual decoder prediction if the true sector is the
largest found one). It allocates that competitor's mass across the
true sector's found sets and uses the **maximum** threshold on overlapping
configurations, never double-spending by summing the thresholds. Exact
categorical probabilities, overlap membership, sector equality and
prediction identity are checked; a discrete positive-grid ticket rounds
marking downward. The exact expected marked mass is independently checked
against the deduplicated found-union MAP-loss lower bound. In the
four-sector fixture, expected marked mass reaches 3/5 with a true
sector A threshold 3/4 and no marks in the predicted sector. Sixty-four
seeded incomplete two-direction categorical cases obey exhaustive
population MAP-loss bounds. This implements the main-search rule, not
the paper's regional search or an empirical hardware-decoder claim.

### Shared-parameter QAOA geometry: exact tangent reference

Source: [arXiv:2612.45824v1](https://arxiv.org/abs/2612.45824v1).
`evaluateQaoaTangentQfim` propagates derivatives of the bounded,
classical Ising statevector through cost and global-X mixer gates.
It constructs the pure-state QFIM from the projected real Gram
matrix and returns the energy gradient from the same final state.
Shared parameters can have generators with more than two eigenvalues;
a naive two-point parameter-shift rule is not assumed. A nonzero-trace
metric is scaled to mean diagonal one; zero trace returns no
normalized metric. The explicit work limit bounds the classical
reference calculation, not hardware queries or runtime.

Tests use an analytic one-qubit case and 32 seeded finite-difference
and PSD cases. The optional `npm run bench:qfim-dense` independently
constructs dense Pauli Hamiltonians and matrix exponentials in
Python with NumPy/SciPy. On 32 seeded cases (SciPy 1.17.0), observed
maximum absolute energy, gradient and QFIM discrepancies were
2.00e-15, 4.45e-15 and 1.25e-14, respectively (threshold 1e-9).
No learned metric, hardware measurement, or optimization advantage
is implied.

`compareQaoaMatchedGeometrySteps` makes an explicit finite-step
negative control for metric similarity claims. Given a supplied
factor (not a trained model), it compares identity, exact QFIM and
factor-Gram directions with the same trace normalization, positive
ridge, Euclidean displacement length and one fresh energy evaluation
per proposal. A stationary or degenerate baseline produces no
proposal. The returned best method is only the greatest observed
strict decrease above the numerical floor; it may be absent. Four
classical reference evaluations and their work are reported for a
nondegenerate comparison. Analytic tests verify directions and
energy on a single qubit, including an uphill finite step even
though its first-order directional derivative is negative.

### Compressed syndrome recovery with signed phase-cycle bounds

Source: [arXiv:2612.45816v1](https://arxiv.org/abs/2612.45816v1),
Theorem 3 and Eqs. (6)–(13). The new signed specialization accepts
real integer weighted correlation matrices on logical dimensions
2, 4 and 8, checks positivity by exact integer inertia, and returns
rational lower and upper entanglement-fidelity bounds.
`certifySignedDephasingCell` exhaustively evaluates real diagonal
sign corrections for a physical lower bound. For an upper bound
only edge-disjoint negative simple cycles contribute phase-frustration
penalties; the explicit cycle vertices and rational amounts can be
replayed. It makes no assertion about general complex dephasing or
arbitrary noise. When no frustration exists, the rank-one sign
correction attains the modulus bound. A frustrated triangle fixture
instead has sign lower 7/24 and cycle upper 25/72, below the naive
3/8 magnitude upper.

`boundOneBitSignedDephasing` enumerates every one-bit partition up
to label swap (at most eight branches in dimensions two/four or
four in dimension eight). It returns the best feasible partition,
its corrections, and a global upper bound without declaring SDP
optimality unless the two rational bounds coincide. Independently
enumerated two-controller sign pairs verify the lower bound on
32 instances; 64 independent PSD Gram examples additionally test
feasible complex diagonal rotations against the upper bound.
The separate `replaySignedDephasingCell` routine reconstructs both
bounds from the returned signs and negative cycles without running
the optimization; repeated edges, nonnegative cycle products,
missing edges and malformed corrections are rejected.

### Midpoint QPE spectral ringing and taper negative control

Source: [arXiv:2612.45821v1](https://arxiv.org/abs/2612.45821v1),
Eqs. (2), (4), (5). `evaluateQpeMidpointRinging` enumerates up to
2^20 ideal phase bins for an explicitly known negative ground
eigenvalue and midpoint index, using exact integer comparisons for
the declared spectral interval and the paper's signed decode.
It separately reports unfiltered RMS, clipped RMS, accepted
conditional RMS, excluded mass and expected independent attempts
per accepted outcome. Clipping and rejection are different policies.
An optional normalized sine taper uses the same register/evolution
time; its preparation and implementation cost is not modeled.
128 independent full complex DFT reference cases check both windows.

For 14 phase bits, ground -1, maximum +1 and the first midpoint,
the rectangular model has an extreme positive decoded ratio 16,384,
outside mass about 0.594715 and raw RMS about 95.944 energy units.
The sine taper gives raw RMS about 1.000085, but outside mass is
still about 0.5. At the last midpoint, the taper actually increases
above-spectrum mass from about 0.405285 to 0.5, due to the signed
decoder seam. The largest 20-bit sine model also normalized to
0.9999999999999999 in a direct run. These are ideal known-ground
stress calculations, not average-case performance, measured device
statistics, or a protocol for discovering the input eigenvalue.

### Frozen sectorwise Pauli pulse and finite-record evidence

Source: [arXiv:2612.45747v1](https://arxiv.org/abs/2612.45747v1),
Eqs. (42), (54) and the angle-cap model. A named pulse uses rational
half-angle tangents and positive AM-GM ratios to construct a
linear lower support for the guaranteed gain when the hidden
Bloch quadrature is not measured. The resulting nonnegative
betting factors have expectation at most one under the named-pulse
null. `freezePauliPulseEvidence` binds the target, alpha, factors,
sector identities, angle magnitude budget and declared pilot
cohort; `validateFrozenPauliPulse` requires a complete later,
different validation cohort and compares the product to 1/alpha
using exact integer arithmetic, including equality, without
a floating logarithmic threshold. The validity is conditional on
the Pauli model, independent fresh draws, and one pre-specified
fixed-sample validation; identifiers and timestamps cannot prove
physical independence, nor may multiple repeated validations
reuse one alpha without adjustment.

`selectPauliPulseFromPilot` enumerates subsets of a caller-declared
rational half-angle grid (at most eight distinct magnitudes),
chooses each sector's sign or idle and exactly maximizes the
empirical linear support under the level budget. It abstains
when the support fails the target and otherwise freezes the plan
for new validation; pilot counts cannot certify it. 16 independent
full assignment censuses check the grid optimizer, 256 independent
two-sector Bloch laws check the support and null expectation,
and an exhaustive finite binomial null test checks the specified
error budget. This is a conservative constructive e-test, not
the paper's optimal KL projection or an implemented hardware
control/model calibration.

### Finite categorical RCS mixture likelihood audit

Source: [arXiv:2612.45841v1](https://arxiv.org/abs/2612.45841v1),
Eq. (2)'s fidelity mixture. The exact finite-dimensional specialization
uses declared complete integer ideal weights and pre-specified circuit
shot counts rather than the asymptotic Porter–Thomas density. For an
alternative mixture weight higher than a nonperfect null bound, the
alternative/null categorical likelihood ratio increases with ideal output
probability. Its conditional mean is at most one under every mixture
at or below the null bound. `freezeRcsMixtureAudit` binds normalized
ideal weights, hypotheses and cohort sizes; `evaluateRcsMixtureAudit`
requires a distinct later complete declared cohort and evaluates
the fixed-sample e-value threshold in exact integers. It also reports
LXEB and finite-model normalized linear fidelity, without clipping,
or null when all reference circuits are uniform.

Tests demonstrate different likelihood decisions for equal LXEB
and equal shot count, exhaustive finite binomial null rejection
and 16 independent multinomial censuses. This is a model-bound test
conditional on complete verified ideal probabilities and a valid
fresh-record mixture model. It is not a hardware-origin proof,
randomness extractor, min-entropy bound, or security protocol.

### Encoding-aware polynomial degree and norm lower witnesses

Source: [arXiv:2612.46795v1](https://arxiv.org/abs/2612.46795v1),
Sections 4–7. `certifyEncodedEigenphaseObstruction` compares
algebraic interpolation degree with angular Bernstein constraints
for a declared finite integer spectrum and opposite signed nodal
targets. It evaluates an exact rational Lagrange witness and subtracts
the allowed nodal approximation error times the local Lebesgue
function, yielding a lower bound on the minimum-degree polynomial
norm. The angular-gap upper witness uses the smaller of a rational
interior derivative bound and a globally endpoint-safe
`pi*sqrt(dx/2)` bound; square roots round outward on a dyadic grid
and pi is bounded by 355/113. The resulting integer degree lower
bound is conditional on the norm budget, not a circuit or query upper
bound. The same spectrum {-1,0,1} with normalization 100 requires
degree at least 200 for alternating signs and unit norm even though
its interpolation degree cap is two. A six-node equispaced example
has exact value 19231/8192 at the declared witness, exceeding one.

`verifyIntegerSpectrumRoots` independently replays the full
annihilating polynomial on a bounded integer symmetric matrix and
checks a nonzero projector numerator for each root; a spurious root
cannot establish a genuine pairwise lower bound.
`certifyMatrixEncodedEigenphaseObstruction` combines these checks.
The Johnson J(4,2) adjacency example verifies all three roots -2,0,4;
64 independent Newton divided-difference reconstructions and angular
inequalities check the rational witness. This does not assert the
encoding construction cost, QSP phase synthesis, or hardware speedup.

### Prime-dimensional punctured triorthogonal distillation

Source: [arXiv:2612.47101v1](https://arxiv.org/abs/2612.47101v1),
Eqs. (2)–(3). `derivePrimeQuditPuncture` verifies pair/triple
orthogonality over a bounded prime field (p=5 through 31 as listed),
uses exact modular elimination to ensure independent basis rows
and independent puncture columns, and derives stabilizer and
logical response rows. Single-site accepted Z errors with a
nonzero logical response prevent a distance-at-least-two claim.
`evaluatePrimeQuditDistillation` performs integer categorical
convolution on complete syndrome and logical-response states,
allowing independent heterogeneous and biased Z-power noise.
It checks exact total mass and reports acceptance, conditional
individual and block error, mean pair error and the accepted
joint logical distribution. State and transition limits fail closed.

64 independent small prime-five error enumerations and a prime-eleven
two-output case validate the conditional mass calculations; the
latter exhibits nonfactorizing output errors. These tests address
unweighted small punctured evaluation codes with ideal Clifford
gates/measurements, not the paper's large weighted RM7 factory
construction, full distance proofs, thresholds or physical costs.

### Unary-resource propagation before time-indexed quantum scheduling

`propagateJobShopResourceOrders` strengthens the existing
precedence-window preprocessing without treating an unknown solver
result as infeasible. If the earliest finish of one operation exceeds
a competing operation's latest start, the forbidden reverse order
forces a precedence edge. Iterative propagation preserves every
feasible schedule, and a direct contradiction yields a proof.
For each candidate interval and unary resource, each operation's
minimum mandatory overlap is the lesser of the overlap at its
earliest and latest feasible starts. The summed mandatory occupancy
cannot exceed the interval length. An overloaded interval returns
the individual replayable contributions, rather than an opaque
heuristic score. A three-operation fixture exceeds capacity six
versus four despite passing the original load/precedence filter;
64 independent exhaustive small instances check no feasible witness
is removed. Explicit work exhaustion returns unknown, never proof.
`exactPropagatedJobShopFeasibility` connects this filter to the
existing exact disjunctive reference with separate budgets and
revalidates every returned schedule against the original operations.
On the same OR-Library ft06 instance, H=54 remained infeasible
with 1,535 search nodes after 36 forced orders (6,354 propagation
work units), compared with 2,043 search nodes before preprocessing.
H=55 returned a verified witness after 150 search nodes and 33
forced orders. This is a search-node comparison, not a claimed
wall-clock speedup or quantum advantage.

### Variable-path color-code routing and diagonal parity compilation

The variable-path extension of [arXiv:2612.45424v1](https://arxiv.org/abs/2612.45424v1)
enumerates bounded simple paths with a data-endpoint exclusion rule,
an interior auxiliary patch, and two phase orientations. The compiler
uses graph-distance lower bounds and phase-specific occupation
bitsets, then replays every returned route through the independent
fixed-path validator. A nonempty route is evidence only for the
declared static resource abstraction; exhaustion of either candidate
or path budget is explicitly unknown. Exact infeasibility is only
within the given hop cap. In the test fixture, an impossible
three-way fixed-path intersection becomes feasible by selecting a
different route. 32 independent complete small graph/path/phase
enumerations check the bounded search.

For diagonal Clifford+T compilation, `compileParityPhaseCircuit`
implements an independent standard mod-eight parity-phase
construction, inspired by exact-equivalence compilation in the
broader research context of [arXiv:2612.04231](https://arxiv.org/abs/2612.04231)
(not a reproduction of that general ZX compiler). It cancels
identical parity powers modulo eight and shares CNOT parity updates
within a target wire, closing each group back to identity.
`verifyParityPhaseCircuit` independently tracks symbolic GF(2)
wire parities and phases, checks every gate and requires the
linear map to be identity. A fixture reduces the declared abstract
CNOT count from eight to four and odd T-power count from five to
three; 64 independent full basis enumerations verify random
term sets. Counts exclude physical routing, native decomposition
and calibration cost, and this restricted compiler does not claim
global Clifford+T optimality.

### BPX oracle resources and declared execution accounting

Source: [arXiv:2612.45847v1](https://arxiv.org/abs/2612.45847v1),
Tables 3, 4 and 8, Theorems 5.1/5.3. `bpxOracleResourceLedger`
reconstructs the paper's ideal gradient, Gram, ancilla-reuse and
direct Poisson oracle counts with exact integer arithmetic, including
level decoder, differences, edge copying, interpolation, direction
routing and state mixing. The six reported direct/Gram gate fixtures
in Table 8 are reproduced exactly. At dimension 2 and level 8, the
gradient/Gram widths are 38/49, with CNOT counts 460/792 and
one-qubit gate counts 593/1042. The Gram reuse option reduces width
to 42 while raising CNOTs to 870 and one-qubit gates to 1186.
128 independent primitive/bit enumerations check the oracle formulas.
The direct comparison has equal data-register width, not identical
discretization or target error.

`evaluateBpxExecutionCost` charges explicitly declared forward and
inverse oracle queries, projector phases, RHS preparation and other
overhead, then derives expected independent-restart cost from a
declared positive success lower bound. It does not turn asymptotic
degree formulas into an exact circuit, prove the supplied success
bound, count arbitrary rotation synthesis, or establish physical
speedup.

### Weighted Reed–Muller algebra and periodic decoder service

Source: [arXiv:2612.47101v1](https://arxiv.org/abs/2612.47101v1),
Lemma 1 and Sections III.2–3. `certifyWeightedRmSupport` checks the
reduced exponent polynomial and its exact degree cap for weighted
pair/triple orthogonality. It evaluates the finite field grid,
classifies output-compatible cube exponents and raw state classes,
and computes support and output-class generator ranks by modular
elimination under a work bound. The published prime-7 paired-cap
support/rank (686/140, one raw class) and sphere support/rank
(2016/326, output class 672/291, three raw classes) are reproduced
in TypeScript and the independent NumPy 2.3.5 vectorized finite-field
reference `npm run bench:weighted-rm-rank`. The result does not
determine a particular puncture set, distance-eight proof, threshold
or claimed raw-state savings of the published large factory.

The QShell-inspired `certifyPeriodicDecoderEdf` simulates nonpreemptive
earliest-deadline-first on exact declared periodic releases and service
durations over a bounded hyperperiod. An empty repeat boundary and an
independently replayable complete deadline trace certify repetition for
that declared phase pattern. A deadline missed by EDF does not establish
that all policies fail: a test shows an alternative voluntary-idle
schedule succeeds. An unclosed boundary and work exhaustion are
separate non-certificates. 64 independently enumerated integer-time
policy traces check the result. No sporadic-arrival or FPGA hardware
guarantee is asserted.

### Exact small Reed–Muller parity T-count and paired-cap candidates

The explicit four/five-wire objective-specific optimizers implement
the punctured Reed–Muller result of [Amy and Mosca, arXiv:1601.07363v2](https://arxiv.org/abs/1601.07363v2).
`optimizeFourQubitParityTCount` uses the repetition null code:
all 15 distinct nonzero parities sum to zero modulo eight, so the
odd coefficient minimum in the declared ancilla-free CNOT+T phase
model is the lesser of k and 15-k. The 15-to-0 and 8-to-7 examples
are replayed on all 16 basis inputs; a separate 32,768-pattern
constraint census checks the four-wire null parity code.
`optimizeFiveQubitParityTCount` enumerates all 64 affine words in
RM(1,5)* with integer zero-polynomial lifts, then selects a
minimum-odd-count candidate and independently replays all 32 input
phases. 32 independent Hamming-distance searches check the minimum.
The original parity compiler is unchanged, and the returned baseline
helps expose any CNOT tradeoff. These opt-ins do not claim optimal
general circuits with Hadamards, ancillas, or physical routing.

`constructPairedCapPunctures` creates new paired-cap candidates from
the weighted RM7 paper, arXiv:2612.47101v1 Section III.3; it is not
the paper's optimized output set. It greedily selects independent
RM(5,3) columns and independently replays the full four-variable
rank and systematic puncture construction. At 47 pairs it produces
592 physical inputs and 94 logical outputs. The lexicographic
candidate has exact Z-distance **two**, despite matching the paper's
block length and rank; a weight-two logical witness is returned.
A different reproducible seed-1 candidate passes the complete
weight-one, two and three census, giving distance **at least four**
(no upper bound established). The separately implemented NumPy
quotient-column reference `npm run bench:paired-cap-witness` checks
the lexicographic witness and independently excludes all logical
classes of weights one, two and three for seed 1. This explicitly
does not assert distance eight or a factory threshold.

For shared decoder services, `searchExactPeriodicDecoderCycle`
extends the nonpreemptive EDF reference with bounded exact job
ordering and voluntary idle. The earliest schedule in any fixed
order dominates later execution of that order. Remaining-job/clock
dominance and exact deadline checks make exhaustion a proof only
of absence of a **closed** declared hyperperiod; budget exhaustion
is unknown. An independently tested alternative rescues the EDF
negative control, and 32 direct permutation censuses check the
bounded feasibility result. Initial carryover and arbitrary
sporadic arrivals remain outside this scope.

### Robust lexicographic multi-penalty QUBO calibration

Source: [arXiv:2612.46761v1](https://arxiv.org/abs/2612.46761v1),
Corollaries 3.5–3.6 and Proposition 3.7. In addition to the
single-penalty paired ablation, `calibrateLexicographicQubo`
exactly enumerates bounded integer binary quadratic criteria from
highest to lowest priority. It computes the strict rational
critical multiplier of the previous objective aggregate including
a caller-declared additive energy tolerance, and picks the
smallest positive integer above it. This excludes worse earlier
priorities even with arbitrary tie breaking and separately reports
whether tolerance permits a worse lower-priority cost. The final
weighted QUBO is serialized exactly with the additive offset.
An independent bounded trace replays the paper's one-directional
exact weighted-sum breakpoint updates using a valid reference and
adversarial tie breaking; exhausting the trace budget is not called
a completed breakpoint search and does not invalidate the separate
exhaustive rational certificate. An exact one-bit fixture makes
the equality weight 5 unsafe, whereas tolerance two requires
weight 8. 64 independent integer QUBO tables check lexicographic
minima, multiplier minimality, energy reconstruction and every
tolerance-admitted prefix. This is an exact classical reference,
not a claim about heuristic annealer accuracy or analog scaling.
`calibrateAssignmentPriorities` binds the three criteria to the
existing production assignment QUBO compiler: one-hot plus eligibility,
unit agent capacity, then negative welfare. It refuses fractional
primitive coefficients rather than rounding, reports hard-infeasible
instances separately, and only exports numeric penalties after exact
coefficient replay against the actual compiler. The independent
`npm run bench:assignment-lex-milp` experiment used SciPy/HiGHS 1.17.0
on 12 seeded same-instance integer assignments (2–12 binary variables).
All 12 numerical incumbents were independently proven optimal and
hard-feasible, and every hard-infeasible state's energy exceeded the
best feasible value by at least 3 units (strictly larger than the
declared tolerance 2). On all 12 cases both penalties were below the
existing conservative defaults. This does not establish improved
trainability, sampling fidelity, analog scaling, or hardware speed.

### Floating-weight penalty frontier and QAOA cost-layer diagnostics

`calibrateAssignmentDyadicPenaltyFrontier` complements the
integer lexicographic reference with exact binary64 dyadic welfare.
It uses the existing exhaustive violation-class envelope to derive
the minimum positive/nonnegative integer one-hot penalty at each
capacity penalty, preserving strict separation including a supplied
additive tolerance. A finite Pareto staircase is ranked by the
maximum absolute actual rounded QUBO coefficient, excluding the
constant. The selected candidate is accepted only if independent
primitive and compiled-polynomial margins both exceed tolerance.
Verification exhaustion and absence of a primitive separator in
the declared cap are distinct outcomes. This is a guarantee about
ground and near-optimal feasibility under the mathematical energy
model, not all-image lexicographic ranking or analog fidelity.
32 independent complete integer grids with fractional weights
validate the staircase and compiled separation.

Source: [arXiv:2604.19426v3](https://arxiv.org/abs/2604.19426v3),
29 December 2026 correction. `freezeQaoaLandscape` derives exact
quarter-scaled Ising coefficients from declared integer objective
and penalty QUBOs; `auditQaoaMatchedLandscape` refuses any sign,
factor, coefficient, missing-grid or count mismatch before deriving
landscape metrics. Constant global phase is intentionally excluded.
It separately reports total, penalty and objective span compression,
feasible shot fraction, conditional objective and optimal feasible
mass, and all tied grid minima; a zero span is explicitly undefined.
64 independent full basis enumerations verify the cost conversion,
and synthetic matched counts show both constraint-dominated
compression with unchanged conditional quality and a within-feasible
objective-only case. This is consistent with the revised paper's
warning against conflating feasibility loss and solution quality;
no hardware counts or bootstrap coverage are claimed here.

### Affine-line capped paired-cap candidates

As a follow-up to arXiv:2612.47101v1 Eq. (8), the seeded paired-cap
constructor now optionally restricts the number of selected points
on every affine line in GF(7)^3. It derives a nonzero logical
upper witness from opposite constant line words on the two layers.
The candidate with seed 1 and cap 3 reaches 47 independent pairs,
592 inputs and 94 outputs. The optional full weight-four collision
census uses exact normalized syndrome pairs with a bounded memory
table; the candidate excludes all weights one through four and
has an explicit weight-eight line upper witness. Thus its
certified interval is [5,8], not the paper's exact distance eight.
The independent NumPy quotient benchmark also checked all 1,049,616
distinct projective syndrome pairs, found no logical weight-four
collision, and replayed the weight-eight line witness. The earlier
uncapped seed-1 candidate has exact distance four via its line
witness; a direct weight-four search also found a logical word.

The one capped seed-1 candidate's [5,8] interval is further narrowed
to exact distance six using the paper's half-layer identity
(d=min(2d',d'')). Independent integer column elimination and an
exact hash-filtered search find a weight-three witness on the
RM(5,3) quotient after 228,232 tested right pairs, so d'=3 given
the prior full weight-four exclusion. The RM(6,3) quotient excludes
all 150,920,784 canonical weight-five combinations with exact
full-coordinate rechecks of hash hits, proving d''>=6. The doubled,
opposite-sign weight-six witness is independently checked against
the full generator quotient. The optional
`npm run bench:paired-cap-half-distance` reproduces the proof
with NumPy and a C++17 compiler (set PYTHON/CXX if needed); it is
not a default quick test. This is still a new distance-six candidate,
not a reproduction of the published distance-eight output set.

### Actual compiled assignment QAOA landscape and shot intervals

The revised QAOA landscape paper (arXiv:2604.19426v3) motivates
two further safeguards. `freezeAssignmentQaoaLandscape` derives
objective and penalty layers directly from the actual assignment
QUBO and independently verifies the project's Ising export against
the quarter-scaled coefficient identity. `evaluateSyntheticAssignmentQaoaLandscape`
then evolves the actual small p=1 statevector and forms a declared
global depolarizing mixture on the same angular grid; deterministic
finite-count quantization is labeled synthetic, not hardware shots.
An independent dense mixer checks exact energies and the expected
span scaling under the chosen mixture.

`boundQaoaLandscapeShotConfidence` requires an explicit independent
fresh-shot declaration. It provides conservative simultaneous
Hoeffding intervals for energy/penalty/objective means and feasible
fractions, propagates them to span and compression intervals, and
lists every grid point that could still minimize the true energy.
A reference span with zero lower bound gives no finite ratio
certificate. These bounds concern finite shot noise only, not
drift, layout, device identity or the deterministic synthetic
counts above.

### Directed paired-cap candidate search and different noise channels

A separate deterministic directed-swap experiment starts from 32
three-per-line capped independent 47-point sets. It uses exact
projective syndrome counts in the RM(5,3) quotient as its search
score, identifies selected points involved in a low-weight witness,
and swaps while maintaining the affine-line cap. The fixture in
`scripts/fixtures/paired-cap-directed-seed6.json` is the new result
(outer seed 6, swap index 19), not a recovered published puncturing.
The optional `npm run bench:paired-cap-directed-search` repeats the
search using NumPy, and the unit test independently replays full
puncture rank94, 592 physical inputs and three-per-line maximum.

`npm run bench:paired-cap-directed-distance` is a separate
resource-intensive exact proof, requiring NumPy, C++17 and at
least 2.7 GB free scratch (set PAIR_CAP_SCRATCH, PYTHON, CXX as
needed). It independently checks both half-layer quotients and the
full rank/witness structure, then tests weight six via bounded
external sharding of all normalized syndrome triples. Prefix/hash
collisions are never accepted without full-coordinate exact
verification. Budget or disk exhaustion cannot certify a lower
bound. This is a new candidate experiment, not an assertion of
the source paper's factory error threshold or runtime.

The actual-compiled assignment landscape also supports explicitly
declared independent readout bit flips after an optional global
mixture. At flip probability 0.2, a one-task/two-agent fixture's
linear objective span compression is 0.4 while quadratic
one-hot-violation compression is 0.64. Thus a scalar compression
measurement is not a universal description of even simple
noise channels. The two quantities are independently recomputed
from the synthetic finite counts; no calibrated device model.

The directed fixture's complete independent half-layer census was
executed: the RM(5,3) quotient excludes weights one through three,
so d'=4 by its verified three-per-line geometry. The RM(6,3)
quotient excludes weights one through five (including 150,920,784
weight-five right-triple combinations), then the external sorter
generates all **154,032,480** normalized weight-three syndromes
and checks every equal-prefix candidate in all quotient
coordinates (1,942,062,279 comparisons across 64 complete shards).
No logical weight-six collision exists in this quotient. The
verified affine line construction supplies a weight-eight full
logical witness. Eq. (8) therefore certifies **7 <= d <= 8** for
this newly generated [[592,94,d]] prime-7 code, with exact inequality
592 < 94*7 = 658; the idealized overhead exponent satisfies
gamma <= log(592/94)/log(7) ≈ 0.945682 < 1. This is a genuine
sublogarithmic certificate for this particular candidate without
settling exact distance eight or its distillation threshold.
The recorded complete proof metrics and fixture digest are in
scripts/fixtures/paired-cap-directed-certificate.json. The
lightweight test binds that record to the fixture; the optional
full directed-distance benchmark reruns the heavy proof itself.

### Distributed coherent-readout planning with capped resets

Source: [arXiv:2612.45976v1](https://arxiv.org/abs/2612.45976v1),
Eq. (3) and the controlled-call resource model. The new
`optimizeDistributedReadoutLedger` enumerates allowed batch sizes
within the declared coherent pair limit. It chooses sufficient
clock precision using a rational upper enclosure of tan^2 with
pi < 355/113, so the readout variance contribution meets the
paper's per-batch bound. Then exact finite dynamic programming
minimizes total transmitted qubits among those admissible partitions,
including direct transmission as an alternative. Every controlled
feedback call charges 2n+h transmitted qubits (port, Bell halves
and tag bits), and separately reports classical reply bits,
excluding the final application-specific clock-reading encoding.
Independent batch variance bounds and Chebyshev failure bounds
are combined exactly and evaluated against the requested target.
This does not prove a global communication optimum outside the
restricted ledger or implement coherent hardware.

For n=20, N=1024, full coherent access, the declared protocol uses
49 controlled calls, 2,499 transmitted qubits versus 20,480 direct,
and Chebyshev failure upper about 0.1944 at epsilon 0.1.
128 independent small composition enumerations verify the selected
partition and the analytic variance enclosure. Separately, the
optional paired-cap C++ MITM self-test uses ten independent small
planted/excluded syndrome fixtures to check exact matching and
explicit budget exhaustion.

The additional hard-budget optimizer minimizes a dyadic, outward-rounded variance
upper bound rather than pretending an under-resolved clock meets the same
precision target. Dominance-pruned finite dynamic programming certifies the best
bound among declared batch and query choices, with work-cap exhaustion distinct
from infeasibility. The companion exact address-tag diagnostic computes the
conditional phase-correction fidelity and the dephasing caused by an independent
uniform fake classical reply (rather than an actual measured reply), using Walsh
orthogonality. The correct reply preserves full ideal address-phase coherence.
These are separate finite-model diagnostics, not end-to-end quantum hardware.

### Finite-blocklength erasure feedback capacity

Source: [arXiv:2610.00440v1](https://arxiv.org/abs/2610.00440v1),
Theorem 4.1 and Corollaries 4.3–4.4. The exact
`auditErasureFeedbackCapacity` computes the average success bound and maximizes
integer message count through the paper's cumulative-cutoff formula with
BigInt arithmetic. Both independent rational erasure probability and
message-independent correlated survivor histograms are supported.
The computed maximum and the first infeasible message count are independently
replayed against the exact error formula. In the published four-use binary case
with 50% erasure and error tolerance 11/64, four messages attain 53/64 average
success with ideal feedback. Without feedback this is only a converse upper
bound, not a claimed achievable rate. The tests separately enumerate 64 tiny
erasure-pattern sets and invert the error formula. This models classical messages
through an ideal erasure channel without initial entanglement, not a noisy
quantum networking implementation.

The ideal serial-feedback deadline planner further distinguishes the receiver's
completion time from the sender's final acknowledgement. It reserves all
forward sends and intermediate feedback cycles and uses exact monotonic
blocklength search, replaying the first feasible length and its predecessor.
For the four-use example, three forward cycles and two feedback cycles require
18 receiver cycles, not 12 or 20. The binomial weights now use an exact
linear-length integer recurrence, checked against independent convolution
(512 external trials and 128 retained regression trials). In one local
512-use large-denominator replay the complete calculation was 2.6 times faster
with identical output; this is a single process timing, not a hardware claim.

### Conditional surface-code scaling and cryogenic echo cost

Source: the December 30 listing [arXiv:2612.46505v1](https://arxiv.org/html/2612.46505v1),
Sec. II and IV, Eq. (1). The explicit constant-growth scenario separates
measured-size calibration from extrapolation. For each region, exact rational
arithmetic replays the per-distance suppression ratio and selects the worst
declared region. Stage-by-stage cooling uses echo pulse counts, deposited
attojoules, cycle nanoseconds, and available nanowatts. Neither the paper nor
this model establishes a universal logical-error floor beyond observed code
sizes. Raw extrapolation beyond unit probability is explicitly flagged.
A new opt-in audit plugs the scenario into the existing FT circuit resource
estimator by binding actual patch count, cycle duration, syndrome-round
exposure and existing outward-rounded distillation/synthesis terms. It cannot
turn a baseline budget rejection into a pass and never claims that echo-only
power establishes overall hardware feasibility.

For the illustrated anchor at distance 7, suppression 2.14 and per-ring
growth 2.5% or 4%, the modeled minimum odd distances are 35 and 25,
respectively. With the declared cold-plate echo energy of 16,000 aJ and
1,100 ns cycles, a distance-25 patch uses 1,874 echoes per cycle. The
200,000 nW cold stage fits seven such patches without other loads; an
eight-patch actual FT estimate is therefore rejected by the additional
declared thermal check even when its original error budget passes.
64 independent closed-form scenario comparisons plus actual FT bridge and
range checks verify the arithmetic. These are intentionally conditional,
not hardware measurements or advice to operate a refrigerator.

### Finite-round commuting quantum equilibrium propagation

Source: [arXiv:2612.46490v1](https://arxiv.org/html/2612.46490v1),
Dec. 29, Eq. (4), Eq. (9), and Theorem S1. The new bounded diagonal
Pauli-Z reference checks every independently variable term against a fixed
anticommuting Pauli-X mask, including zero coefficients. It propagates
paired populations and their energy derivatives at any finite round count,
returning instantaneous output sensitivities and the field-averaged
gradient from only two output-probe field values. Tests independently
differentiate the output and numerically integrate the central response.
The optional `bench:qep-dense` replays 64 independent small dense joint
Hamiltonian evolutions with explicit ancilla resets in SciPy: maximum
expectation difference 3.22e-15 and finite-difference gradient difference
5.19e-10 in the local run. This validates the commuting special case only;
no general noncommuting compiler, hardware training, or shot advantage
is claimed.

The conditional surface-code scenario is also an opt-in option on the actual
execution-tier and assignment-solve path. It binds an explicitly specified
surface distance rather than silently substituting the gross code when the
declared surface conditions fail. NISQ-fit and omitted-scenario behavior are
unchanged. A declared scenario that fails the additional checks uses the
local fallback; a passing scenario returns the usual FT queue estimate
without contacting the supplied backend. The scheduler's execution ledger
records the conditional error and echo-only thermal checks alongside the
baseline budget and scope. Four added integration tests exercise actual
solve and scheduler behavior with an instrumented backend, including both
queue and fallback paths.

The QEP implementation now powers the affine population channel and its
derivative by squaring, avoiding both round-by-round work and division by
small transition probabilities. 128 retained independent round-by-round
checks through 1,024 rounds and 512 additional local comparisons support
the numerical agreement. One local 12-qubit, 1,024-round process replay
changed from 74 ms to 17 ms (4.3x), without claiming a hardware speedup.

Supplement S3, Eq. (S20) of [arXiv:2612.46490v1](https://arxiv.org/html/2612.46490v1)
also motivates an exact, conservative shot allocation certificate.
For independent endpoint sample pools with unequal counts, Hoeffding's
exponent is proportional to their harmonic combination; the new
`optimizeQepShotBudget` uses a rational enclosure ln(2) < 7/10 and exact
integer cost minimization across a bounded sample cap, replaying the
sufficient inequality. It charges one shared pool per endpoint for all
commuting observables, and explicitly counts interaction rounds. In the
64-feature example with probe half-width 1/4, tolerance 1/20, and failure
target 1/100, equal costs give 62,720 copies per endpoint. A 4:1 cost ratio
selects 47,040 and 94,080 copies with the same certified failure upper
bound 1/128. The optimum concerns this conservative sufficient bound,
not the minimum physical shots for a calibrated device.

The opt-in surface-scenario route can now also scan a finite caller-declared
odd-distance range. One conditional growth envelope is replayed against each
actual circuit resource estimate and the least total physical-qubit estimate
passing all declared model gates is selected. The alternative is an explicit
no-feasible-distance status and local fallback, never an unsupported
cross-code substitution. In the 8-logical-qubit fixture with one coupling,
distances 7–31, and no continued growth, the minimum feasible modeled distance
is 17. The comparable 4% per-ring growth scenario finds no feasible
distance in the range, without claiming a universal physical limit.
Independent fixed-distance audits reproduce each scan decision.

### Separable-laboratory threshold amplification

Source: [arXiv:2612.47141v1](https://arxiv.org/html/2612.47141v1),
Theorem 1, Corollaries 3.4 and 3.6–3.7. The exact threshold planner uses
the half-exponent relative-entropy soundness bound for adversarial states
fully separable across laboratories but potentially correlated across
repetitions inside a laboratory. It compares squared soundness to a
squared target using only integer arithmetic and an independent honest
binomial lower-tail bound. In one example (single-test soundness 1/2,
honest success 9/10, both error targets 1/20), 31 repetitions accepting
at least 25 are the first certified threshold in the declared family.
A heterogeneous alternative retains per-test soundness values in the
moment-generating product over a declared rational tilt grid and evaluates
the independent honest Poisson-binomial tail. Neither is a proof of
unrestricted adversarial independence or of platform security.
For the explicit antisymmetric projector family, the separate-lab
two-copy value at local dimension four is 3/8, not the incorrect
independent-copy product 1/4. Independent small projector expansion and
64+64 exhaustive threshold censuses exercise the conditional theorems.

### Exact leading-order locking-window inverse compilation

Source: [arXiv:2612.46451v1](https://arxiv.org/html/2612.46451v1)
Eq. (16)–(18). Equal-rate classes within a window form an equivalence
partition. Pair weights must therefore satisfy a partition-star
inequality: the sum of center-to-leaf locked fractions minus the sum
of leaf-pair locked fractions is at most one. Even a positive-semidefinite
pair-correlation matrix need not satisfy this stronger condition.
The exact three-group solver selects a feasible all-equal-window fraction
from its analytic interval and minimizes nonempty windows by checking
both endpoints. Larger bounded instances enumerate complete equality
partitions and perform exact integer-grid search with a distinct
work-exhaustion result; failure on this grid is not a continuous
infeasibility claim. Each positive-duration witness uses positive,
distinct integer turn counts for different classes, yielding zero winding
overlaps and exact locked fractions in the ideal average model.
All 729 three-edge targets on eighths and 729 four-group two-tick
grid targets were compared to independent finite enumerations.
Physical drive bandwidth, switching errors and higher-order Magnus
terms are expressly outside the certificate.

The ideal locking inverse compiler also has an exact continuous-duration
basis-enumeration reference using fraction-free integer elimination. The
all-singleton and one-pair-only partitions span the constraint rows, so
a complete basis census proves feasibility/infeasibility and minimum
positive support. For four groups all 6,435 bases are scanned. For the
target [0,1,1,1,1,1] at two ticks, integer-grid search is infeasible but
the exact continuous solution has four quarter-period windows. The
counterexample was independently identified with a HiGHS linear program
and the rational reference replays every equality. The work cap is
explicit and a partial positive certificate never claims a minimum.
A separate three-group minimax calculation finds the exact ideal peak
normalized winding rate by checking affine-duration endpoints and
pairwise ratio crossings. At weights [2,2,3]/8 it chooses an interior
all-equal fraction 1/12 with peak normalized rate 12, rather than
optimizing only the number of windows. Another 729-target independent
dense interval comparison and mutation-tested actual-turn verifier
replay all phase-sum/difference constraints. These are theoretical
normalized rates, not approval to use a real physical device.

The QEP reference is extended to a small general noncommuting Pauli
model consistent with the same fixed anticommutation condition
[arXiv:2612.46490v1](https://arxiv.org/html/2612.46490v1), Eq. (1)–(9).
The direct complex matrix exponential and explicit Kraus reset
construction handle Pauli Y as well as noncommuting X/Z controls.
Numerical unitarity, trace, Hermiticity and observable-imaginary
residuals are checked, and the field-averaged gradient still uses the
two probe endpoints. A one-qubit eigenpair calculation and independent
field-averaged finite differences check the noncommuting case. The
optional `bench:qep-noncommuting` replays 48 seeded joint Hamiltonians
against SciPy expm; local maximum expectation difference 2.04e-14 and
field-averaged gradient difference 9.77e-14. This is a limited dense
numerical reference, not a rigorous floating-roundoff bound or hardware
training implementation.

### Stationary spatial-temporal dephasing exposure scheduling

Source: the revised [arXiv:2603.04524](https://arxiv.org/html/2603.04524),
Sec. II.1–II.2, the SchWARMA/OU dephasing model. The reference uses the
explicit stationary discrete AR(1) autocovariance rather than assuming
independent error at every cycle. Exact rational prefix covariance gives
the phase variance for commuting signed exposures, including coherent
quadratic accumulation in the static limit, cancellation by echoes,
negative temporal correlations and the white-noise limit. A bounded exact
dynamic program minimizes variance over declared echo placement; a
finite knapsack allocates a common pulse budget across independent
sources, and a further bounded DP jointly optimizes integer idle-gap
placement subject to exposure release/deadline windows. Exact covariance
replay distinguishes infeasible timing windows from computational budget
exhaustion. The spatial extension uses an explicit signed mixing-factor
decomposition of independent Gaussian sources, preserving cross-qubit
terms rather than silently assuming independent phase errors.
In a synthetic shared anticorrelated source example a GHZ-like relative
phase has zero variance while the cross-covariance-discarding approximation
returns 4/5. Independent tiny exhaustive sign, pulse allocation, timing
and spatial-mask comparisons exercise each finite optimum.
In one separate 200,000-trajectory seeded OU replay, variance 0.01645264
was estimated as 0.01647563 and the analytic plus-state infidelity
0.00409629 as 0.00410197. This is an ideal commuting phase/coherence
reference, not a general noncommuting QFT simulation or calibrated
hardware error model.

The locking compiler now also provides an exact phase-I rational simplex
reference for continuous feasibility up to five sub-ensembles. Bland
pivot selection and an explicit artificial basis distinguish positive
replayed schedules from infeasibility certificates (dual multipliers
satisfying every partition column and a strictly positive contradictory
target), with a separate pivot-cap result. Unlike the complete basis
enumeration it does not claim minimum window count. An independent
HiGHS numerical LP agreed on all 128 seeded four- and five-group targets
(69 feasible, 59 infeasible, at most 110 exact pivots), and a separate
five-group label enumeration replays the dual witnesses.

### Bounded test-worker scheduling and failure evidence

The existing per-file shard runner now accepts a bounded opt-in
`TEST_SHARD_CONCURRENCY` in [1,4]. The known timing-sensitive and long
correctness suites complete exclusively before ordinary processes overlap.
All planned shards are still run, each existing timeout is unchanged and
results preserve plan order. A child spawn error is explicitly reported
as a failure instead of an unhandled process event; existing test-name
selection evidence still fails closed. In a local run of the same 15 QPU
files, both 1-worker and 2-worker modes passed all 15; process times were
36.0 s and 23.8 s during other local work. That single observation is not
an isolated benchmark or a Windows performance claim. The named-selection
positive/negative controls and deferred-promise concurrency test verify
the run policy without wall-clock assumptions. No performance threshold,
coverage gate or correctness case is removed.

### Exact temporal-network memory rank and bias-aware parity certificates

Source: [arXiv:2612.46996v1](https://arxiv.org/html/2612.46996v1),
Theorem 5, Corollary 2, Eq. (38), (46), (49), Theorem 7 and Eq. (44), (48).
The full conditional table is rearranged into a separate four-row data
matrix for each memory. Exact integer Gram principal minors certify rank
without arbitrary numerical thresholds. For the finite-sample version
a dyadic bisection uses sign variations of the real-rooted characteristic
polynomial of the shifted Gram matrix to certify a strict squared lower
bound on the third singular value. Outward rational logarithm/square-root
bounds enclose the statistical Frobenius margin; the bilocal-only
declared drift and leakage terms tighten, never relax, this margin.
The rank witness is conditional on the stated two-level memory,
memory-only communication, independent-device and fixed-measurement
assumptions. Exact outer marginal consistency is independently checked,
and an exact minimum memory count additionally requires a declared
valid two-level realization. A high empirical rank by itself does not
certify a device or an unknown quantum channel.

Synthetic ideal fixed central Bell-pair mixtures supply fully replayable
rational distributions. All connected positive-visibility memories in
the illustrated 3- and 4-link mixtures are seen by rank, whereas an
unmeasured memory can have rank one. The equal-setting shot planner
inverts the conservative sufficient inequality exactly: at the ideal
bilocal third singular-value lower target for visibility 0.3 and failure
target 1/1000 it needs 120,072 shots per setting (480,288 total), conditional
on obtaining the required observed lower bound. It does not promise
that a real experiment achieves that bound. The optional
`bench:temporal-rank-svd` independently checks 64 seeded data tables
against NumPy SVD; maximum squared certification gap was 8.91e-13,
within the declared dyadic grid.

A separate bilocal parity witness evaluates the two parity correlations
and each input's observed bias with conservative stratified Hoeffding
margins. Its own confidence does not imply joint confidence with the rank
test. The rational 3/5–4/5 symmetric-axis ideal table obtains star value
7/5, while the visibility-0.3 example is detected by exact rank but not
this parity witness. A biased classical input-message fixture attains
raw star value two and has a classical bias bound of two, so it cannot
produce a false quantum certificate.

The commuting phase-noise planner additionally scans declared bad-pulse
probability bounds when choosing an echo count. It minimizes the
conservative ideal-state infidelity plus a union bound on stochastic
faulty echoes rather than silently assuming every echo is perfect. In
the static four-exposure example a bad-pulse upper of 0.1 selects no
echo, while 0.001 selects the variance-cancelling echo; 64 independent
small joint sign-and-fault-bound censuses verify the selection.

### Exact passive-feedback midpoint and delayed-clock references

Source: [arXiv:2612.47144v1](https://arxiv.org/html/2612.47144v1),
Sec. 2.1–2.3, Sec. 3 Eq. (3.1)–(3.3), and the prescribed-decay
discussion. The bounded rational midpoint reference accepts real skew
transport with symmetric shifted-loss contractions certified by
exact PSD principal minors of I+B and I-B. Each implicit midpoint
step verifies the linear equation, the closed-state energy decrease
and the separate nonnegative port power loss and unused passivity
slack. A simultaneous multiport extension takes one shared midpoint,
including noncommuting loss ports, instead of silently composing
separate timesteps. The single-port API delegates to this same
reference and a complex Hermitian version uses an algebraic real
embedding with exact phase orientation. These are discrete classical
verification references, not the paper's quantum block-encoding circuit.

An independent SciPy constant-generator expm comparison at 2, 4, 8,
16 and 32 steps gives errors 0.02105, 0.005092, 0.001262,
0.0003149 and 0.00007868, with successive ratios about four.
This illustrates second-order behavior for that particular noncommuting
fixture, not a universal rigorous continuous-error bound.
The scalar decaying-sector example with gamma=s² and V=omega*s
preserves the exact weighted scale and zero-frequency self-energy even
as coherent coupling grows. For omega=T=1, s=1,2,4,8, the independently
checked continuous slow amplitudes approach exp(-1); the exact
midpoint values are separately compared, not equated to the limit.
The optional `bench:passive-midpoint-convergence` reproduces both
numerical checks. The query resource ledger evaluates the paper's
dimensionless asymptotic degree expressions and ordinary-vs-shifted
loss/coupling access crossovers; unspecified big-O constants are not
reported as executable query counts.

A separate exact integer delay planner enforces each maximum oracle
passage count for explicit required passage paths, minimizing the
auxiliary clock length using the least feasible delay for each clock
length. This does not certify analytic truncation error for the full
dilation algorithm. 128 independent exhaustive small delay enumerations
check the finite minimum. Finally, the scalar-endpoint transfer-clock
reference validates the known open-map contraction, recursively
generates the exact delayed feedback polynomial and independently
replays the closed feedback inverse when it exists. Only a strict
loop infinity-norm contraction gives an absolute series-tail
certificate; a singular inverse or lack of this norm bound is not
misreported as convergence. In the simple delay-two geometric fixture
the clock-four polynomial is 3/8, closed value 1/2, and exact absolute
tail 1/8. 64 independent paths-versus-coefficients expansions verify
the multiport recursion and tail enclosure.

### Bounded multi-mapping control-flow routing and robust branch prediction

Zhang, Wu and Pang, [arXiv:2612.46248v1](https://arxiv.org/html/2612.46248v1)
(Dec. 29, listed Dec. 30), §§3–4, motivates retaining a bounded set of
physical mappings across compatible control-flow joins and returning to a
precompiled set at loop backedges. This reference solves the bounded declared
candidate problem exactly, rather than reproducing the paper's clustering or
hardware benchmark. It accepts at most seven physical sites, twelve distinct
candidate full permutations (explicit dummy tokens if needed), and 32 outcomes
per table. A reverse breadth-first tree on the physical edge-SWAP permutation
graph gives exact reachable distance and a replayable repair. Enumeration of
all nonempty candidate subsets within the budget minimizes the declared
integer weighted repair plus continuation cost; missing paths and hard repair
caps apply even at zero weight. Infeasibility is scoped to supplied candidates
and graph, not arbitrary quantum compilers.

For a line of four sites, two opposite token orders with weights 3:2 need
weighted cost 12 (two visits, six SWAPs each) when merged into one of the
two candidates, versus zero with both retained. An independent inversion-count
enumeration checks 128 fixtures, including infeasible instances. The loop
variant enforces closure of every declared backedge outcome of each selected
precompiled body and returns the actual SWAP witness for each transition. A
two-entry alternating loop has zero restoration cost for every iteration
count, whereas the one-entry zero-repair cap is infeasible. Its minimized
ledger is initial plus one weighted table per selected body; it does not claim
an expected execution cost for an unknown number of iterations.

For the prediction stage (§4.2), a supplied binary branch probability interval
with a common integer denominator allows exact worst expected cost and
worst regret over any probability in that interval. Affine expected costs
attain their extrema at the endpoints; regret relative to the best fixed
precompiled alternative is a maximum of affine differences, so the same
endpoint check is sufficient. All alternatives must supply complete costs
under both actual measurement outcomes, including repairs. Minimax cost and
minimax regret can choose different predictions. The interval itself is
declared rather than inferred, and the ledger does not assert that a prediction
determines a quantum measurement outcome. No physical runtime or paper's
reported percentage reduction is claimed.

### CSS cleaning-sequence hierarchy certificates and bidirectional circuit spread

Ehara and Haruna, [arXiv:2612.46273v1](https://arxiv.org/html/2612.46273v1)
(Dec. 29, listed Dec. 30), Proposition 1, Theorem 3 and Corollary 4,
derive a relative Clifford-hierarchy restriction from nested commutator support
intersections. We specialize to an exact binary CSS check matrix and finite
connected site graph, where a correctable erasure region can be cleaned of
every logical Pauli. For each candidate region E, the number of independent
logical X operators supported inside E is
|E| - rank(Z restricted to E) - rank(X) + rank(X restricted to its
complement), with the analogous Z formula. Both must vanish. Noncommuting
checks, invalid graphs and degenerate zero-logical-qubit codes are rejected.

The search explores intersections of graph neighborhoods of complements of
correctable cleaning regions, with radius 2^(j-1)s at level j. Equal
intersection states at the same level are equivalent for all future steps,
so deduplication preserves completeness within the supplied finite region
family and transition limit. The returned witness lists the cleaned regions,
radii, neighborhoods and exact intersection ranks. For the Steane code,
two specified three-site erasures produce a one-site correctable
intersection, certifying level 2 for code-preserving spread-zero unitaries.
The same region family does not certify spread one through level three; this
is not a lower bound or a proof that other cleaning regions cannot work.
Every one of 128 Steane erasure subsets agrees with independent exhaustive
logical-normalizer enumeration and 64 candidate searches agree with a direct
ordered census. Budget exhaustion is reported distinctly from complete
candidate-family failure.

A separate circuit support ledger propagates single-site cones through
disjoint-support layers in both time directions, giving a graph-distance
spread upper bound, sometimes sharper than depth times gate range. Four
serial nearest-edge layers on two separated parts of a seven-site line have
spread upper two, and a transversal layer has upper zero. An independent
exact Clifford symplectic propagation checks all three single-site Paulis
in both directions across 64 fixtures. Gate matrices and code preservation
are not inferred from supports; applying the hierarchy restriction requires
code preservation to be established separately.

### Exact projective constrained imaginary-time tangent and feasible pool fit

Cort Barrada et al., [arXiv:2612.46788v1](https://arxiv.org/html/2612.46788v1)
(Dec. 29, listed Dec. 30), Eqs. (2), (12)–(23), derive the state-dependent
constrained gradient and phase-optimized generator fit. The dense bounded
Gaussian-rational reference checks exact normalization, Hermitian operators,
and commuting constraint observables. It uses the real Euclidean inner
product on complex tangents and exact orthogonalization with coefficient
witnesses, so linearly dependent constraint and operator pools require
neither a numerical rank cutoff nor a regularizer. The constrained target is
minus the centered Hamiltonian action minus its projection onto the span of
centered constraint actions. Its energy rate equals minus twice its squared
norm. The ordinary fit projects onto the raw unitary tangent pool; the
joint fit adds the global phase direction. The exact residual loss reduction
equals the squared distance between the fits and is strict exactly when
the zero-phase fit has a nonzero phase component.

For a rational qubit state (3,4)/5, H=Z and pool {X+Y}, the zero-phase
residual squared is 288/625, versus 14112/210625 with phase optimization.
The reference reports every fitted constraint derivative and only certifies
the paper's conditional energy-rate identity when both fits preserve all
constraints to first order. With an additional Y expectation constraint,
the unconstrained joint fit violates that condition. A separate stronger
local alternative computes the exact nullspace of the constraint derivatives
in coefficient space and projects only into those feasible pool directions.
In the same constrained example the feasible local fit has zero energy
descent, rather than claiming an unavailable descent direction. Its residual
is never smaller than the unconstrained joint optimum and the feasible
energy-rate identity is independently checked. Coefficients need not be
minimum norm when redundant; the fitted physical tangent is unique.

The optional `npm run bench:projective-qite-crosscheck` compares 64 seeded
four-state complex Hamiltonian/pool fixtures, including dependent constraints
and generators, against independent NumPy least squares and SVD nullspaces.
The largest tangent, residual or energy-rate discrepancy was 4.66e-13;
the largest independently computed feasible constraint rate was 5.23e-14.
These are pointwise algebraic certificates and numerical cross-checks, not
a finite-step constraint-preservation, global trajectory error, hardware
speed, or global constrained-ground-state guarantee.

### Production pending-sweep matching retention

The bounded priority admission reference already selects a lexicographically
earliest maximum-cardinality set of jointly eligible pending tasks. The
ordinary per-task sweep previously did not use that certificate: an earlier
flexible task could consume the sole agent needed by a later constrained
task even when two assignments were possible. The new opt-in
`scheduling.pendingMatchingSweepMaxChecks` (positive bounded eligibility
check budget; absent or zero retains legacy behavior) extends the actual
`QuantumScheduler.reschedulePendingTasks` path without replacing its
configured quantum or classical score. Given a complete matching of the
admitted task set, remove the first task's matched edge. Reverse alternating
reachability from free agents identifies precisely the first-task agent
choices that admit an injective extension for all other selected tasks.
The scheduler scores only those choices, commits through the existing
lifecycle validation, and replans from live state after each synchronous
public event. In a stable snapshot with enough budget, this preserves
the priority-admitted maximum cardinality; it does not claim globally
maximum summed score or a guarantee under arbitrary external mutations.
If the eligibility budget is exhausted, no partial matching is applied;
the remainder uses the existing live greedy sweep. Each outer invocation
is bounded by the initial idle-agent count before any fallback.

The two-task/two-agent regression assigns both when the constrained task
has a unique agent, versus one for the documented legacy choice. An
independent brute-force extension oracle verifies every extendable choice
on 128 seeded graphs. Tests additionally cover capacity, tiny-budget
fallback, invalid configuration, live registry replacement between
commits, both configured QAOA and annealing single-task scorer paths, and lifecycle invariants. No QPU or external request is made.

### Stable optical Clifford spectral filter and conditional drive selection

Cao et al., [arXiv:2612.46369v1](https://arxiv.org/html/2612.46369v1)
(Dec. 29, listed Dec. 30), Supplement IX.2–IX.4, Eqs. S27–S45, analyze
the frequency, intensity and off-resonant sideband contributions to optical
single-qubit Clifford error. The numerical reference evaluates the symmetric
pulse wings, central idle plateau, rectangular drive and odd sideband
envelope using shifted-frequency sinc integrals instead of the displayed
rational expressions' removable poles at the Rabi frequency. The resulting
form factors are finite at DC and resonance. It implements the reported
stationary correlation factors and an optional finite pulse-count Fejér
weighting; the finite B factor differs from the infinite geometric sum by
at most 25/(24N) from the absolute weighted correlation series. The finite
structure option does not restore omitted end-pulse envelope corrections.

A separate spectral mass ledger handles bins of known integrated one-sided
frequency-noise variance and relative-intensity variance without assuming a
flat PSD inside a bin. The amplitude and derivative bounds
|L| <= ||envelope||_1 and |(L²)'| <= 4*pi*t_max*||envelope||_1², combined
with bounded structure-factor derivatives, enclose each modeled contribution
using its midpoint weight and bin half-width. A zero-width bin represents
a declared spectral line. Optional sideband terms are evaluated at their
declared trap frequency in the small-noise model. The conditional drive
selector uses a hard pulse+idle duration cap and minimizes the upper
modeled error, with caller-declared additional contributions; overlapping
intervals are explicitly reported as not strictly separated.

Independent composite Simpson quadrature checks 64 frequency/drive/idle
fixtures including DC and resonance, and sampled arbitrary spectral lines
are contained by the analytic mass-bin enclosures. The Rabi-rescaling
similarity is reproduced for zero idle. These are small-error numerical
model ledgers (binary64 arithmetic, not directed-rounding intervals), not
an experimental fidelity bound, a calibration authorization or a hardware
benchmark. No laboratory device is accessed.

### Joint-path robust dynamic prediction without independence assumptions

DynaMAP [arXiv:2612.46248v1](https://arxiv.org/html/2612.46248v1), §5.1,
uses independent outcomes at fixed probabilities in its evaluation. That is
not imposed on a device's actual paired mid-circuit measurements. When both
binary outcomes are jointly defined on every modeled execution, a common
integer denominator and two exact marginals constrain the joint 11 mass to
the Fréchet interval. Each complete four-path cost table is affine in that
mass, yielding exact endpoint minimum/maximum expected cost and worst regret
against any fixed precompiled alternative. Optional paired joint masses
must replay the marginals; a product law is reported only as a hypothetical
counterfactual, not a data estimate or default.

For routes A=[0,4,4,0] and B=[1,1,1,1], identical half/half marginals
admit positive correlation (A cost0), independence (A cost2), or negative
correlation (A cost4), whereas B costs1 throughout. The marginal-only
minimax rule chooses B and the positively correlated declared joint law
chooses A. Direct enumeration of all discrete joint tables on 128 fixtures
replays the exact cost and regret extrema. Zero-frequency outcomes still
require full path costs; the separate route feasibility machinery is not
skipped. Conditional non-visited measurements need explicit terminal or
prefix outcomes and are not silently imputed as zero. No statistical
confidence guarantee is inferred from finite counts.

### Exact Chebyshev mass certificates for higher-order quantum Gibbs preparation

Seebode et al., [arXiv:2612.46871v1](https://arxiv.org/html/2612.46871v1)
(Dec. 29, listed Dec. 30), Sec. II.2 and III.1, motivate higher-order Pauli
Hamiltonians and GQET preparation of a Gibbs purification. The bounded
reference constructs a rational Chebyshev polynomial for
exp[-tau(1+x)], tau=beta*alpha/2, x in [-1,1]. Expand the exponential
by Poisson-weighted powers of cos(theta); every power is a finite symmetric
binomial walk with nonnegative Chebyshev masses. Normalize truncated
masses by an exact rational upper bound on exp(tau), using the finite
Taylor sum and a geometric upper for its remaining terms. The alternating
Chebyshev coefficients are componentwise no larger in magnitude than
the true exponential's coefficients. Their absolute sum at most one
is a sufficient unit-circle GQSP polynomial bound. Their missing absolute
mass gives the exact uniform approximation error, attained at x=-1.
The least meeting degree within the declared truncated construction is
selected; insufficient normalization and a degree-budget miss are distinct
statuses. This is not the optimal asymptotic polynomial construction
or a synthesis of GQSP phase angles.

For the higher-order Pauli resource ledger, canonicalize duplicate
coefficients, remove the identity shift (the normalized Gibbs state
is invariant), and use the absolute coefficient sum alpha as a safe
LCU normalization. The traceless remainder has mean normalized eigenvalue
zero; Jensen gives a true shifted-filter purification amplitude lower
exp(-tau), further bounded rationally by the reciprocal exponential upper.
The polynomial uniform error gives a rational lower for postselection
probability, an upper for expected independent attempts, and, when the
lower is positive, a bound on normalized-state trace distance via
purification-vector normalization and partial trace. The ideal width
ledger is system plus equal purification register, LCU label ancillas
and a signal qubit when the transformation is nontrivial. It omits any
implementation-specific workspace and does not certify actual gate depth.
The zero Hamiltonian or beta=0 needs no transformation.

Independent dense scalar evaluations on 64 cases and 32 optional
SciPy dense noncommuting Pauli replays compare the polynomial matrix,
exact shifted exponential, postselection and normalized Gibbs state.
The maximum observed operator error was 5.136e-7 and normalized trace
distance 2.092e-5, both within their respective certificates up to
the benchmark's 1e-12 numerical comparison tolerance. The largest
numeric ratio to the uniform bound was 1.0000000012 due to floating
matrix evaluation; the minimum observed success lower-bound slack was
1.47e-5. The rational coefficient certificate itself does not use
floating eigensolvers. No QPU execution or training-speed improvement
is claimed.

### Joint product-space mass and strict structural support gaps

Miura et al., [arXiv:2612.46399v1](https://arxiv.org/html/2612.46399v1),
Sec. 2.4 Eq. (19), derive a reference-state infidelity lower bound for a
square Cartesian product of retained configurations from the two marginal
mass tails. The bounded integer reference generalizes this to rectangular
row/column budgets. Given a full joint nonnegative mass table, the marginal
upper is the smaller of the two top marginal masses. A deterministic
branch-and-bound searches common row choices, choosing the optimal columns
for each complete row set. Its suffix relaxation optimistically permits a
different set of remaining top rows in each column, then chooses the
largest allowed column masses. Every unopened branch retains its upper
bound, so stopping the search yields an exact interval rather than a false
optimum. The incumbent is always a replayable Cartesian product.

An equally sized unrestricted support can retain the largest R*C joint
masses; the difference between that mass and the certified product upper
is a lower bound on the structural support advantage. On the three-state
diagonal fixture a 2x2 product retains only two thirds, whereas an arbitrary
four-entry support retains everything. On an incompatible-margin
fixture the marginal mass upper of 8 tightens to the exact maximum cell
mass 5. An independent exhaustive rectangle census on 128 seeded matrices
confirms exact optima, incumbent replay and the intervals from a one-node
budget. Decimal string masses retain exact integers beyond binary64.

In exact-reference mode only, the product overlap bound converts into
a fixed-basis state infidelity bound (no energy threshold is inferred).
For observed joint counts, which may be useful for auditing factored
assignment-sampling support, the API deliberately reports only empirical
mass coverage and withholds true-state fidelity. No population inference,
independence assumption, chemistry result, QPU use, or quantum advantage
is claimed.

### Production QPU joint assignment support audit

The product-space observation in arXiv:2612.46399v1 §2.4 motivates a
local-only optional audit on the existing assignment bridge. It consumes
only the bridge's validated and aggregated legal assignments from an
actual supplied backend histogram. A caller names a nonempty proper
subset of submitted task IDs; the complementary factor is derived.
Projection keys are deterministically sorted, the submitted agent-index map
is retained for replay, and same-shot joint counts are preserved exactly. Bounds on retained joint support are reported
both conditional on valid reads and with the original raw-read
denominator; malformed/invalid reads are not silently removed from
that denominator. A requested factor budget is clipped to its observed
distinct support. More than 64 distinct projections in either factor
withholds the audit rather than truncating observations. The local
simulator's selected-state count summary is not expanded into an
invented joint histogram.

The option is validated before dispatch and stripped from provider
options. The ordinary assignment objective, selected best solution,
hard feasibility gates, and backend provenance are unchanged. The
scheduler batch execution report carries the optional evidence. The
injected-transport regression has three legal jointly observed states
with three reads each and one invalid read; a 2x2 product retains
6/9 valid reads, or 6/10 raw reads, whereas four unrestricted entries
retain 9/9 valid reads. The selected assignment is identical with
and without the audit. Tests reject an unknown partition before any
backend call, withhold over-capacity and local-histogram results, and
verify actual batch evidence and lifecycle invariants. A product of
two projections may contain incompatible or unseen combinations;
no synthetic assignment is represented as an observed shot, and
no true quantum-state fidelity or device independence is inferred.

### Spacetime entropy in the maximally mixed Pauli-channel special case

Ferradini, Wolf and Renner,
[arXiv:2612.45413v1](https://arxiv.org/abs/2612.45413) (Dec. 28, listed
Dec. 30), Appendix E.1 Eq. E7, identify the asymptotic spacetime
conditional entropy of a maximally mixed input given a later output
with the ordinary conditional entropy of the channel's normalized
Choi state when the environment has the specified independent input.
For a declared n-qubit Pauli mixture this Choi state is Bell-diagonal
with spectrum p, and its output marginal is maximally mixed. Therefore
the special-case conditional entropy is H(p)-n. The implementation
also reports ordinary unsmoothed Choi min/max-conditional entropy
(-log2(d max p) and 2 log2(sum sqrt p)-log2 d); Bell-diagonal Pauli
symmetry lets the conditioning-state optimization use I/d.
These ordinary Choi quantities are not presented as a general smooth
spacetime entropy solver. Entanglement and average gate fidelity and
the min-entropy sign are exact rational/integer evidence; logarithmic
entropies are numerical evaluations of the exact spectrum.

The identity temporal channel gives -1 bit for a single maximally
mixed qubit, complete depolarization +1 and equal dephasing zero.
The same entanglement fidelity 3/5 can coexist with positive or
negative coherent information for the specified input, depending on
whether the error mass is concentrated on one Pauli or spread
over all three. A two-qubit joint II/ZZ mixture gives -1 bit while
the product of the same marginal dephasing mixtures gives zero,
so marginal fidelity does not determine joint entropy.
Independent sequential composition uses exact Pauli-label XOR
convolution and requires an explicit independence declaration;
a supplied one-stage joint mixture can describe correlations directly.
A composition-pair budget exhaustion withholds the final spectrum
rather than mislabeling a partial channel. Independent Pauli-string
multiplication enumerates 128 deterministic replay fixtures, including
large integer weights. No quantum capacity, general process entropy,
finite-sample confidence, or hardware performance is inferred.

### Isolate worker-heavy correctness coverage without reducing its population

The ordinary native-coverage lane previously mixed the multi-worker
subspace/MA-QAOA correctness suites with hundreds of unrelated entry
files. The new full-test and native-coverage plans place the known
worker-heavy `subspace-parallel`, `ma-qaoa` and (where already included)
`ma-qaoa-long` files in isolated child processes. They remain fully
instrumented in the same declared coverage population; the existing
CI exclusion of the separately scheduled long MA-QAOA test, and all
named wall-clock timing policies, are unchanged. No timeout, assertion,
threshold or project coverage gate is loosened.

Native V8 artifacts from each successful lane share the same fresh
attempt directory. The coverage reader still requires every originally
planned entry file. A nonzero or unspawnable lane fails the entire
attempt, and an artifact-only retry reruns the entire identical
instrumented population in a distinct fresh directory. Lane names are
logged for diagnosis, and duplicate entry files are rejected before
launch. Targeted tests verify exact coverage population conservation,
order, failure and duplicate handling. A native two-process regression
writes complementary branches into one attempt directory, refuses
coverage until both distinct expected entry files exist, then combines
their V8 artifacts and passes the unchanged coverage gate. This tests
the new multi-lane collection mechanism, not an assumed wall-clock
speedup; the complete instrumented suite is still required.

### Continuous cost-constrained commuting Augustin witness gaps

Vazquez-Vilar, [arXiv:2612.46661v1](https://arxiv.org/html/2612.46661v1)
(Dec. 29, listed Dec. 30), Sec. III Definition 2, Eq. 18 and
Proposition 1, analyzes constrained Petz–Augustin capacity and
reliability exponents for memoryless classical–quantum channels.
The implementation specializes to commuting output distributions.
At a strictly positive auxiliary q and feasible input P, the weighted
Rényi divergence is convex in q: negative log of a positive concave
affinity. Its gradient gives a global supporting affine lower bound
on the minimum over the entire output simplex. Maximizing the
divergence vector at any fixed q over the continuous input cost
polytope gives an upper bound on constrained capacity. That linear
maximum enumerates affordable single symbols and boundary mixtures
of two symbols on opposite sides of the cost cap. Input witness
costs are checked with exact integers. The order is bounded away
from numerical singular endpoints, and logarithmic evaluations
use binary64 (not directed rounding).

A binary grid searches for good lower and upper witnesses independently.
The input grid is used only for lower witnesses; its auxiliary upper
calculation covers the continuous cost polytope, avoiding a false
grid-only capacity upper. An orthogonal binary channel capped at one
quarter costly symbols gives the binary Shannon entropy exactly
within numerical tolerance, and the symmetric binary channel
recovers its analytic order-half expression. An asymmetric channel
produces a small explicit continuous witness gap. The optional
`npm run bench:augustin-commuting-crosscheck` compares 32 seeded
models to independent nested SciPy scalar minimization/maximization:
the largest returned gap was 0.003537 nats and no numerical optimum
fell outside its witness envelope. Fixed-order rate contributions
are labeled as such, with the s>=1/2 random-coding domain flag.
This is not a global optimized reliability exponent, a finite-block
error guarantee, or a solver for general noncommuting cq channels.

### Exact finite codebook cost/reliability audit

Complementing the asymptotic cost-channel analysis of
[arXiv:2612.46661v1](https://arxiv.org/html/2612.46661v1), a bounded
classical commuting-memoryless reference computes exact finite-block
maximum-likelihood decoding error of a declared uniformly used distinct
codebook. Integer transition-row masses are converted to a common
denominator; likelihood products and the sum of maximum likelihood over
all output words are exact integers. The average success is this sum
divided by the message count and the product-channel denominator.
A deterministic first-codeword tie rule is used only for the separate
worst-message diagnostic; average ML error is independent of how ties
are assigned. Maximal versus average cost constraints are evaluated
exactly before scoring; exhausted likelihood work withholds the error.

The tiny-codebook optimizer enumerates feasible distinct subsets of the
bounded word universe, returning an optimal average-error certificate
only after complete enumeration. A truncated budget retains the best
feasible witness and an explicit trivial lower error of zero.
For a binary Z-channel with transitions 0→0 and 1→0/1 equally likely,
blocklength three, two uniform messages, and a per-use cost cap of
one third, the exact best maximal-cost codebook error is 1/4 while
the average-cost optimum is 1/8. This finite-block example does not
contradict the paper's asymptotic reliability equality in its stated
rate range. A separate direct census on 32 seeded channels replays
both cost modes and exact optimal values; ties, infeasible costs,
and interrupted enumeration are tested. The model does not assume
an experimental communication channel or provide a general quantum
coding theorem.

### Exact preserved-check Pauli stabilizer extension and minimal ancilla count

Bao, Ferko and March, [arXiv:2612.45463v1](https://arxiv.org/html/2612.45463v1),
Sec. 2 and the comparison to constrained stabilizer extension, motivate
adapting a working code to jointly correct old and new errors. The
new finite Pauli-only search retains every signed original stabilizer
on the original sites and adds exactly the number of checks required
to preserve its encoded dimension when adding up to two qubits.
GF(2) nullspace and signed-code-independent symplectic quotient
reduction remove redundant old stabilizer cosets. Each pure Pauli
pair product commuting with the old checks is either scalar already
or a conflict coset. A candidate extension is valid only if every
remaining coset anticommutes with a new check or belongs to their
span in the quotient. The identity branch is always included.
The bounded enumeration checks mutually commuting independent
new generators and an emitted witness must pass the existing
phase-aware Gaussian-rational Knill–Laflamme checker on the full
combined error set. The search does not split coherent errors or
claim completeness for general non-Pauli/nonstabilizer codes.

The repetition-code single-X versus double-X ambiguity is impossible
without changing the retained check family at zero extra qubits; one
added check on the enlarged register resolves it while retaining
one logical qubit. An independent physical Pauli census verifies
64 seeded small extension problems, and a two-added-check witness
passes full KL replay. The minimum-size wrapper, for a declared
error set acting on the original sites only, enumerates smaller
ancilla counts first under shared candidate and dynamic work budgets and reports minimality
only after all smaller sizes are completely excluded. New ancillas
are assumed error-free in that wrapper; the fixed-size API can
instead accept explicit Pauli errors on them. A budget-exhausted
smaller size never becomes a minimum proof. Dynamic candidate-compatibility
and conflict checks have their own explicit bound in addition to the
number of visited candidates. Check locality, recovery
circuit synthesis, full circuit-level fault tolerance and actual
hardware performance remain outside this certificate.

For each found added check, a separate signed-coset support optimizer
enumerates multiplication by subsets of the preserved stabilizers
using a Gray-code traversal. The resulting generator differs by an
element of the old signed stabilizer group, so it describes the same
code when retained with those checks. It minimizes the caller's
nonnegative per-site support cost within that coset if and only if
all subsets were enumerated; a truncated search reports a feasible
cost improvement without a minimum claim. Emitted subsets replay
word and sign, including phases from an even number of local
anticommutations. A signed four-site check reduces to a two-site
representative, and an XXXX/ZZXX product preserves the negative
phase of YYII. This is a declared measurement-support proxy, not
an optimized extraction circuit or a globally minimal generator
basis.

### Exact cascaded dark-state route invariants, finite transfer and rank limits

Wang et al., [arXiv:2612.46386v1](https://arxiv.org/html/2612.46386v1)
(Dec. 29, listed Dec. 30), Eqs. 5–8 and Supplement S3/S5, show that
complete protection reduces the cumulative normalized couplings
to logistic flows with shared odds translation. The reference uses
rational z=exp(tau), where tau is the integrated nonnegative coupling,
to evolve cumulative masses exactly rather than discretizing that ODE.
It verifies all adjacent odds-ratio invariants and the reduced-time
derivative p_j(sum downstream minus sum upstream). Strictly positive
interior coupling masses are required. A general finite endpoint
inverse design for a declared positive downstream distribution uses
the logistic inverse, then independently replays the desired endpoint.
The required odds multiplier and an optional cap are exact rationals;
the reduced-time logarithm is a numerical estimate.

For exact dark initialization, target fidelity equals the final
first-coupling mass, and the actual physical-node initial state
also has a bright component. The full-protection propagator gives
the exact corrected target probability (v-u)^2/[v(1-u)] for initial
u and final v, with radiative loss u(1-1/z). Equal one-to-three
routing with endpoints 1/100 and 99/100 has z=9801, ideal dark target
99/100, actual first-node target 9604/9801 and loss 98/9801. For the
four-node upstream/downstream 2+2 split, the same expression for
the cumulative upstream mass gives the sole nonzero squared singular
value; the other is exactly zero. Complete rank-three protection
therefore does not transmit a two-dimensional encoding. A separate
pointwise rational complex frame-jet certificate directly tests
the reduced protection condition S33, including darkness,
orthonormal derivative, leakage from the selected frame, and its
internal Hermitian generator. A stationary rank-one frame can satisfy
the condition while a larger stationary dark frame fails; introducing
the appropriate moving derivative restores exact protection at the
declared point. This is not a global reduced-control trajectory solver.

The exact cumulative formulas are replayed on 128 rational fixtures.
Optional `npm run bench:cascaded-dark-routing-crosscheck` independently
integrates the original lower-triangular dissipative single-excitation
ODE for 32 seeded 3–6-node routes. The largest observable discrepancy
was 5.15e-12 and the largest nominally forbidden second singular value
was 1.17e-12 in floating arithmetic. These are ideal model certificates
and numerical replays, not physical coupling waveform calibration,
device loss measurement, or a hardware execution claim.

### Typed fault-tolerant logical SSA and physical resource lifetimes

Miniskar et al., [arXiv:2611.13301v1](https://arxiv.org/html/2611.13301v1),
Secs. 3–4, motivate error-correction-aware typed SSA values and compiler
resource accounting. This bounded TypeScript reference verifies a
straight-line logical IR, with explicit code family/distance/block
costs and declared supported Clifford gates. Each quantum logical
value is linear (consumed once, fresh output), while all its SSA
versions retain the same physical block lineage. Two- and three-block
operations reject aliasing and incompatible ECC types. Typed T/CCZ
resources are consumed once; a 15-to-1 distillation operation requires
15 distinct T inputs in the same declared ECC type. No state
distillation quality or gate decomposition is inferred.

Syndrome width is tied to the ECC metadata and the syndrome token is
bound to the post-extraction logical value. Correction consumes it,
or deferral converts it to a typed Pauli-frame token, which must be
applied before an ordinary gate or measurement. Stale/cross-logical
tokens, premature feedforward, wrong magic kind and dangling linear
resources fail closed. This deliberately conservative frame subset
does not implement arbitrary Clifford frame propagation.

The resource ledger evaluates half-open intervals of persistent logical
and magic blocks plus declared temporary syndrome/factory workspace.
Peak physical resources are not inflated by SSA versions, and a
magic-state distillation can occupy substantially more space than the
encoded circuit. In the synthetic declared-budget regression a
seven-qubit logical block plus 15 ten-qubit input resources and
20-qubit distillation workspace peaks at 177 physical qubits.
Independent literal time-slot enumeration checks all three peak
resource counts on 64 seeded programs. These are typed dataflow and
declared resource-lifetime certificates, not actual MLIR, physical
lowering, code-dependent gate synthesis, logical error estimates
or a fault-tolerance proof.

### Critical-path typed FT scheduling versus exact serial peak-space search

The typed FT compiler design of arXiv:2611.13301v1 exposes resource
requirements before physical lowering. A separate reference schedules
the verified logical SSA program and compares two different objectives.
A serial listing first verifies all types and resource obligations.
The SSA producer edges, including syndrome/frame and feedforward
dependencies, give an earliest-start schedule whose makespan is the
unconstrained precedence critical path. For a serial execution the
live physical footprint at an operation boundary depends only on
the subset of completed operations, because each operation's
persistent resource allocation/release delta is fixed by the
validated SSA lineage. Its temporary workspace affects only the
during-operation peak. A bounded subset-state dynamic program
retains the smallest previous peak at each completed subset, proving
the minimum physical peak over all serial topological orders when
complete. An incomplete search keeps a replayed serial witness and
does not assert optimality. The minimum per-operation necessary
physical footprint gives an independent lower bound applicable even
to parallel schedules.

Two independent logical blocks with magic-state preparation can
finish in four declared cycles at peak 34 qubits using the
earliest schedule, versus ten cycles at peak 17 with the exact
serial ordering. At cap17 the returned choice is the serial
witness; cap16 is below a necessary local footprint. An independent
literal topological-order census on 32 cases checks the exact peak,
and syndrome workspace follows the ECC identity even when two
codes have identical persistent block widths. Every emitted option
is replayed by the typed logical IR verifier. The result does not
claim a globally optimal *parallel* time-space tradeoff, actual
factory yield, or physical hardware timing.

### Affine symbolic Pauli-frame propagation and explicit nonlinear barriers

The FTQC dialect work [arXiv:2611.13301v1](https://arxiv.org/html/2611.13301v1),
Sec. 4.4, motivates deferring Pauli corrections through Clifford
computation. A separate compiler reference tracks each symbolic
X/Z frame as an affine GF(2) parity over available raw classical bits.
H, S/SDG, CNOT, CZ and SWAP conjugation update the parity expressions
without physical corrections; Pauli gates change only an irrelevant
global sign. Destructive X/Y/Z measurement outputs a corrected
logical-bit expression, with alias substitution and explicit
readout readiness. A later correction or conditional gate can
use that logical bit without treating it as a new independent
measurement. Reset clears the measured qubit's frame.

A diagonal T/TDG/CCZ gate commutes with Z-only frames. If an X
component may be nonzero, the reference emits explicit physical
corrections before the gate rather than silently commuting a
non-Clifford frame. Conditional Clifford gates likewise materialize
their frames first, avoiding nonlinear products of classical bits
in the affine model. Equal X/Z parities can use a single Y
correction up to global phase. Operation overlap, inactive qubits,
premature classical data and parity-work exhaustion fail closed.
Independent Boolean Clifford propagation on every assignment of
two symbolic bits across 64 seeded circuits replays all measurement
flips. The returned pre-gate actions are a semantic order ledger;
physical correction durations, fault propagation and packed
controller-cycle feasibility require separate scheduling and
verification. No hardware or decoder quality claim is made.

### Shared affine XOR feedforward DAG and classical launch schedule

The typed FT/Pauli-frame workflow of arXiv:2611.13301v1 and the existing
vector-controller resource model motivate explicit classical parity
readiness rather than treating a multi-bit parity as an instantaneous
single bit. A bounded scheduler canonicalizes affine expressions,
cancels repeated raw bits, shares identical subset XOR nodes and
prunes unused intermediate nodes. The fixed DAG is constructed with
earliest critical-ready pairing and scheduled by dependency-aware
priority queues under a pipelined XOR start cap and result latency.
The constant is represented by decision-polarity inversion rather
than an extra XOR. Each condition reports its actual ready cycle and
a critical-path lower bound for its chosen DAG; overdue cases are
explicit. Node, parity-work and launch capacities are bounded.

For a four-bit condition and a shared two-bit prefix with latency two,
two XOR starts per cycle meet the four-cycle deadline, whereas one
start per cycle delays the four-bit result to cycle five. The prefix
is shared rather than recomputed. Independent replay reconstructs
the exact support and readiness of every node, checks launch counts,
and validates each condition; 64 seeded truth-table sweeps enumerate
every assignment of four raw bits. This is not a globally optimal
XOR circuit synthesis or a guarantee for arbitrary physical ALUs.

### Bind verified affine parity into the fixed-cycle vector ISA lowering

The existing vector ISA lowerer accepted only raw measurement bit
conditions. The new path validates the same source operation identity,
exclusive qubits and legacy raw-readout causality before constructing
classical affine conditions from actual measurement producers. Raw
names bind to explicit source measurement bits, which become ready
one cycle after their fixed measurement cycle. The replayed shared
XOR DAG provides derived bit identifiers and their verified ready
cycles; only this internal path can admit a derived bit. Unknown raw
bits, mixed legacy/affine conditions, invalid source shapes or
noncausal classical deadlines fail closed. An overdue XOR withholds
the vector packet result rather than silently moving a quantum gate.

Conditions that share the same parity and effective polarity are
lowered together. A known false condition records its skipped source
ID explicitly, and a known true condition becomes unconditional;
the source population is replayed including skips. The wrapper
digest binds the original affine program. In the fixture two raw
measurements at cycle zero feed a single latency-one XOR which
becomes available at cycle two and controls two grouped vector lanes.
An attempted issue at cycle one is rejected. Existing raw-condition
lowering and independent packet-witness tests remain unchanged; the
affine wrapper additionally verifies its own derived-bit schedule,
rather than accepting arbitrary ready-bit declarations. This is a
fixed-cycle ledger, not a physical controller executable or
hardware throughput measurement.

### Finite atom reload reserve, burst feasibility and independent loss risk

Motivation: [arXiv:2609.10079v2](https://arxiv.org/abs/2609.10079v2), revised 2026-12-29, Sec. VIII-C.3. The new `certifyNeutralAtomReloadReserve` distinguishes aggregate supply from round-by-round availability: supply arrives before demand, finite capacity discards overflow, and backward requirements give the exact minimum initial reserve; a 1-Lipschitz final-inventory map proves infeasibility of a closed cycle when the minimum feasible start cannot replenish itself. `evaluateStochasticNeutralAtomReload` uses integer Poisson-binomial convolution and survival inventory dynamic programming under explicitly independent, declared finite loss trials. `minimizeStochasticReloadReserve` shares a bounded transition budget across monotone risk-target search; it never reports an unproved minimum. In a two-atom half-loss fixture, stockout probability is 3/4, 1/4, and 0 for starting reserves 0, 1, and 2. 128 deterministic and 64 stochastic exhaustive trajectory cases check the exact reference. This model is not a device calibration or a correlated-loss forecast.

### Exact adaptive binary-syndrome decision reference

[arXiv:2612.30517v1](https://arxiv.org/abs/2612.30517v1), 2026-12-18, Sec. II, motivates an extraction-noise versus information tradeoff. `optimizeAdaptiveBinarySyndrome` is a restricted binary hidden-parity model: independent declared action-dependent symmetric parity flips and noisy parity observations, a fixed time horizon and a hard pathwise extraction cap. An exact integer Bellman recursion minimizes terminal MAP risk, separately enumerating every same-cap open-loop extraction schedule; an optimal-policy DAG records beliefs, decisions and observation edges. A four-round fixture gives exact terminal risks 0.386176 adaptive versus 0.4 optimal fixed, a finite-model gap of 0.013824; 32 independently enumerated hidden-state trajectories replay the policy and all fixed schedules. Budget exhaustion publishes no optimum. This is neither a reproduction of the paper's learned surface-code policy nor a logical-error-rate or hardware performance claim.

### Matching-preserving scheduling within the existing predicate budget

The opt-in live pending matching sweep now shares the actual capability-predicate results within each synchronous planning round. Ordered transversal-matroid admission and exact alternating reachability consume the same frozen eligibility graph instead of charging duplicate calls against the configured budget. Cache state is discarded before every live replan following a committed assignment; synchronous listener mutations therefore cannot resurrect old eligibility. In the two-task/two-agent scarcity fixture, five distinct predicate calls suffice for both assignments, where repeated queries would have caused greedy fallback before the first commit. This is a deterministic classical scheduling improvement that preserves the configured quantum scoring path, not a hardware quantum-advantage claim.

### End-to-end symbolic frame to vector-controller lowering

`compileSymbolicFtVectorPipeline` composes the previously verified affine Pauli-frame tracker, shared XOR feedforward scheduler, and vector packet/resource ledger into one bounded pass. A declared six-microcycle template assigns pre-gate X/Z materialization, Y decompositions up to global phase, X/Y measurement basis changes, and raw readout; arbitrary external bit producers and native CCZ are rejected rather than invented. Actual physical measurement IDs bind every conditional parity to its producer; skipped symbolic corrections are tracked, logical readout parity and deferred final frames remain explicit, and a missed classical deadline withholds the vector witness. In the two-readout fixture one shared XOR becomes ready at microcycle 6 before a T gate; increasing declared XOR latency from one to two makes the same schedule fail. This is a deterministic template, motivated by [arXiv:2611.13301v1](https://arxiv.org/abs/2611.13301v1) and [arXiv:2612.05937v1](https://arxiv.org/abs/2612.05937v1), not executable QPU code or measured hardware timing.

### Exact witness-sector conditioning versus independent bridge folding

[arXiv:2612.01694v1](https://arxiv.org/abs/2612.01694v1), 2026-12-01, Sec. III.2. `auditExtrinsicSectorFolding` enumerates a bounded declared independent binary-fault model, obtaining exact per-event posterior marginals using only the opposite-sector witness syndrome. It then separately compares exact joint primary logical MAP and the independently folded posterior approximation, preserving the original primary projection signatures. Two faults with priors 3/4 and 1/4 conditioned on their odd witness XOR have marginals 9/10 and 1/10: exact common-column parity is one, independent folding gives 0.82. The audit reports any true-model excess MAP risk from the approximation; impossible observations or exhausted work return no fabricated posterior. 64 direct fault censuses cross-check exact marginals and logical distributions. This is a finite reference for the paper's correlation limitation, not a BP or hardware decoder reproduction.

### Staged Bell buffering: generation-bound decisions and FIFO admission

[arXiv:2612.47008v1](https://arxiv.org/abs/2612.47008v1), Sec. II-C and III-B, motivates `replayStagedBellBuffer`: a deterministic event replay of background-pair purification and final-stage service-memory admission. Promotion prefers ordinary background pairs; unchanged selected input generations cannot consume another start ticket, background purification does not reserve G, and the FIFO final admission queue rechecks both pairs and the per-qubit concurrency cap. Distinguish unreserved G memories from actually occupied eligible ones; having an unreserved empty G does not serve an application request. Expiry prevents successful completion on stale inputs. A fixture declines once across four unchanged observations and draws again only after a selected generation changes; other fixtures show background failure preserving G and a waiting final-stage request invalidated by consumption. Declared tickets and completion outcomes are trace inputs, not random or real network outcomes; no fidelity or hardware timing claim.

### Exact finite nonuniform magic-state scheduling

Motivated by [arXiv:2612.14103v1](https://arxiv.org/abs/2612.14103v1), logical compilation stage 2, `optimizeFiniteMagicBatches` extends the bounded reference to finite explicitly nonuniform releases, capped persistent storage, direct batch-start supply, a single commuting-batch processor and declared per-rotation measurement durations (batch duration is their maximum). Anticommuting original-order dependencies remain hard. A time/inventory/completed-subset dynamic program optimizes the finite-horizon completion tick, including deliberate waits; resource and dependency witnesses replay every batch, and budget exhaustion withholds an optimum. Two commuting rotations of duration three, one initial state and one state at tick one, finish at tick four by waiting instead of tick six by running separately. A zero-storage case verifies direct consumption and busy-period overflow. 64 independent cycle-by-cycle schedule enumerations verify the optimum. No physical factory, QLDPC surgery or quantum speedup is inferred.

### Native coverage coordinate integrity across process lanes

The native V8 coverage collector now refuses different source-map mappings or generated-line lengths for the same project source across different reports, and mapped/unmapped coordinates cannot silently mix for a common source URL. These are conversion-integrity failures, not transient collection retries. The existing expected-test-population gate, complete fresh-attempt retry and coverage thresholds remain unchanged. Independent negative fixtures cover differing map coordinates, differing mappings, and mixed presence. A census of the previous complete instrumented run found 1,354 reports, 462 distinct mapped project source files, zero conflicting maps and zero mixed mapped/unmapped sources.

### Exact Bell-diagonal DEJMPS conditional output and staged background model

[arXiv:2612.47008v1](https://arxiv.org/abs/2612.47008v1), Sec. II-C/III-A, motivates an exact ideal Bell-diagonal kernel `evaluateBellDiagonalDejmps` with explicitly labeled (x,z) Pauli Bell states, accepting either separate independent inputs or a fully declared joint distribution. The bilateral Rx rotation and bilateral CNOT accept equal target readout parity; output probabilities and unconditional retained mass remain separate. All 16 pure Bell-label pairs are checked against an independent four-qubit complex statevector simulation. Equal individual marginals can have acceptance 1/2 under independence and 1 under a declared correlated joint. `evaluateStagedBellDejmps` composes independent initial-pair and memory-channel assumptions with declared visibility retentions, preserves aged service G on background failure, and distinguishes background success, conditional final acceptance and joint final success. This is ideal Bell-diagonal model evidence, not actual device fidelity or an observed network run.

### End-to-end staged Bell-buffer conditional outcome audit

`auditStagedBellBufferOutcomes` composes the generation-bound staged event replay with the ideal Bell-diagonal DEJMPS kernel and independent declared isotropic visibility retention per tick. Raw quantum-state identities must exactly cover the arrival population. Every successful output inherits the conditional Bell state at the actual completion time, and consumed pairs expose predicted target fidelity after storage. The product of conditional success/failure probabilities is scoped to the given arrivals and startup tickets, not their likelihood or experimental fidelity. Impossible declared parity outcomes fail closed; expiry-caused failure is explicitly not modeled as a DEJMPS parity sample. Four tests cover perfect staged flow, an impossible claimed success, aged-state conditioning, and expiry. Motivation: [arXiv:2612.47008v1](https://arxiv.org/abs/2612.47008v1), Sec. II-C/III-A/III-B.

### Robust worker correctness partition after a measured per-file timeout

A full local shard run on the unchanged 45-second limit terminated `subspace-parallel.test.ts` at 45.110 s after five successfully completed tests; the remaining assertions were not executed. No failure or timeout is counted as a pass. The suite is now decomposed into three exclusive files for construction/evolution and serialization (5 tests), async/repeat trajectories (2), and deadline/cancellation/startup/fallback lifecycle (7), using the exact prior fixture calculations and all 14 original test titles and bodies. The shard, full-test and native-coverage plans classify all three as worker-heavy, preserve the 45-second per-file deadline and ensure the discovered subspace partition is complete; no timing or correctness assertion was removed or relaxed. The test-plan regression verifies all three remain in the instrumented population and run exclusively. This changes execution granularity rather than eligibility or coverage thresholds.

### Exact fermionic correlation entanglement indicators

[arXiv:2612.45422v1](https://arxiv.org/abs/2612.45422v1), announced 2026-12-30, Eq. 2 and 8–14. `certifyFermionicCorrelationEntanglement` verifies a bounded complex Hermitian number-conserving correlation matrix satisfies (0\le C\le I) by exact realified integer inertia. Under declared local parity superselection, nonzero cross-block covariance certifies entanglement but zero does not prove separability of a non-Gaussian state. The alpha-two one-body entropy-difference and Petz divergence exponent ratios are exact rational values, including physical singular support via zero-pivot Schur energy elimination (rather than regularized inverse). Four tests include 64 independent two-mode closed-form cases, a full-occupation spectator dilution, complex rotation, and a four-mode independent SymPy result exp(R2)=142/133, exp(D2)=4057/3780; a local orbital dephasing reduces exp(D2) to 25343/24192. These are correlation-based indicators on declared moments, not full mixed-state entanglement measures or measured results.

### Certified two-Weyl GKP entanglement from exact confidence boxes

[arXiv:2612.45406v1](https://arxiv.org/abs/2612.45406v1), announced 2026-12-30, Theorems 5–6, Eq. 8, 59 and 107. `certifyGkpWeylPlateau` only admits calibration intervals wholly inside the proved positive local [pi/2,pi] plateau. It computes conservative squared modulus bounds of complex characteristic-function boxes and compares their sum of square roots to one exactly, without rounding a strict violation. Declared simultaneous box failures combine by a union bound, without inferring independence. A certified violation implies non-Gaussian entanglement; the additional NPT conclusion is limited to one exact local product pi within this plateau, where the theorem gives equality of separability and PPT bounds. Outside the domain or without strict confidence-qualified violation there is no certificate. Three tests include 64 direct radical comparisons and threshold, calibration and unit-disk negative controls.

### Finite-shot GKP Weyl witness with simultaneous quantization and statistical bounds

`certifyGkpWeylShots` implements a finite declared measurement-reference path for [arXiv:2612.45406v1](https://arxiv.org/abs/2612.45406v1), Eq. 4–5 measurement prescription. Separate identified ensembles of quantized unit-circle outcomes are required. Under declared IID within each ensemble, the mean complex-vector squared error is at most 1/N, so Markov yields a valid simultaneous modulus confidence bound, without treating its real and imaginary coordinates as independent. Bounded deterministic coordinate quantization is included and integer-grid endpoints and failure probabilities round outward. A physical-unit-circle compatibility check and duplicate shot check fail closed; the resulting boxes feed the exact prior Weyl plateau certificate. For N=100, radius 1/5 and two perfect declared ensembles, the per-group failure upper bound is 1/4 and combined confidence at least 1/2. Three tests check small sample non-certification, signed quantization and directed rounding. Statistical claims are conditional on the declared sample/quantization assumptions, not hardware observation.

### Finite QShell reservation-bound round-robin syndrome trace replay

[arXiv:2612.46409v1](https://arxiv.org/abs/2612.46409v1), submitted 2026-12-29, decoder-services and control-plane contract. `replayQShellRoundRobinTrace` first replays the existing loaded-service admission proof, then verifies every finite record against its context, syndrome schema, payload and loaded image identity. Declared fallback activation and in/out routes consume real ticks; serial rotating order includes reserved contexts but skips inactive ones. Per-record correction time, strict deadline, per-service arrival gap, one-outstanding-record obligation, sequence identity and queue occupancy are checked independently from reservation feasibility. A valid reservation can still yield a violated trace. Three tests include 32 separate cycle-by-cycle simulations, stale image, illegal fallback and budget exhaustion. This is a deterministic contract/timing replay, not an FPGA run or decoder-quality measurement.

### Read-only live pending matching admission certificate

The actual opt-in pending scheduling path and new `QuantumScheduler.inspectPendingMatchingAdmission(maxChecks)` share one bounded matching planner. Within the synchronous candidate universe it caches actual hard-eligibility predicates, runs ordered transversal-matroid admission and exact reverse reachability, and independently replays any Hall deficiency against the same graph. The diagnostic returns only task/agent IDs, cardinality up to the live concurrency cap, the first assignment's extendable agents and the Hall witness, without scoring or committing a task. Exhausted work publishes no cardinality claim. Lifecycle candidate collection deduplicates stale repeated pending IDs (a duplicate cannot justify increased matching cardinality). Regressions verify a two-task/two-agent certificate in four distinct predicates, unchanged task state and later actual assignment, a named Hall deficiency, and stale repeated bucket entries. This is a point-in-time deterministic certificate, not future availability or an objective-optimal assignment guarantee.

### Exact mandatory QShell route co-allocation

[arXiv:2612.46409v1](https://arxiv.org/abs/2612.46409v1), service reservation and dynamic control-plane motivation. `optimizeQShellRoutes` selects only the caller's finite primary/fallback route options for mandatory contexts against the fixed loaded device/service contracts. It maximizes minimum strict deadline slack, then minimizes the sum of each context's worst route latency. A partial capacity or deadline violation cannot be repaired by adding more contexts; increasing reservation occupancy cannot improve slack or decrease total latency, enabling sound pruning. The evaluator charges singleton and branch examinations to a shared budget. Exhaustion yields only the best feasible witness found, not an optimum. Fixtures compare two contexts allocated together versus separately, capacity reserved by inactive fallback, and 32 direct route-product enumerations. No new FPGA configuration or hardware timing result is claimed.

### Equal-budget monotone QAOA geometry refinement

[arXiv:2612.45824v1](https://arxiv.org/abs/2612.45824v1), announced 2026-12-30, motivates distinguishing geometry accuracy from actual optimization. `refineQaoaGeometryWithinBudget` runs identity, exact statevector QFIM, and explicitly supplied fixed Gram-factor geometry arms from one shared baseline. Each receives an equal evaluation cap derived from the same total tangent-work budget; every attempted backtracking trial counts even when rejected, accepted updates require a strict evaluated improvement above the numeric floor, and proposals are kept in the bounded angle domain. The shared normalized metric and direction helpers use the same ridge-stabilized Cholesky method as the earlier matched one-step reference. The resulting histories expose energy, evaluation cost and stop reasons; the supplied factor is not evidence of learning, and classical tangent evaluations are not QPU query counts.

### Frozen finite-shot downstream QAOA objective gate

[arXiv:2612.45824v1](https://arxiv.org/abs/2612.45824v1), announced 2026-12-30, motivates separating geometry reconstruction from measured downstream objective improvement. `freezeQaoaHeldoutObjective` binds the declared integer Ising model, exact proposal angles, baseline identity, confidence rule and freeze time. The finite all-state spectrum supplies exact objective endpoints. `auditQaoaHeldoutObjective` requires a complete raw coordinate-zero-first histogram from each distinct post-freeze execution, same evidence-origin label and an explicit independent-fresh-shot assumption. Bounded variance and Chebyshev give exact rational simultaneous intervals; union correction covers all proposals and a strict baseline-lower minus candidate-upper margin beyond the frozen target is required. This prevents a favorable sample mean or geometry score from substituting for a confidence-qualified comparison. Tests include population, execution reuse, post-hoc angles, provenance mixing, signed coordinate ordering and low-count non-certification. No device run or quantum advantage is inferred.

### Geometry proposal to frozen held-out objective pipeline

`prepareQaoaGeometryHeldoutPipeline` connects the matched-budget classical QAOA geometry refinement to the exact frozen finite-shot objective gate using the same declared integer Ising objective. The classical tangent stage converts those coefficients to binary64 for bounded simulation, while the downstream gate recomputes raw-bitstring energies on the original exact rational scale. A single plan freezes the baseline and distinct selected arm angles; exactly equal angle vectors share one representative cohort, and no distinct proposal means no measurement request, confidence allocation and objective identity; it is explicitly awaiting independent shot ensembles, not pretending to have measured them. A synthetic end-to-end negative-control test verifies matching proposal binding and invalidation after post-freeze angle replacement. Motivation: [arXiv:2612.45824v1](https://arxiv.org/abs/2612.45824v1), geometry reconstruction versus downstream energy comparison.

### Exact graph-state common-GHZ broadcast fidelity certificate

[arXiv:2612.46843v1](https://arxiv.org/abs/2612.46843v1), announced 2026-12-30, Theorem 3 Eq.10. `certifyGraphStateBroadcastFidelity` checks an actual graph vertex cover and binary cut rank, using exact GF(2) elimination. Only equal cover size r and cut rank r enable the theorem: for m copies and declared common GHZ dimension K and Charlie outgoing record count M, optimal squared fidelity is min(1,K/2^(mr),M/2^(m(r-s))) with s determined by Charlie's incident edges. Exact integers yield perfect-preparation resource requirements and avoid overflow; no equality claim is emitted for mismatched witnesses. `searchGraphStateBroadcastWitness` searches finite subsets, proves equality when found and distinguishes exhaustive nonexistence from budget exhaustion. Fixtures include the paper's four-site path, a triangle that fails the condition, an even cycle, and 64 small forests cross-checked with independent minimum-cover enumeration. The result assumes the ideal common-source model and free receiver messages, not a routed network or hardware run.

### Graph-state broadcast rate under independent GHZ source topology

[arXiv:2612.46843v1](https://arxiv.org/abs/2612.46843v1), Theorem 2 Eq.9: connected receiver components formed by overlapping GHZ sources separate total-correlation cost from within-group regularized relative entanglement. `boundGraphStateSourceTopologyRate` derives components from actual source subsets and computes every graph-state marginal entropy by exact GF(2) cut rank. Edge-free induced graphs have separable marginals (a mixture of local Z-shifted product states); pure disconnected groups admit cut-rank/vertex-cover bounds. Mixed entangled groups keep honest lower/upper bounds rather than replacing regularized entanglement by a marginal entropy. When all receivers connect, Theorems 1 and 3 can give the exact common-source rate from an equal graph cover/cut witness. Three tests compare singleton Bell links versus overlapping GHZ sources, an isolated receiver Bell group and an unresolved mixed-group interval, with 32 independent singleton-source rank checks. No physical distribution or network-latency claim.

### Exact finite GHZ and broadcast-bit allocation across independent graph-state targets

`optimizeGraphBroadcastBudgetAllocation` composes certified Theorem 3 witnesses from [arXiv:2612.46843v1](https://arxiv.org/abs/2612.46843v1) with a two-dimensional bounded resource allocator. For powers-of-two GHZ dimensions and outgoing record counts, a target's squared fidelity is exactly (2^{-\max(0,R-k,C-b)}), where R and C are its certified perfect GHZ-qubit and bit requirements. Under independent product protocols, the DP minimizes weighted negative log2 squared fidelity, breaking ties by unweighted product fidelity and then avoiding wasted resources. It needs only each achievable deficit's minimal pair of consumed resources; exact graph witnesses are mandatory and a work limit never exposes a partial plan as optimal. Three tests include two-resource scarcity, weighted priority, and 32 independent explicit allocation censuses. This is optimal for the declared independent product protocols, not for arbitrary joint multi-target LOCC.

### Exact rank-one projective multiparameter compatibility with a decoupled reference

[arXiv:2612.46821v1](https://arxiv.org/abs/2612.46821v1), announced 2026-12-30, Eq. 14–17. `evaluateProjectiveProbeCompatibility` requires a positive-definite unit-diagonal Hermitian Gram for linearly independent projected states, solves the probe-overlap normalization exactly, and exposes separate probe, statistical and weak-commutativity conditions through rational QFIM and imaginary overlap matrices. `certifyProjectiveReferenceCompatibility` checks whether all off-diagonal overlaps can be gauged to 1/2, including genuine complex cycle-phase consistency, then constructs and replays a compatible normalized-probe overlap witness with a decoupled zero-generator reference. The two-generator reference weight is 1/3 and a compatible three-generator gauge has 1/4. Magnitude-only frustrated cycles, absent reference mode, impossible normalization and singular Gram are rejected or explicitly out of scope. Three tests verify exact matrices and negative controls. This is single-particle projective geometry, not a claim of simultaneous hardware estimation or multiparameter advantage.

### QAOA tangent real and imaginary geometry diagnostics

Motivated by [arXiv:2612.46821v1](https://arxiv.org/abs/2612.46821v1), projected tangent overlap conditions, the actual bounded QAOA tangent reference now retains the imaginary antisymmetric (4\operatorname{Im}\langle\partial_i\psi_\perp|\partial_j\psi_\perp\rangle) alongside the existing real QFIM, using the same charged complex inner product. `auditQaoaTangentCompatibility` separately reports numeric weak-commutativity, off-diagonal real correlations, and whether parameter variances are nonzero; tolerance and normalized correlation are explicit. In the analytic single-qubit shared-angle QAOA fixture at gamma=pi/4 the QFIM is 4I yet the imaginary cross-block entry is 4, so diagonal metric alone does not establish compatible multiparameter estimation. At gamma=0 the imaginary part vanishes but a parameter variance also vanishes. Existing derivative tests and two new analytic tests passed. These are floating-point statevector diagnostics for general QAOA generators, not a projective-reference theorem or actual hardware measurement certificate.

### Exact two-projector conjugate-pair and Bell resource ladder

[arXiv:2612.46821v1](https://arxiv.org/abs/2612.46821v1), Eq. 39–45 and 49. `certifyTwoProjectorResourceLadder` tests the analytic compatible interval using the exact squared overlap (1/4\le\epsilon^2\le1/2), computes reference weight and per-particle curvature magnitude squared, and keeps reference, conjugate probe, particle-label and joint-readout resources distinct. Even conjugate products cancel aggregate curvature while retaining N I quantum Fisher information; local-only information fraction receives an outward rational square-root bracket rather than an unjustified optimal measurement claim. The separate entangled rung is explicitly restricted to two-particle Bell probes and its exact collective QFIM, with full compatibility at squared overlap 1/2. Three tests verify endpoint resources, interior local-readout loss, and 32 independent scalar interval comparisons. No measurement was run on a device.

### Same-instance exact assignment penalty ablation

`compareAssignmentPenaltyAblation` applies [arXiv:2612.46761v1](https://arxiv.org/abs/2612.46761v1) penalty calibration ideas to one frozen hard assignment objective. A normalized zero-penalty identity binds configured, zero, strict uniform critical, exact dyadic frontier and optional integer lexicographic arms; every actual rounded compiled model is replayed against the same hard feasible population and additive tolerance. Duplicate compiled identities are named rather than counted as independent comparisons. Fractional objectives keep the dyadic and uniform arms while explicitly excluding the integer-only criterion method. Exact maximum/minimum nonzero coefficient units and primitive/compiled separation are separate evidence; neither coefficient magnitude nor a feasible ground set demonstrates QPU trainability or speed. Two independent tests cover the invalid ground-state tie, strict correction, repeated model identity and fractional coefficients.

### Matched same-instance finite-shot assignment penalty simulator ablation

`simulateAssignmentPenaltyAblation` binds the exact same-instance calibration arms to the existing budgeted assignment QAOA simulator. Each distinct compiled model receives identical optimizer settings, seed, initial-angle convention and per-arm evaluation/shot ceiling; a global conservative simulator-work budget is checked before any arm starts, including deterministic final histogram replay. Fresh raw held-out bitstrings are independently recounted against the same exact hard welfare optimum, with invalid states never repaired. Duplicate models are not redundantly simulated. The output exposes complete/partial arm status, actual charged shots, feasible and hard-optimal counts and final replay identity. Training energies from different penalty normalizations are not used as a cross-arm welfare statistic; a common seed simulator trial is not independent hardware or a quantum speed claim. Two tests verify matched budgets, hard objective identity, full raw replay and refusal before unequal expenditure.

### Actual opt-in QPU scheduler certified penalty admission

The same exact binary64-dyadic separation reference is now optionally enforced at the actual QPU scheduling boundary via `QuantumEngineConfig.certifiedQpuPenaltyCalibration`. The bounded settings are validated and copied at scheduler construction. Once a jointly eligible live round is compiled, the host must prove the selected primitive and rounded-compiled penalties strictly separate invalid states at the declared tolerance before initiating any backend call; exhausted or uncertified requests withhold the backend call with pending work intact. The resulting execution report exposes original and chosen penalties, exact separation numerators and tolerance, compiled model digest and bounded verification counts, scoped to host-side arithmetic rather than analog precision. Ordinary local and unconfigured QPU behavior is unchanged. Two injected non-hardware backend tests ensure actual scheduling uses the certificate, config mutation is isolated, and a tiny census cap produces zero backend calls. No real QPU job was performed.

### Rounded host Ising separation and hard-objective preservation at the actual dispatch boundary

`certifyAssignmentIsingSeparation` exhaustively replays the actual rounded binary64 Ising coefficients produced from the assignment QUBO, in exact dyadic units. Besides strict invalid-state separation at the declared tolerance, it checks every feasible Ising ground minimizer retains the exact best hard welfare, and reports maximum relative energy discrepancy versus the compiled QUBO after removing a common offset drift. A strict QPU-certified-penalty request now withholds backend dispatch if this second host-side proof fails, even when the prior QUBO margin is positive. The report binds the exact Ising polynomial digest and margin, without asserting analog programming accuracy. Three tests, including 32 independent raw-binary dyadic censuses, distinguish exact conversion and invalid ties, and demonstrate that a positive separation can coexist with a welfare distinction erased by coefficient rounding. The actual injected-backend admission regression also checks the new Ising proof fields.

### Declared shared Ising coefficient-box robust assignment witness

`certifyAssignmentIsingRobustWitness` binds a complete caller-declared coefficient uncertainty box to the actual rounded host Ising model digest. Every coefficient represents the same unknown value in a preferred and alternative state's energy comparison, so unchanged terms cancel and each changed term contributes its exact worst-case dyadic endpoint. A bounded census finds the best uniform feasible reference, or an exact-hard-optimal reference if requested, against every excluded state. A strict common margin proves all near-ground states in the declared box are feasible (or hard-optimal in that mode). Absence of a uniform witness is not a proof of failure because the optimal feasible reference can depend on the actual coefficients; budget exhaustion makes no certificate. Two tests cover narrow versus wide boxes and independent enumeration of all coefficient corners. This complements host nominal separation and does not assume a measured analog hardware calibration.

### Exact finite-spectrum polynomial interpolation and interval norm certificate

[arXiv:2612.46795v1](https://arxiv.org/abs/2612.46795v1), submitted 2026-12-29, emphasizes that low interpolation degree alone does not control quantum signal processing polynomial norms. `certifyFiniteSpectrumPolynomial` constructs an exact rational Lagrange interpolant or replays declared real power coefficients, checks node approximation and requested parity, then transforms [-1,1] to a Bernstein basis and performs bounded exact de Casteljau subdivisions. Each certified interval has an explicit convex-hull upper bound; a strict endpoint violation gives an exact counterexample, and exhausted subdivisions withhold a uniform norm proof. Interpolating signs at +/-1 is bounded, while at +/-1/2 the degree-one interpolant 2x violates the unit bound. The bounded polynomial 1-x^2 needs subdivision rather than coarse coefficient rejection. Three tests include 32 independently evaluated rational interpolants. These are scalar polynomial certificates only, not a QSP angle synthesis, circuit query count or fast-forwarding claim.

### Constructive bounded finite-spectrum Bernstein approximation

Inspired by [arXiv:2612.46795v1](https://arxiv.org/abs/2612.46795v1) bounded-polynomial approximation, `constructFiniteSpectrumBernstein` forms a rational piecewise-linear interpolation of the declared targets and samples it into a positive Bernstein basis on t=(x+1)/2. Every retained coefficient remains in [-1,1], so the convex basis guarantees a uniform polynomial norm of at most one. Optional exact coefficient symmetry enforces real even/odd parity; exact target-node errors are replayed for increasing allowed degree within a total work cap. The returned degree is only the first certified member of this declared family, not the optimal QSP degree. Closer opposing nodes can fail under a bounded degree cap without false synthesis claims. Three tests check separated targets, a close-node degree/work rejection, and dense independent numerical convex-sum bounds.

### Charge exact QPU penalty preparation to the outgoing assignment deadline

The actual strict QPU penalty/Ising admission now shares a declared monotonic assignment-solve budget with the subsequent backend bridge, rather than allowing host proof time to sit outside it. `prepareCertifiedQpuPenaltyAdmission` uses the same exact proofs, records separate actual host preparation elapsed time, and returns only the conservatively rounded-down remaining bridge budget. The existing backend bridge enforces that remainder including execution and verification. A deadline already exhausted by noncooperative host work prevents backend submission; invalid backwards clocks fail closed. The unconfigured scheduling path is unchanged. Two deterministic injected-clock tests verify 12.4ms consumption leaves exactly 87ms from 100ms, and expiration/backwards clock rejection; the injected non-hardware scheduling tests still pass. This is host elapsed admission, not device performance evidence.

### Select an actual rounded-Ising-safe candidate within the existing compiled proof frontier

The strict dispatch path now asks the bounded integer penalty calibrator to reject any candidate whose actual rounded host Ising model does not certify both near-ground hard feasibility and hard-welfare optimality of every feasible minimizer. Previously the first primitive/QUBO-safe candidate was selected before the Ising proof, so a failed proof could withhold dispatch without exploring the remaining bounded candidates. The optional stricter mode retains the existing primitive frontier and compiled-verification cap; it independently counts actual Ising verifications and returns the accepted witness instead of recomputing it. An ambiguous tiny-welfare rounding fixture demonstrates fail-closed behavior. This proves neither completeness beyond the declared candidate frontier nor analog precision/device performance.

### Globally optimize finite commuting projective-QPE filter plans

[arXiv:2612.47138v1](https://arxiv.org/html/2612.47138v1), listed 30 December 2026, motivates charging rejected symmetry-projection attempts before costly phase estimation. The new exact subset DP is a separate derived result for the ledger's declared commuting diagonal filter model: the reached eigenlevel mass depends only on the set of completed filters, therefore minimum-prefix expected cost is a sufficient statistic for optimal order. It minimizes expected ticks or physical-qubit-ticks per qualified result, optionally allowing filters to be omitted, with a declared minimum joint qualified probability. It returns a separately replayed optimum or explicit exhausted/no-qualified status. Twenty seeded four-filter fixtures check both objective and selection modes against independently enumerated partial permutations; a lossy-filter example establishes why maximum conditional acceptance alone is not an adequate objective. This is not a hardware compiler performance claim.

### Exact passive midpoint transport/dissipation loss ledger

[arXiv:2612.47144v1](https://arxiv.org/html/2612.47144v1), §3.1 (29 December 2026 preprint, 30 December listing), motivates preserving passivity through physical midpoint discretization. The finite Gaussian-rational reference independently solves (I+Δ(iH+C†C)/2)y=x at each declared step, checks its linear residual and records x'=2y−x. Exact Hermiticity and the factored damping guarantee ||x||²−||x'||²=2Δ||Cy||², with no commutativity assumption. Every discrete loss and telescoped endpoint is certified in bounded rational arithmetic. A noncommuting two-dimensional fixture has endpoint (1/7,−4i/7), surviving norm 17/49 and loss 32/49. Twenty-four time-varying coherent/dissipative cases check zero loss and complete loss. It does not implement the paper's feedback oracle circuit or certify continuous-time error or query complexity.

### Quantify the passive midpoint discretization error for frozen generators

The same [arXiv:2612.47144v1](https://arxiv.org/html/2612.47144v1) §3.1 derives a second-order midpoint approximation. For the declared piecewise-constant dissipative matrices in our finite reference, an explicit operator bound follows without unknown constants: Taylor's integral remainder for exp(X) is at most ||X||³/6 because exp(tX) is contractive, and the exact Cayley remainder is at most ||X||³/4 because (I−X/2)⁻¹ is contractive. The sum is 5||X||³/12. Exact entrywise rational norm bounds for Hermitian H and C†C, and telescoping contractions, yield capped local/global error bounds with an explicit tolerance status. Six scalar mesh refinements verify the quadratic global scaling and enclose independent numerical exponential error; noncommuting piecewise generators, the trivial bound of two, and work exhaustion are tested. This certifies only those frozen generators, not arbitrary time variation, hardware or oracle query counts.

### Evaluate actual dynamic multi-mapping loops by exact absorbing Markov rewards

[arXiv:2612.46248v1](https://arxiv.org/html/2612.46248v1), DynaMAP §4, motivates multiple retained mappings across unknown-iteration loop boundaries. The earlier bounded mapping selector proves entry/backedge closure and optimizes a declared one-per-body cost rather than expected execution cost. The separate finite reward reference replays every physical-edge repair to an explicitly declared next representative or common exit, even zero-probability outcomes. The stationary probability rows and initial mass are exact; positive-probability reachability detects nontermination, then expected visit counts on reachable states solve a rational absorbing linear system with exact residual and total exit-mass replay. A two-representative fixture yields 10/3 expected iterations and 28/3 SWAPs; reachable closed classes withhold finite expected results, while unreachable closed classes are excluded without omitting zero-probability repair checks. This is not an inferred device outcome distribution or actual compiler speedup.

The follow-on exact policy census compares declared alternative physical repairs across stationary loop mappings. All options preserve the actual outcome's continue/exit meaning, and all materialized repairs (even zero-mass outcomes) must replay. An explicit total policy and conservative work cap prevent incomplete searches from claiming optimality. Among absorbing eligible policies it minimizes exact expected SWAPs, optionally imposing an expected-iteration bound. A two-layout fixture proves that a locally free repair can trap execution while the more expensive repair produces a finite globally optimal route. This certifies only the supplied deterministic stationary candidate family and declared outcome probabilities.

### Extract and independently certify canonical symmetry of time-local open-system generators

Colla and Smirne [arXiv:2612.45436v1](https://arxiv.org/html/2612.45436v1), Eq. (5) and Appendix A (28 December 2026 preprint, 30 December listing), derive separate symmetry constraints on canonical coherent and dissipative terms. The finite Gaussian-rational reference verifies trace annihilation and Hermiticity preservation on every matrix-unit image, computes the unique traceless canonical Hamiltonian from the commutator sum, reconstructs the dissipator and checks all three superoperators on the entire operator basis under each exact unitary symmetry generator. A shifted jump's hidden coherent part is extracted as −Z while its dissipator remains parity-covariant; an explicitly negative local dephasing rate is still symmetry-auditable without implying CP divisibility. This checks one declared finite time-local generator, not a complete physical reduced dynamics or a microscopic bath model.

The canonical symmetry audit is complemented by a separate instantaneous GKSL test. The exact Choi matrix of the declared generator is compressed to a concrete sparse basis spanning the subspace orthogonal to the identity vector (conditional complete positivity). Hermitian rational Schur elimination handles positive, zero and negative pivots and rejects a zero pivot with a nonzero residual row. Thus covariant negative local dephasing can be distinguished from a GKSL generator without equating symmetry with divisibility. Positive dephasing, amplitude damping, a pure Hamiltonian and nonphysical trace-annihilating examples verify the rank and failure modes. This is a test at the supplied time, not a certificate of a globally valid reduced evolution or of hardware noise.

#### Finite-group generator projection

The exact finite matrix-group twirl requires a complete group with identity, distinct elements and multiplication closure, rather than treating an incomplete list of generators as a Haar average. It averages conjugated superoperators, replays full canonical covariance and checks that initially GKSL generators remain GKSL. Exact Hilbert–Schmidt residual orthogonality verifies the group average as an orthogonal projection; the report includes the squared generator change. A two-element symmetry removes a non-invariant Hamiltonian while retaining dephasing, and a second projection changes nothing; negative local rates are not automatically repaired. This is a mathematical projection of a declared model, not bath inference or hardware implementation.

### Cooperatively stop exact QPU proof preparation at the shared assignment deadline

The opt-in strict host penalty admission now passes the existing monotonic deadline checkpoint into its exact synchronous bounded primitive/QUBO and rounded-Ising enumerations, yielding a deadline check before work, every 256 binary states, and at completion; the finite penalty staircase and each compiled candidate also check explicitly. No partial result becomes a certificate. Callback-enabled proof inputs are snapshotted to prevent mutation during the census. Strict Ising-policy state caps are validated at the combined frontier boundary. Deterministic cancellation tests prove mid-census escape and shared-deadline rejection, as well as snapshot integrity. Individual bounded operations still cannot be preempted and this is not a real-time/device guarantee.

### Exact sporadic preemptible decoder admission with a finite processor-demand certificate

The recent QShell preprint [arXiv:2612.46409](https://arxiv.org/abs/2612.46409) motivates explicit service timing contracts. Unlike the project's existing nonpreemptive periodic trace, this new separately scoped reference certifies independent preemptible software decoder jobs with constrained deadlines and no overhead. It applies the classical processor-demand criterion exactly using rational utilization U and burst B, bounds the required horizon by B/(1−U) when U<1, and uses hyperperiod recurrence at U=1 (implicit deadlines reduce to utilization alone). Only deadline jump points need examination; explicit horizon, event and work budgets produce exhaustion rather than an unsafe admission. A utilization-feasible but deadline-infeasible fixture gives a concrete 6-tick demand over 4 ticks; 128 seeded small instances compare against independent exact finite-hyperperiod demand censuses. This model must never be used to certify nonpreemptive FPGA service without a separate blocking proof.

### Reduce pessimism in bounded robust Ising coefficient-box proofs

The earlier exact uniform-witness bound required one allowed assignment to beat every excluded assignment throughout the same declared coefficient box. The opt-in per-excluded-state policy instead proves that for each excluded state there exists an allowed reference which uniformly beats it for every coefficient in that box. This finite max/min interchange relaxation remains sufficient for robust feasibility or exact hard-optimality but is strictly stronger than a single shared reference. It emits a complete list of per-excluded witnesses and exact lower margins using the same bounded pair-work census, or explicit exhaustion rather than partial proof. A tied two-agent assignment with h₁ fixed at zero, h₂ in [−3,3] and J=2 exhibits no uniform single reference while distinct witnesses beat both excluded states by at least 4. This is a declared host coefficient box, not a calibrated hardware error model.

The follow-on exact radius certificate derives a strict common absolute uncertainty ceiling without constructing floating endpoint intervals. For each excluded bitstring and allowed reference the worst possible pair gap is nominal dyadic gap minus radius times the integer L1 difference of spin/coupling features. The max-reference/min-excluded ratio is the exact open ceiling for this fixed-reference cover family, including an additive tolerance. The present host Ising terms are perturbed independently; absent couplings stay zero, offsets cancel. A tied fixture yields the exact strict radius 1 and direct box checks confirm that radius 1 itself is not accepted. Zero nominal margin, exact tolerance exhaustion and pair-work exhaustion are explicit. This is not the full robust ground-state region and not a device-calibrated radius.

### Opt-in exact host coefficient-radius admission on the bounded QPU penalty frontier

The actual strict assignment bridge can additionally request a declared uniform absolute coefficient radius and pair-work bound. Each otherwise accepted rounded-Ising-safe candidate must give a strictly larger exact hard-optimal cover-radius ceiling (or a vacuous no-excluded-state proof); certificates exhausted or at the requested open boundary withhold backend submission. All radius work participates in the same cooperative monotonic host deadline. Evidence records the requested dyadic radius, ceiling and verification count; scheduler configuration is snapshotted including the nested policy. The search remains limited to the primitive Pareto frontier, so rejection is not a proof that a larger/nonfrontier penalty is impossible. Default scheduling is unchanged. The declared radius is a mathematical host coefficient uncertainty model, not actual hardware calibration or quantum advantage.

The strict declared-radius opt-in now explores a bounded deterministic expansion beyond the primitive-minimal Pareto set: each evaluated candidate can enqueue at most two distinct adjacent larger integer penalties within the same cap, ranked by actual rounded QUBO coefficient peak. Irrelevant penalty coordinates are not expanded when no violation class uses them. Every evaluated candidate still receives independent primitive, rounded QUBO, Ising and radius verification under the same compiled-candidate count and host deadline; accepted radius evidence is bound to the same Ising digest. The search can therefore discover stronger valid penalties without enumerating the entire grid, but does not prove global optimality or impossibility. A tied fixture requires p1=5 for strictly positive margin at declared radius 1 (p1=4 is an open-boundary failure), and succeeds only with a fifth verification. The unconfigured policy does not expand.

The separately scoped nonpreemptive sporadic service admission test supplements the exact preemptive demand certificate. In a busy interval leading to a deadline, at most one earlier started job with absolute deadline beyond the interval can block the urgent work; it is conservatively charged its full declared cost among contexts with relative deadline greater than the interval. The blocking contribution can only decrease between demand jump points and vanishes at the maximum relative deadline. The finite extra census shares the same declared event/work bounds. A preemptive-feasible example with 4-tick long service and a 2-tick urgent deadline fails the sufficient blocking bound; failure is not itself an infeasibility proof. Small admitted workloads are independently replayed against every finite integer release trace over eight ticks. This is a declared ideal nonpreemptive single-server model, not hardware runtime evidence.

### Reconstruct and validate shared Chebyshev Krylov moments before spectral diagonalization

Rammal and Saubanere [arXiv:2612.46410v1](https://arxiv.org/html/2612.46410v1), §II.3/IV.1, motivate reconstructing the overlap and projected Hamiltonian from the same independently estimated Chebyshev moments rather than independently perturbing matrix entries. The exact finite reference uses T_iT_j=(T_{i+j}+T_|i−j|)/2 and the xT_k recurrence to reconstruct both matrices; it tests exact PSD of S and the localizing forms S±K, necessary for a normalized spectral measure on [−1,1]. Zero pivots with nonzero rows and negative pivots fail closed; no numerical eigenvalue clipping or inferred physical spectrum. Two-point rational spectra reproduce expected rank and projected moment values, and 64 independent rational spectral instances verify the localizing constraints. This is finite classical consistency evidence, not a spectral-accuracy or quantum-query performance claim.

### Propagate independently declared raw cross-Krylov Hadamard-cohort uncertainty

The same [arXiv:2612.46410v1](https://arxiv.org/html/2612.46410v1), Eqs. (24)–(25), estimates *unnormalized* cross-Chebyshev matrix elements with the known block-encoding scale α_A α_B, without dividing by a potentially small state-preparation amplitude. The finite reference validates every unique row/column raw binary X/Y cohort and declared fixed complex polynomial coefficient vector. Explicit rational Chebyshev tail bounds and a simultaneous union bound provide clipped component intervals; exact sign-aware interval propagation certifies the selected fixed complex contraction. Insufficient confidence, missing coordinates and cohort aliases withhold output. Independent simple real/imaginary rotation examples recover the exact known scale and error box, including a zero point estimate, without assuming measured spectral accuracy or query advantage.

### Certify robust overlap conditioning from declared shared Chebyshev moment boxes

A follow-on sufficient bound propagates one uncertainty half-width per independently estimated moment through all overlap/projected-H/localizing entries. Repeated indices and signed cancellations are combined before absolute values, so the source-level shared structure of the method is retained. The maximum exact entrywise row sum bounds each Hermitian matrix perturbation in operator norm. Exact Schur checks of the nominal overlap shifted by both that norm bound and a requested minimum eigenvalue, and of similarly shifted S±K, certify every matrix in the declared box or withhold the guarantee. Eight independent moment-box corners and a concrete exact overlap floor establish the reference; overambitious conditioning demands are not silently clipped. This is a sufficient robust box condition, not a spectral error or shot-optimality claim.

For a predeclared set of cross-Krylov component half-widths, the same conservative union-Chebyshev confidence budget can be allocated before sampling. Each component has a mandatory integer baseline making its individual bound less than one; thereafter its marginal improvement is a decreasing exact sequence a/[N(N+1)]. Greedy selection of the largest available rational marginal therefore minimizes total integer shots for this specific sufficient bound. The implementation independently replays the final sum, verifies the marginal exchange condition and records the previous optimal confidence level. An unequal two-component fixture requires exactly 18 shots (6/12), with 17 insufficient under this bound; small brute integer allocations independently verify the optimum. This does not establish minimum sample complexity for other confidence methods or hardware performance.

A further host-deadline review found that input cloning preceded the monotonic clock start. The strict admission now starts the shared preparation budget before snapshotting the problem and nested policy, then checks the remaining time immediately. A deterministic accessor-based clock fixture advances time by 12 ms during input cloning under a 10 ms assignment budget, proving that this previously uncharged work now withholds the proof/backend path. The existing injectable clock is only a test seam; individual synchronous copy operations are not forcibly preempted.

The actual assignment solve bridge now takes its entry timestamp before cloning backend options and reuses exactly that timestamp when both timing capture and a wall deadline are enabled. Previously the clone and a second start-of-budget clock read could sit outside the stated bridge interval. The validated snapshot must preserve the requested timing controls, and existing provider options still omit the bridge-only controls. Deterministic clock tests charge an option getter's 21 ms clone work against a 20 ms budget (zero backend calls) and verify a common entry origin for combined evidence. No promise of preemption inside arbitrary synchronous code is made.

### Bind the exact penalty proof to the rebuilt host Ising model before any backend dispatch

The strict actual QPU scheduler now forwards the accepted rounded-host Ising digest only as a bridge-local verification control. The bridge independently rebuilds the snapshot model, verifies the exact dyadic coefficient/offset digest before routing or provider execution, and reuses that verified model for Ising submission rather than recompiling it again. The shared digest routine preserves the established certificate identity. Invalid, conflicting or stale digest controls fail closed before execution; the provider never receives the digest option. The scheduler records the independently verified digest alongside the approved penalty evidence. A local/classical route verifies the host polynomial but remains explicitly local; no identity of backend-scaled or physical hardware coefficients is asserted.

### Uniform confidence for empirical product-subspace mass over unobserved assignment labels

The product-space comparison in [arXiv:2612.46399v1](https://arxiv.org/html/2612.46399v1) motivates keeping empirical product support separate from true reference fidelity. The new separately scoped IID raw-shot audit uses a conservative finite-family cardinality bound over *all* possible partial assignment labels, including labels absent from observations. A sorted padded encoding bounds the number of allowed rectangular supports; Hoeffding plus a union bound and exact dyadic exponent comparison give simultaneous confidence over that entire class, even if the observed maximizing rectangle was data-selected. The given bounded empirical optimum count interval is inflated on the original raw denominator (invalid reads remain included). No full outcome universe is enumerated and huge exponents cannot underflow. A fixture with 1000 shots gives [0.5,0.75] and failure upper 2^-13; larger unobserved universes can withhold the same confidence. This is conditional on the declared fixed universe and IID sampling, not device fidelity or a quantum advantage.

The actual assignment bridge's existing optional raw product-support audit now accepts an explicit caller-declared IID fixed-universe confidence request. It validates the probability controls before provider dispatch, remains local-only, and computes the uniform confidence from the independently bounded rectangle counts and original total reads using the submitted task partition and agent population (not just observed rows). Default empirical evidence remains unchanged; local selected-count summaries and capped histograms are not silently expanded. A 1000-shot injected non-hardware fixture with 100 invalid outcomes certifies the interval [1/2,7/10] around the raw observed mass 600/1000; an invalid confidence request withholds the backend. The IID model remains a declaration, not a verified hardware property.

### Partition declared sporadic nonpreemptive decoder loads into minimum-resource certified service lanes

The QShell shared-decoder service abstraction [arXiv:2612.46409](https://arxiv.org/abs/2612.46409) motivates assigning compatible workloads across finite independent services rather than dedicating one to every context. The bounded exact partition census combines the separate nonpreemptive sporadic admission certificate with explicit per-context service costs and a lane resource objective. Certificates are cached by lane and assigned subset; all proof calls reserve a declared conservative work allowance, and both enumeration and proof budgets can exhaust without an optimum claim. Among fully certified complete candidates, minimize total active resource units and then active service count. A three-context example proves two lanes necessary for this certified family, with all six feasible two-lane partitions replayed. Lack of a sufficient certificate is not asserted as physical infeasibility or actual FPGA utilization.

### Share the original QPU admission deadline object across host preparation and bridge execution

The exact penalty preparation returns the original internal monotonic deadline to the actual scheduler, and the assignment bridge enforces both its reduced local allowance and that same original deadline on dispatch and result validation. The issue was that even a conservatively rounded remainder could restart after an uncharged inter-stage gap; this removes that extension without exposing a deadline object to provider options. A shared object without an explicit reduced bridge budget is invalid. Deterministic tests show an expired shared deadline withholds all backend calls despite a fresh local budget, and a 3 ms original remainder caps a nominal 10 ms bridge timeout. Existing bridge timing evidence stays local, and noncooperative synchronous/backend work still cannot be forcibly canceled.

### Transport a strict declared host Ising uncertainty radius only through exactly verified rescaling

A finite coefficient-radius certificate is unit-sensitive: a declared exact downscale by 2^e contracts its allowable absolute uncertainty by the same factor. This reference independently checks every present rounded target linear/coupling term against the source, including the exact coupling key population; a constant offset shift cancels in pairwise energy differences and is separately reported. It transports both the declared additive tolerance and source fixed-reference cover ceiling with exact rational arithmetic and checks a target-unit radius strictly below the new ceiling, with no floating underflow or assumption based solely on provider-reported scale. One tied assignment's strict radius 1 becomes 1/4 under exact downscale by four; the open boundary, coefficient perturbation and omitted coupling are rejected separately. This is declared host-model transport, not physical programming or calibration evidence.

### Exact worst-corner theorem for independent Ising coefficient boxes

A review of the per-excluded-state radius proof yields a stronger exact criterion rather than only a conservative sufficient condition. For a fixed excluded binary spin string x, every linear/coupling feature φ_j(x) is ±1. Therefore every nonzero difference φ_j(x)−φ_j(y), for any allowed state y, has the same sign as φ_j(x). Choosing the lower coefficient endpoint when φ_j(x)=+1 and the upper endpoint when φ_j(x)=−1 simultaneously minimizes **every** allowed-reference energy gap at a single corner biased toward x. Consequently min_c max_y(E_c(x)−E_c(y)) equals max_y min_c(E_c(x)−E_c(y)) here, exactly. Taking the minimum over excluded states gives a necessary and sufficient strict margin condition over the full independent box. The implementation replays the limiting corner by independently minimizing allowed energy and records its exact coefficients/energies; a failed completed test gives a real corner violating the declared margin (not a hardware observation). The uniform absolute-radius ceiling is likewise exact for this independent box because the same corner argument applies for every radius. Forty seeded boxes match an independent exhaustive eight-corner census. This upgrade does not extend to correlated coefficient sets, nonbinary feature models, absent-coupling perturbations, or physical calibration.

The actual declared-radius QPU rejection now retains the strongest completed exact ceiling among tested candidates and the count still queued, bound to its selected integer penalties and rounded Ising digest. This supplies a structured rejection cause for debugging a finite proof search without misreporting exhaustion as nonexistence of any valid penalty. At requested radius 1, the four-check fixture reports p1=4, exact ceiling 1 (strictly excluded at the boundary), and an unexamined stronger candidate. The next check can succeed as demonstrated earlier. Completed certificate data and search scope are distinguished from hardware or global impossibility claims.

### Accelerate exact uniform Ising radius search by XOR feature-cut precomputation

For spin strings x and y, the integer L1 feature disagreement of the common absolute coefficient radius depends only on d=x XOR y: twice the changed-bit count plus twice the number of Ising couplings crossing the cut d. Thus every exact nominal state energy and every XOR feature slope can be precomputed once. Pair verification then needs a constant number of exact operations rather than rescanning every coefficient. The work census explicitly reserves the bounded precomputation and charges each pair comparison; exhausted work still withholds evidence and host deadline checkpoints remain active. A 12-bit, 24-allowed-state example checks 97,728 distinct allowed/excluded pairs and completes under 500,000 declared work units, whereas direct per-pair feature scanning would require several million. This deterministic work-accounting improvement, not wall-clock speedup or device performance, preserves the same exact strict independent-box radius criterion.

For a general asymmetric independent Ising coefficient box, define doubled midpoint energy using each lo+hi and a weighted feature XOR cut using each hi−lo. The exact adverse-corner pair gap is half the doubled midpoint-energy difference minus that nonnegative weighted cut. This identity follows from the ±2/0 feature difference and remains exact even when midpoint values are not binary64 representable. One bounded state precomputation replaces repeated per-coefficient pair scans for both legacy single-reference and exact per-excluded cover policies; the independent worst-corner replay is still charged and required. The 12-bit asymmetric-box fixture completes 97,728 pairs plus replay under the same 500,000 declared work units; 40 exhaustive small-corner fixtures continue to verify exact margins. This is a deterministic exact computation bound, not a physical quantum acceleration.

### Exact incremental Gray-code cache for sparse Ising energy and feature-cut ledgers

A further deterministic optimization exploits that adjacent Gray-code states differ by one spin. The exact nominal energy updates by −2 s_i(h_i+Σ_j J_ij s_j), and a weighted feature cut changes only at the flipped bit and its incident couplings. The cache stores results by original binary mask, not traversal order. It computes its exact deterministic work budget from the known bit-flip counts 2^(n−i−1) and graph degrees before allocating state arrays, with bounded cooperative checkpoints. Sixty-four seeded sparse/dense signed polynomials are independently replayed by full binary-state scanning for every energy and weighted cut. This is classical exact verification, not a claim of hardware acceleration.

The exact uniform radius and asymmetric independent-box cover searches now use the common incremental Gray-code cache instead of scanning all Ising coefficients independently for every precomputed state. Both retain normal binary-mask indexing for XOR lookup, their exact pair/corner replay and verification budgets. The same 12-bit many-reference fixtures with 97,728 pairs now certify within 160,000 declared work units (formerly 500,000); the uniform proof still cooperates with the actual host deadline. The comparison is a concrete deterministic work-accounting reduction, not a cross-machine timing or quantum hardware claim.

### Certify the full finite non-Pauli Knill–Laflamme error family and exact adaptation loss

Bao, Ferko and March [arXiv:2612.45463v1](https://arxiv.org/html/2612.45463v1), Eq. (1)/(6), require verifying all cross-products of old and new errors, not only separate families. The new exact Gaussian-rational dense reference checks the proposed code basis is an isometry, caches each error applied to each logical codeword and independently evaluates every compressed ordered error pair. It reports the scalar matrix, cross-family failure count, first exact logical residual and normalized Frobenius violation without expanding a coherent supplied error into a larger error span. An ancilla-only coherent error is certified, while the paper's three-qubit old X1/new X2X3 example passes separately but fails combined with exact loss 2/9. Explicit dense work/dimension bounds withhold incomplete results. No optimized code, recovery circuit or hardware noise calibration is inferred.

The exact non-Pauli error certificate is extended to a finite supplied adaptation-candidate selector. It verifies the original code against its old error family, then checks the original and candidate isometries in increasing added-qubit count against the complete declared old/new error span. For expanded registers, a common explicit ancillary error manifest per size must include identity and supplies the full tensor products E⊗F; no candidate receives silently noise-free new qubits. Candidate/minimality claims apply only within the declared family and budget; unresolved smaller candidates prevent a minimum claim. A repetition-code example fails the original combined cross-products, then succeeds with one *explicitly clean* ancillary qubit candidate; adding the specified ancillary X error rejects that same code. This validates the declared candidate/error interpretation, not global code optimality, recovery synthesis or hardware performance.

### Exact orthogonal syndrome decomposition for a verified non-Pauli error span

Given an exactly correctable dense error family (Knill–Laflamme scalar Gram α), all logical codewords share the same error-image Gram form. Rational Gram–Schmidt on that common metric yields explicit orthogonal unnormalized syndrome combinations; each is independently replayed as a physical vector on every logical basis state. The reference verifies that all syndrome/logical vector inner products have the required diagonal common norms and every original error image lies in their exact span. Nonzero squared norms are retained instead of introducing numerical square roots. A coherent ancilla error family with a redundant third operator yields two syndrome sectors of common norm one spanning the four-dimensional physical subspace; noncorrectable logical-changing families are withheld. This is a constructive algebraic syndrome witness, not a synthesized recovery circuit or hardware experiment.

### Construct a finite exact weighted-Kraus recovery representation

From the certified unnormalized orthogonal syndrome vectors v_{s,l} with common norm ν_s, form B_s=Σ_l |code_l⟩⟨v_{s,l}| and the positive rational Kraus weight 1/ν_s. The explicit complement projector fills the remaining physical subspace so the entire map is trace preserving. The reference independently verifies the complement is orthogonal, the weighted Kraus sum is the identity, every correctable error image is restored to the same logical state with coefficient independent of that state, and the recovered cross-error scalar equals the original Knill–Laflamme Gram coefficient. No irrational square roots or numerical clipping are needed. A coherent ancilla fixture supplies the recovery including zero complement, and a rank-deficient correctable subspace requires a nonzero complement. This is a finite algebraic CPTP recovery representation, not a synthesized fault-tolerant circuit, optimal resource estimate or hardware experiment.

The constructed weighted-Kraus channel now independently verifies Hilbert–Schmidt orthogonality of all nonzero unweighted matrices. Since every retained weight is positive, their vectorized span has exactly the counted Choi rank. This certifies the minimum Stinespring environment dimension and rounded-up qubit count **for this specific constructed recovery channel**, not an optimum over alternative recovery maps or circuit gate counts. The coherent ancilla example has rank two (one environment qubit); full physical identity recovery has rank one (zero environment qubits). The complement is counted only when nonzero.

### Certify exact logical gate restriction and Clifford action on a finite adapted code

The locality-preserving gate constraints discussed in [arXiv:2612.46273v1](https://arxiv.org/html/2612.46273v1) motivate separating code preservation from a claimed logical action. This finite dense Gaussian-rational reference checks a proposed physical unitary and code isometry, computes the exact logical compression, and independently replays the physical images to reject any leakage. A declared logical target is checked up to one common unit-modulus phase. For a power-of-two logical dimension, every logical X/Z generator is conjugated and its exact monomial Pauli identity tested, with explicit binary masks and phase. A logical X with global i phase, a rational non-Clifford phase, and an ancilla-flip leakage fixture distinguish these cases. This does not establish physical locality, a fault-tolerant circuit or hardware behavior.

### Compose exact finite logical gate, declared CPTP noise and verified recovery certificates

The logical restriction and explicit non-Pauli recovery references are now connected by a finite compositional gate certificate. The physical unitary must preserve the code and match its intended logical unitary up to one global phase. Every declared positive weighted noise Kraus term is checked in the exact physical trace-preservation equation; the same error span must pass the independently constructed recovery. Exact scalar normalization Σ w_a α_aa=1 then proves that the recovered channel on encoded inputs is the intended logical channel. A rational ancilla flip mixture after logical X passes; a non-trace-preserving mixture, a logical-changing but TP mixture, and a code-leaking physical gate each fail distinct gates. This is a declared-model channel proof, not a fault-tolerant synthesized circuit or hardware result.

The compositional logical-gate certificate is extended to a bounded sequential circuit ledger on one exact fixed code basis. Every stage independently verifies its intended gate, declared CPTP post-gate noise and exact recovery; logical matrices are multiplied in execution order and checked against the intended composite up to one global phase. Fresh declared noise and a reset recovery environment per stage are explicit assumptions, not inferred for memory-correlated devices. The ledger allocates declared work per stage and distinguishes peak reusable recovery environment qubits from total sequential environment-qubit uses for the constructed channels. Two noisy-but-exactly-recovered logical X gates compose logical identity with one reusable environment qubit and two sequential uses; basis drift, stage failure, composite mismatch and work exhaustion are explicit.

### Eliminate a timing-dependent concurrency-admission regression fixture

Native coverage exposed a test assumption: a one-timer-tick pause could resume after the first action's 50 ms timeout, legitimately allowing a second admission. The executor reserves its concurrency slot synchronously before its first await. The fixture therefore observes the events before submitting the first action and submits the second in the same event-loop turn, preserving the real timeout and all rejection, event and history assertions. No production behavior, timeout, coverage obligation or validation threshold changes.

### Verify a symbolic Clifford compiler sequence against exact physical/noise/recovery stages

The sequential logical-circuit ledger now has a bounded symbolic compiler entry point for H/X/Y/Z/S/S†/CX/CZ with explicit little-endian logical positions and source operation IDs. Hadamard uses the exact Gaussian-rational projective representative exp(iπ/4)H, with entries ±(1+i)/2, avoiding numerical square-root approximation while preserving its channel. Each symbolic target is independently checked against the declared physical gate, CPTP noise and recovery; the composed logical circuit is compared with the exact symbolic matrix product up to global phase. Two H gates verify as identity channel, incorrect gate labelling is rejected, and little-endian CX/CZ fixtures confirm ordered controls. This is a bounded certified symbolic Clifford model, not the full FT IR lowering, T synthesis, physical scheduling or hardware performance.

### Preserve exact small Clifford+T composite semantics in Q(i,√2)

Rather than approximate isolated T phases or Hadamard irrational coefficients, the finite symbolic compiler now evaluates the logical matrix in the real basis 1,√2 with exact Gaussian-rational coefficients, using √2²=2. It verifies the composed matrix's unitarity exactly and tests all eight cyclotomic global phases for a Gaussian-rational representative that can be consumed by the existing exact recovery ledger. T itself remains algebraic and is not falsely rationalized; T²=S and inverse cancellation are exact, H admits the projective rational representative, and CCZ confirms explicit logical bit ordering. Failure of the eight tested phases is an unsupported representation, not a proof of all-phase impossibility. Symbolic T/CCZ counts are not physical injection or hardware resource claims.

The exact algebraic Clifford+T composite now feeds a separate block-level physical/noise/recovery certificate only when a tested cyclotomic global phase yields an exact rational logical representative. A grouped T² symbolic block is independently verified against a declared physical logical S implementation and its declared block noise; isolated algebraic T is withheld with no fabricated physical certification. An incorrect physical block and insufficient reserved work are distinct failures. Group-level certification never substitutes for verifying unmodeled individual T injections or their intermediate noise, and no hardware performance claim is made.

The exact Q(i,√2) composites also support finite semantics-preserving compiler candidate selection. A nonzero reference pivot cross-multiplies all algebraic matrix entries to certify projective equality without dividing by a possibly irrational complex value. Every candidate is checked independently; a declared symbolic T/CCZ/Clifford cost ranks only exactly equivalent candidates, and the original reference remains a fallback. Incomplete candidate work never becomes a complete optimum. The symbolic T–X–T circuit equals X up to global phase and removes two declared T operations; T²=S independently verifies another candidate. These are exact local algebraic simplifications over the supplied finite family, not global T-count optimality, magic-factory performance or hardware savings.

### Audited local Clifford+T compiler rewrites with whole-composite equivalence

A bounded deterministic stack pass performs strictly length-decreasing inverse-pair, T-pair, phase–Pauli sandwich and Hadamard–Pauli identities with explicit source operation provenance. Empty symbolic circuits are represented as exact identity. Every proposed replacement is independently compared against the complete original algebraic Q(i,√2) composite up to global phase; only a strictly lower declared cost and complete equivalence certificate is accepted. T–X–T followed by T² becomes X,S with 39 declared symbolic cost units saved in the fixture; H,H becomes empty identity, and limited rewrite budgets or unverified work are reported without an optimality claim. No physical T-factory performance, global circuit optimum or hardware speedup is inferred.

A further bounded compiler pass deterministically commutes only adjacent operations with disjoint logical supports to expose local exact rewrites. It records every original operation pair swapped, retains provenance through replacements and independently compares the final candidate against the *original*, not just the commuted intermediate circuit, under exact projective Q(i,√2) equality. A T on qubit 0 separated from the next T by X on qubit 1 becomes S on qubit 0 plus X on qubit 1, with 19 declared symbolic cost units saved. Overlapping supports are not commuted, and a bounded or unverified candidate never replaces the original program. This validates a restricted compiler transformation, not global circuit optimality or device execution cost.

### Finite exact cost-ordered symbolic word synthesis baseline

A bounded priority-queue search now generates words from an explicitly declared Clifford+T alphabet rather than relying exclusively on supplied candidates or local rewrites. Nonnegative declared costs order the finite word family; every popped word undergoes exact algebraic projective comparison against the same target. The first verified match is minimum cost within the bounded alphabet/length family only if no unresolved cheaper word was bypassed. Visited-word, queue and reserved exact-work caps distinguish incomplete search from finite-family nonexistence. A T² target discovers S as a minimum-cost word, and an empty identity target has cost zero. This is a deterministic small classical compiler baseline, not global unbounded synthesis optimality or physical gate-cost evidence.

The compiler candidate selector can now require a second independent declared physical block/noise/recovery certificate, in addition to exact symbolic equivalence. All candidates must share one exact encoded basis, and both symbolic and physical proof allowances are reserved before selection. Symbolic resource costs rank only fully certified candidates; a cheap but wrong physical implementation cannot win. In the fixture, the algebraically equivalent one-X rewrite of T–X–T fails when its physical action is identity, so the certified H–Z–H grouped logical X implementation is selected instead; correcting the cheap physical implementation restores its selection. This is selection over explicit finite certificates, not synthesis or verification of an actual hardware implementation.

### Bind symbolic Clifford+T source instructions to independently verified scheduled magic rotations

The earlier abstract Pauli rotation batching and exact algebraic compiler are connected by a restricted signed lowering. For each T/T† gate the accumulated Clifford prefix is exactly conjugated to derive the corresponding signed Pauli string; a negative sign inverts the rotation up to one global phase. The existing bounded commuting magic-batch scheduler orders the derived rotations under separately declared periodic supply, and its schedule is independently replayed. Concrete parity gadgets reconstruct every scheduled signed rotation followed by the final Clifford prefix. Exact Q(i,√2) whole-composite comparison against the original source program is mandatory before accepting the ledger, including after scheduling reordering. Tests cover an H–T–H source producing an X rotation, a Pauli sign inversion and disjoint rotations sharing one declared supply slot. Pure Clifford programs report no magic demand. Native CCZ, larger reconstruction and unverified certificates are explicitly withheld. This is a restricted resource/compiler reference, not surface-code geometry, factory hardware performance or actual device execution.

An optional signed Pauli rotation reduction cancels exact inverse T/T† gadgets only when every intervening rotation commutes with their shared Pauli. It retains the original signed rotation ledger, records each pair and crossed IDs, and schedules only the reduced sequence. The complete reconstructed program is still independently checked against the original symbolic circuit. T–X–T becomes pure final Clifford with no declared magic demand, a disjoint intermediate rotation can survive an inverse pair cancellation, and an anticommuting intermediate Pauli prevents cancellation. This is finite symbolic demand reduction under the declared model, not a physical magic-state or runtime guarantee.

Same-sign commuting Pauli T pairs can also fuse into a logical Clifford phase gadget. The pass moves the fused Clifford to the final Clifford tail, updating subsequent anticommuting Pauli axes by the exact signed identity S_P† Q S_P = i P Q (opposite sign for S_P†), recording transformed source IDs. Only the remaining non-Clifford rotations consume declared magic-state slots. A T,T pair becomes a final S with zero magic demands; when a later X-axis rotation anticommutes with the fused Z-axis S, it becomes a Y-axis inverse rotation, and the entire reconstructed algebraic program still matches the original. This is exact symbolic demand lowering, not a surface-code latency or hardware error claim.

### Bind verified symbolic magic demand to exact accepted-state deadline probability

The reconstructed and verified signed Pauli rotation schedule now supplies its actual per-batch magic demand to the existing finite IID accepted-state factory FIFO model. Each batch requires the entire state count by its *start* cycle, not the end of its measurement interval. Factory count and period are bound to the declared deterministic schedule; buffer, initial supply, acceptance and confidence assumptions are separately declared. With two simultaneous rotations and two independent half-success factories at cycle zero, the exact all-deadline probability is 1/4, not an average-rate promise. A verified inverse cancellation has zero magical demand and probability one without fabricated factory work. This is a fixed symbolic schedule and declared independent factory acceptance model, not hardware throughput or fault rate.

The stochastic magic admission now supports a finite ascending factory-cohort search that re-lowers and independently verifies the symbolic schedule at each candidate count. Each resulting batch timetable has its own exact accepted-state probability, with optional makespan cap; the search reserves work and does not assume a monotone average-rate approximation. In a two-rotation fixture, one and two half-success factories both miss the 1/2 admission target under their distinct exact schedules, while three reaches it. A verified zero-magic-demand program selects zero required factories. Unresolved smaller cohorts prohibit a minimum claim. This remains a declared independent-acceptance, finite symbolic schedule resource model.

### Exact colored hard-injection quota and welfare baseline

The new primary preprint [arXiv:2612.47190v1](https://arxiv.org/html/2612.47190v1), §5.1 (29 December 2026), motivates fair colored matching with hard combinatorial constraints and approximate fractional rounding. This project adds a separate exact small-instance reference, not a reproduction of its polynomial additive-error algorithm. A finite additive hard-injection DP keeps the used-agent mask and quota counts capped at each declared resource-class target, retaining the maximum exact dyadic welfare for that state. Complete search either certifies strict quotas with maximal welfare, or a minimal total quota deficit with a separate relaxed witness; budget exhaustion is not infeasibility. Exact replay verifies the resulting assignment and quotas, and 32 independent exhaustive fixtures agree. The colors are declared scheduling classes, not inferred protected personal characteristics; no pairwise welfare or global large-instance guarantee.

The actual live scheduler now exposes a separate read-only colored quota admission audit over a caller-selected dependency-ready pending batch and the complete currently available-agent snapshot. Every eligible task/agent pair must have one explicit declared additive welfare/class offer; missing, duplicate, out-of-population or ineligible offers fail rather than silently change the matching. Current concurrency and capability eligibility remain hard, and the exact quota reference returns a point-in-time certificate without invoking the scheduler scorer, assigning tasks or changing priority order. An injected two-agent fixture verifies the declared reservation class and preserves pending tasks and scheduler invariants. This is optional evidence, not a new default fairness or dispatch policy and not inference of personal characteristics.

### Exact declared quota census for the coupled QPU assignment objective

The finite colored matching baseline is extended from additive welfare to the actual hard quadratic AssignmentProblem. The search preserves individual assignment prefixes, because two prefixes with the same used-agent set need not receive the same future coupling reward. It accounts all signed pair terms exactly in dyadic integer units, with independent replay through the existing QPU welfare model and hard assignment validator. It prioritizes minimum declared quota deficit before welfare, distinguishes hard and strict-quota infeasibility, and withholds results after a finite node or work limit. Twenty-four seeded exhaustive permutation fixtures verify the coupled objective, including positive and negative pair rewards and ineligible cells. This remains a small reference for declared resource classes, not a polynomial approximation, QPU demonstration or inference of personal attributes.

The exact coupled quota reference is now usable as a digest-bound target for a declared complete raw quantum-assignment histogram. The audit separates hard eligibility, zero quota deficit, minimum achievable deficit and exact best welfare among minimum-deficit assignments. It neither repairs nor postselects invalid strings, rejects duplicate outcomes and refuses an unproved, altered or strict-impossible target. The synthetic 28-shot example contains 10 hard-feasible, 5 strict-quota and 2 exact coupled-optimal shots. This is finite outcome accounting with declared origin, not empirical hardware authentication or a quantum-advantage claim.

### Exact all-input passivity certificate for noncommuting transport and dissipation

Xiantao Li's latest [arXiv:2612.47144v1](https://arxiv.org/html/2612.47144v1) (29 December 2026, on the December 30 quantum listing), Sec. 3.1, motivates a midpoint-preserved energy inequality for passive non-unitary dynamics. A finite Gaussian-rational reference verifies Hermitian transport H and accepts an explicit factor C of loss K=C†C. For G=-iH-K and positive rational Δ, it independently replays the inverse M=(I-ΔG/2)^(-1) and the all-input exact identity I-P†P=2Δ(CM)†(CM), where P=2M-I. Thus the discretized propagator is contractive and supplies its explicit loss map. This extends the existing single-trajectory exact solver; each basis-column output and diagonal loss certificate independently replay that implementation. A noncommuting two-dimensional fixture gives P=[[1,-4i],[-4i,5]]/7; the lossless fixture is exactly unitary. This is an exact bounded algebraic midpoint certificate, not an implementation of the paper's passive feedback query algorithm, a continuous-time accuracy guarantee, or a hardware result.

The finite passive midpoint certificate is composed across a declared time-dependent sequence, retaining the loss maps on the original input rather than summing per-step maxima. The independently replayed identity is I=T†T+Σ_j 2Δ_j L_j†L_j, with T the chronological product and L_j=C_j M_j T_{j-1}. Two scalar steps with factor one give final amplitude 1/9 and exact total squared loss 80/81. A noncommuting two-step example distinguishes reversed order and verifies the all-input ledger without inferring bounds for actual continuous time, block-encoding synthesis or query counts.

The exact passive midpoint ledger is complemented by a conservative continuous-time comparison for **piecewise constant** declared generators only. For G=-iH-C†C, both exp(ΔG) and the resolvent (I-ΔG/2)^(-1) are contractions. Their second-order Taylor agreement bounds the local operator-norm error by (1/6+1/4)(Δb)^3, using the exact combined generator rather than separately bounding the transport and factor norms: a rational spectral-norm upper bound b=max(max absolute row sum,max absolute column sum) formed with entrywise real-plus-imaginary absolute values. Chronological contraction products telescope these local errors, with an independent cap of two. The scalar half-step fixture gives 5/96, and replacing it by two quarter steps gives 5/384; this is a rigorous conservative finite-model error bound, not an interpolation-error or quantum-query guarantee.

The conservative piecewise-constant midpoint error bound now drives an exact bounded resource allocation rather than merely assessing a hand-picked mesh. For each declared interval the uncapped cubic bound scales as c/n² after n equal subdivisions. Choosing the greatest incremental decrease at each step is exact for this separable decreasing marginal-gain problem, including the hard rational denominator limit. The first total substep count meeting the tolerance is minimum **within this conservative equal-subdivision model**; the resulting mesh is independently replayed through the full all-input midpoint and error ledger. An exhaustive two-interval integer fixture confirms the minimum and assigns more substeps to the stronger loss interval. The tolerance, substep capacity and work exhaustion remain separate from actual integrator error or quantum query resources.

The exact quota shot audit is now connected to the project's actual budgeted QAOA simulator final reserved validation population. It first requires the existing hard-welfare verifier to replay circuit, evaluation sequence, charged shot counts, exact best witness and final raw histogram, and then evaluates the same snapshotted population against the separate declared quota target. The fixture's hard-welfare and reserved-resource optimum are intentionally different, and both counts must equal the original outcome rows. Cost-count, observed-feasibility and impossible-quota mutations reject. This provides quota audit evidence for the existing circuit, not a claim that QAOA trained on the quota objective or that measured hardware was used.

The actual live scheduler now shares one eligibility snapshot between its additive and coupled quota admission inspections, removing the risk of divergent definitions of availability, dependencies and capability. Pair welfare is explicitly supplied by task/agent identity; reverse duplicate terms, incompatible pairs, absent edges and invalid scores fail closed. The exact coupled hard census is run read-only over the real current eligible population, with no inferred entanglement or change to pending state. In the two-agent fixture, the same eligibility graph yields different optimal assignments under additive versus signed pair welfare. No default routing or dispatch change is claimed.

### Compile strict declared resource quotas into a certified exact symbolic QUBO

The coupled scheduling quota model now has a finite exact dyadic binary polynomial: one-hot and capacity constraints, ineligible-cell penalties, and quota inequalities represented by nonnegative binary slack. Each slack range is bounded by the sum of per-task maximum quota contributions; truncated binary weights represent every integer up to that bound. The common penalty P=2A+1 (in original welfare units), with A the exact sum of absolute primitive welfare coefficients, ensures every nonzero constraint penalty exceeds the entire raw welfare range. With a completed strict-feasible hard reference, every exact symbolic ground state is therefore a strict-feasible hard optimum. The zero-penalty optimal witness is independently replayed in the expanded polynomial, and a six-bit exhaustive fixture separates every invalid state, including slack inconsistency. This is not a rounded physical Ising certificate or a hardware submission.

The strict-quota exact QUBO is now lowered into actual binary64 Ising coefficients under x=(1-z)/2 using exact quarter-units before rounding. Offset drift is isolated because it cannot affect rankings. The sum of absolute field/coupler rounding residuals bounds any pairwise energy change by twice that sum; strict-constraint separation must exceed it, and the gcd of primitive dyadic welfare coefficients gives a conservative minimum distinct hard-welfare gap that must also exceed it. Thus only confirmed all-ground-state strict feasibility and exact original welfare ordering allow a rounded Ising manifest. A finite exhaustive spin fixture passes; a large dynamic-range case cannot justify the order and withholds the model. This coefficient-level proof does not represent device calibration, analog errors, hardware execution or advantage.

The rounded quota Ising certificate now exposes a strict sufficient uniform perturbation radius under an explicitly declared independent coefficient box. Its residual pairwise order margin is the lesser of the exact constraint and distinct welfare gaps, minus the verified rounding envelope. Dividing this positive margin by twice the number of all possible fields and pair couplers (including nominal zeros) yields a rational open ceiling. This conservative certificate preserves both strict quota feasibility and original welfare-optimality for every ground state throughout the declared box. The three-variable fixture admits radius 1/16, withholds 1/8 and retains the identical rounded-model digest. No physical device uncertainty is inferred or calibrated.

For small expanded-slack quota Ising models, the uniform-box proof can use an exact bounded all-state census rather than the coarse coefficient/gcd gap. A fixed known exact hard-optimal, slack-consistent reference is compared to every bad rounded binary state; its exact nominal energy difference is divided by twice the changed-spin feature count k(1+n-k), including all nominal-zero couplers. The minimum is the exact strict open ceiling **for these fixed-reference pair comparisons**, not the global multi-reference robustness radius. Good states must satisfy the original hard assignment, strict quotas, exact welfare optimum and slack equalities. The small eight-state fixture certifies a radius rejected by the earlier conservative envelope and returns the limiting bad-state witness; incomplete enumeration withholds proof.

The actual live scheduler now exposes a read-only strict quota Ising compiler inspection. It shares the same identity-bound coupled hard problem as the exact census, preserving current availability, concurrency, dependency readiness and capability constraints, and then requires the explicit bounded exact slack QUBO, rounded Ising and declared all-coefficient radius proof. A failed radius returns no model, and a missing declared eligible offer is rejected before compilation; the scheduler remains pending and invariant-clean. No runtime backend, device calibration, automatic dispatch or silent fallback is enabled.

A second explicit live scheduler inspection requests the complete bounded fixed-reference radius census on the same coupled quota compiler snapshot. It does not silently substitute the stronger method for a conservative rejection. The fixture certifies a declared 1/8 radius that the conservative 6-feature envelope withholds, binds the same rounded model digest and reports all eight states; an insufficient declared census budget withholds the model. Both methods remain read-only and preserve pending state and invariants; no automatic hardware submission is authorized.

The certified expanded-slack Ising model now drives the existing project statevector circuit and probability sampler, rather than merely auditing an additive QAOA histogram. The fixed-angle experiment uses the actual rounded Ising energy spectrum, exact dyadic affine normalization (with explicit collision flag), bounded simulator work, and a declared deterministic seed. It returns every sampled assignment and slack coordinate without repair, separately counts hard feasibility, strict quota, consistent slack, exact encoded optimum and nominal rounded ground hits, and independently checks all enumerated ground states against the strict certificate. Two identical 128-shot test runs must reproduce the full outcome population and execution digest. The experiment is fixed-angle simulated evidence, not optimizer training, calibrated hardware or quantum advantage.

### Train the certified strict quota Ising objective under real simulator budgets

The expanded-slack statevector experiment now shares one prepared exact coefficient spectrum and normalized loss mapping across the existing budgeted stochastic optimizer's evaluations. The prepared sampler preserves the fixed-angle public API and returns normalized per-outcome losses with exact multiplicities. The budgeted pipeline reserves finite simulator work, evaluation count and shots, performs declared-gradient and held-out calls with their separate seeds, and aggregates only completed final validation raw bitstrings including slack. It binds the final execution identifier to the rounded model, final parameters, held-out records and outcome population, cross-checks total charged calls and validation shots, and withholds final evidence on aborted/incomplete evaluation. A reproducible six-call 192-shot fixture retains only the fresh 32-shot final arm. This trains the declared quota objective in the local simulator, not the earlier hard-only objective or physical hardware.

Completed budgeted quota-Ising simulator artifacts now have a separately budgeted full deterministic replay verifier, not merely a self-reported hash. It reruns the prepared spectrum, seeded variational calls, shot charging, reserved final population and execution digest, then compares the entire reconstructed optimizer and raw-outcome evidence. A changed final quota count or charged-shot ledger fails; a separately insufficient replay-work budget withholds evidence rather than authenticating an unchecked result. The fixture independently reconstructs all six calls, 192 simulated shots and 32 held-out final shots. This is reproducibility of the declared local simulator under replay, not a second physical experiment or a hardware attestation.

The actual scheduler can now explicitly inspect a budgeted local QAOA trial of its current coupled strict-quota eligibility graph. The immutable hard-objective digest, declared labels and quota constraints feed the certified expanded-slack simulator and held-out optimizer; no task is assigned and no backend is called. Because optimizer execution awaits, the method independently rechecks the current hard eligibility and concurrency snapshot afterwards. A fixture unregisters an agent during the simulation: the historical evidence remains reproducible and correctly labeled, but the live graph match is false and pending invariants are preserved. This is an opt-in research inspection, not an automatic dispatch policy or hardware experiment.

### Matched same-instance hard-only versus strict-quota QAOA ablation

A bounded two-arm simulator experiment now compares the original hard-only assignment circuit with the actual expanded-slack strict-quota circuit on the identical input, declared baseline penalties, layer angle layout/bounds, initialization, training algorithm, seed and shot/evaluation budgets. It independently replays the baseline reserved raw histogram and compares semantic strict quota-optimal outcomes for both arms on the original assignment coordinates. Every expanded shot is projected without dropping or repairing it; consistent slack and encoded optimum counts remain separately reported, and the additional variables are disclosed. The deterministic fixture checks equal six evaluations, 192 charged shots and 32 final held-out shots. Observed count differences are finite simulated evidence, not statistical superiority, cost parity, actual QPU performance or quantum advantage.

Matched quota QAOA ablation now supports an explicitly budgeted ensemble of unique paired seeds, preserving every per-seed result and both raw execution identifiers rather than selecting favorable outcomes. Finite total evaluations, shots and conservative simulator/replay work are reserved before any run. Exact observed aggregate count differences and positive/negative/tied paired-run counts are reported. A two-sided exact conditional sign test is available only when independent seed sampling is explicitly declared; it treats non-tied paired runs, not correlated individual shots, as the units and tests sign balance, not the mean. Three deterministic paired runs verify complete accounting; no statistical or hardware advantage is inferred by default.

### Exact heterogeneous periodic magic-state factory supply

The existing FIFO accepted-state deadline ledger now accepts an explicit heterogeneous independent Bernoulli factory cohort. A common-period Poisson-binomial convolution uses exact rational input rates instead of substituting an average or uniform rate. Both the original IID binomial path and heterogeneous path share the same event, buffer, deadline, mass-conservation and budget checks; the legacy digest fields remain in their original order. A four-attempt weighted exhaustive oracle validates unequal rates, and an equal-rate cohort agrees with the legacy exact binomial model. No physical independence, factory success rate or output error is inferred.

Yang's [arXiv:2612.45627v1](https://arxiv.org/html/2612.45627v1), §S4.2 and §S7, distinguishes independent phase-error acceptance from conditional logical output error. The heterogeneous deadline ledger now consumes exact acceptance and accepted-output logical-error probabilities derived from the actual ideal RM15 phase-error reference. Under explicitly independent repeated factory attempts and acceptance-only FIFO selection, the conditional probability of any consumed logical error is conservatively bounded by total consumed states times the worst accepted-output error rate. Multiplying the complementary conditional bound by the exact deadline survival gives a joint lower bound. Unknown initial stock is rejected rather than treated as noiseless. A clean factory and a logical-triple input profile require both accepted outputs by one deadline; exact survival 73/100 and worst accepted error 1/730 yield joint lower 91/125, with distinct acceptance-only and joint thresholds. This is a declared ideal input/error model, not physical noise or circuit-level fault calibration.

The verified symbolic signed Pauli magic-batch compiler can now derive actual demand deadlines for a heterogeneous ideal RM15 cohort, reserving explicit bounded work for both algebraic lowering and each factory reference. Its batch start cycles and source rotation IDs bind the same joint deadline-and-consumed-quality evidence; demand is not invented from average gate counts. A two-rotation batch with the logical-triple factory requires both accepted magic states and admits a 91/125 lower joint probability; a stronger threshold withholds. Inverse gadget cancellation creates no phantom factory demand. This is ideal declared logical-error/resource evidence, not a circuit-level fault-tolerance or hardware claim.

A finite cost-ordered factory-cohort selector now compares complete symbolic demand plus heterogeneous ideal RM joint deadline/quality certificates, not simply accepted throughput. Candidates are ranked by explicitly declared resource cost, then declared factory count and identifier. A rejected completed cheaper candidate can be passed; an unresolved cheaper proof or exhausted candidate/work budget withholds a minimum claim. Two candidate cohorts have identical 73/100 acceptance, but logical-triple and single-error input profiles yield different accepted-output quality, so the higher-cost candidate is the least declared cohort meeting the joint threshold. The result is limited to the declared list and ideal input model, not global device resource optimality.

A separate small exact ideal RM15 FIFO quality census now retains ordered accepted good/bad labels, with simultaneous arrivals in explicitly declared factory order, existing stock first and newest overflow discarded. The finite rational DP treats consumed logical errors or missed deadlines as absorbing joint failures; it checks exact probability conservation and independently brackets the result by the earlier union lower bound and acceptance-only deadline probability. The two-output logical-triple fixture has exact joint success 729/1000, above the conservative 728/1000; with one demand, swapping declared clean and noisy factory order changes exact joint success from 1 to 999/1000. Incomplete state/transition work withholds evidence. This is a finite ideal quality/order model, not a physical device or arbitrary correlated-error guarantee.

Both conservative and explicit exact joint-quality symbolic magic admissions now share one verified compiler-demand preparation. The exact method reserves a separate finite labeled-FIFO work allowance rather than silently retrying a conservative rejection. For the same verified two-rotation batch and factory manifest, the 729/1000 joint threshold is withheld by the conservative 728/1000 lower bound but admitted by the completed exact ordered census. The original rotation IDs remain attached; an exhausted exact transition budget withholds evidence. No change to actual compilation dispatch, physical device assumptions or hardware resource consumption is implied.

The finite declared factory-cohort optimizer now shares one cost ordering and unresolved-proof discipline between the conservative lower-bound and explicitly requested exact ordered FIFO methods. For the same candidate list and magic batch, the exact census certifies the cheaper logical-triple cohort at 729/1000, which the conservative union lower bound could not admit. The higher-cost alternative is no longer necessary within this declared ideal model. Exhausted exact work on a cheaper candidate blocks selection instead of silently treating it as infeasible. This is a proof-method-dependent minimum over named candidates, not a global physical resource claim.

### Finite-attempt RM acceptance confidence without floating tail inversion

Yang's [arXiv:2612.45627v1](https://arxiv.org/html/2612.45627v1), §S7.4, Eq. (S155), connects a one-sided exact binomial acceptance lower endpoint to the sharp ideal RM output-error upper bound. The implementation now inverts the binomial tail using bounded exact integer arithmetic on a dyadic grid and independently checks both adjacent endpoint inequalities before applying the existing outward RM error enclosure. Fixed planned attempts, complete recording, independent stationary blocks and ideal independent input phase errors are explicit prerequisites; missing assumptions and arithmetic/work exhaustion return no certificate. The 100/100, 95% example encloses the cited ~0.970487 acceptance floor and ~1.011×10⁻⁶ upper error; a small exact binomial grid checks the one-sided coverage property. It is not confidence in the unverified physical model itself.

Per-factory finite RM acceptance confidence now propagates into the heterogeneous deadline and accepted-output quality ledger without conflating calibration coverage with future operational success. Explicit per-factory failure allocations must fit a declared family budget; Bonferroni supplies simultaneous conditional coverage even without assuming independence between calibration data sets. Monotonicity of the acceptance-driven FIFO deadline event permits using all lower acceptance rates, and a worst accepted-error upper bound yields a conservative joint future deadline/no-consumed-error lower probability. Both confidence and operational bounds are reported separately. Two declared 100/100 factory pass records at allocated 1/40 failure each yield simultaneous 19/20 confidence and a conditional future joint floor above 9/10. Missing model assumptions or overspent confidence/work budgets withhold evidence; no real device data is invented.

The verified signed-Pauli compiler batch demands can now drive an explicit confidence-based ideal RM resource inspection from declared per-factory pass records. It binds every demanded rotation ID to its exact batch start deadline, requires simultaneous finite-attempt calibration confidence and the separately declared future stationary independent model, and reports the conditional future deadline/no-consumed-error floor separately from calibration confidence. The two-rotation synthetic fixture uses 100/100 pass records per factory at 1/40 allocations, admits with 19/20 simultaneous confidence, and withholds when future-model matching is not declared. No real calibration data, hardware dispatch or circuit-fault guarantees are fabricated.

### Unify verified symbolic magic demand preparation across resource admission paths

Uniform stochastic supply, heterogeneous ideal RM conservative/exact quality, and finite-confidence admission now share a single bounded compiler-demand preparation function. It performs the reservation gate before symbolic work, preserves each existing model's demand identity prefix, derives demand from verified start-cycle batches and bound rotation IDs, and consistently distinguishes no magic demand from unproved lowering. Cross-mode tests verify identical batch deadlines and source IDs, plus no-demand and work-exhaustion behavior. This is an architecture refactor to prevent diverging demand semantics across the resource proofs, preserving the existing admission interfaces and no automatic hardware action.

### Schedule independently verified logical programs on a shared recovery environment

The previously certified sequential logical gate/noise/recovery ledgers now drive a finite cumulative recovery-environment resource scheduler for independent programs with declared nonpreemptive stage durations and fresh reset at stage end. Each stage's footprint comes from its verified constructed recovery channel, not an assumed magic or device gate count. A bounded breadth-first integer-clock state census tracks next stage and remaining duration for each program, proves the minimum makespan within the declared homogeneous scheduling model, and independently replays each returned precedence, environment capacity and qubit-cycle count. Two separately certified logical X programs requiring one environment qubit for cycles 2 and 3 have minimum makespan 5 with one shared qubit or 3 with two, both using five environment-qubit cycles. Insufficient capacity, horizon and search work are distinct; data blocks, circuit synthesis overhead and real device timing are outside scope.

The exact shared recovery-environment scheduler now supports a deadline-constrained minimum-capacity search. Feasibility is monotone in the declared environment qubit cap, so bounded binary search can exclude lower capacities only through a complete horizon/capacity infeasibility certificate. Unresolved proof/search work prevents a minimum claim. In the same two independently verified programs, the 3-cycle deadline requires two reusable environment qubits, while a 5-cycle deadline requires only one. The selected schedule and adjacent excluded capacity are retained; this is a declared-model environment resource tradeoff, not the minimum physical device footprint.

The deadline-constrained recovery environment search now composes with explicitly resident data registers and fixed additional workspace. Each declared register must at least contain the certified code Hilbert space, and all stay allocated throughout the planned schedule; the remaining declared cap bounds the exact shared recovery search. For the two-program fixture, a 3-cycle deadline requires four declared resident data qubits plus two reusable environments, for 17 qubit-cycles; the 5-cycle deadline fits five total qubits at 25 qubit-cycles. This is the minimum total under this explicit resident-plus-environment model, not a synthesized fault-tolerant hardware layout or a claim of minimum physical error-correction overhead.

The resident recovery resource plan now selects over finite declared implementation alternatives for each independent logical program, forcing the same intended logical composite across all choices even when code and recovery footprints differ. Complete candidate combinations are verified with the exact resident/environment deadline scheduler and ranked by total declared qubits, then qubit-cycles and makespan. An unresolved proof or incomplete enumeration cannot yield a minimum claim. A small slower code and a larger faster code produce the same certified logical X: a two-cycle deadline forces the larger alternative, while a three-cycle deadline admits the smaller minimum footprint. This is finite declared implementation selection, not a synthesized global hardware optimum.

The independent certified recovery programs now produce a complete bounded integer-clock environment-qubit/time Pareto frontier rather than one hand-picked deadline. Exact minimum makespan is solved for each declared integer capacity; dominated realized peak/makespan pairs are removed, and every nondominated member retains its independently replayable schedule. The two-program fixture has exactly the (1 environment qubit, 5 cycles) and (2, 3) points over capacity zero through three. Any unresolved capacity proof prevents a completeness claim. This is the complete declared finite environment-only frontier, not a physical hardware space-time frontier.

The declared resident/recovery resource plan now treats per-stage durations as independent rectangular upper bounds, comparing exact nominal and all-upper schedules under the same deadline and resource cap. Fixed reservations from the upper-duration plan remain precedence- and capacity-safe for every shorter realization; since the all-upper realization is itself allowed, its exact minimum declared footprint is robust-optimal in this model. A five-cycle deadline needs five total declared qubits nominally but six under the upper-duration profile. Combined proof work is explicitly reserved, and a nominal certificate does not silently become a robust one. No measured hardware timings or stochastic distributions are inferred.

The exact cumulative recovery scheduler now prunes only when a verified admissible remaining-work lower bound exceeds the declared horizon. The bound is the maximum of each program's unfinished serial duration and total remaining environment qubit-cycles divided by capacity (rounded upward). Precomputed per-program suffixes make evaluation bounded; an explicit unpruned exact baseline remains available for cross-checks. The insufficient four-cycle one-environment fixture is proven impossible with zero attempted transitions, versus positive enumeration work without pruning; feasible capacities match the unpruned makespan exactly. The result is deterministic search-work reduction under declared data, not a measured hardware speedup.

### Exact logical transport between distinct and enlarged code spaces

The prior non-Pauli adaptation proofs now have an explicit algebraic transition primitive: the proposed source and target code bases and pure ancilla are independently checked as isometries, the supplied physical unitary maps the declared old-register tensor ancilla to the target code without leakage, and its exact compressed logical action is compared projectively with the intended target. A two-to-four-dimensional CNOT fixture maps one logical qubit into the correlated two-qubit code; omitting the CNOT fails leakage, and an unnormalized ancillary state fails admission. The digest binds source, target, ancilla, unitary and logical target. This is a finite code-switch witness, not a synthesized fault-tolerant circuit or physical preparation/noise guarantee; it complements the adaptive-error framework of [arXiv:2612.45463v1](https://arxiv.org/html/2612.45463v1).

The explicit enlarged-register code transport is now composed with independently certified target-code CPTP post-switch noise and its exact identity logical recovery. Since the code transport already proves the intended logical action and no leakage, the verified target recovery establishes the total intended logical channel under the declared post-switch noise. Register expansion and the constructed recovery channel's minimum environment qubits are retained separately. A CNOT switch into the correlated two-qubit code corrects the declared single-ancilla flip mixture after the switch; logical-changing two-qubit flips fail target recovery. This proof does not assert correction of faults during the switching unitary or preparation, and it does not synthesize a physical fault-tolerant circuit.

The finite old/new non-Pauli adaptation selector now binds its actual least-added-qubit declared candidate to a supplied exact state-preserving code-transport witness, deriving both source and target bases from the same adaptation manifest rather than trusting an unrelated claimed switch. The original example where the old code fails the combined span and one explicitly clean ancillary qubit succeeds is extended with a 16-dimensional permutation carrying the original logical state into the selected code. Missing or leaking switch witnesses withhold the end-to-end claim; unresolved minimum status is not promoted. No physical fault-tolerant encoding synthesis or global code optimum is inferred.

### Exact coherent operator-span membership with original-generator witnesses

The adaptation and recovery pipeline now has an exact Gaussian-rational finite operator-span inclusion reference. Rational orthogonal elimination retains each independent direction as a linear combination of the original declared generators, and every target's resulting coefficients are independently replayed against its exact residual. A coherent (I+iX)/2 operator is correctly recognized in the span of I and X despite a redundant third generator; an independent Z direction is withheld. This supports checking that a later declared channel does not silently introduce errors outside the originally certified combined span. It is exact algebraic membership, not a noise-calibration or device claim.

The selected least-added-qubit declared adaptation and verified unitary switch can now be connected to an actual supplied weighted target noise channel without changing the original error model. Each declared Kraus operator must be exactly reconstructible from the selected old/new base error span tensor the explicit ancillary error manifest, including coherent superpositions. Only then does the independent target CPTP/recovery certificate run on the selected basis. The original enlarged-code example accepts coherent (I±iX)/2 Kraus terms in the declared span and rejects an uncharacterized ancillary logical flip. This completes a model-consistent algebraic adaptation/transport/post-switch-recovery proof; it excludes noise during switching and physical fault-tolerant synthesis.

The adapted-code recovery proof now handles declared source-register noise before the ideal code switch as well as target noise afterwards. Both weighted Kraus channels must be exactly trace preserving. Source operators are lifted with ancillary identity, conjugated by the certified switch unitary, and composed with the target Kraus terms using exact rational matrix products and weights. The effective target terms must then reconstruct in the selected old/new tensor span before CPTP recovery is certified. In the permutation-switch fixture, source identity plus an allowed target flip passes; a previously correctable source X1 conjugates to a different target-frame operator outside the declared span, so the combined proof withholds rather than silently reusing a stale error label. This excludes faults during the ideal switch itself and is not a physical device claim.

An explicit finite operational adaptation selector now ranks complete named code-switch-channel witnesses by added register qubits, then declared resource cost. It runs the same exact selected-code, transport, pre/post channel conjugation, span and recovery certificates for each supplied witness; only completed leakage, declared operator-span rejection or non-TP mathematical failures can exclude a lower-ranked witness. Work exhaustion or unresolved certification withholds a minimum. The fixture compares two switches for the same correctable enlarged code: the lower declared cost unitary leaks and is excluded, while the supplied permutation completes the proof. The minimum is over supplied operational witnesses, not all possible transports or physical circuit implementations.

The complete operational adaptation witnesses now drive a declared sequential switch/recovery resource-plan selector. Target-register data stay resident through both phases; explicit switch workspace is charged during the switch and the independently certified recovery environment during recovery. Exact peak declared qubits, qubit-cycles and deadline are replayed for every supplied valid alternative, with unresolved proofs preventing a minimum claim. In the same logical state-preserving switch fixture, a two-cycle deadline requires the faster alternative's eight declared qubits, whereas a longer deadline permits the smaller-footprint slower alternative. No measured gate duration or physical fault-tolerant circuit workspace is inferred.

### Share exact finite binomial confidence arithmetic across decoder and distillation evidence

The independent decoder-headroom and RM acceptance confidence paths now use one exact dyadic endpoint inverter with adjacent integer-tail replay. It chooses the shorter binomial tail (or its complement) to bound work, validates exact recurrence divisibility, and reflects the marked-failure lower limit into the decoder unmarked-headroom upper limit as required by [QEDO arXiv:2612.45429v1](https://arxiv.org/html/2612.45429v1) Eq. (4) and the RM confidence construction. Existing endpoint and assumption behavior is preserved. Eight exact count fixtures cross-check complementary lower/upper endpoints, and a rare-success tail uses a one-term complement rather than enumerating 128 terms. This is shared statistical arithmetic, not a new hardware or independence claim.

The frozen-plan QEDO decoder audit now reports a simultaneous confidence interval for the unknown optimal logical error rate and both conditional and rate-ratio headroom upper bounds. Separate allocated exact binomial endpoints lower-bound marked frequency and upper-bound decoder failure frequency, and a third reflects the conditional marked-failure endpoint. Bonferroni combines these without assuming independence among the statistics; the tighter valid headroom bound is retained. A complete finite multinomial population grid checks simultaneous coverage, and exhausted work or overspent family confidence withholds. This is conditional simulated-fault evidence under the declared frozen search/mark model, not physical decoder optimality authentication.

The QEDO-inspired frozen found-mass audit now runs an actual bounded local categorical-fault simulation rather than accepting manually supplied failure/mark counts. A complete frozen syndrome prediction map precedes faults. Exact integer rejection sampling over each declared mutually-exclusive rational group avoids a floating-probability sampling shortcut, and a separately seeded discrete marker ticket stream feeds the existing fault-blind membership marker. All planned shots are counted and bound to an ordered record digest; random-word exhaustion withholds incomplete populations. The deterministic 256-shot fixture reproduces all evidence and supplies the simultaneous confidence interval from the actual counts, retaining the exact found-mass lower bound. Independence and stationary model validity remain declared simulation assumptions, not authenticated physical fault data.

The completed simulated frozen decoder audit now has a separately bounded deterministic full-record replay verifier. It independently regenerates the categorical faults and independent marker-ticket stream from the frozen declared model/plan, recomputes counts, record digest and simultaneous confidence, and compares the entire report. Altered marked counts, changed marker seed or insufficient replay random-word budget withhold authentication. The fixture reproduces all 128 declared simulated shots; this is reproducibility of the stated simulator, not evidence about a physical decoder or the model's real-world independence.

The frozen categorical simulator now shares its exact rational preparation, deterministic bounded two-stream integer rejection sampler and categorical choice primitive with future multi-sector simulations. Keeping one audited primitive avoids inconsistent rounding, outcome ordering and random-word budgets across logical-sector variants. The original seeded record and confidence behavior is retained; distinct pseudorandom seeds remain a simulation convention, not device independence evidence.

The frozen multi-logical-sector QEDO marker now drives actual deterministic bounded categorical simulation using the shared exact-integer sampler. Complete pre-fault syndrome predictions, overlap-safe multi-direction sector marks, every attempted shot, order-sensitive record digest and simultaneous confidence are linked in one result. A four-sector 256-shot simulation reproduces the exact found-union MAP loss lower bound of 3/5, separately representing ideal continuous-ticket marked mass and actual discrete-ticket counts. Missing predictions, seed reuse and incomplete random-word populations are refused; no physical decoder or independence claim follows.

The frozen binary and multi-sector QEDO marker now expose exact uniform discrete-ticket marked mass, explicitly distinct from ideal continuous-threshold marked mass. For each disjoint found fault configuration, the actual probability is floor(2^b theta)/2^b, so exact rational accounting certifies the loss and its upper bound by total affected fault mass divided by 2^b. A two-bit ticket test checks enumeration against both frozen marker variants (continuous marked mass 2/5, discrete mass 3/10, loss 1/10). This is a declared-model quantization result, not an empirical physical error-rate claim.

The exact discrete marking loss now drives a bounded minimum-ticket-precision selector for binary and multi-sector frozen audit plans. Nested dyadic ticket sets imply nondecreasing marked mass; the selector replays every smaller allowed precision and returns the first exact loss no greater than the declared tolerance. A 2/3 marking threshold requires three bits to attain loss 1/40, whereas one or two bits lose 1/10; zero loss is impossible over the tested finite range. Insufficient rational arithmetic capacity withholds a minimum rather than silently increasing precision. This is a declared-model ticket resource tradeoff, not measured device calibration.

### Regional search with exact non-reused main marking budget

[QEDO arXiv:2612.45429v1](https://arxiv.org/html/2612.45429v1), Appendix A.2, extends incomplete main search with regional assignments while charging only unused competitor mass. The bounded binary specialization now freezes one varied-group subset and its found sets per syndrome, partitions by all outside outcomes, and replays exact main and regional probability masses. Regional score weights are scaled by the remaining main competitor fraction, with overlapping configuration weights clipped to one. Every marked mass is checked against the distinct found-union MAP loss. A fixture increases the certified mark from 1/10 to 7/40 without reusing spent competitor mass; disallowing regional variation restores 1/10. This is an exact declared-model, single-region specialization, not the paper's full production search or a hardware claim.

The exact frozen regional binary marker is now paired with the main-only marker on every actual seeded categorical simulation shot and the same discrete marker ticket. The regional plan must preserve the same fault model, decoded failure and every main mark; only added marks can change. The complete 256-shot fixture binds paired counts and exact 1/10 versus 7/40 discrete marked expectations to an ordered record digest, with simultaneous confidence allocated only for the final regional audit. This provides a controlled simulation ablation, not a device result or separately asserted statistical improvement interval.

An exact bounded joint syndrome/logical-sector XOR-convolution dynamic program provides an independent small-state reference for the declared mutually exclusive categorical model used by the decoder audits. It merges equal aggregate states after every fault group, verifies total probability one, calculates the exact MAP and supplied frozen-decoder losses, and withholds when state or transition capacity is exhausted. The two-group fixture certifies optimal loss 1/4 and declared decoder loss 1/3, while twenty identically structured flip groups merge over one million configurations into two aggregate states in 78 transitions. This is exact finite-model arithmetic, not a scalable general MAP solution or physical result.

The multi-sector frozen categorical simulation now has an independently recomputed exact bounded MAP-reference comparison. It verifies the complete model identity and exact chain discrete marked mass <= continuous marked mass <= found-union loss <= true declared-model MAP loss <= declared decoder loss. An exact rational headroom is compared with the realized confidence limits; a sample confidence miss is explicitly possible and reported rather than rejected as mathematically impossible. The four-sector fixture has exact optimal failure 3/5, decoder failure 7/10 and headroom 1/7. No physical confidence calibration or universal empirical coverage is inferred from one seed.

### Classical-host vector lowering: minimum admitted deterministic microcycle stride

[Modeling the Classical Side of Fault Tolerance arXiv:2612.05937](https://arxiv.org/abs/2612.05937) treats classical host timing as part of FTQC compilation and architecture co-design. The existing symbolic frame-to-vector compiler now has a bounded search for the first admitted stride in a supplied integer range. Every shorter candidate is actually lowered against its own affine deadlines and vector limits; unresolved compilation or search budget withholds a minimum. A two-cycle measured parity with XOR latency two fails at six microcycles and admits seven. This is a minimum over one deterministic compiler template, not all circuit schedules or measured host hardware.

The classical-host FTQC compiler paper's measurement reordering and syndrome-memory coalescing motivate an exact packed-readout XOR witness. Given two readout-register layouts and one complete declared set of destination bits for repeated measurement identities, it groups all equal source-register, relative lane shift and destination-word shift operations, emits exact masks, and checks every execution against independent scalar bit replay. Three shifted repeated syndromes share one group and another takes one group, instead of four scalar XORs; all 2,048 finite fixture bit patterns replay identically. Dynamic global lane allocation and actual CPU timing are intentionally not inferred.

For a declared pair of packed readout register layouts, the compiler now selects the minimum decoder-memory word count while preserving every indivisible source-register-pair/relative-shift group. Exact bitmask search tries every legal shift in each word, skips equivalent occupancy states, exhausts smaller word counts and replays the resulting full destination layout with the independent scalar XOR checker. Three groups of 20, 12 and 16 bits fit into two words without splitting any source group; one word is mathematically insufficient. Search exhaustion withholds minimum certification. This is a restricted layout co-design result, not global circuit or CPU optimization.

A second regression distinguishes the mere total-bit lower bound from indivisible-group packing: three seventeen-bit contiguous groups cannot share a word pair despite total 51 bits, and exact search excludes two words before certifying three.

The syndrome-memory layout selector now consumes actual independently verified vector ISA source packets, not merely caller-supplied lane layouts. Each selected round must supply a complete explicit stable semantic measurement identity map; physical qubit reuse alone is insufficient to infer a repeated stabilizer. Packet readout bits and operation IDs are bound to the source/witness digests and the exact layout replay. The three-check two-cycle fixture packs one group in one word and correctly replays real packet readout bit mappings; incomplete identities or source capacity refusal prevent a certified layout. No controller timing or physical semantics beyond declared measurement identities is inferred.

Stable measurement-lane reordering now takes actual verified vector readout packets and explicit semantic check identities for two rounds. With current packet membership fixed, each repeated check proposes its one prior lane; at most one check can occupy each attainable lane, and the constructed permutation attains that exact upper bound while preserving already-aligned entries when possible. The three-check fixture improves zero to three aligned lanes while independently replaying all original quantum operands and classical output identities. This is exact maximum alignment within fixed memberships, not optimal global packetization or measured performance.

The actual original and exact stable-lane-aligned vector packet designs are now compared by independently replayed minimum fixed-source-group memory word count and actual grouped XOR count, rather than by stable-lane alignment as a proxy. The finite two-design selector withholds on any unresolved layout search, enforces the declared word cap, and minimizes words then XOR groups with a stable tie. The three-check cyclic permutation retains one destination word while reducing two actual grouped XORs to one. No claim about latency, global compiler optimality, or physical hardware performance follows.

Actual grouped packed syndrome XOR count is now paired with an exact declared serial ALU ledger: nonzero source and destination shifts, XOR, masking, within-word combine and the stores needed for every populated destination word. An independent scalar-extract ledger uses the same declared readout population and memory destinations. Under a small explicit integer cost fixture, grouped cost is 24 ticks versus scalar 46 ticks; this is a declared arithmetic model excluding memory loads, overlap and actual CPU controller timing, not hardware speedup.

The finite original-versus-lane-aligned vector syndrome layout comparison now admits designs by exact declared serial ALU-operation ticks as well as the fixed memory-word cap. The evaluator independently regenerates each exact packed layout digest and charges every operation, with unresolved searches withholding a selection. In the cyclic three-check fixture only the aligned layout meets a nine-tick declared budget, while an eight-tick budget rejects both. This is a finite declared-model admission result rather than a physical host timing or global compilation claim.

### Exact finite sequential HEG acquisition arithmetic

[Luthra et al., arXiv:2612.35472](https://arxiv.org/html/2612.35472v1), Appendix C, gives sequential-v1 resource-heralding CDFs. The platform now independently replays their bounded odd/even layer convolution using exact rational failure powers and disjoint-event sums rather than binary64 roundoff. A half-success trial gives weight-three CDF 1/4 at two slots and 1/2 at three, and weight-four CDF 15/32 at three slots; a 72-point grid also compares the previous floating reference. Rational or work exhaustion withholds. The result is only a declared independent acquisition probability, not measured logical QEC reliability.

The exact sequential-v1 HEG acquisition CDF now drives an exact bounded static cutoff allocation over a verified syndrome partition. For every declared subset cutoff, it charges the per-check fusion/measurement buffer and independently computes the complete acquisition product. Dynamic programming retains the highest exact product for each elapsed time, then selects the best completed fixed-cutoff plan under the round deadline. The heterogeneous half/quarter-success two-check fixture chooses three slots per subset, with complete declared acquisition probability 21/64 and explicit failure to meet a 1/3 target. This relies on declared independence across acquisitions and is not physical logical-QEC success.

The static exact cutoff allocator now also has an explicit marginal-only mode when dependence across checks or sequential subsets is unknown. The monotone associative Fréchet union lower-bound composition max(0,a+b−1) replaces the product in each dynamic-programming state, certifying the best finite lower-bound allocation without claiming an exact joint probability. The same two-check fixture returns lower bound 3/16 instead of the independent model's 21/64; a 1/5 robust target is refused while 1/8 is admitted. Independent herald trials within each individual declared acquisition remain an assumption.

The bounded exact heralding model now evaluates an early-switch-on-complete-subset policy inspired by Luthra et al.'s real-time scheduling: switch only on all required checks acquired and minimum dwell reached, with a finite maximum cap. Each subset's completion-time distribution is the difference of exact independent acquisition CDF products. Convolution over completed paths with the common deadline yields aggregate success mass; the heterogeneous two-check fixture gives 55/128 within six slots versus the static 21/64. No repeated measurements, memory decoherence, or physical logical-QEC success is modeled.

A finite same-model comparison now independently solves the best fixed cutoff allocation and the all-complete early-switch deadline distribution, then verifies the event-containment inequality: every complete fixed-cutoff path also completes under early switching with the same caps and overall deadline. Under the declared independent toy model early switching raises complete acquisition from 21/64 to 55/128, an exact absolute 13/128 difference, meeting the 2/5 target that the static optimum misses. Both bounded proofs are required; no logical error or real-device advantage is claimed.

### Sharp two-subset deadline assurance under arbitrary cross-subset dependence

The exact early-switch scheduling path previously assumed independent acquisition durations. For two finite integer-duration marginals (including explicit failed acquisition mass), the platform now computes the sharp arbitrary-coupling lower bound for completing both before the deadline. An exact greedy adverse coupling is constructed and must match an independent Fréchet threshold-cut certificate max_t[F1(t)+F2(D-t)-1]_+. Two 3/4-fast marginals therefore guarantee only 1/2 by the two-slot deadline, rather than the independent 9/16. A finite four-ticket exhaustive permutation grid verifies the coupling result; this is a sharp declared-marginal probability bound, not physical network calibration or a general multi-subset dependence claim.

The sharp two-subset dependence-robust deadline reference now consumes the actual declared HEG model and verified syndrome partition. Each subset's exact capped completion marginal is independently generated, and remaining failed/late mass retained as an explicit infinite-duration outcome. Combining the two thus-derived marginals by the exact adverse coupling certifies 3/16 worst-case completion within six slots with a threshold cut at three plus three slots; independence is required only within each subset, not between them. The 1/5 robust target is refused. No physical independence, actual network performance or logical QEC reliability is inferred.

The independent-duration scheduling reference now supports declared independent blocks containing one or two arbitrarily dependent subset acquisitions. Each two-member block obtains a pointwise exact worst-case completion CDF from the adverse-coupling proof; those monotone lower CDFs are convolved conservatively across independent blocks. Because different adverse correlations may realize different cutoffs, the convolved lower bound is explicitly not globally sharp. Two pairs of 3/4-fast marginals guarantee 1/4 by four slots and 1/2 by six under the declared inter-block independence. No physical correlation or logical QEC claim is inferred.

The independent-block duration reference is now connected to the actual declared syndrome acquisition and verified partition model. The caller must explicitly partition every subset exactly once into one- or two-member dependence blocks, with independence assumed between blocks and arbitrary dependence permitted within a pair. All exact capped HEG marginals include failed acquisition mass before conservative convolution. In the same two-subset model, one paired block gives 3/16 lower assurance, while two independent singleton blocks recover 55/128; malformed dependence partitions are refused. This makes the effect of the declared correlation assumption visible without claiming device calibration.

Static and early-switch network acquisition estimates now have an exact simultaneous lower confidence input path for declared fixed-n IID Bernoulli rate profiles. The shared exact binomial inverter certifies each outward dyadic lower endpoint, preserving zero-success profiles, and allocated per-profile alpha values are combined by Bonferroni without assuming independence between estimates. The 100/100 and 0/100 fixture reports 19/20 simultaneous confidence and keeps the zero lower endpoint. Population IDs, model declaration and evidence origin are bound; the counts and IID assumption are not independently authenticated, and physical hardware claims remain disallowed.

The simultaneous exact lower confidence bounds on declared fixed-n herald trial rates now feed the actual network deadline proof directly. The exact sequential acquisition CDF is monotone under increased Bernoulli trial rates (common-uniform coupling), the robust pair threshold bound is monotone in its marginals, and convolution across declared independent blocks preserves stochastic dominance. Thus the lower-rate substitution inherits the allocated family confidence under all explicit assumptions. A two-profile all-success simulated count fixture admits the 9/10 acquisition deadline target at family confidence 19/20, while one zero-success profile yields lower bound zero. Missing profiles/buffers or budget exhaustion withhold the certificate; no physical validation follows.

The herald-rate confidence path now has a bounded actual deterministic Bernoulli simulator, drawing exact integer tickets from each predeclared rational trial model with distinct profile seeds and fixed trial totals. Every simulated outcome is included in an ordered record digest and routed into the simultaneous confidence calculation; 128-shot 3/4, certain-success and certain-failure fixtures reproduce complete outcomes, with deterministic endpoints consuming no random words. Sampling exhaustion withholds incomplete populations. The confidence remains conditional on ideal per-profile IID assumptions, not authenticated randomness or physical calibration.

The full network deadline experiment now starts from actual seeded rational Bernoulli profile simulation and uses every generated observation to recompute simultaneous confidence and the monotone robust deadline proof. The independently repeated confidence certificate must match the original simulated profile evidence exactly. Two fixed 128-shot certain-success declared profiles admit a 9/10 deadline acquisition target at 19/20 family confidence, whereas a certain-failure profile refuses; confidence or schedule budget exhaustion withholds evidence. This is an end-to-end simulation and conditional theoretical admission, never hardware authentication.

The end-to-end simulated syndrome deadline result now has a separate bounded deterministic full-request replay verifier. It refuses a replay budget below any digest-bound original declared cap rather than silently changing the evidence identity, then re-simulates every herald outcome, re-inverts confidence endpoints and recomputes the deadline certificate. The fixture verifies original evidence, rejects a modified record digest or changed seed, and withholds when the replay cap is insufficient. Reproducibility of the stated simulator is not physical authentication.

### Finite-prime CSS logical basis and distance certificates

[Tirler et al., arXiv:2611.35242v1](https://arxiv.org/html/2611.35242v1), Section VII.3, describes a seven-qutrit Steane CSS code with transversal Clifford operations. A new bounded finite-prime CSS algebra verifier checks independent stabilizer ranks, commutation, complete logical dimension and exact dual Weyl pairings. Starting from the listed X supports, an explicitly signed Z basis is verified over GF(3); exact pure X/Z normalizer enumeration certifies distance three, retaining a concrete minimum witness. Exhaustion reports only the fully excluded lower weights. This is exact abstract code-space algebra, not experimental fidelity or a fault-tolerant gate-circuit proof.

The finite-prime CSS logical verifier now derives the complete noiseless single-site Weyl correction lookup directly from its exact syndrome and dual logical labels. Operators colliding on one syndrome must have identical logical labels; every selected inverse correction is independently replayed. The verified signed seven-qutrit Steane fixture has 57 distinct identity/single-site syndrome entries and all 56 nontrivial single-qutrit errors return zero residual syndrome and logical class. An unencoded qutrit has ambiguous syndrome and is refused. This does not imply a fault-tolerant noisy syndrome circuit.

The finite-prime CSS code-space reference now performs exact integer-weight joint syndrome/logical-sector convolution for independent categorical site-Weyl errors. It chooses the maximum complete coset mass per syndrome for MAP logical failure and separately reports a conservative single-site-lookup failure upper bound that counts unrecognized syndromes as failures. The seven-qutrit Steane fixture reaches all 6561 aggregate states and 729 syndromes rather than enumerating every physical error configuration; an unencoded uniformly noisy qutrit gives exact MAP failure 8/9 and no certified single-site lookup. This is declared ideal code capacity, not circuit-level or experimental noise evidence.

The qutrit Steane paper's Appendix C motivates an exact uniform weight-two decoder census. The implementation freezes the proven single-site lookup and independently classifies every weight-two Weyl error into syndrome/logical coset, selecting the largest equal-weight coset only for previously unused syndromes. The seven-qutrit fixture enumerates all 1344 weight-two errors, verifies newly correctable classes and certifies an exact leading homogeneous-depolarizing logical failure coefficient as the uncorrectable count divided by 64. The result is an ideal code-capacity coefficient with preserved single-error correction, not an experimental fit or circuit-level threshold.

For the explicitly signed basis and deterministic equal-weight-class convention in this implementation, the exact census is 528 correctable and 816 uncorrectable of 1344 weight-two errors, giving coefficient 51/4. This is the implementation's independent exact result rather than a reproduction of the paper's fitted decoder coefficient.

The exact independent-site prime CSS capacity DP now optionally replays the actual expanded uniform-weight-two decoder alongside the original single-site lookup and exact coset MAP. The added syndrome-class table receives a source-bound digest and is used only for previously unassigned syndromes; every original single-site correction is preserved. The seven-qutrit declared noise fixture verifies MAP failure <= expanded lookup conservative failure < original lookup conservative failure. An unresolved weight-two census refuses the requested expanded proof. This is declared ideal code capacity, not circuit noise or a hardware threshold claim.

The signed qutrit CSS basis now supports exact code-space verification of transversal centered odd-prime Fourier and quadratic phase Clifford sequences. In the symmetric Weyl convention, these maps introduce no omitted Pauli phase; each transported stabilizer must have zero residual syndrome and logical label, and the complete logical image matrix must preserve the symplectic form. The signed Fourier pattern certifies logical X -> Z, Z -> X^-1, and the centered quadratic phase pattern certifies X -> XZ, Z -> Z. Incorrect all-same Fourier or wrong expected image is refused. The centered gate convention is explicit and is not a noisy experimental hardware circuit.

A second exact centered Weyl verifier transports two actual finite-prime CSS code bases through a transversal physical controlled-SUM. Stabilizer images must remain in both stabilizer groups, every logical generator must remain in the normalizer, and the resulting full two-block logical map must satisfy symplectic pairings. The seven-qutrit pair fixture certifies the expected logical SUM with seven actual pairs, including target Z -> inverse control Z times target Z. Mismatched code dimensions or expected logical images fail closed. This verifies code-space transformation, not a fault-tolerant noisy circuit.

The verified centered odd-prime transversal local and two-block SUM gates now compose in a bounded encoded Clifford program ledger. Every operation is independently checked against its actual code basis, same-cycle block conflicts are refused, all logical Weyl image matrices are composed and replayed symplectically, and the ledger charges the actual declared physical gate population, resident qudits and occupied layer depth. The logical Fourier/inverse fixture returns identity after 14 physical gates on seven resident qutrits; the verified two-block SUM uses seven pairs and fourteen resident qutrits. This is a restricted compiler code-space and resource result, not target hardware timing or circuit-noise proof.

The restricted verified encoded Clifford program now carries a structural single-gate-location Weyl fault-containment certificate. Every admitted one-site centered Clifford and corresponding-site SUM preserves the physical site index of a fault, so one faulty one- or two-qudit gate can affect several blocks but at most one site in each. The exact endpoint single-site CSS lookups then certify ideal final correction for all such choices. A seven-Fourier plus seven-SUM qutrit program accounts for 616 possible nonidentity single-location Weyl faults. Preparation, idle, measurement and multiple faults, as well as noisy syndrome correction, are excluded; this is not a claim of full circuit fault tolerance.

The structural transversal single-gate-location Weyl fault proof now has an independently exhaustive finite propagation replay. It injects every nonidentity error after each actual declared one- or two-qudit gate, propagates the centered finite-prime coordinates through every remaining admitted gate, and applies the exact endpoint syndrome lookup on each affected code block. The 616-fault qutrit fixture checks every final residual syndrome and logical label is zero, binding ordered outcomes to a digest; incomplete propagation or population budgets withhold. No preparation, idle, readout, multi-fault or noisy correction model is implied.

The exact uniform weight-two census now yields a rigorous finite homogeneous independent-site depolarizing failure interval for its preserved-single/expanded-weight-two decoder. The known uncorrected weight-two count is charged at its exact finite probability, and the full binomial tail for weight three or greater is added only to the upper endpoint. Zero-noise gives exact zero; rational or census exhaustion withholds. This converts the leading coefficient into an explicit finite-model remainder bound without extrapolating a physical threshold or circuit error rate.

The finite weight-two remainder interval now independently crosschecks the complete exact code-capacity convolution for the same declared homogeneous depolarizing model and expanded decoder digest. The physical error fraction is converted into exact categorical integer weights only when they fit the declared site model. The 1/100 qutrit sample verifies its complete 6561-state expanded-lookup failure lies between known weight-two failure and all higher-weight uncertainty. Any code/decoder identity mismatch, exhausted state census, or unsupported exact site-weight scale withholds comparison.

The structural single-gate-location Weyl containment proof now drives a finite exact independent-location logical failure upper bound with separate declared one- and two-qudit gate fault rates. All zero- or single-location fault events are corrected by the ideal endpoint lookup, so the residual failure is bounded by the exact probability of two or more locations failing, computed from the zero- and one-fault terms. The fourteen-location qutrit fixture matches the direct binomial complement at equal 1/100 rates. No preparation, idle, measurement or noisy correction fault model is included; this is not a full physical fault-tolerance estimate.

When independence between gate-location faults is not declared, the same exact single-location structural containment supports a conservative two-or-more-fault bound using only marginal rate upper bounds. The exact count-moment inequality P(N>=2)<=E[N]/2 is intersected with the union bound outside the largest individual marginal and one. Fourteen declared 1/100 gate marginals yield 7/100, separately from the smaller independent-location model's exact binomial tail. No correlation model, physical calibration, noisy syndrome correction or sharpness of this marginal upper bound is claimed.

The finite-prime encoded Clifford compiler now selects among complete declared logically equivalent program variants by actual resident-gate ledger and certified ideal-endpoint gate-fault risk. It supports explicit independent or marginal-only fault assumptions, checks the same full logical image matrix, enforces occupied-layer and exact risk budgets, and withholds on unresolved proofs. A direct signed Fourier inverse and three forward Fourier rounds are exactly logically equivalent; the seven-gate inverse is selected over the twenty-one-gate implementation, while the wrong logical image is excluded. This is a finite declared resource/risk comparison, not global synthesis or physical hardware optimization.

The verified prime CSS encoded program now expands into an explicit actual physical centered Clifford layer ledger, preserving each source operation, physical block/site operand and corresponding-site SUM pair. Every layer is checked for qudit double booking, and total physical gates and occupied layer depth independently reconcile with the logical compiler certificate. Parallel local operations on two seven-qutrit blocks followed by seven SUM pairs yield 21 gates, two declared physical layers and 28 active-qudit layers, with fourteen peak active sites. No actual hardware timing is assigned.

The verified physical gate-layer ledger now compiles to minimum capacity-constrained sublayers while preserving every original layer barrier. Because all gates in an original layer are disjoint and arity one or two, balanced two-qudit gate loads maximize remaining single-gate capacity by discrete concavity; exhaustive smaller count bounds and concrete packing witness establish the minimum without arbitrary scheduling heuristics. The 14-local plus seven-SUM fixture needs three plus three sublayers under five-gate/seven-active-qudit limits, while a mixed parallel layer fits four. Budget exhaustion or unsupported two-qudit capacity withholds. This is a restricted exact resource schedule, not global retiming or measured duration.

An independent brute-force bin assignment reference additionally checks 180 small mixed-arity and capacity configurations, including unsupported two-qudit capacity; it does not rely on the balanced-load proof implementation.

The verified finite encoded Clifford design selector now composes exact gate-fault risk with the actual minimum capacity-constrained physical sublayer deadline, rather than relying only on the declared logical layering. Same-map direct and three-round inverse Fourier implementations require three versus nine physical sublayers under a three-gate/three-active-qudit cap; only the direct implementation meets the five-sublayer deadline. Risk and capacity source digests must agree, and unresolved proof withholds selection. Added idle exposure is explicitly excluded from the declared gate-location risk; no physical timing or complete fault tolerance is claimed.

The verified capacity-sublayer program now includes every inactive resident qudit as an explicit idle fault location within those scheduled sublayers. A single idle Weyl fault preserves its site index under the same verified transversal program, so ideal endpoint correction still contains every single fault. Independent model risk exactly convolves zero/one events across one-qudit gates, two-qudit gates and idle locations; a marginal-only alternative uses the count moment and outside-largest union bound. Seven gates spread across three layers charge fourteen idle locations and match an independent 21-location binomial complement. Gaps outside declared sublayers and noisy correction are excluded; this is not a calibrated device error model.

The finite verified equivalent-program selector now jointly evaluates actual capacity sublayers, all one-/two-qudit gate locations and every inactive resident-qudit location within those sublayers. It enforces the declared physical deadline and gate-plus-idle risk cap under either independent or marginal-only fault assumptions, preserving the exact logical map and source digest. Direct versus repeated inverse Fourier admits the direct three-sublayer design with fourteen idle locations; a two-sublayer deadline rejects both. Unresolved capacity/risk proof withholds selection, and idle gaps outside the stated schedule and all physical calibration remain excluded.

### Exact qutrit phase-magic injection branch algebra

[Tirler et al., arXiv:2611.35242v1](https://arxiv.org/html/2611.35242v1), Section VII.4, describes T-dagger injection via a data-controlled SUM into an equal-amplitude qutrit phase state and measurement-conditioned Clifford recovery. The project now verifies every ideal branch with exact ninth-root exponent arithmetic, deriving centered quadratic phase and logical-Z recovery powers plus the global phase. For resource exponents (0,1,8), all three measurement outcomes implement target (0,8,1) with ideal probability 1/3 after the verified recovery. An incompatible desired diagonal gate is refused when a non-Clifford recovery would be needed. This assumes an ideal phase resource, not a physical magic-state preparation or injection fidelity result.

The exact qutrit phase-magic injection now binds to actual verified data and resource CSS code bases. The logical controlled-SUM is independently certified; every outcome's centered phase correction is replayed against its declared physical site powers and the logical-Z recovery verified directly by syndrome and dual Weyl coordinates. The signed Steane fixture uses seven SUM pairs and branch recovery gate counts 0, 14 and 14. An incorrect all-same physical phase pattern is refused. The code explicitly requires ideal encoded magic resource and ideal logical measurement; it is not a fault-tolerant preparation, measurement, or injection-fidelity certificate.

The verified encoded qutrit magic injection now emits one typed logical phase-state demand per declared event and selects the minimum periodic ideal factory cohort using exact FIFO release/storage arithmetic. The actual factory resource code digest and phase type must match the injection (global phase is immaterial). Physical resources are explicitly qutrits and qutrit-ticks, not qubits. Three simultaneous immediate injections require three declared periodic factories, with the adjacent two-factory witness missing a deadline. No physical magic factory design, fidelity or measured throughput is inferred.

The typed encoded qutrit magic demand now also has an exact independent-acceptance stochastic factory admission path. The complete FIFO deadline probability is certified for each smaller declared cohort before selecting the first that meets its probability target, retaining phase and resource code identity and physical qutrit units. With three immediate injections and half-success attempts, the minimum for 1/8 complete deadline probability is three factories; a 1/2 target is excluded within cap four. No accepted-output fidelity, physical factory implementation, average-throughput shortcut or hardware performance claim is made.

The exact typed qutrit stochastic magic supply can now consume a homogeneous factory's fixed-n declared acceptance-profile lower confidence endpoint instead of an assumed acceptance fraction. Context/profile identity and exact endpoint range are verified, and the monotone independent-acceptance FIFO deadline probability inherits the conditional confidence. The 100/100 declared calibration count admits the three-factory immediate-demand fixture at a 4/5 deadline target and 19/20 confidence; zero-success counts refuse every positive target. No factory fidelity, actual production or hardware authentication is inferred.

The typed qutrit stochastic magic factory path now accepts actual generated seeded Bernoulli acceptance observations through the exact simultaneous confidence inverter, rather than trusting replacement counts. Independent recomputation must match the original confidence evidence, and only then is the typed qutrit FIFO deadline admission selected. A fixed 128-shot declared certain-acceptance simulation admits three factories, while a declared certain-failure profile refuses the positive deadline target. This is a deterministic simulation and conditional theoretical result; no accepted output fidelity or actual hardware production is inferred.

The simulated typed qutrit magic supply now has an independent full-request deterministic replay verifier covering acceptance outcomes, exact confidence and finite cohort deadline selection. Original declared caps must fit separate replay ceilings, so proof budgets are not silently changed. The fixture reproduces the entire result and rejects a changed record digest or insufficient replay cap. This certifies only reproducibility of the stated model and does not authenticate a physical factory or state quality.

The actual encoded qutrit magic injection branch proofs now drive a conservative worst-branch dedicated-capacity schedule with a typed ideal resource demand at each injection start. The exact physical SUM count, centered phase/Z recovery counts, declared logical measurement duration and per-injection capacity determine reserved occupancy; overlapping reuse of a data block and excessive declared concurrent injection count are rejected. Three simultaneous independent-block injections require a ten-tick reservation each and three periodic typed factories in the fixture. Shared-controller contention, physical state preparation and measurement implementation are explicitly outside this declared dedicated-capacity model.

### Canonical actual assignment subspace finite-depth accessibility

[Ubale et al., arXiv:2610.00736](https://arxiv.org/abs/2610.00736), studies objective-relevant finite-depth accessible support rather than merely global mixer connectivity. The actual platform assignment subspace builder now feeds a bounded structural support diagnostic with an explicit initial basis set and ordered compact fiber schedule. Each validated disjoint clique mixer expands boolean support without constructing quadratic edge lists, and exact dyadic energy ranks certify the reachable best objective and normalized quality. A three-state canonical masked assignment can reach the global optimum in one group order but not the reverse, with reverse reachable quality 1/2; actual ideal amplitude propagation confirms zero outside the bound. No claim of arbitrary-angle reachability, controllability or optimization advantage is made.

The canonical assignment support diagnostic now drives an exact bounded search over every within-layer permutation of the same declared required fiber groups. BigInt compact support sets and used-group masks merge only genuinely future-equivalent structural states, preserving a concrete order witness. The selected best reachable exact energy (then support size) is independently replayed by the canonical support checker. The three-state fixture proves the forward order optimal over both permutations and withholds on state or transition exhaustion. This optimizes a finite structural objective ceiling, not realized parameter-optimized circuit performance.

The finite-depth structural accessibility witness now drives an actual ideal exact-centered basis-seeded fiber circuit using the platform's real adjacency/Laplacian mixer kernels and diagonal cost phases. The canonical model digest must match the independent support proof, unit probability mass is checked, and actual outside-structural-support mass must remain exactly zero. The reverse-order three-state fixture has zero exact-optimum probability, while the forward order yields positive probability at the same fixed angles; both stay inside structural support. This is a controlled basis-seeded simulation, not the production uniform-start optimizer or a quantum advantage result.

The canonical finite-depth structural order search is now compared to a fixed baseline using actual ideal basis-seeded fiber circuits with identical initial state, canonical model, required group population, per-group mixer angles and layer cost phase angles. A three-state reverse baseline has zero exact-optimum probability while the structurally selected forward order has positive probability at the same fixed angles. Mismatched group populations are rejected. The realized expectation and mass differences are descriptive fixed-angle simulation observations; structural order optimality does not guarantee realized performance or quantum advantage.

The matched ideal finite-depth order ablation now samples both actual numerical Born distributions using their exact binary64 weights converted to common integer categorical ratios. Distinct deterministic seeds, complete fixed shot totals and every readout index are bound to one ordered digest; structural reachable quality is not substituted for observations. The reverse baseline has zero observed optimal states while the selected order has positive observed optimal successes in the declared 256-shot fixture. Incomplete sampling withholds. This is sampling of numerical simulated weights, not exact physical probabilities, empirical hardware data or quantum advantage.

The actual fixed-count matched order shot experiment now has an exact simultaneous signed rate-difference interval using four independent outward binomial endpoints and a Bonferroni family limit. The baseline and selected populations are generated internally from the numerical Born-weight simulator, and the matched model and ordered shot digest are retained. The declared 256-shot fixture corroborates a positive optimal-state rate difference at conditional 19/20 family confidence; overspent alpha or arithmetic exhaustion withholds. Distinct deterministic streams do not authenticate physical IID behavior, and no quantum advantage or hardware result is inferred.

The exact finite-depth assignment support diagnostic now admits arbitrary bounded sequences of declared mixer groups, including optional stopping and repeats under a declared cost cap. At equal application depth and identical support, lower-cost paths dominate future structural continuations; every possible stopping depth is evaluated and the chosen sequence independently replayed. In the canonical three-state fixture, cost two admits only half normalized reachable quality, while cost three admits the globally best objective. A zero budget preserves the initial basis support. This is an exact structural objective bound under caller-defined costs, not actual compiled gate counts or quantum performance.

The cost-bounded structural fiber sequence search now derives its declared classical kernel work charges from actual canonical compact fiber run cardinalities: fixed group overhead, per-run work and updated state count. The selected sequence's total charge is independently reconciled with its exact canonical model digest. Two two-state mixer runs cost three declared units each in the fixture; six units admit globally best accessible energy while three do not. These are explicit declared classical kernel work units, not inferred quantum gates or actual runtime measurements.

The bounded budgeted structural fiber search gains an optional independently bounded cross-depth superset dominance proof. An earlier or equal-depth reached support superset with no larger declared cost has every continuation available to the dominated state, by monotone support expansion, and cannot worsen the objective/cost/support tie policy. Exhausting optional comparison capacity disables further pruning rather than removing unexamined states. The repeated-group fixture retains the same exact best energy, budget and support as the unpruned reference while excluding redundant states; no actual runtime or quantum performance advantage is claimed.

The exact bounded budgeted fiber sequence now retains the full nondominated declared-cost versus best structurally reachable exact-energy frontier, not only a final budget optimum. Every valid stopping depth contributes to its best-per-cost state; a strict exact improvement scan excludes higher-cost points with no better reachable objective. Superset dominance is compatible because those pruned states cannot improve this two-objective frontier. The canonical fixture's frontier costs are exactly 0, 2 and 3, with concrete empty, one-group and two-group witness sequences. This is a declared structural Pareto bound, not real gate runtime or realized quantum performance.

The full exact structural cost-quality frontier now provides a minimum declared budget admission for a requested exact normalized reachable-quality threshold. Each selected first frontier point is independently replayed against the same canonical support model, and a flat objective is explicitly identified. For the three-state fixture, a half-quality target needs cost two, full quality needs cost three, and a cap of two excludes full quality. The zero-quality target requires no groups. This is a structural objective ceiling, not guaranteed realized performance.

The verified finite structural cost-quality frontier now compares actual canonical assignment mixer topologies on the same problem and explicit feasible task-to-agent initial assignment rather than assuming the same basis index. Each topology must preserve the full exact objective population; its actual compact fiber costs and minimum target witness are independently replayed. The rectangular two-task/three-agent exchange fixture reaches the exact global objective in one declared group with move-and-swap versus three with legacy moves. This is a structural accessibility comparison under stated costs, not hardware gate complexity or realized QAOA advantage.

The actual canonical legacy and move-and-swap mixer topologies can now be evaluated under the same declared compact kernel work budget and explicit feasible initial assignment. Each chooses its independently certified best structural sequence, then replays the real ideal fiber circuit at the same fixed angles; exact assignment and energy populations must match. The one-group exchange fixture gives zero optimal-state mass for legacy moves and positive mass for the swap-enabled model. The budget is declared classical kernel work, not a matched quantum gate count, and the simulated improvement is not guaranteed across instances or angles.

The exact finite-depth structural energy bound now gates actual basis-seeded simulation before state-vector execution. A declared normalized target above the reachable support ceiling is refused with a complete support certificate and an explicit no-execution result; a non-ruled-out target may proceed to the ideal simulation only after replaying the same canonical model and support identity. The reverse-order optimum target is refused and the forward order admitted. Admission is necessary structural feasibility only and cannot promise realized objective quality or quantum advantage.

A target-directed exact positive-cost search now finds the minimum declared fiber sequence needed for a requested structural reachable-quality threshold without enumerating higher-cost completed frontiers. Its priority queue explores support/depth states in nondecreasing declared cost; the first target-satisfying popped state is independently replayed as a canonical witness, with heap comparisons and structural updates charged to exact bounded work. Zero, half and full target costs crosscheck the complete Pareto reference, while insufficient bounds withhold or exclude. No physical gate-time cost, optimal angle reachability or quantum advantage is inferred.

The actual canonical compact fiber cardinality cost derivation is now shared by both full structural Pareto search and target-directed minimum-cost search. The latter can prove the requested reachable-quality threshold without evaluating the entire higher-cost frontier; the actual model digest and selected sequence charge are independently reconciled. The declared three-unit-per-group fixture proves six units for full accessible quality and excludes a cap of three, matching the complete frontier. These are declared classical kernel work charges and structural target bounds, not compiled quantum costs or measured runtime.

The target-directed positive-cost and full Pareto structural search implementations now have an independent explicit sequence enumeration regression across 24 deterministic small masked assignment problems, alternating legacy and move-and-swap topology and three exact quality targets (72 cases). The reference constructs ordinary sets of reachable basis states from actual compact fibers, exhausts every short sequence under the cost cap, and compares minimum cost to both proofs. No solver objective is inferred from benchmark timing, and unreachable targets remain explicit.

The canonical assignment support proof now has an independent original-welfare crosscheck across every feasible basis row, with legality and uniqueness validation, exact unrounded binary64 coefficient arithmetic, and a separate bounded injective-assignment global enumeration. The verified global optimum, global worst and reached best energy must match all independent scores. In the 1e17 displayed-equal welfare fixture, the unreachable optimum retains its exact one-unit advantage and the actual reached assignment is reported without rounding it away. Exhausted independent census or score replay withholds. This is a verified finite objective bound, not optimization success or advantage.

The actual compact-fiber target-directed minimum declared cost witness now composes with independent original assignment legality, uniqueness and exact dyadic welfare enumeration. The selected sequence must reproduce identical canonical and structural digests and exact reached energy before returning the actual reached assignment. The three-state fixture admits full exact welfare nine at six declared kernel units and independently verifies assignment [1,0]; exhausted global enumeration withholds. This is a verified finite structural scheduling target, not a realized quantum optimum or advantage claim.

The explicit basis-seeded structural circuit now supports complete declared finite angle-menu optimization by the actual numerical ideal energy expectation, with exact-optimum mass as a stable secondary tie. Every candidate must preserve the same canonical model and structural support identity; incomplete evaluation budget withholds rather than selecting a partial menu. A two-angle fixture chooses the nonzero mixer circuit over zero angles. This is an exhaustive finite numerical angle menu, not a continuous parameter optimum or hardware performance claim.

The structural selected order and fixed baseline now independently choose their best numerical expectation from the identical complete finite angle menu keyed by actual mixer group identity, with equal evaluation counts and identical canonical objective population. The two-candidate fixture records two actual evaluations for each order; the baseline structurally excludes optimal states while the selected order yields positive numerical optimum mass. The menu is finite, and neither realized improvement on other instances nor a global continuous or quantum advantage claim is made.

The two-order matched finite numerical training menus now bind their selected angles to a frozen training digest before generating separate complete fixed-count heldout shot populations. The shared exact integer-ratio binary64 Born sampler preserves the earlier fixed-angle record arithmetic and is reused without re-tuning on heldout observations. The two-evaluation/256-heldout-shot fixture has zero baseline optimum counts and positive selected optimum counts. Sampling exhaustion withholds; numerical training and deterministic simulated heldout observations are not physical data or quantum advantage.

The fixed-angle and separately trained heldout order experiments now share one exact simultaneous two-rate confidence arithmetic implementation. The matched training pipeline freezes both selected angle candidates and the complete heldout shot populations before computing the four allocated binomial endpoints and signed rate-difference interval. The 256-shot heldout fixture reports a positive corroborated difference at 19/20 conditional family confidence without drawing on the numerical training evaluations. The numerical Bernoulli model and deterministic streams are not physical validation; no quantum advantage follows.

The complete matched finite numerical training, frozen heldout shot population and simultaneous confidence result now supports an independent deterministic replay verifier. Separate declared ceilings must admit the original candidate, structural, sampling and confidence budgets before replay, preserving all digest-bound identities. The fixture reproduces the full original report and rejects a modified heldout digest or insufficient training replay cap. This verifies reproducibility only within the stated numerical model, not hardware authenticity or quantum advantage.

### Restricted noncancellation refinement of structural accessible support

For the actual equal-sign clique adjacency or Laplacian fiber generators, a single basis seed, zero cost phases, and one shared small mixer angle admit a stronger analytic result than an outer support bound: each shortest nonidentity-switch path to a state contributes the same leading power of i and a positive multiplicity. The compact-run dynamic program certifies its exact minimum Taylor order and leading path count without expanding cliques; no cancellation can remove that first coefficient. The three-state fixture has leading orders 0, 2, 1 and two repeated identical mixer groups double a first-order coefficient. This proves non-identical-zero amplitude for each structurally reached state in the restricted one-parameter family, not arbitrary-angle reachability, global controllability or performance.

The noncancelling leading-support proof now gives an explicit positive rational common-angle range. With S the summed clique-generator operator norm bound, product-exponential Taylor coefficients are bounded by S^j/j!, so the higher-order tail is smaller than half the leading magnitude at angle <=1/(6 max(1,S)^(K+1)), where K is maximum reached leading order. The target-state probability at that angle is lower-bounded by c^2/(4D^(2k)); the three-state Laplacian fixture certifies angle 1/384 and a strictly positive order-two target probability. Rational-cap exhaustion withholds, and the intentionally conservative zero-cost-phase result is not an optimum-angle or performance guarantee.

The analytic common-small-angle noncancellation certificate now chooses an exactly representable positive dyadic angle below its rational ceiling and separately replays the actual ideal numerical fiber circuit. The analytic probability lower bound is recomputed at that precise dyadic angle and the observed binary64 probability compared by exact unit arithmetic; a roundoff/underflow miss is reported rather than confused with analytic impossibility. The order-two fixture uses angle 1/512 and produces a numerical observation above its rigorous positive lower bound. The numerical replay is not the mathematical proof or a performance guarantee.

The leading Taylor noncancellation theorem and explicit rational small-angle witness now support positive integer per-application angle multipliers. Each shortest switching path's coefficient is multiplied by its exact application scale; all contributions retain their common phase, and the summed generator norm uses the same weighted scale. The model and multiplier schedule are bound together and numerical replay applies those exact dyadic-scaled angles. Multipliers two and three give order-two coefficient six, generator norm sum ten, and common-angle bound 1/6000; repeated first-order applications sum to coefficient five. Zero or negative weights are excluded from this restricted noncancellation proof.

The common-small-angle noncancellation theorem now certifies a rigorous lower probability for a whole exact canonical objective threshold event, rather than one selected state. Every disjoint qualifying reached basis state's weighted leading coefficient gives a conservative contribution at the same certified positive angle, summed in exact rational arithmetic. The canonical full-quality event contains one order-two state, a half-quality threshold additionally contains an order-one state, while a structurally unreachable optimum gives zero. This is a deliberately conservative ideal analytic event probability, not measured success, optimized angle quality or advantage.

The rigorous common-small-angle objective-event probability now yields an exact sufficient independent-repeat shot resource certificate using 1-(1-p)^N >= Np/(1+Np). The result explicitly is not a minimum shot count. For the very conservative full-quality three-state theorem, half-success assurance needs a sufficient 4*384^4 shots, making the gap between mathematical nonzero accessibility and practical sampling visible. A small cap or zero analytic event probability cannot be certified sufficient. No actual execution, hardware throughput or quantum advantage is inferred.

The exact common angle noncancellation certificate is sharpened by retaining each reached state's actual leading multiplicity c and factorial correction in the Taylor remainder: D must exceed every ceil(6 S^(k+1)/(c (k+1)!)) as well as S. Exact bounded powers and factorial products give a common valid rational angle of 1/64 instead of the earlier conservative 1/384 in the unweighted three-state fixture; the weighted two/three case yields 1/167 instead of 1/6000. These are provably positive conservative ranges, not optimal or experimentally calibrated angles.

The objective-event lower probability and sufficient independent-shot budget may now use the explicit coefficient-aware common-angle theorem instead of the earlier uniform conservative bound. The strategy is declared, structural target and exact qualifying states unchanged, and all disjoint lower contributions use the same sharper certified angle. For the three-state full-quality fixture the sufficient half-success shot bound improves from 4*384^4 to 4*64^4, still conservatively about 67 million shots. This makes the analytic resource tradeoff explicit without claiming a minimum shot count or practical performance guarantee.

Matched finite fiber order candidates can now be compared by their rigorous exact common-small-angle objective-event lower probability bounds rather than support volume alone. Each candidate must preserve the same ordered-layer group/multiplier multiset and canonical assignment model; its own coefficient-aware angle and exact lower probability are verified before selection. The forward canonical three-state order is selected with positive full-quality probability over a reverse order with zero. This chooses a finite analytic lower bound, not measured or guaranteed realized performance at arbitrary angles.

The finite candidate selector now jointly charges actual canonical compact fiber cardinality costs and the exact sufficient independent-shot resource certificate from the common-angle theorem. A schedule is admitted only if both declared kernel work and sufficient shot caps are met, and lower-bound failure is explicitly not a proof that other angles could never succeed. The forward full-quality sequence admits under six declared units and a 100-million-shot cap with coefficient-aware angle, whereas reverse order or a 1000-shot cap has no certifiably sufficient sequence. This is deliberately conservative theoretical resource accounting, not actual execution or advantage.

For an explicitly declared independent Bernoulli success fraction (rather than merely a conservative lower-bound shot estimate), a separate exact shot minimum reference now compares integer complement tails and independently checks adjacent shot counts. Its arithmetic probe limit can withhold without excluding larger unexamined counts. With per-shot success 1/4, at least half success requires exactly three shots, with adjacent probabilities 7/16 and 37/64. This conditional finite mathematical minimum does not claim hardware throughput or physical sampling validity.

The exact finite independent shot minimum now directly consumes the normalized exact binary64 probability weights of an actual ideal basis-seeded numerical circuit, summing only the states with the canonical exact global objective. Adjacent shots independently certify the minimum for that declared numerical distribution; the reverse structural-zero fixture has no finite sufficient shots while the forward positive-mass fixture has a certified minimum. This contrasts numerical model shot estimates with the deliberately conservative rigorous small-angle analytic shot bound, without treating numerical weights as exact physical probabilities.

The analytic and numerical shot estimates now share exactly the same representable dyadic common angle and exact objective-threshold population. The rigorous disjoint-event lower probability is recomputed at that angle and converted to a sufficient shot count; the separately observed complete numerical Born weight event feeds the exact independent-shot minimum. The two-state fixture at angle 1/16 certifies a conservative sufficient 1024 shots for half success while the ideal numerical model needs fewer. The two estimates are explicitly not interchangeable, and the numerical comparison is neither physical validation nor a quantum advantage claim.

### Sound resource propagation inside verified job-shop makespan optimization

The existing exact job-shop feasibility and unary-resource energetic/window propagation are now composed into complete monotone makespan bisection with separate cumulative node, propagation and horizon-check budgets. Every feasibility witness is independently checked on the original unmodified operations, and no unknown horizon advances the lower bound. The public OR-Library ft06 fixture starts from a deliberately poor serial incumbent and certifies the known makespan 55, with a verified incumbent and lower bound retained under one-step exhaustion. This is an independent classical exact scheduling reference, consistent with the need for strong same-instance baselines in [Safi et al., arXiv:2607.13325](https://arxiv.org/abs/2607.13325), not a quantum speedup claim.

The sound unary job-shop preprocessing now has a separate proof replay verifier, recomputing every forced order from actual precedence windows and checking the final precedence/load, forced-cycle, two-order exclusion or energetic-overload witness. If an earlier sound prefix already rules out the horizon it is labeled separately and does not authenticate remaining unexamined edges. Non-infeasible reports certify sound preprocessing only, never a feasible schedule. Fixtures reject forged reverse-time evidence and exaggerated energetic contributions, while bounded replay exhaustion withholds.

Exact propagated makespan optimization now optionally requires independent replay of every horizon's unary resource preprocessing before adopting any feasibility or infeasibility result, under a separate cumulative replay budget. An unverifiable or exhausted preprocessing proof stops the bound update and preserves the previous independently verified incumbent. The public ft06 fixture retains exact optimum 55 with every used horizon replayed; a one-unit independent replay cap withholds. This is a strengthened classical proof gate rather than a performance or quantum advantage assertion.

### Exact weighted fixed-interval scheduling reference

The fixed-interval homogeneous resource scheduling problem motivated by [QTIS, arXiv:2511.15590](https://arxiv.org/abs/2511.15590) now has a separate weighted exact integer min-cost flow reference. A time-line network sends K resource-track units through consecutive zero-cost arcs and capacity-one task arcs with negative value cost. Exact residual shortest augmentations produce a concrete non-overlapping resource assignment and a final residual reduced-cost potential; no improving negative cycle remains. A two-resource fixture selects the weighted optimum 23, and 32 deterministic seven-task cases crosscheck independent subset overlap enumeration. This is a classical exact baseline for a restricted homogeneous fixed-interval model, not quantum speedup.

The weighted interval flow optimum now has a separate independent certificate replayer. It reconstructs every original time-line and task arc, checks integral capacity and source/sink conservation, exact objective and both residual reduced-cost inequalities, then independently validates the complete selected unary resource schedule. The original two-resource fixture verifies optimum 23; altered objective, invented capacity or false zero potential is rejected. A separate replay budget withholds. This is proof of the declared classical optimum, not quantum execution.

The fixed-interval exact scheduling reference now extends to heterogeneous actual resource eligibility and resource-specific integer task value. A bounded chronological dynamic program retains the best exact objective for each vector of future resource availability clocks, coalescing clocks no longer relevant to later tasks. The complete chosen schedule is independently checked against original eligibility, overlap and exact value. A heterogeneous fixture certifies objective 29, and 24 small homogeneous specializations agree with the independent dual-certified interval flow. State or transition exhaustion withholds; this is a classical exact scheduler reference, not quantum speedup.

An additional 48 heterogeneous unsorted fixtures are checked against independent exhaustive assignment enumeration, including negative values and absent eligible resources.

### Complete platform benchmark test isolation

The existing complete quality benchmark exercises real platform paths including 1,000-task submission and scheduling. In the 274-candidate regular-shard run its 45-second process deadline interrupted the last test while 756 other files passed. The shard planner now schedules that exact file in the exclusive correctness prefix while retaining the same 45-second deadline, all existing assertions, and all test populations. The concurrency-order regression explicitly verifies the new exclusive entry and unchanged deadline; no performance claim, retry bypass, assertion removal or deadline extension is introduced.

### Exact optional fixed-interval conflict QUBO compilation

Motivated by [QTIS, arXiv:2511.15590](https://arxiv.org/abs/2511.15590), the heterogeneous optional-task fixed interval reference now has an exact integer conflict-graph QUBO rather than an assumed one-hot model. Every eligible task/resource pair is a binary variable; conflicting variables correspond to duplicate task placement or overlapping same-resource intervals. Each edge uses the nonnegative integer penalty max(0, 1 + min(endpoint weights)): deleting its lower-weight selected endpoint strictly improves energy even in the presence of other conflict edges, proving every ground state is feasible. Zero and negative weights, exact coefficient overflow beyond binary64 safe integers, and explicit pair/conflict budgets are represented without rounding. Twenty-four exhaustive complete binary populations crosscheck the ground energy against the independent chronological DP and directly verify ground feasibility. This is a mathematical compilation certificate, not an analog implementation, QAOA training result or quantum speedup.

The optional fixed-interval conflict QUBO has an independent certificate replayer. It reconstructs the original eligible variable population and all conflict edges, validates exact integer linear and pair coefficients, strict local deletion inequalities, matching population counts and the original model digest. It rejects forged coefficients, missing edges or an altered linear term and withholds on its own work budget. The proof does not rely on the compiler executing again, numerical ground-state search, or device assumptions.

### Exact feasible-only guarded-X schedule sweep

Inspired by feasible transition-graph scheduling in [arXiv:2607.09145](https://arxiv.org/abs/2607.09145), the interval conflict formulation now supports an independently derived guarded-X sweep. Starting at the empty schedule, visit each vertex exactly once, rotating by beta=pi/4 only if all conflict neighbors are zero. Every independent set has a unique decision path, so each target has probability exactly 2^(-number of unblocked decisions); sums are computed as exact integers over denominator 2^n. The full bounded population proves normalization, positive probability for every feasible schedule, zero infeasible mass, and agrees on the best objective with the independent chronological DP. Ordering matters: the two-conflicting-task fixture changes optimal probability from 1/4 to 1/2 without changing the gate count. This is ideal mathematical circuit evidence, not hardware, training or advantage.

The guarded-X fair sweep now has an actual project statevector witness. The guarded unitary rotates each active basis pair and leaves every blocked pair unchanged. Across three vertex orders, every numerical Born probability is checked against its exact dyadic value, total mass is one within numerical tolerance, and infeasible probability is exactly zero. A separate arbitrary-superposition test checks blocked-pair identity, norm and inverse operation. The numerical witness is not a native controlled-gate compilation, measured hardware result or quantum advantage claim.

The guarded fair sweep now includes a bounded exact permutation optimizer for probability mass on all classically optimal schedules, not just one chosen target. For a prefix, each optimum's currently blocked count can be increased by at most the number of unvisited vertices adjacent to that optimum; summing the resulting integer powers of two gives a valid optimistic upper bound. The branch-and-bound uses this bound, replays the selected complete order through the original exact population certificate, and withholds if either explicit order budget is exhausted. The two-task example certifies the improvement from 1/4 to 1/2, and a degenerate five-variable fixture agrees with independent complete 120-permutation enumeration. No variational, wall-clock or hardware advantage is inferred.

The exact guarded order result now drives a matched independent-shot resource diagnostic: an unconditional fair X sweep, the baseline guarded sweep and the certified optimum guarded order target the same exact optimum set. Each arm uses adjacent exact Bernoulli tail certificates for the minimum sufficient ideal preparations, with vertex rotations and neighbor-control incidences reported separately. The two-conflict fixture at a 95% success target gives minimum 11, 11 and 5 ideal preparations respectively; logical control incidences are 0, 22 and 10, so the preparation advantage is not mislabeled as native gate or hardware advantage. A smaller cap explicitly distinguishes insufficient arms.

### Ancilla-free exact guarded-X logical lowering

The ideal guarded interval sweep now has an explicit all-to-all logical H/CX/Rz compilation. Expanding the zero-neighbor projector gives commuting Pauli strings with one X on the rotated vertex; an H basis change and cyclic Gray parity traversal implement the exact sum with one Rz(pi/2^(d+1)) per subset and one inter-subset CX, restoring empty parity at the end. Degree d>0 costs 2^d rotations and 2^d CX rather than d*2^d independent compute/uncompute CX; an isolated vertex has one rotation and no CX. Exact gate and angle strings, zero ancillas and a pre-allocation gate cap are recorded. The four-vertex complete conflict fixture uses 32 instead of 96 uncancelled parity CX, with the same 32 Rz and 8 H. This is a logical circuit-family count, not a routed or calibrated hardware count, approximate synthesis estimate or speedup claim.

An independent symbolic logical-sweep replayer checks the original conflict-neighbor sets, exact per-character Rz angle, each Boolean parity character exactly once, restoration of parity to zero, boundary H operations and the full resource summary. This gives a device-independent proof of the guard projector via Boolean character orthogonality. The 72-gate fixture replays exactly, while changed angles and non-neighbor controls are rejected and an independent gate-work cap withholds. No compiler self-comparison or physical experiment is used.

The guarded Gray parity logical lowering now has a complete bounded numerical unitary comparison. Every computational-basis column, including infeasible input schedules, is propagated through the actual H/CX/Rz sequence and independently through direct guarded-X rotations. Complex amplitudes and norms agree within explicit numerical tolerances, so phase errors cannot hide behind matching histograms. The degree-three four-vertex fixture checks all 16 columns as does a heterogeneous fixture with an isolated vertex; matrix work is prebounded. This is an ideal numerical crosscheck, not a hardware execution or calibrated native cost.

Matched exact independent preparation minima are now joined to independently replayed H/CX/Rz logical compilation costs. The plain fair X arm uses the same H/Rz/H gate family, each guarded order is compiled and replayed, and gate-family totals remain separate rather than converted to unspecified physical time or error. At 95% ideal optimal-schedule success in the two-task fixture, plain, guarded-baseline, and selected-guarded arms require 66, 132 and 60 logical gates, but 0, 44 and 20 CX respectively. This is a concrete resource tradeoff within a declared ideal all-to-all gate family, not a hardware or quantum advantage claim.

### Clean-ancilla guarded-X logical lowering alternative

The same exact logical guard now supports a complementary clean-ancilla conjunction chain: flip zero-controls, compute their conjunction with d-1 Toffolis, apply controlled Rx(pi/2) using H, two CX and opposite exact Rz(pi/4) rotations, then reverse all computation and input flips. Sequential guards reuse the maximum clean-ancilla demand; d=0 and d=1 require none. The degree-three four-vertex example requires two reusable clean ancillas, 16 Toffolis, 8 CX, 8 quarter-angle Rz, 8 H and 24 X. It avoids small-angle synthesis but is deliberately not counted as cheaper than ancilla-free Gray parity without a declared Toffoli and routing model. Both gate and clean-ancilla caps withhold before allocation.

The clean-ancilla alternative has its own independent symbolic proof replayer. It reconstructs the original zero-control literals, verifies every conjunction is written into a clean auxiliary coordinate, proves the final condition includes all original guards, checks the exact controlled-rotation angles and reverse computation, and reconciles resource counts and peak reusable ancillas. The 64-gate fixture proves all ancillary coordinates restored; a tampered inverse or phase fails, and a gate replay budget withholds.

The clean-ancilla logical route is now checked against the direct guarded-X operator on every computational data-basis input with zero-initialized ancillary coordinates. The full complex output column must match, norm must be preserved, and the total probability in all nonzero-ancilla sectors must be exactly zero. The degree-three fixture validates all 16 input columns on six simulated qubits, including arbitrary infeasible input schedules, with separately bounded matrix work. This validates the declared ideal clean-ancilla interface, not arbitrary dirty ancillas or hardware execution.

### Exact Clifford+T lowering of the clean-ancilla route

The verified conjunction route now expands each exact Toffoli into a standard 7-T-type, 6-CX, 2-H sequence (see [arXiv:1210.0974](https://arxiv.org/abs/1210.0974), [arXiv:1206.0758](https://arxiv.org/abs/1206.0758)), rather than an unverified relative-phase substitute. All quarter and half Rz rotations lower to T/T-dagger and S-type phases with an explicit global phase in integer pi/8 units. The four-vertex degree-three fixture yields 120 T-type gates, 104 CX, 40 H, 24 X and two clean ancillary qubits. An isolated vertex costs no T; the exact global phase is retained. This is a declared logical gate count for subsequent fault-tolerant planning, not a physical factory, routed timing or lower-bound optimality claim.

The explicit Clifford+T expansion is now independently compared against the direct guarded X unitary on every computational data-basis input, after applying its tracked global phase. The check includes nonfeasible inputs, the complex amplitude of every clean-sector output and numerical leakage into nonzero ancillary sectors. The four-vertex 120-T fixture verifies all 16 columns, and an isolated S-type rotation checks the nonzero global-phase correction. Leakage is reported as a numerical value with a strict bound, not asserted to be exactly zero after finite-precision arithmetic.

### Actual Clifford+T wire-DAG resource timing and typed magic demands

Following the compiler-derived resource-accounting principle in [CUDA-Q Logical, arXiv:2609.13388](https://arxiv.org/abs/2609.13388), the exact gate list is now scheduled on its actual logical-wire dependency DAG. A gate preserves the preceding gate of every used wire, starts at the maximum predecessor completion, and uses an explicitly declared positive integer duration. Disjoint operations may run concurrently; the resulting makespan is the exact critical path for this restricted all-to-all wire model. T and T-dagger demand are separately grouped at their actual scheduled start ticks, with complete counts reconciled to the original compilation and a program digest. The 288-gate fixture accounts for 68 T and 52 T-dagger operations; no device routing, calibrated timing or factory interchangeability is assumed.

An independent wire-DAG schedule replayer reconstructs the exact original compiled gate population, each immediate per-wire precedence relation, start/end equality at the critical path, duration and timeline constraints, aggregate serial/parallel ticks and every typed T/T-dagger start-demand group. Altered schedule starts and magic-demand counts are rejected, and an independent gate-work budget withholds. The verified program digest binds the compiler artifact and duration policy, so a later factory analysis cannot silently substitute a different circuit.

The verified compiled T/T-dagger demand timeline now admits two separately declared deterministic periodic factory pools, each with its own startup, period, buffer, footprint and cap. The minimum cohort uses the existing exact FIFO deadline proof, with adjacent smaller-cohort evidence, and the combined declared factory footprint is checked separately. This conservative typed separation intentionally does not infer shared T/T-dagger injection hardware or magic preparation success from [arXiv:2612.10263](https://arxiv.org/abs/2612.10263). The two-conflict example requires two demands of each type and one declared factory per pool; a late inverse-phase pool or inadequate footprint is rejected, while a zero-T isolated task allocates no factories.

The typed magic supply path now supports exact stochastic acceptance with independent Bernoulli attempts within each declared pool. All bounded T/T-dagger cohort sizes are individually censused; each pair is admitted only when the capped sum of exact deadline-miss probabilities meets the declared joint failure bound. This robust union bound requires no assumption about cross-pool independence. The complete finite census certifies minimum declared footprint among sufficient-bound pairs, with explicit arithmetic, cohort and pair-work exhaustion. Deterministic acceptance, stochastic half-acceptance, late supply and budget controls are tested. The output is a conditional resource model, not a claim of measured magic-state quality or hardware reliability.

### Conditional robust optimal-schedule preparation resource gate

The exact ideal optimum mass is now joined to the same compiled circuit order, independently replayed typed magic demand, and the selected stochastic factory cohort. Caller-declared uniform conditional per-consumed-state error bounds for T and T-dagger, plus other circuit failure and the exact supply deadline-miss union, are summed conservatively and subtracted from the ideal optimum probability. Under an explicit independent-preparation premise this gives a sufficient preparation count from exact adjacent Bernoulli tails; without that premise only a single-preparation lower bound is returned. On the two-conflict fixture, ideal success 1/2 and declared total-fault upper 1/20 imply success at least 9/20 and six sufficient independent preparations at 95%, rather than the ideal five. These are conditional model guarantees, not measured quantum-device performance.

The guarded circuit now supports matched finite-order selection under the entire conditional fault and factory model, not only under ideal probability. Each declared order is evaluated against the same scheduling, duration, resource, supply and fault policy; distinct compiled program digests are retained, entire incomplete menus withhold, and the maximum exact robust probability lower bound chooses the winner. In the two-conflict fixture the matched lower bounds are 1/5 and 9/20, requiring 14 and 6 sufficient independent preparations respectively for the same 95% target. Selection is only over the caller's complete finite menu, not a global hardware optimization claim.

### Live scheduler fixed-interval planning boundary

The actual `QuantumScheduler` now exposes a read-only explicit fixed-window audit using its existing dependency-ready pending candidates, current agent availability and hard capability matcher. The caller names a bounded available agent pool no larger than spare global concurrency, supplies complete integer offers for exactly the live eligible task-agent pairs, and declares the windows; nonoverlapping tasks may reuse the same agent. The exact heterogeneous interval reference consumes this identity-bound snapshot without dispatch, reservation, scorer calls or future availability claims. A live three-task/two-agent regression proves objective 16 and sequential agent reuse while all tasks remain pending; missing/ineligible offers and an over-concurrency pool are rejected.

The live boundary also rejects dependency-blocked tasks and offline agents.

The same live scheduler planning snapshot now exposes the exact ideal guarded-X sweep audit. It binds the caller's explicit vertex order and all declared bounds to the hard eligibility graph rather than accepting an invented QUBO population. A two-pending-task/one-agent regression confirms the exact optimum 7 and selected-order probability 1/2, while preserving pending status and lifecycle invariants; duplicate vertex order is rejected. This is a read-only mathematical circuit diagnostic, not a reservation or physical execution.

The actual scheduler now also exposes a snapshot-bound Clifford+T wire-DAG resource audit. It derives the compiler's eligible-variable graph from the currently ready pending tasks and available explicitly named agents, schedules the actual exact logical gate population under declared durations, and independently replays typed magic-state demand. The live two-conflict fixture certifies four T-type demands; all tasks remain pending and altered eligible offer populations are rejected. No reservation, backend call, physical execution or future availability claim is made.

The live scheduler finally joins the complete conditional preparation-resource pipeline to one hard eligibility snapshot. Callers supply explicit circuit durations, independent-within-pool acceptance policies and conditional failure bounds, but cannot substitute a different eligible variable graph between the exact ideal and compiled resource models. The two-conflict live regression verifies robust lower probability 9/20 and six sufficient independent preparations, with all pending tasks and invariants unchanged. The result is a read-only conditional audit, not a live reservation, QPU submission or measured reliability promise.

The live scheduler now reuses one private prepared robust audit model for single-order and complete matched-order menu inspection. All candidate orders share one frozen ready/available hard graph and the same declared resource and failure policies; only the order changes. A live regression demonstrates 14 versus 6 sufficient conditional preparations and selects the stronger order without assigning tasks or modifying scheduler state. The exact selection is only over the declared finite menu.

### Exact global concurrent-cap extension of the heterogeneous interval DP

The interval reference now admits an explicit global simultaneous-task capacity independent of the size of the heterogeneous resource pool. A chronological DP state's future resource clocks already identify every active unary task, so an assignment transition is legal only when the number of active clocks is below the declared cap. The complete witness is independently replayed through a half-open interval event sweep, including zero capacity, and restrictive global capacity is bound in the model digest. A three-task fixture certifies objective 17 instead of unconstrained 24; 32 independent unsorted full assignment enumerations corroborate the modified recurrence. The pair-conflict QUBO remains a separate model and is not silently reused for a higher-order global constraint.

The live scheduler now exposes a separate global-concurrency classical interval reference without prematurely excluding available heterogeneous agents. It binds the global capacity to actual spare concurrency while keeping the caller's complete eligible agent pool; the previous pair-conflict quantum inspections retain their conservative pool cap and do not silently omit the higher-order global constraint. A live three-task/two-agent/one-concurrent-task fixture certifies objective 17 and peak concurrency one, all tasks remaining pending. This is a read-only reference, not dispatch.

The original pair-conflict QUBO now explicitly rejects a restrictive global simultaneous-task cap, including when a full interval reference model is passed structurally through JavaScript. A cap equal to the resource count is nonrestrictive and remains accepted. This fail-closed boundary prevents a higher-order global capacity constraint from being silently lost in the quantum formulation; a separate slack compiler is required.

Independent pair-proof replay rejects the same restrictive-cap substitution.

### Exact global concurrent-capacity QUBO with bounded integer slack

The higher-order global simultaneous-task cap now has its own exact integer QUBO compiler. Each distinct population of active task/resource variables at a task start receives a bounded slack integer 0..K and penalty P(sum x + slack - K)^2; all coefficients are expanded exactly. After minimizing slack, that penalty is the squared positive overflow. Dropping a selected variable from an overflowing set reduces its penalty by at least P>maximum positive welfare, while no other optimized overflow or pair penalty can increase. Existing strict pair-conflict deletion handles remaining violations, proving every ground state feasible. The original model digest binds the global cap; exact expanded variables, terms and construction work are bounded. Complete binary ground enumeration checks the cap-one and zero cases and a three-resource cap-two fixture whose pair conflict graph has no edges and therefore cannot encode the higher-order constraint alone. This is a mathematical QUBO certificate, not an analog or quantum advantage result.

An independent global-capacity QUBO replayer reconstructs the base eligible graph, every distinct active time-slab population, the canonical bounded slack bit weights, exact strict penalty, and the complete expanded integer polynomial. It validates the declared capacity-bound digest and construction counts without invoking the global compiler again. A forged slack bit, removed coefficient, or substituted capacity is rejected; a separate polynomial replay work bound withholds.

### Worker-budget portability and failure observability

The automatic subspace worker-count policy now uses Node's [availableParallelism](https://nodejs.org/api/os.html#osavailableparallelism) rather than the raw host CPU enumeration, while retaining the existing minimum, scale cap, maximum and explicit override semantics. The existing opt-in debug channel also emits the actual startup, buffer-preparation and sync/async evolution failure reason before unchanged cleanup and serial fallback. A focused policy regression verifies one-, two-, nine- and many-CPU inputs and the scale cap. No timeout, threshold, assertion, fallback contract or numerical algorithm is weakened; this is a portability and diagnostic improvement, not a proven fix for the observed transient worker failure.

The live scheduler's separate global-capacity audit now compiles and independently replays the higher-order slack QUBO using the actual spare concurrency bound. The three-agent/two-concurrent-task live example has no pair conflict edges, yet the global active-set constraint is present and the exact compiled model digest matches the classical capacity-optimum reference of 5. Tasks stay pending and scheduler invariants are preserved. This closes the live model-boundary gap without sending an unsupported higher-order constraint to the pair-only guarded mixer or a physical backend.

The exact higher-order global-capacity slack compiler now feeds actual fixed-angle project statevector QAOA. The entire expanded energy spectrum is enumerated under an explicit work bound and every ground is checked against the independent capped chronological optimum and exact slack equality. Exact centered energy normalization withholds if distinct integer energies collapse in binary64. Numerical Born mass separately reports raw base feasibility, base-objective optimality, exact slack-feasible mass and complete expanded ground probability. In the cap-two/three-resource fixture, the unrotated five-variable state has 7/8 base-feasible mass, 1/8 base-optimal mass, but only 1/32 full ground mass; nonzero angles are also tested. This is ideal fixed-angle numerical simulation, not training, measured QPU output or quantum advantage.

### Slack-free higher-order global-capacity guarded sweep

The exact higher-order concurrent-cap model now also has an ideal feasible-transition mixer on only the original task/resource variables. The insertion guard rejects both pair conflicts and any active time-slab that would exceed the global cap, independently of the target bit. From the empty state each feasible target has one path in a fair ordered sweep, with a dyadic probability determined by its unblocked decisions. Full bounded populations prove normalization and agree with the independent capped classical optimum. The three-resource cap-two fixture uses three mixer variables instead of five expanded slack-QUBO variables, retains exactly seven feasible outcomes, and improves optimum probability from 1/8 to 1/4 by reordering the vertices. No native synthesis resource or hardware advantage is inferred from the reduced variable count.

The slack-free higher-order mixer now has an actual project statevector implementation. A guard checks the common other-bit occupancy of each declared time slab before rotating the symmetric computational basis pair. Every numerical outcome is compared to the analytic exact dyadic population, with exactly zero capacity-invalid mass in the cap-two fixture and selected optimum probability 1/4. An arbitrary-superposition test verifies identity on saturated pairs, reversibility and norm preservation. This is a bounded numerical ideal unitary check, not a native implementation of the multi-condition controls.

### Exact higher-order Boolean projector logical lowering

The slack-free global-capacity mixer now has a general exact logical lowering through the Boolean Walsh expansion of each insertion guard. Every truth-table coefficient is computed by an integer Walsh-Hadamard transform; commuting X/Z Pauli terms then lower through H conjugation and cyclic Gray parity traversal to signed rational-pi Rz angles, omitting zero coefficients. The cap-two three-resource guard has Walsh numerators (3,1,1,-1) and a three-wire all-to-all H/CX/Rz circuit with 30 total logical gates; cap zero compiles to identity. Explicit transform and output gate caps withhold rather than claiming scalable native synthesis. This is exact ideal logical gate-family compilation, not hardware routing or approximated fault-tolerant synthesis.

An independent logical replayer directly inverts every transmitted integer Walsh coefficient on the original local control truth table, verifies equality to the original global-capacity guard, and checks each nonzero signed character is applied exactly once with the correct parity and exact angle. It also proves parity restoration and reconciles declared logical counts and Walsh work. Forged negative coefficients and rotation angles fail; an independent replay-work budget withholds. No numerical ground-state search or self-comparison of the global logical compiler is needed.

The general signed Walsh logical lowering now has a complete bounded numerical unitary check against the direct global-capacity guard. All eight input columns in the three-resource cap-two fixture agree in complex amplitudes and norm, including infeasible saturated inputs; cap zero is exactly identity. A separate matrix-work limit withholds. The 30-gate logical count remains an ideal circuit-family resource, not a routed or fault-tolerant hardware result.

The actual live scheduler now exposes the slack-free higher-order guarded-sweep certificate on an available resource pool larger than spare global concurrency. Its guard binds the actual cap, not a caller-invented cap; the live three-agent/two-concurrent-task fixture certifies three mixer variables, seven feasible states and optimum probability 1/4 under the selected order, with all tasks remaining pending and invariants intact. No live reservation or hardware action is made.

The live scheduler's higher-order global guard has a separate exact signed-Walsh logical compilation and independent replay entry point. The original eligible graph and actual spare cap are bound in the verified model digest and no alternative graph can be substituted. The live three-agent cap-two regression certifies 30 logical H/CX/Rz gates while preserving all pending tasks and scheduler invariants. No backend submission, routed hardware count or reservation occurs.

The global-capacity interval DP now supports optional exact componentwise dominance pruning. For two states at the same chronological prefix, a state with all resource release clocks no later and accrued integer welfare no lower can reproduce every feasible continuation of the other, including the independent global active-clock cap. Only this witnessed condition removes a state; exhaustion of the explicit pruning-check budget stops further pruning while retaining exact enumeration. The negative-value fixture verifies identical optimum with fewer transitions, and a one-check budget still proves the same answer. No runtime or quantum speedup claim is made.

The higher-order global-capacity guarded sweep now has an exact bounded permutation optimizer. For each optimum target, an excluded vertex can potentially be blocked by an earlier selected pair neighbor or by an active time slab saturated by the target's K selected vertices. Counting all still-unvisited potentially blocked vertices yields a sound optimistic exact numerator bound for every order continuation. Search proves the best complete permutation when its explicit budgets suffice and replays the selected order through the original exact population certificate. The cap-two example improves optimum probability from 1/8 to 1/4 and agrees with all six independently enumerated permutations.

The exact higher-order selected order now drives a matched ideal preparation and logical gate cost diagnostic. Plain fair-X, the baseline global guard and the selected global guard target exactly the same capped optimum set; both guarded signed-Walsh circuits are independently replayed. At 95% ideal success in the three-variable cap-two case, the arms need 23, 23 and 11 preparations respectively, but 207, 690 and 330 logical gates (0, 276 and 132 CX). The selected global guard reduces preparation count yet still exceeds the plain arm's declared logical gate count, making the tradeoff explicit instead of claiming quantum or hardware advantage.

### Reversible exact higher-order predicate alternative to small-angle Walsh synthesis

The global insertion guard now also lowers through a clean reversible Boolean predicate. Compute the smaller truth-table minterm set of the guard or its complement into a reusable predicate ancilla; each disjoint minterm uses reversible Toffoli conjunction scratch, and the whole predicate is uncomputed after an exact controlled Rx(pi/2). Constant and single-control cases avoid unnecessary ancillas. The three-resource cap-two example uses the single false minterm (both other tasks occupied), one reusable clean ancilla and 30 logical H/X/CX/CCX/quarter-Rz gates. Unlike the Walsh route, it requires no small-angle rotation synthesis. A degree-three cap-three fixture uses reusable conjunction scratch. All truth, gate and ancillary caps are prebounded; no physical resource advantage is inferred.

An independent clean-predicate replayer now evaluates the actual reversible prefix over every local control assignment, checking that its computed predicate equals the source higher-order guard, all nonpredicate scratch is clean at the rotation, and the reverse suffix restores every control and ancillary coordinate. It checks the exact controlled phase sequence and all resource counts, rejecting a tampered prefix even when its inverse is also changed. This is an exhaustive bounded Boolean proof of the clean-ancilla interface, not a self-comparison of the minterm compiler.

The higher-order clean predicate now has an exact Clifford+T expansion, reusing the already validated standard exact 7-T Toffoli decomposition shared with the pair-guarded route. Quarter/half Rz angles map to T/S phases with explicit global phase; no small-angle approximation is silently charged. The cap-two three-variable example has one clean ancilla, 48 T-type gates, 42 CX, 18 H and 6 X, total 114 gates. This exact Clifford+T count is distinct from the 30-gate Walsh route containing signed pi/8 rotations, whose fault-tolerant synthesis cost requires a separate policy.

The exact higher-order clean predicate Clifford+T route is now checked on every clean data-basis input using the same actual Clifford+T statevector gate executor as the pair route. Complex output amplitudes, tracked global phase, norm and numerical ancillary leakage are independently compared against the direct higher-order guard. All eight cap-two columns and the cap-zero identity case are covered under a separate matrix-work cap. No physical execution result is asserted.

The exact wire-DAG scheduler is now shared by the pair-guarded and higher-order global-capacity clean predicate Clifford+T compilers, avoiding duplicated timing and typed-demand logic. The actual global 114-gate artifact is scheduled on four logical wires under the same declared positive durations and reconciles its 27 T and 21 T-dagger start demands. Logical critical path remains separate from device routing, factory production and measured throughput.

The independent wire-DAG proof replayer is now shared across the exact pair-guarded and higher-order global clean-predicate Clifford+T artifacts. The higher-order wrapper reconstructs the original compiled circuit, verifies the complete logical schedule and typed magic demands through the same independent proof, and rejects a forged inverse-T demand. The cap-two fixture independently replays all 48 T-type demands, with a separately bounded replay-work limit.

### Finite exact same-syndrome confinement census

The Dec14 [single-shot QEC theorem, arXiv:2612.22323](https://arxiv.org/abs/2612.22323), Eq. (3)-(4), uses minimum Pauli weight among all errors with the same syndrome, not weight modulo only stabilizers. A new finite CSS reference computes that exact minimum by BFS on the syndrome Cayley graph generated by one-site X/Z/Y syndrome changes. Any Pauli support gives a path and repeated site steps can combine, so graph distance equals reduced Pauli weight. It enumerates every reachable syndrome up to the explicit scale, certifies the maximum reduced-weight-to-syndrome-weight ratio and a concrete minimum-weight Pauli witness, and reports declared check locality. A two-site fixture has ratio two at scale two, and independent full Pauli enumerations crosscheck small cases including Y. Finite confinement does not prove a code-family asymptotic threshold, decoder locality/contraction, or a numeric physical error rate.

An independent finite-confinement proof replayer now reconstructs one-site Pauli syndrome generators and checks a complete bounded distance labeling through three local conditions: a unique zero root, a descending predecessor for every positive label, and full neighbor closure below the requested radius with distance at most one larger. These conditions certify all shortest labels and complete radius coverage without running the producer BFS. The exact worst ratio and Pauli witness are separately replayed; missing or false labels fail, and explicit replay work withholds. This validates a finite structural premise only, not an asymptotic threshold.

The deterministic contraction condition in [arXiv:2612.22323](https://arxiv.org/abs/2612.22323), Eq. (19), uses reduced weight modulo stabilizers; it is deliberately separated from same-syndrome confinement. A new finite CSS-sector reference exhausts stabilizer-quotient minimum error weights, all error cosets within the requested scale, and bounded syndrome faults against a supplied deterministic decoder table. It verifies exact rational contraction, identifies zero-fault failure separately, and computes the smallest sufficient gamma for the declared theta with concrete witnesses. A repetition fixture certifies gamma two and rejects gamma one; another example with equal syndrome but distinct logical cosets fails zero-fault contraction. This does not establish decoder locality, asymptotic family growth, or a circuit-level threshold.

The minimum gamma is sufficient only when zero-fault contraction itself holds; otherwise no finite gamma can repair that violation. The proof identity binds both error/fault scales and the declared coefficients.

The finite decoder contraction diagnostic now has an independent replay using explicit stabilizer-group orbit partition rather than the producer's Gaussian canonicalization. It independently determines every quotient minimum, recomputes all bounded error-coset/syndrome-fault pairs, checks the policy-bound exact coefficient, and verifies concrete minimum-gamma and violation witnesses. Both a successful contraction and a valid counterexample are independently verified; forged residual weight and work exhaustion are rejected. This is finite deterministic evidence only.

### Windows coverage command-line portability hotfix

The completed 331 research revision's Windows Node 22 and 24 CI coverage jobs failed before the ordinary lane could start with `spawnSync ... ENAMETOOLONG`; Linux coverage and every other reported job passed. The growing list of explicit test paths exceeded the Windows CreateProcessW limit (32,767 UTF-16 code units including termination; [Microsoft documentation](https://learn.microsoft.com/en-us/windows/win32/api/processthreadsapi/nf-processthreadsapi-createprocessw)). Ordinary full-test and native-coverage lanes are now deterministically partitioned into bounded file-argument batches with a conservative quoting allowance and explicit complete-command check, preserving timing/worker isolation, every discovered test path exactly once, the same raw coverage attempt directory and all unchanged coverage thresholds. A 1,300-path Unicode/space regression checks both plans and the platform budget; existing native coverage capture/replay tests ensure complete multi-lane artifact merging and fail-closed behavior. This is a launch-argument portability repair, not a skipped gate or quantum algorithm failure waiver.

### Finite connected-region closeness reference

The single-shot framework's graph closeness weight in [arXiv:2612.22323](https://arxiv.org/abs/2612.22323) now has a bounded exact reference on a declared finite graph. It enumerates every nonempty connected region of size at most the explicit scale and reports the maximum support intersection with a concrete witness region. On a four-vertex path at scale two, separated and adjacent two-site supports have closeness one and two despite equal Hamming weight; increasing the scale changes the separated support's bound. Graph population and closeness work are separately bounded and hashed. This is a finite mathematical component, not an asymptotic locality or noise guarantee.

The two-stage closeness-weight shadow selection in [arXiv:2612.22323](https://arxiv.org/abs/2612.22323), Eq. (18), now has a bounded binary CSS-sector reference. Explicit check supports induce qubit and syndrome graphs. The complete bounded data-error census supplies realizable candidate syndromes under a declared closeness cap; each measured syndrome chooses the minimum check-closeness adjustment and a minimum data-closeness representative, with deterministic tie rules. A repetition example recovers the exact single-site corrections, a zero data cap adjusts only the syndrome, and a redundant-check inconsistent measurement is mapped to a realizable candidate. This finite binary-sector diagnostic is not the full paper decoder, threshold or hardware fault-tolerance result.

The finite shadow decoder now has an independent combined lexicographic verification over every admissible data error instead of re-running the grouped two-stage decoder. It reconstructs the check-overlap graphs and candidate syndrome population, proves the transmitted correction minimizes the full ordered tuple of syndrome closeness, syndrome adjustment weight, candidate syndrome, data closeness and data weight, and bounds replay work. Forged correction is rejected. This is a complete finite reference proof under declared tie rules, not a general threshold.

The complete finite binary shadow decoder table is now independently verified and then fed to the distinct stabilizer-quotient contraction diagnostic, with an independent orbit replay and exact model digests for both premises. The repetition example certifies finite contraction with minimum positive-fault gamma two; an overly restrictive zero-data-closeness cap produces a verified zero-fault contraction violation rather than a false positive. This binds two finite structural checks from the single-shot framework but deliberately does not establish fault-cluster locality or a family threshold.

The finite closeness certificate now has an independent completeness and witness replayer. Instead of testing every bit mask for connectivity, it grows all connected regions from singletons by adjacent vertices; every connected set has such a spanning-tree growth order. It compares the full region population count, independently maximizes support intersection, and rejects a disconnected or nonmaximal witness. Separate replay work and region bounds withhold. This is a finite graph proof, not a decoder noise threshold.

A finite decoder support-locality diagnostic now checks every complete decoder-table correction against distances from its active measured checks in the explicitly constructed Tanner bipartite graph. It reports the exact required radius, unreachable corrections and concrete violating supports; a three-qubit repetition table needs radius one, while a distant correction requires three and a nonzero zero-syndrome correction is unreachable. This is a deliberately narrow finite sufficient support-locality test, not the single-shot paper's full circuit fault-cluster condition or an asymptotic locality guarantee.

The finite single-shot structural audit now binds three explicitly distinct checks to the same CSS code and verified binary shadow decoder: full-Pauli same-syndrome confinement, finite stabilizer-quotient contraction, and a finite Tanner support-locality diagnostic. A repetition fixture passes these checks while a zero data-closeness cap yields a verified contraction failure. The report explicitly sets both asymptotic-threshold establishment and full circuit fault-cluster criterion to false; passing the finite diagnostics does not invoke the paper's family theorem.

The finite single-shot structural audit now selects across an explicitly declared complete menu of shadow data-closeness caps, preserving code, contraction coefficients, locality radius and budgets. Every candidate must finish; the smallest cap satisfying the declared finite diagnostics is selected, with all rejected outcomes retained. On the repetition fixture, cap zero fails and cap one is the smallest passing choice. The menu is a finite decoder-design diagnostic only, not a substitute for the paper's analytically required asymptotic closeness scale or a threshold estimate.

The finite single-shot structural audit now combines exact CSS distance bounds with independent lower-bound tree proofs in both logical sectors through the conservative cutoff min(confinement scale, distance lower bound minus one), corresponding to the paper's distinct scale roles. It reports whether the certified finite scale is positive, separately from the finite decoder checks. A binary repetition decoder can pass its finite contraction/locality diagnostics while the complete CSS code has distance one in the other sector, forcing scale zero. Neither finite success nor a positive scale is an asymptotic threshold proof.

### Conditional exact envelope for externally justified single-shot theorem constants

The finite resource diagnostics now separately evaluate the actual functional form in [arXiv:2612.22323](https://arxiv.org/abs/2612.22323), Eq. (5), only when the user explicitly asserts that the theorem assumptions and constants were independently justified. It floors the real suppression exponent conservatively at noise ratio below one and evaluates exact rational powers under explicit arithmetic bounds, returning a capped failure upper bound and maximum admitted cycles within a declared finite horizon. Synthetic constants yield failure upper 1/8 at two cycles and four admitted cycles at target 1/4. No code-family threshold is inferred from the finite audits; unasserted external assumptions or noise at/above the asserted threshold withhold.

The conditional theorem-envelope resource diagnostic is now gated by the independently replayed finite structure and a positive distance/confinement scale from the same CSS code. Caller-supplied favorable noise and external theorem constants cannot promote a distance-one complete code or hide a finite contraction violation. The repetition fixture remains withheld despite favorable synthetic constants. This is a fail-closed engineering policy; neither finite admission nor conditional arithmetic establishes the missing asymptotic family theorem.

The finite single-shot audit now requires both CSS sectors to use the same swapped check/stabilizer row populations, independently verifies their shadow decoder contraction and local support diagnostics, and joins the two-sector logical-distance proof with the smaller finite confinement scale. A standard seven-qubit Steane CSS fixture tests both single-error decoders, logical distance three and positive finite scale two. Mismatched sector code data are rejected. Even this stronger finite check explicitly leaves asymptotic threshold and the full circuit fault-cluster condition unestablished.

The conditional theorem-envelope route now also supports the stronger finite both-sector audit. A positive independently checked distance/confinement scale and both finite decoder checks are required before externally justified constants are evaluated. A Steane fixture with deliberately synthetic constants demonstrates the exact conditional bound 1/4 at one cycle, while removing the external theorem premise withholds. No threshold is inferred from either the Steane result or the chosen illustrative constants.

### Exact finite repeated single-shot binary-memory recurrence

The finite decoder framework now also evaluates its actual supplied binary-sector correction over multiple cycles under explicitly declared independent Bernoulli data and syndrome bit noise. Exact physical data-error probabilities are grouped into stabilizer quotient cosets; each cycle advances the complete residual distribution using the actual decoder table, and a deterministic ideal terminal minimum-weight syndrome recovery measures logical failure separately from preterminal syndrome mass. The three-qubit repetition case at data flip 1/10 and perfect syndrome yields exact one-cycle failure 7/250 and two-cycle parity-composed failure 1701/31250. Arithmetic and transition budgets fail closed. This is a finite phenomenological Pauli model, not the paper's general local CPTP circuit-noise threshold.

The exact finite memory recurrence now has an independent full physical-error distribution replay that does not compress quotient states during evolution. Explicit stabilizer-group membership classifies terminal logical failure and residual coset counts only after each step. Every transmitted round's exact probability is checked under the original noise and decoder policy, including a nontrivial stabilizer fixture. A forged failure fraction or exhausted independent transition budget is rejected. This validates the finite phenomenological computation, not a circuit-noise threshold.

The finite shadow decoder now has a matched exact memory comparison against a complete minimum-Hamming syndrome-adjustment/minimum-weight data reference. Both actual deterministic correction tables are evaluated under identical finite data and measurement noise, rounds and ideal terminal recovery, with independent full physical-error replay. For the repetition fixture the normal shadow cap agrees with the Hamming reference; a deliberately overrestricted zero-data cap matches the first-round terminal result but is worse after two rounds. The signed exact failure difference is retained, including negative results, without extrapolating to real circuit-noise performance.

The finite memory recurrence now reports exact expected physical correction Hamming weight at every round, not just logical failure. It accumulates correction weight over the original transition probability mass and keeps that nonprobability rational distinct from failure probabilities. The independent full physical distribution replay checks the same correction burden. For perfect-syndrome repetition decoding at data flip 1/10, the expectation is exactly 27/100 each round; a forged zero cost fails. This is a declared correction-count diagnostic, not a gate-time or hardware-energy estimate.

The matched finite decoder comparison now exposes an exact two-dimensional Pareto tradeoff: final ideal-terminal logical failure and total expected physical correction Hamming weight across the same rounds. Equal repetition decoders have equal expected correction count 27/50 over two rounds. The zero-cap shadow decoder performs no corrections but incurs higher final logical failure, so the result is explicitly a tradeoff rather than a claimed improvement. Neither count is silently converted to wall time, physical energy or device cost.

Finite repeated-memory evidence now supports a complete declared shadow-cap menu with a final-round or every-round logical failure target. Every candidate's decoder and full physical memory distribution are independently replayed. Among passing candidates the exact minimum total expected physical correction weight is selected, with lower final failure as tie-breaker. In the two-round repetition fixture a 6% failure cap selects data-closeness cap one, while a looser 10% cap permits zero correction cost. This is a finite conditional design tradeoff, not an extrapolated code-family threshold.

The finite memory model now distinguishes instantaneous terminal-decoding failure from an exact latent first-passage event: at least one round has had a residual error that would fail the fixed ideal terminal recovery. A parallel nonabsorbed probability mass tracks trajectories without changing the actual correction or evolving distribution; the independent full physical replay checks the same event. In the repetition fixture over two cycles, instantaneous failure is 1701/31250 while first-passage failure is 3451/62500, because later logical flips can reverse an earlier error. This is a latent classical trajectory diagnostic, not a physical intermediate measurement or a coherent-channel claim.

The independently replayed finite first-passage distribution now yields the largest admitted prefix within an explicitly evaluated horizon. Its monotonicity is checked and the first violating round is reported rather than extrapolated. The repetition example at a 5% first-passage failure target admits one cycle and violates at cycle two; at 10% both evaluated cycles pass but the boundary is unobserved. This is a finite classical-model memory horizon, not a hardware lifetime guarantee.

The finite shadow memory cap menu now explicitly distinguishes an instantaneous terminal-marginal failure target from a latent first-passage target, retaining both exact probabilities in every candidate row and preserving the older terminal default. A 5.5% target admits the repetition decoder's second-round marginal but rejects its first-passage probability. This prevents an accidental optimistic lifetime interpretation while preserving the user's selected criterion.

### Exact jointly correlated data/syndrome categorical Pauli fault law

The finite correction framework now accepts independent declared categorical fault locations whose individual outcomes may couple data and syndrome flips. Exact XOR convolution preserves the complete joint distribution instead of replacing it with independent marginal noise. One paired fault at probability 1/10 has exactly the two joint atoms (no flip, paired flip); two independent locations yield weights 82/100 and 18/100 through parity cancellation. The model, normalization, state count and arithmetic/transition budgets are bound. This models declared correlated Pauli mechanisms within each location, not arbitrary local CPTP noise or a physical fault threshold.

The categorical joint fault distribution now has an independent full Boolean-character verification: XOR convolution becomes multiplication of each location's exact signed character sum, and equality across the complete character basis uniquely binds the transmitted joint law. A deliberately forged distribution preserving both individual marginals but destroying their correlation is rejected. Separate character-work and integer bounds withhold; no re-execution of the joint convolution producer is needed.

The verified correlated joint Pauli fault law now drives an exact finite repeated-memory model with the actual decoder table. Data and syndrome components from the same atom remain coupled as the residual quotient is updated; terminal logical error, latent first passage, syndrome-residual mass and expected correction Hamming burden are tracked. In a repetition example two independent locations each flip a data site together with its syndrome at probability 1/10, hiding both faults from the measured syndrome; terminal failure is exactly 1/100 and the first-round correction cost is zero. Declared per-round location independence and arithmetic/work bounds remain explicit. This is not general CPTP circuit-noise fidelity.

An independent full physical-error distribution now replays the correlated joint memory recurrence without the producer's quotient compression. It reconstructs the original verified joint law, requires the same ideal terminal recovery, checks every round's marginal logical failure, first-passage failure, syndrome residue, expected correction burden and exact residual coset count. Forged first-passage probability and independent work exhaustion are rejected, rather than inferring a circuit-level noise guarantee.

The correlated memory reference now has a matched negative control whose joint law is the product of the complete original data and syndrome marginals, retaining within-data and within-syndrome dependence but removing their cross-correlation. Marginals are reconciled exactly before both memory trajectories are independently replayed under identical code, decoder and rounds. A two-paired-fault repetition example preserves all four data and four syndrome marginal atoms, yet changes the exact logical-failure result. Signed failure and correction-cost differences are retained; marginal agreement is not treated as evidence of equal decoder behavior.

The finite correlated fault model now supports a matched exact leave-one-location identity intervention. Each named declared location is replaced by deterministic no fault while all other locations, the decoder and rounds remain fixed. Both original and counterfactual memory distributions are independently replayed and signed logical-failure and first-passage differences retained. Two deterministic logical flips cancel in the original example; removing either makes failure certain, demonstrating why location rankings cannot assume monotonic mitigation under XOR cancellation. This is a model counterfactual, not causal hardware evidence.

The exact correlated-memory model now supports a complete bounded affordable portfolio of hypothetical location-identity interventions with declared integer costs. Each subset's memory result is independently replayed; no greedy monotonic assumption is used. The minimum-cost subset meeting an explicit terminal-marginal or first-passage target is selected, while all rejected alternatives remain visible. For the two-hidden-fault repetition example either intervention removes the modeled one-cycle failure; the cheaper declared cost-one intervention is certified. These are synthetic model-design choices, not a physical remediation or purchasing action.

The exact joint fault compiler now provides a grouped-power alternative for repeated identical categorical distributions. Canonical integer atom populations identify repeated factors; binary exponentiation of commuting XOR convolution reduces repeated pair transitions while retaining every original location identity in the model digest. Sixteen identical paired locations produce exactly the same denominator and atoms as sequential convolution, with fewer actual counted transitions and independent Boolean-character replay. Explicit state/transition/arithmetic exhaustion still withholds; no wall-clock or quantum speedup is claimed.

The grouped-power convolution is now an explicit alternative in the actual correlated finite-memory workflow and its matched/control/portfolio callers. Default sequential behavior is retained; the selected method and actual convolution transition count are independently checked, while the model digest remains the same for semantically identical fault laws. Sixteen identical locations produce exactly the same memory trajectory with fewer grouped convolution transitions, and replay rejects a substituted method declaration. This is model-computation accounting, not measured runtime or physical performance.

The correlated finite-memory recurrence now admits an explicit time-varying sequence of independent declared round laws, instead of assuming a stationary categorical distribution when later rounds differ. Each distinct round manifest is compiled and character-verified once under an aggregate reservation, chronological law digests are retained, and the original stationary default is preserved. Two deterministic logical-flip rounds cancel instantaneously; changing the second law to identity instead leaves failure certain in the second round with a different semantic model digest. This is a finite nonstationary Pauli model, not correlated cross-round CPTP dynamics.

The independent physical-error replay now also binds each original chronological joint law, its compilation method and aggregate exact convolution work before verifying every nonstationary memory round. A stationary substitution for the second round is rejected. Existing matched marginal, location-intervention and portfolio entry points explicitly refuse a time-varying law until their counterfactual transformations are defined over every affected round, rather than silently dropping the new chronology.

The exact nonstationary memory model now admits a separately bounded complete menu of hypothetical interventions indexed by both round and categorical location, rather than silently changing every repeated occurrence. Every affordable chronology is independently replayed. In a two-round deterministic logical-flip example the zero-cost original passes a terminal-marginal target by parity cancellation, but a zero first-passage target requires removing both round-specific flips at declared cost two. The method explicitly preserves the chosen lifetime criterion and time-specific provenance; it is finite synthetic resource selection, not a real hardware intervention.

The exact joint memory path now has a separately replayed finite first-passage prefix horizon for stationary or explicitly different chronological round laws. The reported boundary includes the actual per-round law digests. An identity round followed by a certain logical flip admits exactly one round at a zero first-passage target. No unobserved lifetime or stationary continuation is inferred.

A complete matched finite round-law ordering menu now evaluates chronological permutations of the same declared correlated fault-law population under one fixed decoder. Intermediate syndrome correction makes the order meaningful even though the underlying XOR fault operators alone commute. In a two-round repetition example, a hidden first-site flip followed by a visible second-site flip produces certain logical failure, while reversing the same two laws yields zero terminal failure; independent physical replay checks both. Selection is over explicitly supplied finite permutations only, not a device control or circuit-level advantage claim.

The matched nonstationary joint-memory order menu now has an exact complete permutation wrapper. It verifies the factorial population and aggregate replay reservation before allocating any order, then certifies the best chronology only if every permutation completes. The noncommuting two-law fixture independently certifies the zero-failure reverse order. Exhaustion withholds rather than claiming optimality from a truncated search.

The finite chronological round-order menu now has independent end-to-end selection replay. It reconstructs every original permutation, independently checks its full physical memory trajectory against the transmitted law digests and exact failures, then recomputes the minimum with the original tie convention. A swapped selected order and insufficient replay population budget are rejected. The proof is only over the specified finite menu and declared noise/recovery model.

### Finite explicit-block compatible-fault-family density diagnostic

The general local circuit-noise single-shot analysis in [arXiv:2612.22323](https://arxiv.org/abs/2612.22323), Eq. (58), requires a proportional count of distinct current-cycle fault locations meeting compatible families of large connected components. A new finite supplied-block diagnostic constructs the induced union of propagated fault, residual and correction supports on an explicit graph and enumerates every compatible large-component family. It counts distinct locations meeting the union, computes the exact minimum density, records concrete violations and separately labels disconnected propagated supports. A two-component example has individual ratio 1/2 but family ratio 1/4 because the same declared fault meets both; a vacuous case has no fabricated density. Supplied finite blocks are not asserted exhaustive over nonzero CPTP fault-expansion blocks, so the paper's full condition or threshold is not claimed.
### Independent finite fault-cluster density replay

The explicit-block density census can be replayed independently using disjoint sets instead of bit-mask flood fill, and ordinary vertex sets instead of bitwise support enumeration. Replay recomputes the complete compatible-family population, distinct fault-location intersections, exact minimum, first violation, model identity and scope flags. A replay-budget failure withholds verification. It does not establish that the supplied blocks exhaust a circuit channel.
### Direct finite same-syndrome contraction census

The bounded binary-sector census tests the analogue of Proposition 5 Condition 1, Eq. (60), of [arXiv:2612.22323](https://arxiv.org/html/2612.22323v1) over **all** reachable ideal syndromes satisfying a declared data closeness cap and **all** measurement errors satisfying a declared check closeness cap. The representative is selected by Hamming weight then numeric support mask, not by reduction modulo stabilizers. The residual syndrome is computed from the supplied complete decoder table, with exact worst and violating pair witnesses. This fixes a representative convention and does not establish a general Pauli or coherent-channel theorem.
### Independent direct finite syndrome contraction replay

The replay builds minimum-Hamming syndrome representatives by dynamic programming on check-matrix columns, rather than exhaustive physical mask enumeration, and grows connected regions from singletons rather than testing all graph masks. It binds the original complete decoder and both graph scales, recomputes all admissible pairs, exact maximum and first violation, and rejects a forged census. Neither producer nor replay asserts a family theorem.
### Bind both finite decoder-condition censuses

The combined audit binds the direct same-syndrome representative contraction and the explicit-block cluster density census to one canonical data graph. Each supplied block's correction support must match its declared measured syndrome in the complete decoder table. Both censuses receive independent replay. A pass is a finite, binary-sector, explicitly supplied block result only; the graph/circuit family, complete channel expansion and full Pauli or coherent noise theorem are not certified.
### Generate complete classical diagonal blocks within a declared categorical model

For a bounded independent categorical binary fault manifest, enumerate all positive-mass local outcome choices and all retained minimum same-syndrome representatives. Keep actual nonidentity location identities **before** XOR cancellation; two opposing flips can have zero aggregate error and still contribute two distinct fault locations. A supplied data-vertex envelope must cover each location's declared data flips. Retain only input and output representatives passing the declared closeness cap, and produce the explicit density-audit blocks and matching decoder records. This is exhaustive within the supplied classical diagonal model, not within general coherent circuit noise; envelopes are externally supplied and invisible identity faults and coherent off-diagonal blocks are not established.
### End-to-end finite classical diagonal condition audit

A single declared one-cycle categorical model produces the classical diagonal block population, then drives both finite deterministic conditions using precisely its original binary check matrix, data graph and decoder. Integer radii must nest as output <= retained <= input. Both deterministic census results are independently replayed; population enumeration is separately identified as not yet independently replayed. No general circuit-channel or qLDPC family threshold is asserted.
### Independent complete diagonal population replay

The diagonal population receives an independent replay: syndrome representatives and first-reachable mask order are reconstructed with two column dynamic programs, closeness uses independent connected-region growth verification, and local positive-mass categorical choices are recursively traversed without merging their fault identities. Every retained block and decoder record is compared in the original order. The replay checks law and context digests and completeness relative to the declared model; it still does not establish a full coherent circuit block expansion.
### Require independent full declared diagonal population replay

The end-to-end diagonal audit now requires a separate bounded independent population replay before any deterministic finite condition result is returned. A replay-budget exhaustion withholds the combined certificate; all three finite proofs (block population, same-syndrome contraction, fault-location density) must be available. General coherent circuit coverage and asymptotic family threshold flags remain false.
### Exact rational-point witness for the eight-layer CZZD template

The fixed Fig. 1 circuit of [arXiv:2612.47042v1](https://arxiv.org/html/2612.47042v1), posted 29 December, is evaluated on exact rational sphere points. Its four general local gates, thirteen XY-plane gates, four fixed-axis rotations and 21 independent adjustable couplings bind the actual 63-dimensional parameter template. The fixed G-circle gates, two zero couplings and pi/4 coupling cannot be overridden. The latter introduces a single common 1/sqrt(2) factor, permitting the entire eight-by-eight unscaled matrix to be represented in Gaussian rationals and checked against the exact 2I Gram invariant. Global phase is preserved. This evaluates supplied parameters, not the paper's full universal parameter-finding algorithm or hardware performance.
### Independent dense exact CZZD replay

The supplied rational CZZD parameters are independently replayed by explicitly constructing all local tensor-product matrices and all diagonal parallel-coupling matrices, then multiplying the entire circuit. It compares the full exact Gaussian-rational matrix and manifest metadata, and rejects a changed entry or fixed-template declaration. A separate matrix-product budget withholds verification. This does not solve the general parameter-finding problem.
### CZZD exact Gaussian-rational encoding via shifted final Z

Appendix C.3.1 Eq. (C.34) of [arXiv:2612.47042v1](https://arxiv.org/html/2612.47042v1) removes the sole fixed irrational factor by absorbing a local quarter-Z rotation into the final adjustable Z coordinate. The rationalized API explicitly interprets that coordinate as beta' = beta + pi/4. The equivalent output-side conjugated inverse quarter rotation is applied to the scaled rational matrix followed by exact division by two, requiring no floating approximation to sqrt(2). An independent replay of the base template is required. The final matrix is exactly Gaussian rational and its Gram matrix is exactly I.
### Independent direct C.34 rationalization replay

The rationalized matrix is independently reproduced by inserting the paper's exact diagonal C0=(1,1,-i,-i,1,1,i,i) at the sixth layer, with the shifted final Z coordinate, rather than applying an output-side conjugated inverse rotation. Dense tensor-product multiplication is shared with the independent base template replay, not the producer. Both matrices and model digests are bound, including the rationalized exact Gram identity.
### Exact finite CZZD target-error admission

The supplied rationalized circuit and its independent replay feed a strict operator-error certificate motivated by Eq. (4.1) and (C.38) of [arXiv:2612.47042v1](https://arxiv.org/html/2612.47042v1). The full exact rational squared Frobenius distance to the input matrix is summed and rounded upwards to a dyadic grid by integer square root. Add the explicitly supplied external target operator-error upper bound, then admit only b < 2^-p. Equality does not pass. The global phase is compared, not discarded. The external target uncertainty is conditional and is not inferred from the approximation or from the circuit itself.
### Independent exact CZZD target certificate replay

The target-error certificate is independently checked by recomputing the scalar real and imaginary square residuals in reverse order, rebuilding the independently replayed rationalized circuit, and checking the transmitted dyadic root through its two adjacent integer inequalities. This proves that the reported root is the smallest upward grid point without trusting the producer's integer square-root algorithm. It binds the external approximation premise, strict admission and full matrix identity.
### Exact declared SU(8) target admission without an external approximation premise

An exact Gaussian-rational target is audited for both unitarity (exact Gram identity) and special unitarity (exact determinant one via pivoted rational elimination). A unitary with determinant minus one is rejected. The declared exact SU(8) matrix may then serve as the target in the independently replayed CZZD error proof with zero approximation allowance. This removes the external approximation premise only for the explicitly supplied exact matrix; it does not infer the intended unitary from arbitrary input data or solve universal parameter synthesis.
### Concrete CZZD instance timing and composable channel-error resource gate

A verified exact-target CZZD instance is bound to a declared hardware profile and all nine local/eight parallel layer records in execution order. Exact total ticks and the additive half-diamond channel-error bound are checked against explicit budgets. The compilation contribution is bounded by the verified operator error; declared per-layer channel bounds compose by a telescoping triangle bound, without assuming statistical independence. Capability and layer measurements are external assumptions. This is a concrete instance gate, not a claim of measured hardware performance or the paper's family-wide worst-case comparison.
### Exact integer rational sphere coordinate codec

The CZZD parameter manifold comprises S1, S2 and S3 factors. A bounded integer stereographic chart maps rational coordinates to exactly normalized unit-sphere points, with a common reduced denominator and no floating square root. Deterministic inverse chart selection uses the largest absolute coordinate and its sign, avoiding the excluded pole and checking canonical round trip. This is a practical exact rational parameter codec; it does not claim the paper's optimal-bit universal compilation algorithm.
### Canonical fixed-topology CZZD chart manifest

The complete 42 variable sphere factors are given immutable IDs tied to the Fig. 1 wires, axes and pair slots; their dimensions sum to 63. A chart manifest compiles to the exact rational template, rejecting unknown, fixed, duplicate and wrong-dimension factors. The inverse reconstructs canonical rational charts for every variable factor, with a stable semantic digest independent of manifest row order. Fixed couplings remain unrepresentable as mutable fields.
### Complete finite rational-chart candidate menu selection

A bounded menu of explicit CZZD chart manifests is evaluated against the same audited exact SU(8) target and precision. Each candidate is compiled, independently replayed and checked for strict directed target-error admission. Selection minimizes the exact certified upper bound among admitted candidates, with deterministic first-menu tie breaking. An unresolved candidate withholds the menu proof; a budget reservation covers repeated dense replays. Optimality is only within the declared admitted menu, not global synthesis.
### Exact signed Cayley projection into rational SU(8)

Appendix C.1.2 of [arXiv:2612.47042v1](https://arxiv.org/html/2612.47042v1) uses row signs to avoid singular Cayley input, projects onto the skew-Hermitian tangent space, inverts the Cayley transform and corrects the final column determinant. This finite implementation reproduces those exact algebraic steps for a supplied Gaussian-rational approximation. It records every greedy leading-minor squared comparison (positive ties), proves the resulting signed determinant is nonzero, and independently audits the projected SU(8) matrix. Exact Frobenius-squared displacement to the supplied input is reported. The modular residue and approximation-to-unknown-target regularity guarantees of the paper are not established by this implementation.
### Reproduce the fixed modular signed-inverse certificate

Eqs. C.5–C.7 of [arXiv:2612.47042v1](https://arxiv.org/html/2612.47042v1) prescribe two conjugation-swapped finite-field residues at prime 1009. Reconstruct the four reflection matrices, the scaled residue pair, exact paired-transpose identity and determinants one. Enumerate all 256 diagonal row-sign patterns by finite-field elimination; both signed inverses are nonzero with the stated determinant relation, and the product of positive-embedding determinants is exactly 553. This reproduces the numerical modular certificate, not the separate Appendix C.2 basis-cubic conditions.
### Prescribed-residue exact rational SU(8) projection

The finite algebraic path from Proposition C.3 of [arXiv:2612.47042v1](https://arxiv.org/html/2612.47042v1) rounds a supplied approximation to a declared dyadic grid, corrects each real and imaginary integer coordinate by its centered residue displacement (at most 504), and performs the signed Cayley SU(8) projection. Every resulting rational denominator is checked to be invertible modulo 1009, and every output entry is checked against both prescribed embeddings. Exact grid and projected Frobenius-squared displacements to the supplied approximation are computed. The separate basis-cubic regularity and unknown-target distance premises remain unestablished.
### Independent modular reference determinant replay

The fixed paired reflection residues are reconstructed by rank-one updates instead of dense reflection matrix multiplication. A division-free determinant dynamic program over column subsets independently evaluates every signed inverse determinant in both embeddings and checks the entire 256-row certificate, product 553 and context. Bounded transition exhaustion withholds verification. This still does not assert the additional basis regularity conditions.
### Independent signed Cayley combined-system replay

Instead of reconstructing two matrix inverses, the replay solves the combined exact system B X=A†, with B=A†A−A+A† and A=I+DC, by forward elimination/back substitution, then forms P'=D(2AX−I). Independent division-free subset determinants reconstruct each greedy sign choice and the determinant correction. The complete SU(8) matrix and exact displacement are compared. The proof is conditional on the finite supplied input and does not infer distance to an unknown true target.
### Independent end-to-end modular Cayley projection replay

Every transmitted dyadic grid integer is checked by the two nearest-integer inequalities and deterministic positive tie rule, and every centered residue shift is bounded by 504. Both finite-field embeddings are independently replayed and verified before and after the combined-system Cayley projection. The exact input/grid and input/projected Frobenius distances and certificate identity are checked. No unknown-target or basis-cubic regularity claim is introduced.
### Exact projective finite-field resultant and square-free tests

Lemma C.2 of [arXiv:2612.47042v1](https://arxiv.org/html/2612.47042v1) retains leading affine zero coefficients when constructing a Sylvester matrix, so projective directions at infinity are not silently dropped. The bounded prime-1009 implementation computes the exact determinant with the paper's row ordering, identifies common projective roots over the algebraic closure and separately tests repeated projective roots through the two homogeneous partial derivatives. It is a reusable primitive for later basis-condition certification, not a certificate of the complete CZZD basis system.
### Independent exact projective resultant replay

The Sylvester determinant is independently reconstructed by a bounded subset dynamic program without elimination or division. A separate polynomial Euclidean gcd verifies the affine common-root predicate while the explicit infinity direction and zero forms are checked separately. Both methods must agree with the transmitted determinant and projective-root predicate. The result remains a primitive rather than a certificate of every CZZD basis condition.
### Reproduce two modular balanced-basis nondegeneracy residues

Using the independently replayed conjugation-paired residues, evaluate the first-qubit Pauli transfer matrix from Eq. C.10 and the two extreme balanced-cubic coefficients from Eq. C.11. Finite-field Lagrange interpolation retains degrees 6 and 12, with extra-point and infinity checks, then the order-18 Sylvester determinant reproduces Lemma C.4 values Delta_T=278, Delta_B=994 and input-plane cross vector (481,731,881). Delta_K and Delta_P remain unestablished; this is not yet the complete basis regularity proof.
### Reproduce modular rotated-block degeneracy Delta_K

Eq. C.14 and Lemma C.4 of [arXiv:2612.47042v1](https://arxiv.org/html/2612.47042v1) construct two homogeneous quartics from rotated 4×4 block determinants. Interpolate the bivariate determinant on the prescribed 5×5 grid, form the two 6×7 maximal minors and interpolate their degree-nine coefficients (with extra-point checks). The order-18 homogeneous Sylvester resultant reproduces Delta_K=26 in the positive embedding and 983 in the negative embedding. Delta_P and the full basis proof remain unestablished.
### Reproduce modular output-symmetry endpoint Delta_P

Eqs. B.2/B.5 and C.11–C.13 of [arXiv:2612.47042v1](https://arxiv.org/html/2612.47042v1) define the quadratic N matrix, homogeneous degree-12 output symmetry polynomial F, balanced cubic B and squared condition Z*. Evaluate the paired residue matrices directly, averaging conjugate embeddings for each real component. Interpolate F in the auxiliary square-root variable, reduce by r²=q, interpolate the degree-72 Z*, and compute its exact remainder modulo B. The actual computed cubic (676,956,979,349), remainder (924,465,968), reduced resultant 247 and restored leading-coefficient factor reproduce Delta_P=649. This is the fourth fixed Lemma C.4 numerical residue, not yet the full basis-search algorithm or universal synthesis.
### Complete fixed Lemma C.4 numerical residue certificate

Bind the actual Pauli-transfer, quartic degeneracy and output-symmetry calculations to one independently replayed paired modular reference. All four numerical values of Lemma C.4 are reproduced from their originating matrix operations and finite-field interpolations: Delta_T=278, Delta_K=26, Delta_B=994, Delta_P=649. The combined digest binds the component proofs. A matching projected input is still required to apply the lemma, and the complete basis search/universal compiler is not established.
### Bind projected SU(8) input to the complete Lemma C.4 modular premise

A supplied approximation is projected to exact rational SU(8), independently replayed, and checked against the same paired finite-field reference used to compute all four nonzero Lemma C.4 residues. Since the projected entries have denominators invertible modulo the reference prime and the residues match, the corresponding rational polynomial resultants cannot be zero. This admits the modular premise of the published lemma for the stated projected matrix. It does not locate real compatible axes, establish error to an unknown target, or perform universal CZZD parameter synthesis.
### Exact dyadic congruence-constrained basis test point

Eq. C.16 of [arXiv:2612.47042v1](https://arxiv.org/html/2612.47042v1) selects a nearby dyadic output parameter whose reduction modulo 1009 is -1. The bounded exact integer implementation handles negative floor semantics, centered residue correction, and proves the strict 505/2^j displacement. If the resulting grid point leaves the closed output interval, it is reported rather than silently clamped. The congruence alone does not assert the paper's other test-point regularity conditions.
### Reproduce the three coordinate-chart modular test-point regularity rows

Appendix C.2.2 of [arXiv:2612.47042v1](https://arxiv.org/html/2612.47042v1) uses x=e+xi(a0×T_Z) at the reference output point. Recompute the actual balanced cubic, q and squared symmetry polynomial for each of the three coordinate axes. Exact resultants with the derivative, q and symmetry remainder reproduce all twelve nonzero values of the paper's table. Applying the table still requires a matching projected input and the congruence-constrained output test point. No real-axis search is claimed yet.
### Admit the concrete projected modular C.2.2 test-point premise

Bind a matching independently replayed projected exact SU(8) matrix, the computed Lemma C.4 residues, all twelve computed C.2.2 test-point residues, and one exact in-domain dyadic point congruent to -1 modulo 1009. Its rational output chart u=1−eta, v=1+eta is explicitly checked to reduce to (2,0). This admits the published regularity premise for the concrete point; it does not evaluate real root signs or recover a compatible basis.
### Exact compact four-reflection SU(8) reference fixture

The four reflection vectors used in Eq. C.6 of [arXiv:2612.47042v1](https://arxiv.org/html/2612.47042v1) now produce the full Gaussian-rational SU(8) matrix, not only its finite-field images. Exact Gram/determinant validation and both scaled paired modular embeddings bind this compact nontrivial fixture to the same modular reference. This supports reproducible exact balanced-cubic and symmetry experiments with smaller rational coefficients than the general projected input.
### Exact rational balanced cubic for a concrete projected SU(8) input

For a supplied exact rational SU(8) matrix and a rational nonzero output basis pair, compute the full first-qubit Pauli transfer matrix, the exact Delta_T, input-plane normal and cross product. Select the largest-magnitude coordinate of e, construct the two independent input-plane basis vectors used in C.2.2, and expand tr(H³) using cyclicity into all four homogeneous cubic coefficients. Both input basis directions are checked to have exact zero first trace. Identically zero and degenerate inputs are explicitly distinguished. This provides a concrete exact polynomial for subsequent real-root isolation, not a recovered compatible basis.
### Exact bounded real projective cubic root isolation

The homogeneous balanced cubic is interpreted in the affine chart b/a, retaining the root at infinity and its multiplicity whenever the cubic's leading affine coefficients vanish. Exact rational polynomial gcd removes finite multiplicities, a strict Cauchy bound contains all finite roots, and a Sturm sequence certifies the distinct real-root counts. Bisection returns disjoint half-open (left,right] intervals with exactly one root each, including a root on a split boundary exactly once. Budget exhaustion withholds the full census, and output symmetry or actual gate synthesis is not asserted.
### Independent projective cubic root-set replay

The root set is independently verified by recomputing the square-free polynomial, using the exact degree-at-most-three discriminant to determine the total number of finite distinct real roots, and checking exact sign brackets in disjoint half-open intervals. A root at a left boundary is excluded using the right-hand derivative sign; one at the right boundary is included. Complete population follows from the total count and disjoint sign brackets without relying on the producer's bisection. Individual Sturm variation values are not independently established by this replay.
### Concrete balanced real-input-line census

Bind the exact rational balanced cubic of a supplied SU(8) matrix and output direction to the complete projective real-root isolation and independent discriminant/sign-bracket replay. Normalize by the leading nonzero coefficient without altering the projective roots. This reports all distinct real input lines satisfying the first two balance conditions at one declared output direction. It does not test output symmetry, find compatible axes, or synthesize parameters.
### Fraction-free primitive real-root isolation for large exact projected inputs

A concrete modular-projected SU(8) balanced cubic exceeded the 4096-bit rational Euclidean intermediate budget. Replace rational polynomial remainder chains with bounded primitive integer pseudo-remainders using only positive scaling and content reduction, preserving Sturm signs. The independent replay proves square-free root support by mutual divisibility (f divides original and original divides f³), integer discriminants and exact disjoint sign brackets. Input precision remains bounded; internal integer intermediates are explicitly capped at 4×input bits+16. The previously failing concrete projected-target root census now passes, together with repeated, infinity and forged-bracket regressions.
### Exact interval sign of the unsquared CZZD output-symmetry expression

Eq. C.13 requires the actual sign of P0+sqrt(q)P1, not just its squared elimination polynomial. Given explicit rational polynomials and an input interval, exact interval Horner evaluation and directed integer square-root enclosures prove q positivity and either positive, negative or exactly zero sign, otherwise return unresolved. This primitive prevents accepting the wrong square-root branch. The supplied polynomial identity is not assumed to be the original basis system until independently constructed.
### Construct actual rational output-symmetry polynomials in the quadratic extension ring

The exact balanced-plane certificate now exposes its two lower-left K blocks. In the affine chart a=1,b=t, build D=K†K, s, q and L_r. Using Gaussian-rational coefficient polynomials in the quotient ring r²=q(t), compute the actual N and F matrices with coefficient-only conjugation, producing real P0, P1 and Z*=P0²−qP1². Enforce the degree bounds q≤4, P0≤36, P1≤34, Z*≤72 and a bounded coefficient-product census. This constructs the actual basis-system expression, not a sign or compatible basis proof by itself.
### Complete independent pointwise replay of exact output-symmetry polynomials

For 73 distinct integer input chart points, directly evaluate the original K blocks and reconstruct q and the output-symmetry determinant in the numerical quadratic extension r²=q. Compare q, P0, P1 and Z* with the transmitted rational polynomials. Since the degree ceilings are 4, 36, 34 and 72, all 73 exact matches prove polynomial identity, rather than sampling confidence. The producer's product counter is not independently established, and output-symmetry sign remains separate.
### Concrete exact balanced-root output-symmetry sign census

At one declared rational output direction, construct and independently replay the actual output-symmetry polynomials, isolate and independently verify every finite distinct simple balanced input line, then refine each rational bracket until the unsquared sign of P0+sqrt(q)P1 is certified. The sign product is returned only for a complete regular finite root population. Degenerate, repeated, infinity-chart or unresolved cases explicitly withhold it. An exact zero sign bracket establishes existence at the declared output direction without recovering coordinates or synthesizing gates.
### Exact low-degree output-symmetry remainders at balanced roots

Direct interval Horner evaluation of the degree-36/72 symmetry expressions can remain unresolved even for compact exact targets. Reduce q, P0, P1 and Z* modulo the verified finite affine balanced cubic to degree at most two, retaining and exactly reconstructing every quotient identity. The lower-degree polynomials agree with the originals at every balanced root, substantially reducing interval dependency while preserving semantics. Budget exhaustion withholds reduction rather than substituting an approximation.
### Exact balanced-root signs using reduced polynomials and branch-aware squared comparison

The sign census now requires exact quotient identities reducing the verified original q/P0/P1/Z* polynomials modulo the balanced cubic. Evaluate these low-degree remainders on independently certified root brackets. Direct unsquared interval signs remain preferred; when P0 and P1 are strictly opposite in sign and q is positive, the sign of the unsquared expression is sign(P0)×sign(Z*), because the other conjugate-sign factor has sign(P0). This uses the squared condition only with a certified branch constraint, avoiding cancellation and square-root rounding dependence without inventing a sign.
### Exact algebraic sign via fraction-free Sturm–Tarski query

A bounded signed pseudo-remainder sequence of the square-free base polynomial and its derivative times the query polynomial computes the exact sum of query signs over real roots in a half-open rational interval. Frequency-independent right-hand endpoint signs handle roots exactly at split boundaries and zero query values. Positive primitive-content reduction retains the required sign. For an isolated single algebraic root the resulting sign is exact, without floating root approximation or repeated interval refinement.
### Exact algebraic balanced-root output-symmetry signs

The verified polynomial and root census now first queries the exact signs of q, P0, P1 and Z* at every isolated real balanced root by fraction-free Sturm–Tarski. Positive q permits the unsquared sign: equal nonzero component signs agree; zero components are explicit; opposite nonzero signs use sign(P0)×sign(Z*). This determines the actual algebraic-root branch without requiring narrow floating intervals or a numerical square root. Directed rational interval sign refinement remains a bounded fallback only if the exact integer query cannot resolve within its declared budget.
### Independent exact single-root sign replay by root segregation

Verify a single-root Sturm–Tarski sign without its weighted remainder sequence. A polynomial gcd detects an exact shared zero; otherwise ordinary square-free root counts refine the target bracket until it contains no root of the query polynomial, making an exact rational endpoint's sign valid for the target algebraic root. This independent proof handles half-open endpoints, distinguishes budget exhaustion and rejects a forged sign. The producer's weighted remainder witness is not independently reconstructed by this method.
### Require independent replay of each algebraic output-symmetry sign

Every exact algebraic q/P0/P1/Z* sign used in the balanced-root sign product must also pass the independent gcd and root-segregation proof. The finite refinement budget is explicit. Only independently agreeing root signs feed the unsquared branch rule; otherwise the separately verified rational interval fallback may certify a sign or the product remains withheld. This prevents the weighted Sturm–Tarski query from serving as its own sole verifier.
### Bounded declared rational output-axis sign menu and bracket

Evaluate an explicit strictly ordered menu of rational output parameters using the full independently checked balanced-root sign census at each point. A complete menu may expose an exact zero at a declared point or an observed adjacent opposite-sign pair; any unresolved point withholds the menu certificate. This is a bounded numerical/algebraic search primitive and does not by itself establish the global continuation premises of the paper or recover a compatible basis.
### Independent convolution check of low-degree symmetry remainders

The four transmitted q/P0/P1/Z* remainders are independently checked by reconstructing each original polynomial as quotient×balanced cubic+remainder through coefficient convolution. Degree bounds prove uniqueness of every remainder, and the declared reduction work is checked. This provides a separate exact identity proof before low-degree expressions are used for algebraic root-sign queries.
### Require independent low-degree symmetry remainder identities before signs

Bind the quotient/remainder replay to the balanced output-sign census. No low-degree root-sign expression is used until every exact convolution identity agrees with its original independently constructed polynomial. The combined certificate now carries separate polynomial, quotient, real-root and algebraic-sign replay evidence.
### Degree-aware independent symmetry replay with fewer matrix evaluations

The exact q, P0 and P1 polynomial degrees are at most 4, 36 and 34, so 37 distinct direct matrix evaluations suffice to establish their complete identities. Z* has degree at most 72 and is checked independently at 73 exact rational points using its defining combination of the already verified lower-degree polynomials. This replaces 73 expensive direct matrix reconstructions with 37 without weakening any polynomial identity or using statistical sampling.
### Actual exact opposite endpoint signs on the compact CZZD reference

The full rational four-reflection SU(8) matrix now passes the concrete balanced-output sign census at both ends of the XZ output circle. The exact Sturm–Tarski signs and independent root-segregation checks establish three real balanced input lines per endpoint. At Z the signs are (−,−,+) and product +1; at −Z the signs are (−,+,+) and product −1. Both used 12-bit root brackets and exact algebraic signs, not interval guessing. This reproduces an actual opposite-sign endpoint bracket consistent with the paper's continuation argument; the compatible axis coordinates and universal gate synthesis remain uncomputed. Separate per-endpoint regressions avoid a single excessive-duration test.
### Core CZZD native compiler artifact with resource admission

Expose the verified exact-target CZZD witness as a core QPU compiler artifact, rather than only a research matrix. It is emitted only when the complete declared layer-time and half-diamond resource gate passes. The ordered 17 slots include explicit local sequences, fixed G gates, paired zero/quarter coupling constraints and the final shifted-Z inverse-quarter compensation. Shared-qubit simultaneous ZZ slots explicitly require the native independent-coupling primitive, not ordinary circuit parallel scheduling. The digest binds exact circuit, target and resource evidence; no hardware execution is submitted or actual capability inferred.
### Independently replay the core native CZZD artifact

Reconstruct every adjustable parameter from the actual ordered native slots, checking the fixed G gates, idle wires, special shared-qubit parallel layer, fixed pair couplings, and final shifted-Z inverse-quarter compensation. The reconstructed template must exactly match the target proof, and the declared resource admission is recomputed. Artifact digest, layer duration and scope metadata are independently bound. A changed fixed pulse or missing native capability withholds the verified artifact; no execution is submitted.
### Publish the verified CZZD compiler bridge through the QPU barrel

Expose the resource-admitted native compiler artifact and independent slot replay through the existing core QPU module as well as the package's public API, preserving the user's core compilation workflow. The artifact regression imports the public QPU barrel so missing exports fail tests. No hardware backend is invoked.
### Exact modular test-point planner with guaranteed bracket contraction

For a declared rational output-axis interval, choose a dyadic point in the paper's required residue class near its midpoint, increasing grid precision as needed. Admit only points in the middle half, so either retained sign sub-bracket has width at most 3/4 of the previous width. Report exact widths and modular point evidence; budget exhaustion withholds a point and no symmetry sign or root existence is inferred.
### Verified interior sign and conditional output-bracket contraction

Combine the modular middle-half refinement point with the complete independently replayed real balanced-root sign census. Compute the actual interior sign and choose the side consistent with the supplied opposite endpoint signs, or report a certified zero. If any internal proof is unresolved the refinement is withheld. The retained opposite-sign bracket is explicitly conditional on the supplied endpoint signs; global continuation premises and compatible coordinates are not inferred.
### Conditional error budget from exact projection to original declared target

The independently replayed modular SU(8) projection supplies an exact squared displacement to the input approximation. Round its Frobenius norm upward on a dyadic grid and add the explicitly supplied original-target operator uncertainty before strict tolerance admission. This separates preprocessing/projection error from subsequent gate-synthesis error, preserving a conditional premise rather than asserting accuracy to an unknown target.
### End-to-end projection and gate-synthesis error accounting

The independently verified exact rational projection becomes the explicit synthesis target. A supplied CZZD circuit must carry an independently checked exact-target certificate with matching matrix digest. Add its synthesis error bound to the conditional original-target preprocessing bound, charging the external input uncertainty once, and check the overall precision strictly. This accounts for the full declared approximation path while leaving general parameter synthesis and unknown target accuracy unasserted.
### Independent original-target projection error replay

Independently replay the exact residue-preserving projection and prove the transmitted directed dyadic Frobenius root by its adjacent integer inequalities. Recompute the conditional original-target error sum and strict admission, binding the projected matrix and external uncertainty. A forged zero root or altered premise is not accepted.
### Independent end-to-end projection/synthesis error ledger replay

Replay the exact projected-target error certificate and verify the exact SU(8) synthesis target against the same projected matrix digest. Independently check the CZZD target-error proof with zero additional approximation allowance, then recompute its sum with the conditional preprocessing bound. The external uncertainty is charged once, and a forged total or strict admission cannot pass.
### Bounded fraction-free Z* identity evaluation at real interior-axis inputs

An actual interior dyadic output direction exposed a rational overflow while squaring a pointwise F coefficient in the independent polynomial replay, despite admissible input coefficients. The direct 37-point replay now evaluates only q/P0/P1. Its separate 73-point Z* identity uses reduced BigInt fractions with an explicit intermediate cap of four times the declared coefficient bit bound plus 1024 bits; no input limit or degree proof is weakened. Exhaustion withholds the identity proof. This addresses the actual interior-axis stress case rather than changing the tolerance or skipping squared-branch verification.
### Exact common-denominator integer convolution for Z* verification

After 37 complete direct matrix evaluations establish q/P0/P1, verify Z* by integer coefficient convolution with a common positive denominator per polynomial and reduced denominator-alignment factors. All 73 declared coefficients are compared exactly, replacing the slower repeated large-denominator point evaluation without changing the degree or identity proof. Intermediate integers retain the explicit separate bit cap and exhaustion withholds verification.
### Fraction-free positive-scale symmetry sign reduction

High-degree rational quotient coefficients can exceed the declared rational bit cap even when only a root sign is needed. Convert the input to a primitive signed integer polynomial and reduce by positive-scaled pseudo-remainders, recording each scale, subtracting factor and positive content. At every exact balanced root, each step multiplies the value by a strictly positive factor, so its sign (including zero) is unchanged. This avoids claiming numeric equality or forming an enormous rational quotient.
### Independent positive-scale sign remainder replay

Reconstruct every transmitted positive-scaled pseudo-remainder step from the original signed primitive polynomial, check the exact coefficient relation, leading cancellation, strictly positive scale/content, primitive normalization, and final degree at most two. Since each relation preserves sign at every base root, a forged negative scale, arbitrary content, or changed final remainder fails. This yields a separate sign identity proof without aggregating huge rational quotients.
### Explicit bounded primitive-integer algebraic sign-query interface

Both the exact Sturm–Tarski query and independent root-segregation replay now accept a separately declared primitive-integer encoding of degree at most three, with denominator one and the existing intermediate-integer cap. The ordinary rational-input contract is unchanged. The sign-only interface can take a positive-scale remainder whose coefficient size exceeds the ordinary rational input cap, normalizing integer content without changing signs. A 5001-bit redundant integer factor regression is verified under a 2048-bit rational input budget.
### Fraction-free sign-only path for the concrete balanced-output census

Before algebraic queries, reduce q/P0/P1/Z* with independently replayed positive-scale primitive integer relations. These preserve every sign at exact balanced roots without constructing huge rational quotient polynomials. Use the explicitly bounded primitive-integer query interface and independent root-segregation checks. True numeric rational remainders are only constructed lazily if directed unsquared interval fallback is needed; separately scaled sign remainders are never used as numeric F coefficients. This preserves the exact unsquared branch result while addressing high-denominator interior axes.
### Reusable exact high-degree algebraic root sign certificate

Combine positive-scale primitive reduction and its independent step replay with the exact single-root Sturm–Tarski query and separate root-segregation verifier. The resulting sign applies to the original degree-up-to-72 polynomial at the exact isolated balanced cubic root, not just a reduced numerical approximation. A nonrational sqrt(2) root fixture with a 72nd-power query verifies the full path, and reduction budget exhaustion withholds the certificate.
### Exact reference X midpoint sign narrows observed opposite-sign interval

Evaluate the compact exact four-reflection target at rational output basis u=v=1. The actual balanced cubic has one distinct finite real root with independently replayed negative unsquared sign. Combined with the prior actual Z endpoint of product +1, this certifies the observed opposite-sign interval eta in [-1,0]. The interior dyadic probe remains withheld; no continuity of a selected root branch, compatible-axis coordinates, or universal synthesis claim is made.
### Core exact bounded nonpreemptive CZZD artifact batch scheduling

Compile and independently replay each distinct declared CZZD artifact, then lower complete positive-duration jobs into the existing bounded exact multi-resource event scheduler. Reserve all three physical qubits and any explicitly exclusive device controller resources for the full nonpreemptive resident interval, avoiding unsafe interleaving of shared-qubit parallel primitives. The exact makespan search and independent feasibility checker produce a deadline admission or, only with a complete search, declared-model deadline infeasibility. Reconstruct each native slot's absolute timeline and bind artifact identities. No hardware execution or real timing is claimed.
### Independent core native batch residency and timeline replay

Reconstruct physical resource identities and full native artifact reservations from the original jobs; independently replay each distinct artifact and check exclusive half-open resource intervals, durations and dependencies. The bounded exact scheduler is recomputed to check the reported optimality classification, separately from independent feasibility. Rebuild every native slot's absolute time, and reject any altered deadline or resource binding. No execution is dispatched.
### Bounded exact native artifact placement-menu scheduling

For each job, independently verify every declared CZZD device/triple alternative against the same exact target, caching identical compilations. Enumerate the complete bounded Cartesian placement menu and solve each exclusive-residency makespan instance with the existing exact bounded event scheduler. The minimum of candidate lower bounds is a global menu lower bound, and an incumbent equal to it is optimal even if some searches were budget-limited. Otherwise expose the gap and avoid false infeasibility or optimality. Deadline and native capability are declared constraints, not hardware measurements.
### Independent native placement-menu enumeration and selection replay

Reconstruct every original placement's exact target and exclusive-residency operation, enumerate the Cartesian menu recursively, and independently check feasibility of every transmitted schedule. Recompute bounded exact makespan classifications and verify the selected minimum, aggregate lower bound and gap against the complete declared menu. Withheld artifacts or forged placements cannot become successful resource plans. No execution is dispatched.
### Exact finite selective logical-frame risk under a fixed boundary encoder

[Classical Communication Area Laws and Rate–Exponent Trade-offs in Modular Quantum Error Correction, arXiv:2612.08578v1](https://arxiv.org/html/2612.08578v1), Sec. II.1, formulates one-way communication of a hidden binary logical frame with exact acceptance coverage. The bounded implementation aggregates the supplied normalized joint record/frame law through a deterministic encoder, performs MAP decoding, sorts by rational posterior error and applies the exact fractional acceptance coin at the coverage threshold. It reports conditional selective risk and wrong accepted mass with a fully auditable decoder table. This proves the fixed encoder's Bayes risk only, not an asymptotic area law or the optimum over all encoders.
### Independent fixed-encoder selective Bayes exchange certificate

Reconstruct the finite message/receiver posterior cells from the original normalized law in a separate dense census. Verify every MAP decision and exact acceptance fraction, total coverage, wrong mass and risk. The maximum posterior error among accepted cells must be no larger than the minimum posterior error among not-fully-accepted cells; this exact exchange condition certifies the fractional selective optimum without reproducing the producer's sorting procedure. The certificate remains fixed-encoder only.
### Complete finite deterministic one-way boundary-encoder partition search

Reserve the exact Stirling-number census of unlabeled sender-observation partitions into at most 2^b message classes, then enumerate canonical restricted-growth strings. Each fixed encoder receives an independent selective Bayes risk proof. The exact minimum applies to all deterministic one-way encoders on the stated finite law and coverage; budget exhaustion withholds the complete proof. Public-randomness encoder mixtures, interactive conversations and asymptotic exponents are separate.
### Independent complete deterministic encoder partition replay

Enumerate every set partition by recursively choosing the complete message block containing the lowest remaining sender index, rather than assigning restricted-growth labels sequentially. Independently replay each fixed-encoder selective Bayes risk, verify the canonical row population, and recover the exact minimum with lexicographic tie order. A branch budget or altered selected encoder withholds the complete optimum. Randomized and interactive protocol claims remain excluded.
### Exact finite one-way public-coin mixture optimum

The complete deterministic partition census supplies each encoder's exact selective Bayes curve breakpoints. Build their lower convex hull in integer accepted/wrong mass coordinates. A public coin independent of the fault chooses at most two policies to attain exact target coverage and minimum wrong accepted mass; the resulting risk cannot exceed the best deterministic fixed encoder. This explicitly counts only message bits and uses the paper's freely shared seed convention. Interactive and asymptotic claims remain excluded.
### Independent lower-convex-envelope supporting-line replay

Reconstruct all deterministic encoder curve breakpoints after an independent partition census. Every claimed hull vertex must be an actual policy breakpoint, hull slopes strictly increase, and every feasible breakpoint lies above its hull segment's supporting line by exact integer cross multiplication. This proves the complete lower convex envelope and the exact public-coin mixture at declared coverage without trusting the producer's hull algorithm.
### Exact strict public-randomness advantage counterexample at finite coverage

A reproducibly found finite four-sender/two-receiver joint law (120 integer mass units, explicitly stored in the regression) shows why deterministic encoder search cannot be relabelled as the optimum under shared randomness. With one message bit and exact coverage 7/10, the complete deterministic partition minimum is 19/62; the independently verified public-coin lower hull attains 479/1596 by mixing the two specified policies with right-policy probability 10/19. This strict finite improvement is a model result, not a surface-code hardware or asymptotic area-law claim.
### Exact finite Bell-shared or alternating-ownership patch observation law

Reconstruct the rectangular unrotated CSS check graph described in arXiv:2612.08578 Sec. II.1, with separate rough endpoints, horizontal and vertical data-fault edges, hidden left-edge parity and explicit seam ownership. Enumerate all bounded independent bit-flip patterns and every uniform Bell-share mask, yielding the exact normalized sender/receiver/hidden-frame joint law. The 3×3 Bell patch has 13 fault edges and four seam-share choices, reproducing the finite denominator 4×10^13 at p=1/10. This is a small binary model, not a measured device or asymptotic area-law proof.
### Exact complete one-bit supporting-line certificate on the 3×3 Bell patch

Appendix B.1 of arXiv:2612.08578 gives a supporting-line converse at slope 658157/1528730. Enumerate all 32768 inequivalent binary sender encoders of the independently constructed finite Bell-patch law via Gray-code incremental posterior sums; every receiver MAP/accept/reject decision contributes its exact minimum to e−s c. The minimum line bounds any public mixture, and a replayed deterministic encoder attaining the line at coverage 9/10 establishes the exact finite optimum. The implementation reproduces the paper's risk 1386295200659/8957402343750, with no interactive or asymptotic claim.
### Reproduce the explicit two-bit Bell-patch columnwise parity packet

The actual normalized 3×3 Bell law supplies the paper's boundary packet: XOR upper interior checks by column with the corresponding local seam share, transmit two bits, and independently verify the exact selective Bayes decoder. At flip probability 1/10 and coverage 9/10 the resulting risk is exactly 1510530169/13619531250, matching Appendix B.1 of arXiv:2612.08578. This is a finite achievable packet, not the general optimal two-bit strategy or an asymptotic claim.
### Exact finite two-bit minimum communication certificate

Bind the complete one-bit supporting-line public-coin converse and the verified two-bit column parity packet to the same exact 3×3 Bell patch law, coverage 9/10 and risk target 1/8. The one-bit lower bound exceeds the target, whereas the two-bit achievable risk is below it. Monotonicity in worst-case bit budget establishes b*=2 for the stated finite one-way model with shared randomness. Interactive and asymptotic area-law claims are not made.
### Independent exhaustive one-bit supporting-line replay

For each receiver observation, build both hidden-label sender-subset mass sums via binary subset dynamic programming, and independently accumulate all 32768 canonical encoder supporting-line values. This differs from the producer's Gray-code mass update. Check the complete global dual minimum, minimizing mask count, risk lower bound and exact attaining Bayes decoder. The 3×3 Bell-patch finite public-mixture optimum is now independently replayed, not just produced by an exhaustive implementation.
### Independent Walsh exact patch-law replay

Construct the edge-to-syndrome/frame signatures independently by check-incidence accumulation. The product of Bernoulli Walsh characters and exact inverse butterflies reconstructs the complete syndrome/frame law without enumerating physical fault patterns. Explicit Bell-share or alternating-owner projection then reproduces every joint observation mass and geometry field. This independent finite proof binds the physical graph model used by the one-bit converse and two-bit packet.
### Complete independent finite Bell patch communication-budget proof

Bind the independently reconstructed Walsh patch law to the independent subset-DP all-one-bit converse and the independently reconstructed two-bit column packet and selective decoder. Recompute both inequalities at exact coverage 9/10 and threshold 1/8, yielding an independently replayed b*=2 certificate for the finite one-way public-coin model. A forged lower bound or packet identity is rejected. This is not an interactive or asymptotic lower bound.
### Exact two-qubit repeated parity observation law

Reproduce arXiv:2612.08578 Appendix B.1 with independent data flips 1/400 and 1/12 and three parity-measurement flips of probability 1/8. Enumerate all 32 latent records exactly; Alice receives measurements 1–2, Bob receives measurement 3 and must infer his own error bit. Normalize the joint law and test the Bob marginal and first-two-measurement exchange symmetry. This is a finite specified noise model, not a hardware performance claim.
### Exact repeated parity two-bit communication separation

For the same two-qubit repeated parity frame model, enumerate all eight one-bit sender bipartitions at supporting slope 77/544. The resulting universal public-coin lower bound excludes risk 1/100 at minimum coverage 9/10. The two-bit count encoding is feasible at exact coverage 38419/40960 with risk 581/76838, hence b*=2 in this finite one-way public-coin model. No interactive lower bound is asserted.
### Independent repeated parity end-to-end budget replay

Recompute each measured-word mass by its Hamming distance from the constant parity conditioned on Bob's flip, rather than enumerating latent five-bit patterns. Bind the resulting law digest to the subset-DP one-bit dual and independent two-bit posterior decoder. Recheck both exact inequalities at the requested minimum acceptance and risk; reject forged packet identities. This is finite one-way public-coin evidence only.
### Bounded heterogeneous repeated parity frame-law compiler

Generalize the finite Appendix B.1 parity observation model to independent but different read-flip probabilities, arbitrary nontrivial first-party/second-party splits of at most six readings each, and independent data probabilities. Factor conditional measured-word masses without latent fault enumeration; preserve exact normalization and explicit word/integer budgets. Validate exact equality with the paper fixture, deterministic opposite readings, and the Bob error marginal. This is a bounded independent-noise model rather than a time-correlated hardware claim.
### Independent latent replay of heterogeneous parity observation laws

Reconstruct the pushed-forward joint law by enumerating bounded latent data and measurement flips, independently of the conditional-product producer. Compare exact atom masses, denominator, scope and digest, and withhold if the explicit pattern cap is exceeded. Deterministic and unequal measurement probabilities are covered; forged atoms are rejected.
### Complete finite public-coin message-budget risk profile

Compute exact selective risk hulls at each bit budget from zero through an explicit cap, check monotonicity and select the first target-feasible budget only after all rows complete. For the paper's repeated parity fixture at 90% coverage, exact optimal risks are 74/1485 (zero bits), 3937661/300810240 (one bit), and 367955/66825216 (two bits). The finite one-bit optimum strictly benefits from the public coin; the 1% target requires two bits. These are exact finite-model computations, not asymptotic or interactive results.
### Independent finite rate-profile and minimum-budget replay

For each ascending bit budget, independently verify the complete deterministic census and convex supporting lines, reconstruct the monotone exact risk envelope, and derive the first target-feasible budget. Bind all rows to the declared law and coverage by digest. A mutated minimum feasible budget is rejected.
### Exact common-mode collapse risk for heterogeneous logical blocks

For the explicit common-mode model of [arXiv:2612.42282v1](https://arxiv.org/html/2612.42282v1), Appendix A-F, condition on intervals of the shared uniform threshold and convolve independent residual failures. This gives the exact finite-model collapse probability instead of only the sufficient union bound. At qubit bounds 1/5 and 1/10, beta=1/2 and both-fail threshold, the exact risk is 57/1000 versus the paper's upper bound 11/100. Verify independent and fully shared endpoints and withhold at bounded work; arbitrary dependence is not covered.
### Independent common-mode risk replay via residual patterns

Condition instead on every independent residual failure set. Collapse occurs exactly when the shared uniform variable is below the remaining required-ranked qubit threshold; integrate these threshold probabilities directly. Recover each interval contribution, the exact tail, paper binomial union upper bound and work ledger independently; test nine heterogeneous fixtures and reject forged risk. Explicit bounded enumeration does not claim universal dependence robustness.
### Dependence-free trimmed marginal collapse guarantee

Strengthen the Markov bound of arXiv:2612.42282 Appendix A-F without assuming independence: if at least k qubits fail, removing any j<k leaves at least k-j failures. Markov on the smallest remaining marginal upper bounds remains a valid guarantee for every compatible joint law. Minimize over j and record all exact candidates. A three-qubit example with bounds 99/100, 1/100, 1/100 and threshold two improves the ordinary 101/200 bound to 1/50; this is a sufficient bound, not an unproved claim of sharpness.
### Independent subset census and explicit attaining joint law

For small heterogeneous marginal sets, independently enumerate every removed subset, reconstruct the trimmed Markov minimum, and verify an optional joint distribution satisfying all declared marginal upper bounds. In the 99/100,1/100,1/100 example, the explicit masses 1/100 on each of {0,1} and {0,2}, 97/100 on {0}, and 1/100 on the empty set attain 1/50 exactly. This proves sharpness for the stated instance only; a forged or nonnormalized joint law is rejected.
### Circuit-wide guarded block-collapse union budget

Implement the event-containment argument of arXiv:2612.42282 Theorem 4 with exact integer thresholds: if the sum of maximum noncollapsing block failures is strictly below the circuit threshold, the circuit-collapse event implies a local collapse. Compose dependence-free trimmed marginal bounds and admit the exact union risk against a declared circuit budget. Record proportional shares as a sufficient but not necessary separate check. A four-qubit fixture admits a 3/100 bound even though one proportional share fails; insufficient integer containment never admits.
### Independent circuit-collapse union proof replay

Reconstruct each block's robust risk by exact subset census, separately check its proportional budget share, and sum local risks with a common denominator. Recompute the complete disjoint partition, integer event containment, circuit bound, and admission. Forged aggregate risk is rejected, and local replay budget exhaustion never implies admission.
### Exact finite risk-aware distributed allocation for a fixed block menu

Apply arXiv:2612.42282 §VII resource model (k+1)d² to bounded declared processor/encoding options. Exhaustively evaluate all fixed-partition choices against physical capacity, separately declared aggregate error budget, exact integer collapse containment, and dependence-free robust collapse union. Select minimum physical footprint with stable lexical tie-breaking; withhold on work or rational exhaustion. A six-combination fixture proves minimum footprint 14 over the given menu. This is not unrestricted block partition search or hardware calibration.
### Independent mixed-radix finite allocation optimality replay

Verify each local robust risk through an exhaustive independent subset census, then enumerate every placement and encoding tuple by mixed-radix indexing rather than recursive search. Use a common rational denominator for both error and collapse budgets, check processor loads and exact minimum footprint, and reject mutated cost or selected options. Replay work and integer bounds withhold rather than claiming unrestricted optimality.
### Verified risk-aware logical block planning artifact in core QPU API

Expose the exact option-menu allocation through core placement admission. Require independent mixed-radix optimality replay and a feasible selected result before emitting an immutable-identity planning artifact with ordered logical bindings, processor IDs, distance, physical footprint, exact error and collapse budgets. Explicitly no hardware reservation or execution. Replay budget exhaustion yields no artifact.
### Independently replayable risk-aware core block placement artifact

Recheck every resource option census and local risk bound independently, reconstruct selected processor bindings and physical footprints, compare exact error/risk ledger, bound artifact digest and explicit nonexecution scope. A changed physical processor assignment fails closed even when the claimed allocation proof otherwise remains intact.
### Exact distinct-qubit lifetime and transition collapse accounting

Implement the Appendix A-E lifetime model of arXiv:2612.42282 using per-logical-qubit failure upper bounds from every gate/idle window and preceding transition. Under explicitly independent exposure events, use the complement product; under arbitrary temporal dependence, use a capped union. Then certify distinct-qubit lifetime collapse using dependence-free block bounds rather than summing failed-qubit counts repeatedly. In a fixture, independence gives 271/1000 for one qubit versus the dependence-free 3/10, and the circuit budget admits only the explicitly independent temporal case.
### Independent exact lifetime-risk replay

Reconstruct the lifetime failure marginal of each distinct logical qubit using direct rational complement products or a common-denominator union according to explicitly declared temporal dependence. Independently replay block containment and circuit budget. Omitted transition exposure or mutated lifetime marginal fails closed.
### Exact risk-aware dynamic placement path through declared transitions

Apply arXiv:2612.42282 §VIII to verified static placement alternatives maintaining fixed logical block memberships. Exhaust every bounded window path, require explicit transition edges with processor loads and per-qubit failure/aggregate error exposures, check per-transition capacity, accumulate physical-qubit ticks, and certify distinct-qubit lifetime collapse before selecting the minimum. A four-path fixture selects a larger early block to avoid a costly declared transition and achieves 36 qubit-ticks. This is optimization over the supplied transition graph, not measured hardware performance or execution.
### Independent exhaustive dynamic route verification

Revalidate every static option artifact, recursively enumerate complete routes independently of the producer mixed-radix search, recheck per-processor transition loads and exact qubit-time costs, and independently replay every distinct-qubit lifetime proof used to accept/reject a path. Exact common-denominator aggregate error and canonical tie-break bind the selected optimum. A mutated qubit-tick objective fails proof replay.
### Bounded exact candidate-block partition and processor-encoding optimization

Extend the static ERA-DQC finite option menu from fixed partitions to complete exact covers assembled from declared candidate logical blocks. Enumerate every disjoint cover within explicit branch/cover/option budgets, reject insufficient integer collapse containment, independently replay each complete encoding/processor census, and choose minimum physical footprint. A three-qubit fixture proves the two-qubit shared block plus singleton requires 20 rather than 24 physical qubits in the stated menu. No unrestricted code-family optimum is asserted.
### Independent block exact-cover completeness and optimum replay

Incrementally enumerate all disjoint candidate subset packs, then reconstruct every legal pivot-prefix and full exact cover independent of the recursive producer. Check work limits, canonical cover identities, independently replayed local allocation menus, minimum footprint and tie-breaking. A missing complete partition is rejected; an exhausted partial-pack cap withholds the certificate.
### Verified risk-aware candidate partition placement in core QPU planning

Require independent completeness and optimality replay of the declared exact-cover partition menu, then independently compile the chosen cover as a static resource placement artifact. Compare selected physical footprint and exact allocation model digest before exposing a planning artifact, with explicit no-hardware-execution flags. A replay-cap exhaustion emits no placement.
### Independent risk-aware partition placement artifact replay

Independently verify exact-cover completeness and selected cover's static physical resource artifact against the original processor and encoding options. Check equal allocation model digest, physical footprint, canonical logical block identities and explicit non-execution scope. Forged selected block identities are rejected.
### Exact prime-field matrix-product distance equality criterion

Evaluate prefix distances, normalized minimum coefficients and compatible earlier constituent words on the last-row minimum support under Theorem 3.2 of arXiv:2612.47182; include the direct first-row case of Lemma 4.4. A nonnested binary fixture strictly exceeds the standard bound; finite classical distance evidence does not by itself prove a quantum code.
### Exact complement-rank minimum-distance proof

Determine a linear code's minimum distance by ascending support size and rank of the generator complement, independently of codeword enumeration. Budget exhaustion withholds.
### Independent matrix-product exact distance replay

Reconstruct the product generator, independently certify prefix, constituent and full product distances through complement rank, verify normalized coefficient sets and concrete equality witnesses. The nonnested fixture has exact distance two; forged bound rejected.
### Exact quadratic extension field for Hermitian code construction

Validate irreducibility of a monic quadratic over the declared prime field, implement exact arithmetic and Frobenius involution. Verify GF(4) and GF(9), inverses and distributivity.
### Finite Hermitian matrix-product quantum code construction

Construct exact product generator, derive Hermitian dual basis, verify dual containment and enumerate finite codewords outside the dual. A GF(4) example has classical distance two despite lower bound one and pure [[4,2,2]] quantum parameters. Nondual-containing codes receive no quantum distance.
### Independent ambient Hermitian dual and distance census

Enumerate bounded ambient vectors to derive the exact Hermitian dual independently, check the claimed basis span and logical distance in the classical code minus its dual. Forged distance and insufficient ambient cap fail closed.
### Exact binary extension field arithmetic for GF(16) and GF(64)

Verify irreducibility by monic factor trial division and implement bit-polynomial multiplication, inverses, primitive-element order and even-degree Hermitian Frobenius.
### Hermitian support-kernel quantum distance certificate

Enumerate supports and solve complement constraints in the generator coefficient space, certify classical and non-dual logical witness distances while checking Hermitian dual containment. Avoid full q^k codeword enumeration.
### Actual published GF(16) matrix-product quantum code reconstruction

Reconstruct arXiv:2612.47182v1 Appendix Eq. (5.1) with primitive polynomial x^4+x+1, full 10x16 generator. The exact support census tests 6,892 supports (all weights one through five, then eight weight-six supports), certifies Hermitian dual containment and proves pure [[16,4,6]]_4 parameters with concrete logical witness. No claim of current database record or hardware performance.
### Independent shortened-code dimension distance replay

For each support compute ranks of the restricted Hermitian parity checks of C and its dual. A strict difference of shortened-code dimensions establishes a logical witness; verify independently of generator coefficient kernels, reject forged distance.
### Independent published G1 code reconstruction and quantum distance replay

Reconstruct Eq. (5.1) by successive Vandermonde powers and verify all 6,892 support tests through shortened-code ranks. Independently confirm pure [[16,4,6]]_4 and reject modified generator.
### Accelerate two-GRS strict distance criterion through binary syndrome span

For a two-by-two NSC matrix over a binary extension, minimum-weight GRS words are indexed by support up to scalar. The two admissible normalized coefficients convert the earlier membership check into a binary affine syndrome system, avoiding explicit 2^d assignment enumeration. Verify a nonnested strict fixture.
### Algebraic Hermitian dual containment without codeword enumeration

Construct dual basis by exact conjugate system row reduction and verify augmented generator rank; derive quantum dimension without claiming distance.
### Quantum distance bracket from classical GRS criterion and Hermitian containment

Combine the strict/equality classical distance proof with exact dual containment. Check concrete first-row or equality codewords are outside the dual before closing a quantum distance bracket and claiming purity.
### Algebraic reconstruction of published G1/G2/G3 GF(16) matrix-product codes

Reconstruct arXiv:2612.47182 Appendix Eqs. (5.1)-(5.3) using the declared primitive field. The G1 and G3 cases close exact pure [[16,4,6]]_4 and [[32,8,10]]_4 quantum distances; G3 checks all 11,440 minimum supports with binary affine syndrome rather than a full ambient code enumeration. G2 initially yields a quantum distance lower bound of nine.
### Independent analytic GRS parity and meet-in-middle syndrome replay

Use Lagrange-dual Vandermonde parity checks and half-assignment XOR collision search independent of the producer binary Gaussian span. Verify all 11,440 G3 minimum supports and exact classical distance ten.
### Independent Hermitian dual basis and containment replay

Check claimed complete dual rank and Hermitian orthogonality, then dual self-orthogonality and augmented rank as independent containment tests. Reject forged basis and avoid distance overclaims.
### Independent algebraic GRS quantum distance bracket verification

Replay analytic parity/half-assignment support criterion, verify dual containment and concrete non-dual codeword closing the quantum distance. Confirm pure [[32,8,10]]_4 without full ambient enumeration.
### One-defect minimum-support witness for strict distance plus one

Construct minimum second-GRS word with one exceptional coefficient and binary choices elsewhere to solve exact earlier membership. In published G2 this finds classical weight nine, closing its strict lower bound. Exhaustion gives no claim beyond searched family.
### Independent one-defect witness replay

Reconstruct the minimum support GRS word, binary choices and exceptional coefficient, verify earlier membership using analytic dual parity checks, recompute exact product weight and independently replay the strict lower bound.
### Exact published G2 pure [[26,4,9]]_4 quantum distance

Combine the independently replayed strict lower and weight-nine upper witness with independent Hermitian dual containment; verify the codeword is outside the Hermitian dual. Confirm exact pure [[26,4,9]]_4 parameters for the published explicit generator without claiming current database record.
### Exact odd-characteristic quadratic GRS criterion via half-syndrome matching

Generalize the two-GRS minimum support equality criterion beyond binary extension fields. The two normalized coefficient choices are binary choices, not a linear GF(p) span; use exact half-subset syndrome collisions. Verify odd GF(9) strict fixture and work cap.
### General quadratic Hermitian dual containment certificate

Exact odd-characteristic conjugate-system nullspace and augmented rank prove dual containment and quantum dimension without claiming distance.
### Published G4 explicit GF(25) realization and distance discrepancy

Reconstruct arXiv:2612.47182v1 Eq. (5.4). Enumerate all four primitive quadratic representations for u over F5. Only u²+4u+2=0 is Hermitian-dual-containing, yielding quantum dimension six. In that explicit realization the standard classical lower bound ten is attained, and the found weight-ten word is outside the Hermitian dual. The exact quantum distance of this computed realization is therefore ten, contrary to the table's reported twelve; do not claim the reported parameter reproduced or generalize beyond the stated formula and field convention.
### Complete next-distance criterion for strict two-GRS bounds

When strict d2+1 lower bound applies, enumerate both sufficient and necessary candidate families for a weight-(d2+1) product: minimum second word with one exceptional coordinate (quotient syndrome by its field direction) or near-minimum second word obtained from prescribed zeros and a linear factor. This checks finite next-bound equality or strict improvement with explicit work caps; tested both witness families, not applied to G4 where the original lower bound already attains.
### Independent general quadratic Hermitian containment replay

Verify claimed dual basis rank, orthogonality and self-orthogonality with independent forward elimination. Reject mutated basis.
### Independent attained GRS equality witness by polynomial interpolation

For a positive equality certificate reconstruct each constituent within the GRS code via direct Lagrange interpolation instead of syndrome collision search; independently check exact product weight and normalized coefficient choices. Confirm G4 weight ten and reject modified witness. No strict-exclusion claim.
### Direct independent G4 quantum distance audit and reproducible counter-witness

Reconstruct Eq. (5.4) independently using u²=u+3 over F5 and encode a+bu as a+5b. Cross-check all 625 field operation pairs. The 20 row coefficients [3,13,8,12,3,20,14,20,5,5,24,23,7,7,9,5,24,7,5,1] yield a 34-coordinate codeword with nonzero zero-based indices [1,3,4,5,6,8,9,16,28,29], and Hermitian pairing with zero-based generator row 9 equals field element 22. Verify complete Hermitian dual inclusion and quantum dimension six. The explicit weight-ten non-dual witness plus standard classical lower bound ten proves pure [[34,6,10]]_5 for this exact reconstructed formula and field convention, not the claimed table distance twelve. This is a reproducible finite calculation, not a claim about any revised source or authors' intent.
### Actual GF(64) G10 primitive realization and rigorous quantum bracket

Reconstruct arXiv:2612.47182 Eq. (5.10), enumerate six degree-six primitive binary polynomials; only modulus 91 produces a Hermitian-dual-containing code with quantum dimension 18. Optimized exact binary syndrome support search checks all 1,144,066 second-constituent minimum supports and certifies lower distance 11, with first-row nondual witness upper 12. The full experiment ran at support cap 1,200,000; the ordinary CI regression uses a tiny bounded call checking fail-closed behavior to avoid adding a long full search to every timing-sensitive run. Exact quantum distance not yet closed by this function.
### Audit explicit published GF(49) generator dimensions (no distance claim)

Reconstruct explicit Appendix (5.6), (5.7), (5.8) under every primitive quadratic representation over F7. In each case only u²+6u+3=0 is Hermitian dual-containing. Direct generator-derived length/dimension pairs are (42,14), (44,16), (44,14), respectively; they differ from the corresponding printed table row labels. Leave mismatch explicit, do not infer unlabeled or ambiguous G9 construction, and establish no quantum distance here.
### Independent selected GF(49) generator dimension replay

Reconstruct chosen Vandermonde generator by successive powers and independently verify Hermitian dual containment and dimension against printed shape. Confirm selected G6/G7/G8 dimension audit; distinguish selected realization verification from full primitive scan.
### Projected syndrome one-defect upper-witness search

Quotient the parity syndrome by the complete field span of the exceptional coordinate and solve the remaining binary affine choices; recover exceptional scalar. Reproduce G2 actual weight-nine witness. Reproducible sampling or budget exhaustion is explicitly not proof of absence.
### Exact circuit-boundary elastic simulation hysteresis planner

Motivated by QuEST/DMR arXiv:2610.39824 §IV-A/B, resize only at circuit boundaries after previous register destruction and persisted results. Charge declared resize ticks at the maximum old/new node count and optimize node-ticks under deadline by exact node/time-state DP. Fixture 8→1→8: hold 24 vs immediate shrink 33 at t=1; shrink 35@7 vs hold 40@5 at t=3; deadline6 forces hold40. No live state redistribution or hardware execution inferred.
### Independent exhaustive elastic simulation route replay

Enumerate all bounded node-choice routes independently of DP merging, reconstruct reachable node/time state labels, exact transition charges, deadline and both baselines. A fabricated zero-charge resize is rejected.
### Independent interpolation of projected one-defect upper witness

Reconstruct minimum GRS word, exceptional coefficient and remaining binary choices; check exact constituent membership via direct interpolation and product upper witness. No proof of absence or lower bound is inferred from sampled search.
### Actual published G10 pure [[46,18,11]]_8 quantum distance closure

The GF(64) actual strict lower bound eleven is independently replayed across 1,144,066 minimum supports and 73,220,224 half assignments. A deterministic projected one-defect sample (seed 20261230) finds an eleven-weight codeword after 4,081 distinct supports; separate interpolation verifies membership, and Hermitian pairing with generator row 9 gives field element 49, proving nondual. The exact quantum and classical distances close at eleven, pure [[46,18,11]]_8. Normal tests check fail-closed work caps; the full experiment is intentionally explicit rather than adding a long test to every default CI lane.

Reproduce the full proof from the package root: `node --import tsx --input-type=module -e "import {certifyMatrixProductPaperG10ProjectedQuantumDistance as certify} from './src/research/matrix-product-paper-g10-projected-quantum-distance.ts'; console.log(JSON.stringify(certify(1200000,80000000,50000,20261230)))"`. The separate full calculations recorded the independent exhaustive lower proof and verified projected upper witness; no timing claim is made.
### Exact state-vector memory and useful MPI allocation menu

Account for 2^n complex amplitudes, per-rank memory, optional equal communication buffer, reserve, power-of-two distribution, and minimum local amplitude threshold. A physical memory cap that cannot fit a circuit is explicitly infeasible, not silently right-sized.
### Independent memory ledger replay

Divide total amplitude bytes by rank count and independently account for communication buffer and memory reserve, recomputing every admitted node count. A fabricated missing communication buffer is rejected.
### Verified core elastic state-vector batch memory and timing planner

Bind independent state-vector memory admission to exact circuit boundary hysteresis and independent route replay. Filter memory-infeasible runtime choices, preserve explicit nonexecution scope.
### Independent core elastic batch artifact replay

Recompute every memory menu and filter original runtime alternatives before replaying exact node-time cost selection. Reintroduced memory-invalid runtime choice fails closed.
### Exact circuit-boundary durable checkpoint ledger

Bind ordered circuit definitions, persisted result digests, destroyed-register flags, next index and allocation. Reject skipped prefix or live state; this is an evidence ledger, not physical storage verification.
### Safe circuit batch checkpoint replay and lagged-prefix recovery

Check prior ordered completion prefix against claimed checkpoint, advance only across observed contiguous durable and register-destroyed records. Reject mutation and unsafe suffix. Return exact resume index/allocation plan without executing a circuit.
### Independent durable recovery prefix proof

Replay both previous and advanced checkpoint using supplied persisted ordered records; independently verify skipped count, new allocation and no-resume scope. Forged skipped prefix fails closed.
### Replan elastic simulation only for uncompleted durable suffix

Bind independently replayed original memory/timing plan and recovered checkpoint, derive residual deadline and current node allocation, then independently compile the remaining circuit suffix only. No restart or execution occurs.
### Independent core elastic recovery suffix verification

Recheck original plan, advanced durable prefix, remaining deadline and complete suffix memory/timing artifact. Reject already-completed circuit identity or forged remaining deadline.
### Exact projected linear system target amplification and residual correction

Implement arXiv:2612.45795 §§1.2 and 3.2 for bounded exact Gaussian-rational matrices: verify orthogonal projection, construct amplified system, invert original matrix, correct residual and verify exact projected identity. Simple target probability increases from 1/101 to 1/2 with sigma10. Complex noncoordinate projectors covered, no oracle query claim.
### Independent projected linear residual witness replay

Verify inverse witness by both matrix product identities, independently apply original matrix to divided target components to compute residual, compare exact corrected state and norm ledgers. Reject forged correction.
### Exact discrete ODE history reduction with terminal projection

Construct block bidiagonal history system for declared possibly noncommuting discrete transition matrices, verify terminal projection and last inverse block row ordered propagator products. No continuous-time discretization or oracle complexity claim.
### Independent history inverse and temporal propagation replay

Reconstruct block matrix and direct history, calculate each terminal propagator independently from its start index, and replay projected inverse/residual certificate. Reject fabricated terminal vector.
### Exact norm-sensitive additive and multiplicative query term proxies

Use independently replayed finite matrix, explicit Frobenius bounds, declared normalization and exact dyadic root rounding to compute dimensionless asymptotic terms motivated by Theorem 1. Count precision bits separately; no fixed constants, physical oracle count or speedup are claimed.
### Independent exact dyadic norm and precision proxy replay

Check grid-minimal rounded upper root via squared inequalities, exact minimal log-bit brackets, reconstruct both term proxies and scope. No re-use of numerical root search.
### Normalized-RHS initial equation scaling for terminal sensitivity

Apply the initial row scaling of Eqs. (45)/(58) to a boundary-only history instance, keeping RHS unchanged and verifying scaled inverse solution. In scalar identity fixtures with T=1,4,9 and scaling sqrt(T), normalized-target squared terminal inverse sensitivity stays exactly two rather than T+1. No full ODE query bound is inferred from this finite model.
### Independent initial row scaling sensitivity replay

Reconstruct scaled initial equation, check unchanged RHS, independently replay full residual proof and exact terminal sensitivity ratios. Reject modified sensitivity.
### Exact sparse weighted Taylor history block system from latest projected ODE paper

Implement arXiv:2612.45795 Eqs. (43),(45)-(47) for perfect-square segment counts. Verify all sparse scaled Taylor recurrence rows, independently compute direct Taylor vector propagation, and extract exact terminal projection. Conservative rational relative truncation bound uses sqrt(e)<2 and verified norm upper. A tau9, degree7 fixture meets the declared truncation budget; no normalized quantum state or oracle query measurement.
### Independent weighted Taylor sparse block proof

Reconstruct normalized Eq.46 blocks, verify B*(8Y/3)=b, independently evaluate Taylor matrix polynomial and compare terminal projection and rational conservative truncation budget.
### Exact block-encoding spectral normalization certificate

Use exact complex Gaussian-rational PSD factorization alpha²I-A†A=L D L† with nonnegative rational diagonal, no square roots. Reject negative or zero pivot with nonzero residual column. This verifies spectral normalization, not a quantum oracle.
### Independent exact Gram-factor norm witness replay

Reconstruct the Gram matrix from direct column products and compare triangular factor and nonnegative diagonal. Reject forged normalization proof.
### Concrete weighted Taylor Eq.46 operator norm witness

Independently replay sparse history recurrence then build bounded normalized matrix and verify PSD spectral normalization <=1 by exact Gram-factor witness. No physical block-encoding implementation is asserted.
### Gate projected linear query-term plan on proved spectral bound

Require exact independent spectral normalization and exact norm-term query proxy replay before admitting a finite planning artifact. Reject underestimated normalization; no fixed oracle-query count.
### Independently bind normalized projected query evidence

Replay exact Gram norm and dyadic proxy witness against common input digest and nonexecution scope.
### Exact time-dependent Volterra Eq.57-59 finite block system

Construct ordered Euler propagators and scaled interior/boundary variables for square segment/sample counts. Verify sparse recurrence and terminal projection; compute exact Frobenius norm bounds for all-pairs versus terminal-only discrete growth. No continuous-time discretization error claimed.
### Independent backward propagator Volterra replay

Reconstruct normalized blocks and direct Euler history; independently compute ordered propagators backwards from each endpoint. Reject fabricated terminal state or norm ledger.
### Concrete finite Volterra spectral normalization proof

 independently replay sparse system, then verify exact alpha=1 spectral norm certificate for bounded signed scalar schedule. Does not construct a quantum oracle.
### Exact Eq.54 Volterra grid and resource admission

Compute segment count and least dyadic samples from declared norm/variation/error inputs, report exact sample cap failure and index bit counts. The theorem input bounds are not independently measured.
### Independent exact ceiling and dyadic grid proof replay

Check exact bracketing inequalities rather than producer search; reject forged smaller sample count.
### Verified core projected linear algorithm planning artifact

Bind exact finite spectral normalization, target amplification/residual correction and dyadic norm terms to a core planning API with no physical block-encoding, oracle call or QPU execution.
### Independent core projected linear target artifact replay

Recheck input-bound normalized solver evidence, projected target vector and query term ledger; reject altered target or digest.
### General exact rational complex PSD factor witness

Produce exact unit lower triangular LDL* factor with nonnegative diagonal, including rank-deficient complex matrices. Reject zero pivot with nonzero remaining column.
### Independent complex PSD factor reconstruction

Reconstruct each Hermitian matrix entry directly from factor and nonnegative diagonal, check rank and identity.
### Exact complex dephasing recovery primal-dual SDP certificate

For arXiv:2612.45816, verify B, feasible correlation X and dual diagonal slack using exact independently replayed complex PSD factors. Compare exact fidelity lower and upper. A phase-twisted frustrated triangle plus isolated vertex has tight optimum 11/32 with feasible rational Gram of rank three. No hardware recovery claim.
### Independent complex dephasing SDP objective replay

Verify all three PSD factors and compute Hermitian objective via upper-triangle inner products. Tight rational primal/dual bounds prove the unrestricted cell SDP optimum and reject forged fidelity.
### Complete finite complex one-bit recovery partition certificate

Require exact PSD for every branch and complete unlabeled binary partition proof witnesses. Independently replay every cell SDP, compare global maximum lower/upper envelope, certify optimum only at equality. Opposite-phase labels achieve fidelity one with split.
### Independent complete one-bit SDP partition proof replay

Reconstruct group matrices and all unlabeled partitions, recheck each cell and recompute exact global envelope. Reject omitted partition.
### Automatic exact phase-consistent complex recovery

Use rational-magnitude phase gauge transport to construct rank-one feasible Gram and modulus-sum dual. Verify exact optimum independently; frustration and nonrational magnitude withhold equality.
### Independent exact gauge alignment and SDP replay

Verify unit gauge and every edge directly, reconstruct aligned primal and dual without tree transport or square roots, and replay exact SDP attainment. Forged gauge rejected.

### Automatic exact complex SDP witness search

For the finite dephasing recovery SDP studied in [arXiv:2612.45816](https://arxiv.org/abs/2612.45816), search identity, normalized input correlation and a bounded quadrature-phase menu; tighten a dyadic diagonally dominant dual only when exact PSD replay passes. The frustrated complex triangle plus isolated index reaches exact fidelity 11/32. Nonzero gaps remain rigorous brackets, not optimum claims.

### Independently replay searched complex SDP admission

Re-enumerate the finite declared primal candidate prefix, compare exact Hermitian upper-triangle objectives, and replay the complete final SDP certificate. Check dyadic dual grid and telemetry bounds; the dual search trace itself is explicitly not replayed. Unrestricted cell optimum follows only from an independently verified zero gap, including the 11/32 fixture. Truncated search remains a bracket.

### Automatic bounded complete one-bit dephasing partition search

Construct all nonempty canonical cell matrices and search exact SDP witnesses for every partition. Pre-admit total worst-case phase and PSD-check budgets. Opposite imaginary phase labels admit exact fidelity 1 after one bit of communication. No quantum hardware execution or unrestricted physical realization is claimed.

### Independent automatic partition search replay

Reconstruct all cells in every canonical partition, independently replay the searched primal menus and cell SDP admissions, bind each selected witness to the complete binary partition proof, and recompute aggregate counts. A three-label non-dyadic example retains its nonzero gap; omitted rows and altered selection or counters are rejected.

### Core QPU complex dephasing recovery planning artifact

Expose an admitted selected label assignment and finite correlation-matrix recovery witnesses with the global exact SDP fidelity bracket. No physical circuit synthesis, hardware action or noise characterization is implied.

### Independent core dephasing recovery plan replay

Bind the selected label groups and mathematical recovery correlation matrices to independently replayed complete partition evidence and SHA-256 artifact identity. Reject detached label or fidelity edits; export a mathematical plan only.

### Exact non-dyadic dual from dephasing SDP complementary slackness

The constraint diag(X)=1 forces dual coordinates y_i=(BX)_ii whenever (diag(y)-B)X=0. Reconstruct the exact complex rational product, then independently verify primal and dual PSD and zero gap. A weight-1/3 imaginary phase cell closes exactly with dual (2/3,2/3), beyond dyadic tightening.

### Independently replay forced complex complementary dual

Recompute the forced diagonal via Hermitian row inner products and replay exact primal/dual PSD and zero gap. Refuse altered diagonal or channel. Nonclosing attempts are not evidence of primal infeasibility.

### Refine complete complex partition with exact rational complementary duals

Replace each admitted cell's dyadic dual only after exact complementary-slackness and SDP replay. Keep original witnesses for any nonclosing cell; recompute the entire global envelope. The three-label weight-1/3 example improves its rigorous dyadic bracket to exact global optimum 1.

### Independently replay monotone complete partition refinement

Replay every replaced dual and unchanged fallback, bind the original primal and complete label population, admit only unchanged best feasible fidelity and non-increasing global upper bound, then verify the exact global result. Altered refinement counts or omitted replacement evidence are rejected.

### Shor decode-first terminal logical correction

Reconstruct the nine-qubit inverse encoder and published Boolean correction of [arXiv:2612.31381v1, Eqs. 15–17](https://arxiv.org/html/2612.31381v1). All identity/single-Pauli patterns correct exactly on the logical output, with 22 distinct syndromes. Independently recover the published uncorrected residual counts I=16, X=5, Y=1, Z=5. This is terminal logical correctness, not protection of the decoded qubit or internal-fault tolerance.

### Independent Shor inverse-block syndrome proof

Derive the inverse-encoder masks directly from block parity and outer repetition equations rather than gate traversal. Verify all 28 Pauli rows, syndrome consistency, residual counts and explicit terminal-only scope; altered syndrome evidence is rejected.

### Exact Shor terminal fidelity control metrics

Use squared Bloch coordinates and independently verified residual Pauli rows to separate full-state and population fidelity across matched pure-state controls. Reproduce the six-cardinal-state, location-2 no-recovery average 5/9 and bare average 1/3 from [arXiv:2612.31381v1](https://arxiv.org/html/2612.31381v1), and the Eq.13 phase-error control with population 1 but full-state fidelity 1/4. No hardware result is inferred.

### Independently replay terminal fidelity controls

Verify each declared state/error/location configuration using the fixed Shor syndrome certificate, then recompute exact configuration means. Replacing full-state fidelity with the population metric is rejected.

### Concrete nine-qubit coherent decode-first logical plan

Build the fixed Shor encoder and specialized majority-correction terminal recovery from [arXiv:2612.31381v1, Section III.5](https://arxiv.org/html/2612.31381v1). Count the recovery's eight CX, three H and four CCX operations without additional syndrome ancillas. This is a logical source-level plan, not a transpiled hardware schedule.

### Exact Bell-channel single-fault audit of decode-first coherent recovery

Use unnormalized integer Gaussian amplitudes with six omitted global Hadamard normalization factors and exact Bell projection. Every pre-existing single-Pauli error and identity preserves the logical channel. In the declared recovery-only uniform-Pauli-after-operation model, 208 of 381 internal patterns have nonunit Bell fidelity, with leading-order coefficient 856/105. This newly calculated finite model result is not a hardware probability or a repeated-cycle fault-tolerance claim.

### Independent sparse path replay of coherent recovery fault sensitivity

Reconstruct the fixed circuit and propagate sparse computational paths instead of dense pair updates. Independently replay 28 external cases and every 381 internal fault, including exact 208 raw failures and coefficient 856/105. Forged per-pattern fidelity or count is rejected.

### Core Shor terminal recovery resource and scope admission

Admit the concrete coherent source-level circuit only for terminal logical output under declared qubit and CCX limits, with independently replayed channel and internal-fault evidence. Refuse encoded continuation or any internal-single-fault-tolerance requirement. No hardware circuit or physical timing is asserted.

### Independent core Shor terminal recovery artifact replay

Check fixed circuit identity, logical resource counts, exact sparse-path fault evidence and explicit terminal-only scope; bind the artifact digest. Reject resource edits and encoded-continuation misuse.

### Exact finite Shor terminal logical risk envelope

Use independently replayed location-averaged single-fault Bell infidelities and declared heterogeneous independent operation fault rates. Evaluate zero/one-event contributions exactly and bracket unknown multi-fault logical loss in [0,1]. Unlike a first-order extrapolation, this bounds the specified finite fault model without implying hardware risk.

### Independent finite-risk recurrence for Shor terminal recovery

Replay each exact location event with prefix/suffix products, and derive zero/one/multiple-fault mass and weighted loss using a separate recurrence. A certain-fault location is handled without division; a forged zero-width risk interval is rejected.

### Core Shor terminal finite-risk budget gate

Admit only a verified terminal plan whose exact finite declared-model infidelity upper bound is at most the budget. Distinguish a lower bound above the budget from an unresolved interval. No hardware risk or execution is claimed.

### Independent Shor finite-risk gate decision replay

Bind the original terminal plan, complete single-fault evidence and finite-risk proof to the declared budget. Independently replay both rational cap comparisons; reject admission minted from an unresolved interval.

### Literal conventional Shor coherent source and transparent simplification

Reconstruct the conventional MF logical recovery from [arXiv:2612.31381v1, Listings 1, 3 and 4](https://arxiv.org/html/2612.31381v1). Preserve the archived reverse parity pass and declare eight preparation fault locations. Literal source gives 1455 modeled single-fault patterns; explicitly canceling adjacent H layers gives 1437. These source-derived populations are not assumed to reproduce the paper's separately modeled 1416-pattern audit.

### Exact conventional Shor source-level coherent fault audit

Independently reconstruct the logical source and simulate exact Bell amplitudes with fresh ancilla preparation faults. Literal 1455-pattern source: 442 nonunit logical Bell fidelities, coefficient 8306/315. Simplified 1437-pattern source: 428 failures, coefficient 6836/315. Both correct all 28 external cases. Neither population is the paper's reported 1416-pattern audit; source and noise-model differences remain explicit.

### Independent two-logical-branch conventional Shor audit

Reconstruct separate logical basis input paths rather than using the reference-register producer, verify full Choi overlap, all source-operation faults and coefficients. Both literal and simplified variant results reproduce exactly. Changed counts are rejected.

### Matched conventional versus decode-first coherent recovery comparison

Require both exact complete external-error audits and independently replayed internal source-operation fault populations. Under the same declared uniform-per-location Pauli fault model, simplified conventional coefficient 6836/315 versus decode-first 856/105 gives exact relative first-order decrease 1067/1709. Source CCX and allocated qubits decrease 12→4 and 17→9. This is a source-model comparison, not a physical architecture or repeated-round claim.

### Independent matched Shor recovery-order comparison replay

Independently replay both source models and derive the relative coefficient decrease as 1−A_decode/A_conventional. Reject altered source assumptions and ratio values; no claim of reproducing the paper's distinct internal-fault experiment.

### Matched finite coherent Shor risk comparison beyond first order

Convert each independently checked coefficient and actual source location count to an exact finite independent-location risk interval. At uniform p=1/1000, the 15-location decode-first upper bound is strictly below the 79-location simplified conventional lower bound even allowing arbitrary multi-fault loss. At p=1 the intervals overlap. No physical noise or hardware result is inferred.

### Independent finite coherent recovery-order risk replay

Reconstruct zero/single/multiple fault probabilities and weighted loss from each source operation's verified response, rather than the aggregated coefficient formula. Confirm only strict disjoint-interval ordering, and reject forged reversal.

### Complete exact coherent Shor distinct-location double-fault audit

Enumerate 105 pairs of distinct recovery operations and 63729 Pauli-product combinations with exact Gaussian-integer Bell amplitudes. 42726 patterns have nonunit logical fidelity; sum of pair conditional infidelities is 109618/1575. Each pair includes a digest of all indexed overlaps. These raw counts are not physical probabilities.

### Independent exact logical-branch double-fault replay

Reconstruct the circuit, propagate two logical basis input paths separately, and verify every indexed Choi overlap digest plus exact location-pair aggregates. Reproduce 42726 and 109618/1575 independently; reject changed per-pair digest.

### Exact finite Shor logical risk refined by complete two-location evidence

Integrate every exact two-location conditional response with heterogeneous independent operation probabilities. Only three-or-more-fault probability remains an unknown-loss interval. At 0.001 uniform location probability the prior unresolved infidelity budget 0.0081 is rigorously exceeded, with refined upper below 0.00811. Two possibly faulty locations give an exact point.

### Independent second-order risk recurrence

Replay complete pair event weights and propagate zero, one, two and at-least-three event masses, with weighted double loss accumulated from prior exactly-one states. Handles even a certain-fault location; reject forged loss and preserve no-hardware scope.

### Core terminal recovery second-order risk gate refinement

Refine a verified first-order cap decision using all admitted two-location fault responses. Require a nested exact interval; the previously unresolved 0.0081 cap at p=0.001 is now rigorously exceeded. No hardware operation is performed.

### Independent core second-order risk gate replay

Replay the original decision, complete double-fault budget and refined zero/one/two-event envelope. Independently classify the exact cap, rejecting fabricated admission and incomplete double-fault populations.

### Exact finite independent-preparation Walsh obstruction

Inspired by [arXiv:2612.46624v1, Section 2](https://arxiv.org/html/2612.46624v1), compute complete vector-valued Gaussian-rational Walsh spectra and orthogonal projection to a declared degree cap. Parseval yields the exact relaxed uniform mean-squared Euclidean response error. Independent additive degree-one inputs cannot realize XOR ±1 exactly; optimal squared error 1. AND 0/1 has squared error 1/16. No specific physical device or trace-distance realization claim.

### Independent inverse Walsh obstruction replay

Reconstruct all target words from the complete claimed spectrum, evaluate only admitted-degree coefficients, and recompute exact residual error independently from coefficient energy. A missing three-bit parity under degree two remains obstructed. Altered missing masks are rejected.

### Exact common affine code rank and all-parity resource bound

Reconstruct the affine column span with exact rational orthogonalization, then evaluate each parity's optimal normalized uniform response error through its Walsh projection. Independent three-bit coordinates give rank 4, mean all-parity error 1/2, while universal exact affine responses require at least 7 coordinates, agreeing with [arXiv:2612.46624v1, Lemma 2](https://arxiv.org/html/2612.46624v1). A complete nonconstant parity code attains the response-space dimension lower bound without a device-realization claim.

### Independent affine design rank and all-parity residual replay

Recompute complex design rank by row elimination, check the supplied orthogonal span exactly, then derive per-parity residuals from direct signed projections. The trace-rank identity proves the dimension lower bound. Corrupted orthogonal features are rejected.

### Finite independent Fock preparation passive-unitary number obstruction

Specialize the quantum-classical cumulant transfer in [arXiv:2612.46624v1, Section 3](https://arxiv.org/html/2612.46624v1) to zero-mean deterministic Fock preparations and number expectation. Verify exact rational mode unitarity and total photon cutoff, derive each output number expectation and Boolean face defect, and use bounded number observable to certify trace-distance lower bounds. For independent single-rail XOR with total cutoff 2, face mean trace distance is at least 1/4. This does not constrain postselected or nonlinear decoding.

### Independent passive Fock number-obstruction replay

Use exact column unitarity and independent local number contributions instead of full occupation propagation, enumerate all photon cutoffs and reconstruct all Boolean faces. Trace-distance transfer uses the verified cutoff and bounded number observable. A forged cutoff is rejected.

### Finite passive fourth-number-cumulant obstruction beyond means

For independent number-diagonal modes derive additive K=E[n(n−1)]−2E[n]^2 under |S|^4. Verify exact distributions, passive unitarity, cutoff and trace-distance transfer using bounded number and factorial-moment observables, inspired by [arXiv:2612.46624v1, Section 3](https://arxiv.org/html/2612.46624v1). Binomial-like target number populations both have mean 2 but K −2 versus −6; independent two-input XOR with cutoff 8 gives network-independent face mean trace-distance lower bound 1/28 under common-mean condition. Number statistics alone do not assert target-state coherence or hardware realization.

### Independent fourth number-cumulant replay by moment expansion

Reconstruct output factorial moment from same-mode and cross-mode terms, then derive K rather than directly transforming it. Enumerate all photon support totals, verify column unitarity and independent word/face lower bounds, including common-mean 1/28 fixture. Reject altered factorial moment.

### Core passive linear recovery trace-distance obstruction gate

Use independently replayed number-cumulant evidence to rule out a target under a required per-word trace-distance tolerance, distinguishing all passive networks with the declared independent preparation from the specific supplied network. A weak lower bound returns inconclusive, never successful physical realization.

### Independent passive linear obstruction gate replay

Independently replay number and factorial-moment evidence and compare exact per-word tolerance with the network-independent and fixed-network lower bounds. Reject altered exclusion or any claim of physical admission.

### Exact finite BPX positive-spectrum bracket by congruence

Reconstruct the dimensionless finite-difference Laplacian K and recursively interpolated BPX R from [arXiv:2612.45847v1, Eqs. 6–9](https://arxiv.org/html/2612.45847v1). Since the positive multilevel Gram spectrum equals the spectrum of K^(1/2)RK^(1/2), exact PSD of R−lK^-1 and uK^-1−R proves a finite spectral bracket without irrational square roots. At d=1,L=2 certify [2,4], condition upper 2 and multilevel nullity 1.

### Independent BPX grid and exact congruence replay

Build closed tensor hat functions directly instead of recursive interpolation. Verify exact Laplacian positive-definite factor, K inverse multiplication and PSD congruence certificates. Reject corrupted inverse. Positive spectrum and multilevel nullspace ranks remain explicit.

### Automatic exact dyadic BPX spectral bracket search

Seed with conservative rational bounds and independently prove their PSD congruences, then tighten each endpoint by bounded exact dyadic PSD trials. Keep only verified feasible endpoints under a search cap. One-dimensional two-level example tightens to [2,4]. No claim of globally optimum grid endpoints or physical circuit execution.

### Independent dyadic BPX search admission replay

Verify the seed and final complete grid and congruence proofs, check nested dyadic endpoints and bounded PSD telemetry. Do not treat the search trace itself as independently replayed. Reject altered cap count.

### Exact BPX versus direct Poisson condition comparison

Use constant and checkerboard Rayleigh witnesses from the exact finite Laplacian to lower-bound its direct condition, and compare with the independently admitted BPX positive-spectrum upper bound. On seven fine nodes the direct lower bound 13 is strictly above the BPX upper. This proves conditioning improvement only, not query or hardware speedup.

### Independent boundary-edge Rayleigh comparison replay

Derive direct Rayleigh values from grid boundary counts rather than matrix products, replay finite BPX bracket, and verify the strict condition separation. A fabricated direct bound fails.

### Exact finite BPX commuting gradient and normalization proof

Verify Eq.10 of [arXiv:2612.45847v1](https://arxiv.org/html/2612.45847v1) componentwise for all levels, grid edges, and coarse nodes. Construct exact rational scaled row Gram using r^(2−d) despite potentially irrational G scaling. Independently certify the proposed normalization squared 4dL via PSD of its identity slack. A two-dimensional two-level example verifies all 240 entries and bound 16.

### Independent recursive BPX gradient and row-Gram replay

Reconstruct explicit zero-boundary recursive interpolation and coarse transfer independently of the closed hat formula, verify level coefficient digests and scaled row Gram, and replay normalization PSD. Odd spatial dimension uses exact squared scaling, not rounded square roots.

### Exact finite BPX minimum-norm multilevel solution

Solve the verified dimensionless fine-grid equation and R dual exactly. Store level coefficients without irrational square roots and attach exact squared scales; reconstructed y lies in range(S†) and synthesizes u, proving minimum norm by orthogonal nullspace decomposition. This is a classical finite reference, not quantum state preparation.

### Independent minimum-norm BPX coefficient replay

Reconstruct recursive interpolation, verify both exact K and R residuals, each multilevel coefficient and synthesis. Check coefficient norm by the independent dual inner-product identity. Complex RHS and altered coefficient controls pass.

### Core finite BPX oracle planning artifact

Bind exact finite conditioning, commuting gradient normalization and minimum-norm coefficient reference to the published abstract BPX oracle ledger. Derive exact reciprocal normalized gap proxies for gradient-factor versus Gram routes. No QSVT phases, actual queries, physical state or hardware execution are claimed.

### Independent core BPX planning artifact replay

Replay all finite spectrum, gradient and coefficient evidence, independently derive normalized gaps from the admitted lower eigenvalue and upper squared normalization, and bind source-level resource identity. Reject fabricated gap values.

### Explicit movable color-code two-phase routing tree

Following [arXiv:2612.45424v1, Section III-D](https://arxiv.org/html/2612.45424v1), support auxiliary outside the control-target path via a common suffix occupied in both phases. Enforce no same-phase collisions, reserve all initial data patches throughout, and move only the endpoint measured second. Publish final logical placement; no physical logical-channel proof is implied.

### Independent movable routing tree occupancy replay

Verify the union by tree edge/vertex cardinality and branch degree, independently reconstruct phase occupation and second-measured endpoint relocation. Reject forged logical placement. The proof is conditional on declared graph compatibility.

### Explicit parity-compatible routing graph for movable color-code scheduling

Extend complete tree, layer and program search with a complete declared per-edge XX/ZZ capability map. Control-side ZZ and target-side XX routes are separately enumerated, and a shared extension requires both. Default absence explicitly retains the paper's both-compatible graph assumption. Independent menu/occupancy replay respects declared capabilities; incompatible extension is rejected before optimization.

### Complete bounded movable color-code tree menu

Enumerate all capped simple paths from both data roots to every free shared auxiliary, admit only valid common-suffix routing trees, and expose both phase orientations with permitted second-endpoint movement. All path, pair and candidate caps are explicit; incomplete enumeration withholds a complete-menu certificate.

### Independent breadth-first movable tree menu replay

Re-enumerate root paths breadth-first and admit union trees by edge/vertex cardinality, independently reconstruct the complete canonical candidate population and exact counters. Reject omitted candidates or cap violations.

### Complete bounded maximal movable color-code layer

Use all independently replayed candidate trees for a logical layer, selecting disjoint phase occupancies to maximize scheduled gates, then minimize total tree edges. Exact branch-bound search proves only complete optimum; cap returns an admitted incumbent without optimality. A shared two-phase bottleneck fixture admits one of two gates.

### Independent set-based maximal movable layer search replay

Replay all candidate menus and the incumbent occupancy, then search in logical gate order and opposite skip order with sets rather than bit masks. Require exact maximum cardinality, minimum tree-edge cost and deterministic tie. Incomplete replay withholds global optimality.

### Complete bounded movable color-code program minimum-depth search

Explore placement and completed-operation states breadth first, respecting declared dependencies and per-logical-qubit order. Enumerate complete ready-gate tree menus and all compatible nonempty subsets with movement alternatives, charging state/menu/transition caps. A relocation-enabled two-gate program routes in two layers while fixed placement is infeasible within the same route cap.

### Independent movable program minimum-depth replay

Verify every declared layer from the actual preceding moved placement and gate dependencies. Exhaust strictly shorter reachable frontiers using set-based occupancy, or all reachable states for infeasibility. Altered depth or movement policy is rejected. This is finite declared-graph scheduling, not physical channel evidence.

### Core movable color-code program time and patch resource artifact

Bind exact minimum routed depth and successive logical placements to declared two-phase durations, nonoverlapped classical movement commit latency, and actual resident-plus-route patch occupancy. Enforce a declared witness time cap; do not infer physical timing or minimum total time.

### Independent core movable timing and patch ledger replay

Reconstruct phase occupation from the actual gate paths and resident data patches; replay movement commit and resulting placement timing, then verify the artifact digest and declared cap. Skipping the classical movement commit is rejected.

### Exact two-round scalar composition obstruction

Motivated by the terminal-only recovery distinction in [arXiv:2612.31381v1, Section III.5](https://arxiv.org/html/2612.31381v1), construct three logical Z-channel compositions with equal isolated one-round entanglement infidelity 1% and unchanged computational-basis populations. Two same-sign coherent rotations have 3.96% infidelity, opposite signs 0%, and two independent stochastic Z channels 1.98%, flipping a 3% budget decision. A single terminal scalar does not certify repeated encoded fault tolerance.

### Independent Pauli-transfer trace replay of two-round composition obstruction

Derive two-round entanglement fidelity from the Bloch rotation trace and squared transverse contraction, independently reproducing the three exact risk values and divergent budget decisions. Reject forged cap conclusions; no actual device composition is asserted.

### Exact declared multi-round logical Z composition risk

Withhold scalar-only repeated-round inference. For explicitly declared common-angle coherent signs, compute the exact accumulated Bloch rotation with Chebyshev recurrence; for independent heterogeneous stochastic Z probabilities, multiply contractions. Report exact budget decision only for the declared logical model, never hardware or repeated encoded fault tolerance.

### Independent symbolic rotation and odd-parity recurrence replay

Multiply complex rotations with a symbolic common sine factor and verify its exact norm; independently propagate stochastic odd-error parity. Reproduce five-round coherent and heterogeneous stochastic cases and reject scalar-only promotion.

### Declared per-edge parity risk union-bound ledger

Require exactly one bounded event upper probability per undirected edge and parity type. Charge control-side ZZ and target-side XX along actual route paths; shared tree extensions incur both distinct events. Sum using Boole's union bound, without assuming independence or claiming measured physical risk.

### Exact minimum declared-time movable color-code program

Replace minimum-depth-only objective with bounded Dijkstra over completed operations and placement, charging declared two-phase costs plus nonoverlapped move commit. Complete candidate transitions prove a finite minimum time of 16 ticks on the relocation fixture by avoiding optional final move; 15 ticks is infeasible under the same cap. No physical timing claim.

### Independent acyclic dynamic programming replay of weighted route

Replay the declared timetable and movement-aware route, then process states by completed operation count, retaining least resource-time label per placement. Exhaust all strictly cheaper states to independently certify the minimum declared time or full-cap infeasibility.

### Enforce actual resident plus phase-patch capacity in weighted movable search

Add an optional declared patch cap to every weighted search transition and independent dynamic-programming replay, counting all resident logical patches and routed phase vertices exactly. The relocation fixture remains feasible at cap five but is infeasible at cap four under the same bounded route/time model. Do not infer physical patch compatibility from the arithmetic cap.

### Risk-constrained movable time optimization with separate state labels

Extend weighted Dijkstra and independent acyclic DP to retain cumulative declared union-risk units in placement/completion state keys; a cheaper but higher-risk label cannot erase a safer alternative. Charge actual parity paths, enforce the full-program risk cap, and independently verify ledger totals. A fixture selects a two-unit path instead of a twenty-unit alternative; cap one withholds feasible routing. Risk values are caller-supplied event upper bounds, not measured hardware probabilities.

### Core minimum declared-time movable route planning artifact

Bind independently verified weighted route optimum, exact logical placement changes, phase patch union and movement commit ticks into a core planning artifact. Relocation fixture achieves 16 declared ticks, with move commit only where required. No physical time or hardware execution is established.

### Independent core minimum-time route patch ledger replay

Reconstruct resident and phase patch occupation and exact move commits directly from verified weighted route, bind artifact identity and minimum declared time, and reject altered patch occupancy.

### Core risk-time route artifact exposes verified parity event upper bounds

Bind each layer's replayed union risk units and the declared full-program risk upper numerator and denominator alongside patch/time resource evidence. Altered risk totals are rejected; no actual hardware risk measurement is claimed.

### Complete finite movable patch/time Pareto frontier

Evaluate and independently replay exact weighted routing at every declared patch cap, keeping only strict time decreases over increasing capacity. Unknown row or menu cap withholds a complete frontier. On the relocation fixture cap four is infeasible, caps five through seven admit 16 ticks, so five patches is the nondominated declared point.

### Independent pairwise movable resource/time frontier replay

Independently validate every cap's time or infeasibility certificate and filter complete population by pairwise Pareto dominance. Reject a dominated point or missing row. No physical time or patch hardware claim.

### Exact finite dynamic-loop joint deadline and SWAP budget distribution

Extend the declared stationary layout repair model motivated by [DynaMAP arXiv:2612.46248v1](https://arxiv.org/html/2612.46248v1) beyond expected costs. Propagate state/cost probability until finite iteration and SWAP caps, separating successful exits, over-budget mass and unfinished mass. Geometric fixture has 3/4 joint success under two-SWAP cap and 1/4 overflow. This is a declared model, not device probability.

### Independent cost-indexed grouped dynamic-loop deadline replay

Reconstruct grouped probability kernel and cost-indexed state vectors independently from state-cost maps, retain raw outcome accounting, and verify every ordered exit histogram and disjoint probability mass. Forged histogram values are rejected.

### Exact finite deadline-aware dynamic mapping policy search

Compare the complete deterministic stationary repair policy menu on joint exit-by-iteration-and-SWAP-cap probability, rather than expected SWAPs alone. Preserve outcome disposition, validate every materialized repair, and reserve worst-case transition work. The locally free nonterminating policy loses to a two-repair successful route.

### Independent complete finite deadline policy census

Re-enumerate the product recursively in reverse slot order, independently replay every policy's finite probability distribution, and verify selected maximum success and overflow tie. Reject forged selected probability or incomplete census.

### Exact finite-scenario robust deadline mapping policy

Retain one common routing policy across a complete declared stationary probability scenario menu. Optimize worst-case exact joint deadline/SWAP success, then uniform mean scenario success. The two-scenario fixture chooses a balanced 1/2-success mapping over a fragile mapping with worst-case zero. No continuous uncertainty or device calibration guarantee.

### Independent common-policy maximin deadline replay

Replay each full scenario policy census and recompute each common policy column's worst and mean success, verify the maximin choice and finite scenario scope. Reject fabricated worst-case probability.

### Core finite-scenario robust dynamic mapping deadline artifact

Bind one verified common stationary mapping repair policy to exact worst-scenario joint finite deadline/SWAP success. Expose target met versus exact declared-menu target unmet, including actual repair choices. Never assert actual compiler execution or continuous robust calibration.

### Independent robust dynamic loop planning artifact replay

Replay the complete scenario optimization, reconstruct the selected logical outcome repairs and bind the exact worst-scenario target decision. Reject altered repairs or claims of actual execution.

### Exact finite-horizon adaptive dynamic mapping deadline policy

Use finite remaining iteration and SWAP budget as Bellman state, select among precompiled repair alternatives after the observed declared outcome, and maximize joint on-time/within-budget probability. Verify every physical repair and preserve continue/exit semantics. A mixed-arrival fixture reaches 3/4 adaptive success versus the exact best stationary policy's 1/2. No runtime recompilation or device probabilities asserted.

### Independent Bellman optimum certificate replay

Verify zero-horizon boundary, all physical repair paths, each selected action's value against every alternative, exact weighted outcome values and initial population success. The finite table proves optimum without re-running policy selection; altered value rejected.

### Core precompiled adaptive deadline repair lookup

Materialize only reachable remaining-time/SWAP/layout states from the verified Bellman policy, including every declared outcome even at zero probability. Mark explicit insufficient-budget or iteration-deadline stops; expose selected repair identity and next lookup state, with no physical execution.

### Independent adaptive lookup closure replay

Traverse declared outcome closure with an independent stack, verify each selected Bellman action and stop/continue semantics, exact reachable population and artifact digest. Reject omitted decision rows.

### Exact compact finite Fermi-polaron LLP Hamiltonian MPO

Implement the low-rank recoil and constant contact scattering construction of [arXiv:2612.46106v1, Eq. 3 and Appendix A](https://arxiv.org/html/2612.46106v1) as sparse exact rational local transition tensors. Two-dimensional models use six virtual channels independent of mode count. Include scalar energy offset and both Jordan-Wigner transfer modes; do not conflate operator bond dimension with state entanglement.

### Independent sparse LLP virtual-transition proof

Check the complete allowed virtual topology, identity/parity carry operators, each onsite term, and every unordered density and fermion-transfer pair coefficient against the exact LLP formula. This proves the finite operator representation without a dense statevector and rejects altered transfer amplitudes.

### Complete finite Fock-matrix audit of compact LLP MPO

For bounded modes contract every virtual matrix element exactly and compare with direct recoil energy, onsite populations, and signed single-fermion transfers. Three modes verify all 64 matrix elements and 12 off-diagonal transfers; exact digest and trace preserve evidence without claiming state simulation or experimental reproduction.

### Independent reverse LLP MPO and fermionic operator replay

Reconstruct direct Hamiltonian action by annihilating and creating fermions with explicit lower-site parity, then contract virtual MPO indices from the right boundary. Independently reproduce complete exact matrix digest, trace and nonzero transfer count.

### Compact exact finite Fröhlich LLP bosonic MPO

Implement Appendix A of [arXiv:2612.46106v1](https://arxiv.org/html/2612.46106v1) with d recoil plus two boundary channels and complex local phonon vertices. Use exact unnormalized Fock basis with factorial metric, so raising/lowering amplitudes are rational without approximated square roots. Explicit local occupation caps are separate from state entanglement. Two dimensions use four virtual channels.

### Independent Fröhlich virtual-channel and factorial-metric replay

Verify complete local topology, exact complex conjugate ladder vertices, onsite recoil and cross-mode recoil coefficient, plus every local factorial metric. Reject a corrupted bosonic basis metric. No approximate oscillator amplitudes or state-entanglement claim.

### Complete finite weighted bosonic Fock matrix audit

Contract every bounded Fröhlich MPO element and compare with direct recoil/phonon/complex ladder action in unnormalized coordinates. Verify physical Hermiticity with exact factorial metric G through GH=H†G, rather than checking an incorrect ordinary-symmetric coordinate matrix. The two-mode truncated example audits all 144 elements.

### Independent weighted Fock matrix replay

Reconstruct sparse complex ladder-action columns with mixed-radix occupation indexing and contract the finite MPO from its right boundary. Verify each exact entry, the factorial-metric adjoint relation, trace, nonzero census and ordered digest independently; reject altered certificates. This validates a bounded projected operator, not an MPS state bond bound or physical quantum execution.

### Exact contiguous-cut operator Schmidt ranks

Reshape the independently audited finite Fröhlich Hamiltonian by left and right input-output mode pairs, then eliminate over exact Gaussian rationals. The resulting rank is invariant under the local coordinate metric rescaling and certifies the minimum exact operator Schmidt rank at each cut, not the ground-state entanglement or MPS bond size. Orthogonal recoil yields rank two, while the example with nonzero momentum overlap has rank three, both below the constructed spatial-dimension-plus-two MPO bound.

### Independent operator cut rank replay

Contract the audited MPO independently and use fraction-free column-basis elimination instead of normalized row elimination. Recompute every cut's rank and greedily independent columns, withholding if exact integer limits are exceeded. Reject altered maxima and rank data.

### Rank-aware operator resource planning

Independently verify the exact operator cut census, count the actual boundary-trimmed sparse entries and dense local operator scalar slots, and separate these concrete resources from the hypothetical rank-optimal dense slot count. A resource cap that admits the mathematical ranks but excludes the constructed MPO explicitly withholds pending materialized exact compression. The two-mode example requires 72 dense scalar slots as constructed and 36 in a hypothetical rank-two representation. No MPS state memory or physical QPU cost is inferred.

### Independent resource admission replay

Recompute actual boundary-trimmed sparse entries and positive virtual dimensions for all sites independently from the resource compiler, verify rank-optimal hypothetical scalar slots and fail-closed admission decision, and bind the census to the exact request and rank proof. A forged claim of materialized compressed admission is rejected.

### Materialized exact rank-optimal finite operator tensor train

Use sequential Gaussian-rational column-basis factorizations of the interleaved occupation operator tensor. Materialize sparse local matrix elements at every certified positive bond rank instead of merely estimating hypothetical storage. The orthogonal-recoil example now constructs rank-two factors occupying 36 dense scalar slots rather than 72. A 35-slot cap withholds. This is exact finite operator compression, not a ground-state MPS approximation.

### Independent replay of materialized compressed factors

Verify every sparse occupation-coordinate entry, exact rank profile, dense and sparse budgets, and contract all finite input-output coordinates in reverse virtual order. Compare the ordered digest to the independently audited original finite Hamiltonian. A modified factor coefficient fails replay.

### Verified concrete operator selection

Prefer the original independently audited MPO when its concrete resource census fits. Otherwise attempt actual exact rank compression and independently replay all matrix entries before admitting compressed tensors under the declared bond and scalar/sparse caps. In the orthogonal recoil example a rank-two, 36-scalar materialization is admitted where the original requires 72 slots; 35 slots withholds. No hypothetical compression is executed.

### Independent selected operator artifact replay

Verify original resource admission, mandatory compression attempt when eligible, all materialized compressed factors and declared caps, final selection and request-bound digest. Missing compression cannot produce compressed admission. A withheld selection is not a global infeasibility claim.

### Dependency-driven distributed Bell demand timing

Source: Kale et al., arXiv:2612.47008v1 (29 Dec 2026; Sec. III-C, https://arxiv.org/html/2612.47008v1). Replace nominal fixed request timing with a finite event ledger: per-data-qubit operation dependencies, FIFO communication acquisition, exclusive channel occupancy through remote completion, single-use declared pair eligibility windows, and causal postponement of dependent gates. Independent channels continue during entanglement wait. The example includes an expired pair, delayed remote request, and a nine-tick completion; insufficient horizon withholds. Supply is explicitly declared, not a stochastic network prediction.

### Independent distributed demand timing replay

Reconstruct per-data-qubit readiness, sort remote requests by actual readiness and stable gate order, independently determine exclusive channel acquisition and earliest eligible one-use pair, and recompute event-work and timing census. Reject an altered or reused pair and early execution. This is validation of a declared trace, not simulated physical network performance.

### Match causal remote demand to staged Bell outcome fidelity

Match every remote gate's actual start tick, request identity, channel and consumed pair against the staged DEJMPS event replay and exact ideal modeled Bell-diagonal outcome, with no unserved or extra consume events. Compute exact per-pair threshold decisions, minimum and mean fidelity; do not treat fidelity as independent gate-success probability. A 3/4 modeled pair fails the 4/5 threshold and a different request identity withholds. The adapter verifies consumption, not a unique complete stochastic supply history or measured physical fidelity.

### Independent consumed-pair fidelity threshold replay

Independently join each staged consume request to its unique causal remote timing record, recalculate the exact minimum, arithmetic mean and threshold status using a common-denominator sum, and reject omitted events, incorrect gate/pair identity or a forged fidelity admission. Reuses the explicitly defined staged event and conditional Bell-state model, not empirical hardware evidence.
