/**
 * THE ATLAS — the deliverable of roadmap #7.
 *
 * One row per scheduling problem class, annotated with:
 *   classical status | quantum upper bound | quantum lower barrier | verdict
 *
 * Verdicts answer exactly two questions:
 *   - "哪些永远不可加速"  -> P-EXACT / CONDITIONAL-WALL / QUERY-WALL / INFO-WALL
 *     (each with the precise sense in which "永远" holds: trivially,
 *      conditionally on NP ⊄ BQP, in the black-box model, or
 *      information-theoretically — walls are model-relative and say so)
 *   - "哪些只等硬件"      -> HW-WAIT (certified speedup, waiting on logical qubits)
 *
 * The genealogy family enrolls far-future claims under the same discipline:
 * manifestos become verdicts, each with certificates and costs —
 *   - postselect-sort / retrocausal-cache carry this repo's exp6 machine
 *     certificates (depreciation ledger, withdrawal clause);
 *   - bell-money-exclusivity / quantum-binding carry cross-prototype
 *     certificates from quantum-mech (MECHANISM-SETTLED: physics, not search
 *     speed);
 *   - vacuum-execution / readout-tariff / dtc-clock / dsic-noether /
 *     choice-primitive enroll MECHANISM-SETTLED verdicts carried by
 *     cross-prototype certificates.
 *
 * Every claim carries a certificate; check.ts re-runs the machine ones.
 */
import type { AtlasEntry } from "./types.js";

export const ATLAS: readonly AtlasEntry[] = [
  {
    id: "p2-cmax",
    problem: "P2||Cmax — two identical machines, minimize makespan",
    family: "parallel machines",
    classical: { cls: "NP-hard (weak)", note: "Partition ≤m P2||Cmax (GJ75); pseudo-polynomial DP and FPTAS exist" },
    quantumUpper: "exact Grover enumeration in O*(2^{n/2}); FPTAS unchanged",
    quantumLower: "black-box cap (2q+1)²/N; polynomial exact ⟹ NP ⊆ BQP",
    verdict: "CONDITIONAL-WALL",
    rationale:
      "The weakest wall in the atlas: hardness rides on number-theoretic structure (Partition), so approximation schemes survive, but an exact polynomial quantum solver still collapses NP into BQP.",
    certs: [
      { kind: "machine-reduction", ref: "src/reductions/partition.ts", note: "equivalence machine-checked on random + exhaustive sweeps" },
      { kind: "machine-fptas", ref: "src/reductions/fptas.ts", note: "(1+eps) ratio machine-verified against the exact DP" },
      { kind: "machine-bbbv", ref: "src/lower/bbbv.ts", note: "black-box exact search capped at quadratic" },
    ],
  },
  {
    id: "pm-cmax-strong",
    problem: "P||Cmax — identical machines, machine count part of the input",
    family: "parallel machines",
    classical: { cls: "NP-hard (strong)", note: "3-Partition ≤m P||Cmax (GJ75); no pseudo-poly algorithm, no FPTAS unless P=NP (GJ78)" },
    quantumUpper: "Grover enumeration O*(2^{n/2}); heuristics only beyond that",
    quantumLower: "same conditional wall, now robust to unary encoding",
    verdict: "CONDITIONAL-WALL",
    rationale:
      "The strong variant is the workhorse reduction target of scheduling hardness: the machine-checked identity map from 3-Partition carries the wall, and the unary-size meter shows why pseudo-polynomial escapes are closed.",
    certs: [
      { kind: "machine-reduction", ref: "src/reductions/threepartition.ts", note: "3-Partition ⟺ decision ≤ B under the promise; decoded schedules re-verified as partitions" },
      { kind: "citation", ref: "GJ75", note: "3-Partition strong NP-completeness" },
      { kind: "citation", ref: "GJ78", note: "strong NP-hardness excludes FPTAS unless P=NP" },
    ],
  },
  {
    id: "f2-cmax",
    problem: "F2||Cmax — two-machine flow shop",
    family: "flow shops",
    classical: { cls: "P", note: "Johnson's rule, O(n log n), exact (JOHNSON54)" },
    quantumUpper: "No improved quantum runtime is certified here",
    quantumLower: "No quantum runtime lower bound established by classical tractability",
    verdict: "P-EXACT",
    rationale:
      "The polynomial island that keeps the atlas honest: a strong exact classical baseline is mandatory; polynomial tractability does not exclude a quantum polynomial speedup. Johnson's order is verified optimal against all-permutation brute force.",
    certs: [
      { kind: "machine-reduction", ref: "src/reductions/johnson.ts", note: "Johnson's rule == brute-force optimum on random instances" },
      { kind: "citation", ref: "JOHNSON54", note: "the original paper" },
    ],
  },
  {
    id: "f3-cmax",
    problem: "F3||Cmax — three-machine flow shop (and beyond)",
    family: "flow shops",
    classical: { cls: "NP-hard (strong)", note: "Garey-Johnson-Sethi (GJS76)" },
    quantumUpper: "Grover enumeration; QAOA heuristics",
    quantumLower: "conditional wall (same class as P||Cmax)",
    verdict: "CONDITIONAL-WALL",
    rationale: "One extra machine moves the problem from Johnson's island to the strong-NP-hard mainland — the cliff is the atlas's sharpest complexity edge within a single family.",
    certs: [{ kind: "citation", ref: "GJS76", note: "strong NP-hardness of flowshop scheduling" }],
  },
  {
    id: "lsap",
    problem: "Linear sum assignment (the platform's linear track)",
    family: "assignment",
    classical: { cls: "P", note: "Hungarian algorithm O(n³) (KUHN55); the platform matched it point-for-point" },
    quantumUpper: "No quantum runtime improvement certified here",
    quantumLower: "No LSAP quantum lower bound follows from the ordered-search theorem",
    verdict: "P-EXACT",
    rationale:
      "The platform's own linear-vs-quantum parity (Hungarian cross-check) is the empirical face of this row: exact output parity is not a runtime lower bound; the two algorithms must be compared at matched evidence and cost.",
    certs: [
      { kind: "citation", ref: "KUHN55", note: "Hungarian method" },
      { kind: "cross-prototype", ref: "ds_extracted/ds", note: "quantum-multi-agent-platform: Hungarian parity track" },
    ],
  },
  {
    id: "bbbv-wall",
    problem: "Black-box exact optimization over the schedule space",
    family: "query complexity",
    classical: { cls: "exponential", note: "unique mark, uniform input: verified hit ≤ min(q,N)/N; output ≤ min(q+1,N)/N" },
    quantumUpper: "Grover O(√N) queries, optimal up to constant",
    quantumLower: "uniform-average output ≤ min(1,(2q+1)²/N) after q phase queries; some input obeys the cap",
    verdict: "QUERY-WALL",
    rationale:
      "For unique-mark unstructured search, the general weighted hybrid proof bounds the uniform average, not every mark. Finite asymmetric-circuit and symmetric Grover checks anchor the theorem; this does not cap all oracle problems. Walls are model-relative: the DP for P2||Cmax walks around it by reading the instance, which is exactly the black-box exemption.",
    certs: [
      { kind: "machine-bbbv", ref: "src/lower/bbbv.ts", note: "symmetric Grover grid; q=1 anchor 2/√N" },
      { kind: "machine-bbbv", ref: "src/lower/weighted-hybrid.ts", note: "weighted pointwise and aggregate arbitrary finite circuit check" },
      { kind: "machine-classical", ref: "src/lower/classical.ts", note: "verified-hit trees and final-guess output paths" },
      { kind: "citation", ref: "BBBV97", note: "unstructured unique-mark query model; not a general oracle speedup ceiling" },
    ],
  },
  {
    id: "random-oracle-simulation-boundary",
    problem: "Structured Boolean functions under uniformly random string queries",
    family: "query complexity",
    classical: { cls: "random-input simulation", note: "Childs-Gilani separate a specific composed function from a quadratic classical simulation overhead" },
    quantumUpper: "See the composed-function algorithm and input distribution in CG26",
    quantumLower: "Does not alter the unique-mark search lower bound",
    verdict: "OPEN",
    rationale: "A quadratic ceiling for unstructured search cannot be transferred to arbitrary oracle functions. The cited distributional result does not by itself certify a scheduling speedup, end-to-end runtime, or hardware advantage.",
    certs: [{ kind: "citation", ref: "CG26", note: "arXiv:2612.41299, random bitstring query model" }],
  },
  {
    id: "grover-exact-search",
    problem: "Exact schedule search by amplitude amplification",
    family: "quantum algorithms",
    classical: { cls: "2^n queries", note: "exhaustive evaluation" },
    quantumUpper: "O(2^{n/2}) oracle queries, success ≥ 0.99 at k* ≈ (π/4)√N — machine-verified",
    quantumLower: "Ω(√N) at fixed worst-case success for unique-mark phase queries",
    verdict: "HW-WAIT",
    rationale:
      "The certified speedup exists today in simulation (and on small QPUs), but at p-level circuit depths the fidelity wall arrives long before 2^{n/2} pays off: this row waits on logical qubits (see ft-qaoa's resource estimator for the hardware bill).",
    certs: [
      { kind: "machine-grover", ref: "src/upper/grover.ts", note: "closed form == exact simulation; k*/√N → π/4" },
      { kind: "machine-bbbv", ref: "src/lower/bbbv.ts", note: "symmetric Grover finite anchor; general lower bound from BBBV" },
    ],
  },
  {
    id: "dh-schedule-min",
    problem: "Dürr-Høyer minimum-schedule finding",
    family: "quantum algorithms",
    classical: { cls: "N evaluations", note: "exhaustive minimum" },
    quantumUpper: "O(√N) query upper bound for the cited bounded-error algorithm; finite heuristic and deadline policies separately checked",
    quantumLower: "Ω(√N) — minimum finding contains search (unique-min valuations)",
    verdict: "HW-WAIT",
    rationale:
      "Threshold search has a theorem-level quadratic query upper bound. The local heuristic is tested against a separate exact optimum, and a fixed-budget policy has a finite exact worst-rank/tie success law; neither simulation is runtime evidence.",
    certs: [
      { kind: "machine-grover", ref: "src/upper/dhmin.ts", note: "heuristic tested against independent referee, simulation reads distinct" },
      { kind: "machine-grover", ref: "src/upper/minimum-deadline.ts", note: "exact finite deadline law and frozen tie-profile minimax window" },
      { kind: "citation", ref: "DH96", note: "the algorithm" },
    ],
  },
  {
    id: "numerical-estimator-minimum",
    problem: "Approximate minimum from label-preserving numerical estimators",
    family: "quantum algorithms",
    classical: { cls: "estimator-access model", note: "Exact true objective not available to the algorithm; known 2/3 per-label accuracy" },
    quantumUpper: "2ε additive selection, O(√N) base queries at constant confidence (NE26)",
    quantumLower: "No uniform success >1/2 at additive error below 2ε under the promise alone (NE26)",
    verdict: "HW-WAIT",
    rationale: "The original theorem uses coherent filtering and reusable workspace. The local finite reference checks exact categorical tails, strict rank-cap progress and a frozen fresh-validation count, not the optimized theorem algorithm or a hardware speedup.",
    certs: [
      {kind:"citation",ref:"NE26",note:"arXiv:2611.26606v1, Corollary 2.3, Proposition 2.4, Lemmas 3.3 and 5.3"},
      {kind:"machine-grover",ref:"src/upper/numerical-estimator.ts",note:"exact finite fresh proposal/validation law, strict rank with ties and 2ε indistinguishability control"}
    ],
  },
  {
    id: "quantum-bb",
    problem: "Branch-and-bound with quantum minimum finding",
    family: "quantum algorithms",
    classical: { cls: "T nodes explored", note: "T = classical B&B tree size, exponential in the worst case" },
    quantumUpper: "O(√T · poly) — quadratic in the explored tree (MONT19)",
    quantumLower: "No universal quantum lower bound established by this upper bound",
    verdict: "HW-WAIT",
    rationale:
      "The generic quantum speedup for exact NP-hard scheduling practice: the cited algorithm gives a tree-size upper bound under its assumptions; the bound-function cost remains explicit.",
    certs: [{ kind: "citation", ref: "MONT19", note: "PRR 2, 013056 (2020)" }],
  },
  {
    id: "quantum-backtracking",
    problem: "Quantum walk speedup of backtracking",
    family: "quantum algorithms",
    classical: { cls: "T nodes", note: "constraint-driven exploration" },
    quantumUpper: "O(√T · poly(n)) (MONT18)",
    quantumLower: "No universal lower bound established here",
    verdict: "HW-WAIT",
    rationale: "Same story as branch-and-bound, for the constraint-satisfaction side of scheduling.",
    certs: [{ kind: "citation", ref: "MONT18", note: "Theory of Computing 14(15), 2018" }],
  },
  {
    id: "online-regret",
    problem: "Online scheduling under adversarial task streams",
    family: "online",
    classical: { cls: "information-theoretic", note: "Ω(√kT) adversarial regret; decisions can't see the future" },
    quantumUpper: "per-arrival query counts drop (O(n) → O(√n log n)); regret ledger UNCHANGED",
    quantumLower: "bit-identical decisions under adversarial streams — the wall is informational, not computational",
    verdict: "INFO-WALL",
    rationale:
      "Machine-checked in qram-sched: when the adversary controls arrivals, quantum search changes the price of each decision but not the decisions themselves; regret walls stand because the missing information never existed in the amplitude either.",
    certs: [
      { kind: "cross-prototype", ref: "qram-sched", note: "adversarial-stream decision buffers byte-identical, classical vs quantum argmax; v0.2.0 the KVV tight instances EXECUTED — three independent exact kernels agree to 1e-15 and reproduce Feige's a(n) table 1,3,13,67,411,2921,23633 with the additive constant 1−2/e; greedy exactly n/2 under both tie-breaks (n=8..128); the quantum read speedup 1.22×→6.20× on the tight stage with the ratio caps unmoved; the barbell k=2..4 negative holds; qRAM metered — insertion amortization breaks even at T≥1493 tasks at n_b=20. The 'KVV tight instance not reproduced' boundary is retired" },
    ],
  },
  {
    id: "online-matching",
    problem: "Online bipartite matching competitive ratio",
    family: "online",
    classical: { cls: "information-theoretic", note: "1−1/e cap for ranking; 1/2 for greedy" },
    quantumUpper: "per-arrival searches accelerate",
    quantumLower: "competitive ratio caps are distributional, untouched by search speed",
    verdict: "INFO-WALL",
    rationale: "qram-sched's exp5 verifies the caps; quantum search arrives after the information loss has already happened.",
    certs: [{ kind: "cross-prototype", ref: "qram-sched", note: "1−1/e and 1/2 caps machine-verified; v0.2.0 the KVV tight family itself EXECUTED (D_n/MonotoneG per Feige arXiv:1812.11774): three independent exact kernels agree to 1e-15, Feige's table and the 1−2/e additive constant reproduce, greedy is exactly n/2 under both tie-breaks, and the quantum read speedup 1.22×→6.20× on the tight stage leaves the ratio caps unmoved — the caps now stand on the adversarial family, the 'not reproduced' boundary is retired" }],
  },
  {
    id: "stoq-anneal",
    problem: "Stoquastic annealing scheduling (ZZ couplers of any sign + negative transverse driver)",
    family: "annealing",
    classical: { cls: "NP-hard", note: "diagonal ZZ part carries the hardness; sign-problem-free for quantum Monte Carlo heuristics" },
    quantumUpper: "annealing heuristics; no exponential advantage known",
    quantumLower: "ground-state VERIFICATION lands in StoqMA (BDOT08) — strictly weaker witness structure than QMA unless classes collapse",
    verdict: "VERIFICATION-GAP",
    rationale:
      "The D-Wave regime: whatever the coupler signs, ZZ + (−X) keeps the off-diagonal non-positive (machine-checked to be exactly −Γ), so the quantum witness buys no known verification power over classical MA-type proofs — the sign structure of roadmap #2 is the boundary.",
    certs: [
      { kind: "machine-stoq", ref: "src/witness/stoq.ts", note: "max off-diagonal = −Γ exactly, all J/h sign patterns" },
      { kind: "citation", ref: "BDOT08", note: "StoqMA and stoquastic LH" },
    ],
  },
  {
    id: "nonstoq-anneal",
    problem: "Non-stoquastic annealing (+κ XX drivers)",
    family: "annealing",
    // 2026-11-01 勘误：nonstoq exp5 的 64 位采样修复后 n=64/κ=1 负分量 ~74%
    //（旧 46-52% 出自 site≥32 int32 回绕的坏采样器）。
    classical: { cls: "NP-hard + simulation barrier", note: "sign structure blocks QMC-type classical sampling (measured: ~74% negative amplitudes at n=64)" },
    quantumUpper: "annealing with genuinely quantum drivers",
    quantumLower: "verification class rises to QMA-complete families (KKR06) — and the sign barrier cuts BOTH ways: it also blocks classical simulation of the quantum dynamics",
    verdict: "VERIFICATION-GAP",
    rationale:
      "The atlas's sharpest quantum-specific structure: +κ XX entries (machine-checked to be exactly +κ) lift the verification class AND erect the classical-simulation wall — nonstoq-anneal measured both faces of the same coin.",
    certs: [
      { kind: "machine-stoq", ref: "src/witness/stoq.ts", note: "dichotomy: +κ exact anchor vs −Γ" },
      { kind: "citation", ref: "KKR06", note: "2-local QMA-completeness covers XX terms" },
      { kind: "cross-prototype", ref: "nonstoq-anneal", note: "sign barrier at n=64 + de-signing irreducibility; v0.2.0 de-signing decider: bounded O(2^n) single-qubit basis-change decidability with exact formulas arbitrated by a dense Kronecker referee — the two-qubit uniform-field phase diagram (40 cells) splits 27 non-trivial YES / 5 vacuous-only / 6 certified NO (Lipschitz margins 0.024–0.335, relaxation infeasibility ⇒ global infeasibility at theorem grade) / 2 UNRESOLVED reported as gaps; the closed dichotomy: non-trivial de-signing exists iff κ ≤ Γ; an n=64 chain decided YES in 4.1 s on the formula path; global stoquasticity stays coNP-hard — cited (Ioannou et al. arXiv:2007.11964), never reproduced" },
    ],
  },
  {
    id: "lh-general",
    problem: "General local-Hamiltonian scheduling decision (unconstrained Ising + arbitrary drivers)",
    family: "verification",
    classical: { cls: "NP-hard (and QMA on the quantum side)", note: "NP witnesses verify bitstrings; quantum witnesses verify states" },
    quantumUpper: "QMA verifier accepts good witnesses with Born sampling (Hoeffding law, machine-checked)",
    quantumLower: "soundness holds against cheating states at the same sampling cost",
    verdict: "VERIFICATION-GAP",
    rationale:
      "What quantum buys here is not speed but scope: states no classical witness can represent become verifiable — at the price of statistical (sampling-based) verification. The exact trade is measured, not asserted.",
    certs: [
      { kind: "machine-witness", ref: "src/witness/verify.ts", note: "completeness/soundness coverage machine-verified" },
      { kind: "cross-prototype", ref: "qverify", note: "v0.2.0 the verification faces priced exactly: Werner-window four exact regimes — separable <=1/3, window (1/3,1/sqrt2], rigidity gap up to v*=(7+4sqrt2)/17, certified beyond — the Kaniewski bound machine-anchored with 2sqrt2*v*=beta* to machine zero; XEB wall Chernoff curve 28->5023 samples with an MC false-accept cross-check; shadow sigma^2=2.107 exact" },
      { kind: "citation", ref: "KKR06", note: "local Hamiltonian is QMA-complete" },
    ],
  },
  {
    id: "qaoa-heuristic",
    problem: "QAOA on scheduling instances",
    family: "heuristics",
    classical: { cls: "n/a", note: "empirical arena against strongest classical heuristics" },
    quantumUpper: "approximation quality; depth-monotone on logical qubits (platform: 5/5 exact hits on the NP-hard track at the benchmarked sizes)",
    quantumLower: "no complexity-class movement claimed, none demonstrated",
    verdict: "HEURISTIC",
    rationale:
      "The honest row: ft-qaoa verifies depth monotonicity in simulation (r_128 up to 0.9999), the platform verifies exact-hit rates on real benchmarks — as ENGINEERING claims, reproducible and sized, never as class collapses.",
    certs: [
      { kind: "cross-prototype", ref: "ft-qaoa", note: "logical-layer p=128 monotonicity + resource estimates; v0.2.0 the noise face executed with exact density-matrix re-pricing: monotonicity survives eps=1e-4 to p=32 (3/3), bends at eps>=1e-3, eps=1e-2 breakdown p*=8-12; readout 5% is rescale-only; Willow d=7 error sits on the eps=1e-3 grid => useful depth p~16-24 today, p=128 needs eps<~2e-4 => d~13; assumption-constants table with provenance gates — 7 anchored, 13 labeled, 0 drift; inherited depolarizeQubit defect convicted" },
      { kind: "cross-prototype", ref: "ds_extracted/ds", note: "platform benchmarks: NP-hard track 5/5 vs best classical 3/5 (v1.11 unified-accounting erratum — the earlier 0/5 was a half-ledger artifact; npm run bench reproduces)" },
    ],
  },
  {
    id: "np-in-bqp-conditional",
    problem: "The conditional wall itself: exact polynomial quantum algorithms for NP-hard scheduling",
    family: "meta",
    classical: { cls: "NP-complete chain", note: "3-SAT → ... → 3-Partition → P||Cmax (two machine-checked links at the tail)" },
    quantumUpper: "BQP membership for the NP-hard tracks is exactly the open question",
    quantumLower: "widely believed NP ⊄ BQP; oracle evidence exists (BBBV97 relative to oracles)",
    verdict: "CONDITIONAL-WALL",
    rationale:
      "The atlas's load-bearing conditional: every 'quantum cannot' above is either model-relative (black-box, information-theoretic) or rides on this single unproven separation. We state it as such — one conditional, visibly shared, no fake certainty.",
    certs: [
      { kind: "machine-reduction", ref: "src/reductions/threepartition.ts", note: "the tail of the chain, executable" },
      { kind: "citation", ref: "BBBV97", note: "oracle-relative separation evidence" },
    ],
  },
  {
    id: "postselect-sort",
    problem: "Postselected exact selection — 'the many-worlds sorter': read the marked schedule in O(1), conditional on postselection",
    family: "genealogy",
    classical: { cls: "no free postselection", note: "heralded readout costs 1/P_success = N/t expected queries — the classical random-search rate" },
    quantumUpper: "deterministic readout ON the postselected branch (fidelity 1.000000000000 with |x*> at t=1, machine-checked)",
    quantumLower: "the depreciation ledger: P_success = t/N exactly; the ledger never beats Grover-with-restart E* = min_k (k+1)/p_k at the same certain-answer standard, and the gap grows ~sqrt(N/t)",
    verdict: "CONDITIONAL-WALL",
    rationale:
      "PostBQP = PP (AAR04) is the class-level statement: postselection buys counting power and pays in branch weight. The executed ledger makes the exchange rate concrete on search: certainty in-branch, classical-random rates out-of-branch — power and depreciation are one entry in two columns.",
    certs: [
      { kind: "machine-postselect", ref: "src/genealogy/postselect.ts", note: "certainty-in-branch + depreciation ledger + counting-ratio readout, exact algebra" },
      { kind: "cross-prototype", ref: "postselect-sched", note: "restart-scheduling theorem layer: the ledger placed inside executed LSZ93 restart theory (no-beating by exhaustive enumeration, convex-combination identity, universal-doubling robustness, k=0-optimal threshold law at density (3-sqrt(2))/4, heralded-loss freeness accounting); v0.2.0 the tie face: the typed-refusal protocol at exact ties (half-binomial sum 2^(k-1) exact), 58 tie tables at d <= 64 verified both directions, the tied-menu plateau 14/14, and the c_k census at 40 certified digits with c_1 > c_2 > ... > c_6" },
      { kind: "cross-prototype", ref: "survivor-census", note: "survivor semantics on the WEIGHTED prior: the kept branch is the posterior over optima (BAY63's inverse step on branch amplitudes, integer-ratio referee; phases survive — coherent survivor, dephased posterior reading); the kill register itemized per universe, summing to 1-P exactly; waiting price E[T]=1/P with the exact (1-P)^k schedule vs the conservative bound; boundaries executable (P=0 refusal, unfunded optimum never returns, P=1 empty register); v0.2.0 S6 composition laws exact — chain rule P_AB = P_A*P_2 to 1.11e-16, staged kill registers disjoint with union deviation 0, the renewal E[T_AB] identity to 8.88e-16, amortized odds ADD; S7 phase census — ledger deviation exactly 0 across 9 encoding families, Fourier visibility 0.117851 two-path" },
      { kind: "cross-prototype", ref: "depreciation-ledger", note: "claim #17 as a build gate: the letter's seventeen claims rendered as a two-column book (number | cost), with a checker that rejects any row quoting numbers without booking costs" },
      { kind: "citation", ref: "AAR04", note: "PostBQP = PP" },
    ],
  },
  {
    id: "retrocausal-cache",
    problem: "Retrocausal cache — 'answers arrive before questions, hit rate 100%'",
    family: "genealogy",
    classical: { cls: "relativistic wall", note: "usable pre-arrival answers are superluminal signaling; excluded by no-signaling (GRW80)" },
    quantumUpper: "correlations are real: the joint state carries them (machine-checked; switch-sched exp3: joint yes, machine-side receiver 0/40)",
    quantumLower: "marginals exactly invariant under arbitrary local unitary AND CPTP maps (machine-checked to 1e-16); withdrawal requires the classical channel — latency floor distance/c",
    verdict: "INFO-WALL",
    rationale:
      "The wall is informational and relativistic, not computational: entanglement distributes correlation, never message. The certificate executes both halves — singlet correlations reach CHSH 2*sqrt(2) while both marginals stay exactly I/2 under any local measurement. The cache hits 100%; withdrawals need the classical channel, whose latency floor is the speed of light.",
    certs: [
      { kind: "machine-nosignal", ref: "src/genealogy/nosignal.ts", note: "marginal invariance under unitary + Stinespring CPTP; singlet anchors" },
      { kind: "cross-prototype", ref: "switch-sched", note: "exp3: order information lives only in the joint state — machine-side receiver 0/40" },
      { kind: "cross-prototype", ref: "retro-cache", note: "the tariff ledger: pre-arrival equivalence with a shared seed (TV = 0), the 256-strategy classical census capping CHSH at exactly 2 (CHSH69) vs the singlet's 2*sqrt(2) (TSIR80), and the priced withdrawal exchange rate (QBER two-path, reconciliation floor h2 per SHAN48, settings tariff); v0.2.0 BB84-grade bounded privacy amplification: the exact universal-2 census 15/255, Eve's information 1.510→0.182 at ε = ¼ with the gap to the 1−h₂ line equal to I_E exactly, the LHL vacuous at toy scale printed honestly, the full tap ABORTed; and the active-adversary census with settings mutation = strict tax" },
      { kind: "cross-prototype", ref: "nosignal-tariff", note: "the itemized schedule, one checker for the whole correspondence's correlators: 24-axis zero leakage under local unitary + CPTP (floor 2.3e-16), the order register's input-blind bit (1.7e-16), the HJW ensembles' unreadable commitment (pairwise TV = 0), and the withdrawal curve net(p) = (1-h2((1-p)/2))/2 executed as a full monotone schedule with exact anchors and h2 on two independent paths; v0.2.0 the T4 interior data→theorem: monotonicity's exact machine certificate (min gap 9.02e-4, widest enclosure 8.97e-22, Δ² bound 0.00181), the convexity/inflection face, and the SIC-POVM tetrahedral census floor unchanged at 1.11e-16" },
      { kind: "citation", ref: "GRW80", note: "no-signaling theorem" },
    ],
  },
  {
    id: "vacuum-execution",
    problem: "Vacuum execution — 'programs written into the ground state, the universe executes them'",
    family: "genealogy",
    classical: { cls: "not applicable", note: "no classical substrate stores a computation in a stationary state" },
    quantumUpper: "Feynman-Kitaev compilation: H_prop|Psi_hist> = 0 to ~1e-15 for random circuits; clock readout at step t hands back U_t...U_1|psi_in> with fidelity EXACTLY 1",
    quantumLower: "not a speedup claim — a mechanism law: the ground state IS the computation",
    verdict: "MECHANISM-SETTLED",
    rationale:
      "Settled POSITIVELY at theorem level by the sibling prototype vacuum-compiler (T1/T3): the deed certificate, the degeneracy accounting (bare 2^n, halved per checked qubit), witness semantics (accept => ground energy exactly 0, reject => lifted — the KKR06 proof system at toy scale), and exact conditional readout at EVERY clock step. Programs in ground states: physics, not prophecy. What this does NOT settle: reading the answer is not free — see readout-tariff.",
    certs: [
      { kind: "cross-prototype", ref: "vacuum-compiler", note: "T1/T3: deed ~1e-15, conditional fidelity exactly 1 at every t, accept/reject witness semantics; v0.2.0 the amplification census eps^k/(1-eps)^k exact on 5 pairs with honest resolution floors, the walk family sigma_E exactly 0.5 conserved with the MT floor pi, the DTC face boundary graduated with read-only citations — dtc-clock TC6/12/14/17 + route-price W-E — and a third-path exact tariff cross-check 5<9<43.02 at T=11 in BigInt" },
      { kind: "citation", ref: "FEY85", note: "the clock/Hamiltonian model of computation" },
      { kind: "citation", ref: "KSV02", note: "the history-state Hamiltonian (Ch. 14, Quantum NP)" },
    ],
  },
  {
    id: "readout-tariff",
    problem: "Readout tariff — 'the second law is a disclaimer clause, not a limit'",
    family: "genealogy",
    classical: { cls: "thermodynamic accounting", note: "reversible execution erases nothing; readout/erasure pays kT ln 2 per bit (LAND61)" },
    quantumUpper: "the clause itemized: storage in the ground state does no work, but every readout mode pays — static: (T+1)·log2(T+1) expected erasure bits; fuel tilt: buys delivery 0.143->0.399 with cargo EXACT (covariant-subspace law) at the price of a closing spectral gap; walk: peak delivery with coherent time-energy cost",
    quantumLower: "the vacuum never beats running the program: direct execution = T unitary gates, ZERO erasure",
    verdict: "MECHANISM-SETTLED",
    rationale:
      "The disclaimer clause has a tariff schedule, machine-computed in vacuum-compiler (T4). Zero-energy survives only scoped to closed-system storage; every look pays. The compiler's commodity is storage + attestation, not compute.",
    certs: [
      { kind: "cross-prototype", ref: "vacuum-compiler", note: "T4: three readout modes priced; expected erasure (T+1)log2(T+1) with MC cross-check; covariant-subspace law" },
      { kind: "citation", ref: "LAND61", note: "erasure costs kT ln 2 — the tariff's unit price" },
    ],
  },
  {
    id: "dtc-clock",
    problem: "Time crystals as the clock wall — zero-energy eternal beat",
    family: "genealogy",
    classical: { cls: "not applicable", note: "no classical analogue of driven Floquet eigenstate order" },
    quantumUpper:
      "model layer executed: an exact driven-echo family whose beat (F+ Z F = -Z exactly, pi-paired quasi-energies) advances a one-hot token once per subharmonic period, firing a universal reversible gate set with cargo fidelity 1 at every tick — and the tariff table legislated before the numbers: DTC-clocked Bennett machine 0 kT-ln2 units per run vs irreversible rival 9 (dtc-clock)",
    quantumLower: "the equilibrium half is a no-go (WO15); the driven half's costs are priced, not waived — zero net work in the closed model, every use metered",
    verdict: "MECHANISM-SETTLED",
    rationale:
      "Settled at the MODEL layer by dtc-clock (the stable-world / vacuum-compiler precedent: execute the mechanism exactly, price it on the same line). The two uncertified dossier cells are certified: C3 universality — the beat clocks a TOFFOLI/CNOT program (2x2 multiplier, 16/16, integer-exact cargo, cyclic self-reset); C4 energy accounting — zero net work on the ideal beat (TPM delta(W-0)), detuned beats pay W_0 = J(n-1)sin^2(2delta) exactly, and the fewest-units tariff winner is the DTC-clocked Bennett machine: the clock is overhead, not engine (D1-M4's pre-announcement, now with numbers). Boundaries: hardware instantiation NOT claimed (MI22 holds the hardware cells), noise/error correction unmodeled, off-orbit clock states censused not tamed (frontier fidelity 0.421, entanglement up to 1.000 bit). The WO15 tombstone ships in the same repo: equilibrium never beats; the only beat a static Hamiltonian offers is a spent two-eigenstate battery at the Bohr frequency (ERS17's autonomous-clock price).",
    certs: [
      { kind: "citation", ref: "MI22", note: "discrete time crystal on a quantum processor" },
      { kind: "cross-prototype", ref: "route-price", note: "D1: the route-and-price dossier — criteria, falsified milestones, and the Landauer-floor price lines re-derived by executable witnesses (k exact, ln2 by quadrature); v0.2.0 the independent zero-dependency cross-checks: the echo identity rebuilt inline to 2.22e-16, the own 11-gate multiplier 16/16, orbit flatness 2.66e-15, W_0 0.256552 vs the sibling's 0.2566, and the tariff 0 < 5 < 9 < 43.02 re-priced on the own netlist (D1-M3/D1-M4/D2-M4 receipted CERTIFIED-ELSEWHERE)" },
      { kind: "cross-prototype", ref: "dtc-clock", note: "the open core executed at the model layer: beat-keyed universal reversible computation (cargo exact), the legislated tariff table (0 < 5 < 9 < 43.02 units), zero-net-work and detuned-payment laws, the frontier census, and the WO15 tombstone — every number re-derived by the sibling's own witness battery on every suite run (the board and witness counts are machine-audited THERE by npm test, never quoted here); v0.20.0 TWO CONVICTIONS of previously-shipped claims, both machine-convicted by the new tests: (i) the TC13(ii)/TC18 echo-decay law |cos2d|^k had been verified TAUTOLOGICALLY (the v0.2.0 witness certified the formula against itself) and is FALSE — the true isolated-echo law is m(k) = (-1)^k cos(2k*delta) exactly (8.3e-15), and the geometric law is re-founded by TC46 as exact-in-expectation under per-period sign noise (exhaustive over all 2^k sequences, 3.6e-15), with route-price credited as the discovering sibling; (ii) zetaEM ADDED a spurious (1/2)N^-s tail term — the v0.19.0 'Phi1 = -4.547e-4 small but NONZERO' was that bug's artifact: Phi1 now bracketed +7.14e-8 within |Phi1| <= 5.58e-7 CONTAINING ZERO (fate open), kappa = -0.306852819, and the sigma1 transfer confirmed 5.8e-6 on an independent incremental-binomial road" },
    ],
  },
  {
    id: "bell-money-exclusivity",
    problem: "Entanglement-denominated settlement — Bell pairs as collateral: is exclusivity physical?",
    family: "genealogy",
    classical: { cls: "contracts and courts", note: "double spending prevented by legal enforcement, not physics" },
    quantumUpper: "double collateral tops out at exactly 1/sqrt(2) on GHZ; an acceptance threshold above 1/2 admits at most ONE party — no-cloning is the notary (WZ82)",
    quantumLower: "not a complexity claim — a physical law, machine-verified",
    verdict: "MECHANISM-SETTLED",
    rationale:
      "Settled POSITIVELY at theorem level by exact algebra in the sibling prototype quantum-mech (T3): the acceptance ceiling is physical, not procedural. Enrolled as a mechanism law, not a speedup: physics can underwrite exclusivity.",
    certs: [
      { kind: "cross-prototype", ref: "quantum-mech", note: "T3: GHZ double-collateral ceiling 1/sqrt(2), threshold > 1/2 admits at most one party; v0.2.0 data-locking executed at bounded exact scale: the locked ensemble's χ bracket [0.131, 0.177] bits while the data grows to 6 bits at K = 4d, the key sweep 0.705→0.044, and the erasure-robustness census — OTP hiding χ ≡ 0 under any noise machine-verified law, HJW concealment survives dephasing exactly, intercept detection drowns at γ = 1 damping (honest)" },
      { kind: "cross-prototype", ref: "ent-clearing", note: "the SETTLEMENT layer executed as its own board: teleportation burns the coin to deliver (identity channel at machine precision, post-trade concurrence exactly 0, goods frozen until the 2-bit classical leg settles); dense coding returns it as a catalyst (exactly 2 cbits, post-decode concurrence exactly 1); Procrustean netting at exactly 2*l_min; the mint wall — local channels never raise E_F, one global CNOT mints C 0->1; v0.2.0 the purification desk: BBPSSW rounds exact to 5.6e-16 with the 24-element Clifford twirl machine-measured load-bearing (without it the nested round degrades 0.884->0.812); yield curves n=2,3,4 — F rises 0.884->0.913 while coin-yield falls 0.410->0.144 at F=0.85; the hashing line QUOTED with the sign change bracketed between F=0.81 and F=0.82; the GHZ mint wall refuted per-pairwise (one LOCC withdrawal moves C_AB 0->1), surviving per-cut with a 150-round local-channel census rise of 0" },
      { kind: "citation", ref: "WZ82", note: "no-cloning — the notary" },
    ],
  },
  {
    id: "quantum-binding",
    problem: "Quantum commitments — does entanglement buy binding?",
    family: "genealogy",
    classical: { cls: "escrow or courts", note: "binding enforced by a trusted third party" },
    quantumUpper: "privacy and detection: yes — eavesdropping is noticed, losing bids stay hidden",
    quantumLower: "binding: no — HJW steering lets the committer pick the ensemble decomposition after the fact (HJW93); every reveal passes at exactly 1/2",
    verdict: "MECHANISM-SETTLED",
    rationale:
      "Settled as a NO-GO by the executable HJW table in quantum-mech (T4): quantum money buys privacy and detection, never binding. The settlement layer needs a classical court or a relativistic assumption — the atlas records the boundary, not the wish.",
    certs: [
      { kind: "cross-prototype", ref: "quantum-mech", note: "T4: perfect hiding (T at 1e-16) while every reveal passes at exactly 1/2; v0.2.0 the HJW-under-noise census (concealment survives dephasing exactly, drowns at γ = 1 damping) referenced" },
      { kind: "cross-prototype", ref: "binding-price", note: "the market of this no-go executed: the one-coin identity (binding slack = half the marginal's polarization — concealment loss one-to-one, dev 1.3e-16) and the witnessed flat supply (the entire HJW strategy space leaves the reveal at exactly 1/2 — no decomposition moves it at any offer); the classical cheat's 0.853553 re-derived as the frontier point r = 1/sqrt(2); v0.2.0 G6 the continuous-family flat supply (2141 parameterized ensembles, worst TV 8.3e-17), G7 the identity-under-noise census (the bend w = 0.103553 at gamma = 1/2, the confiscation break gamma/2), G8 the two-coin census — per-coin flat, joint reveal movable 1/4->1/2, a found boundary" },
      { kind: "citation", ref: "HJW93", note: "ensemble decompositions of a density matrix are choosable after the fact" },
    ],
  },
  {
    id: "dsic-noether",
    problem: "DSIC as a Noether symmetry — 'scheduling as physics law': is incentive compatibility the conserved charge of a symmetry?",
    family: "genealogy",
    classical: { cls: "mechanism design", note: "DSIC is a revelation-principle property in information economics" },
    quantumUpper: "the symmetry is exhibited and machine-verified at BOTH layers: the Groves GAUGE GROUP (payments modulo h_i(b_-i), GL79) with the WELFARE GAP Phi_v(x(b)) - max Phi_v as the conserved charge (bitwise gauge-invariant, <= 0, = 0 at truth); implementability = exactness of the payment 1-form dp = -d(W_-i . x) (Rochet cyclical monotonicity: no positive cycle); the same algebra as the discrete Noether theorem executed on a variational integrator (charge drift 2.4e-14 symmetric vs 2.0 broken — fourteen orders of separation); and (v0.2.0) the CONTINUUM derivation executed: on the quadratic divisible-good family every link of [E]nvelope -> [I]ntegration (Poincare/FTC, the gauge readoff) -> [S]tationarity (efficiency) -> [G]roves form p = h(theta_-i) - W_-i(x) is the ZERO POLYNOMIAL in exact rational arithmetic — it holds for every type profile in the region at once; the charge in closed form -(n-1)(s-t)^2/(2n) (DSIC by ordered-field arithmetic); Noether I = gauge-orbit conservation of the charge (dG/deps = 0 coefficient-wise); Noether II = the gauge identity whose moduli reading IS Green-Laffont uniqueness (the solver reads the gauge off any DSIC payment and convicts off-orbit payments)",
    quantumLower: "the executed derivation is the SMOOTH-CONVEX layer: smooth mechanisms on convex type regions with interior optima — four machine controls mark the load-bearing hypotheses (off-gauge crime priced eps^2 n/(2(n-1)) exactly; kappa-family implementable but non-Groves with drift exactly kappa(1-kappa)(n-1)/n s; the winding form closed yet 2*pi around the unit diamond — Poincare load-bearing, a strictly continuum shape no finite type set can host; the second-price kink locus). What stays excluded: the general measurable-space Green-Laffont (GL79, cited) and Noether's theorems as general statements (NOE18/KSS11, cited)",
    verdict: "MECHANISM-SETTLED",
    rationale:
      "The open question was: exhibit the symmetry group whose charge is truth-telling, or show none exists. Exhibited, both sides of one algebra, at BOTH layers: invariance under a group action => the contracted 1-form is closed (cycle sums vanish / closedness identity) => a potential (the charge) exists => stationarity (truthful reporting / DEL trajectory). v0.1.0 shipped the discrete isomorphism (integer-exact mechanism side, rounding-exact physics side, broken cases failing measurably). v0.2.0 executes the boundary the row still carried: Noether's 1918 continuum theorem -> Green-Laffont as a machine derivation — the chain assembles coefficient-exact in both directions, uniqueness is the Noether-II moduli reading, and each hypothesis of the theorem now carries a machine witness of its own load-bearing character. What remains open is only the epoch-5 superstructure — the choice-primitive row.",
    certs: [
      { kind: "cross-prototype", ref: "dsic-noether", note: "T1-T4 discrete layer: gauge orbit + welfare-gap charge bitwise; Rochet exactness; discrete Noether executed; the bridge table. T5-T8 continuum layer: the chain [E][I][S][G] as zero polynomials, the closed-form charge, Noether I orbit conservation, Noether II classification, four boundary controls (K1-K4). v0.3.0 the quartic BOTH ways: the externality-free stage closes exactly with charge -(s-t)^2(s^2+2st+3t^2)/4, and the coupled stage gets a no-polynomial certificate (factor identity + SOS + degree arithmetic); the K4 piecewise-smooth gluing exact ([u] = t[x] - [p], wall flux jump (t-w+1)/2)" },
      { kind: "cross-prototype", ref: "quantum-mech", note: "T1: utility affine in the reported density matrix — the charge survives quantum reports" },
      { kind: "cross-prototype", ref: "switch-sched", note: "T4: U_sw = (U_def+2)/2 — the charge's direction never inverts under order superposition" },
      { kind: "citation", ref: "NOE18", note: "symmetries and conserved quantities — the continuum ancestor, now EXECUTED at its smooth mechanism instance" },
      { kind: "citation", ref: "GL79", note: "Groves schemes are the only DSIC mechanisms for efficient social choice — the gauge orbit IS the Groves class; the smooth-layer derivation is executed, the measurable-space theorem stays here" },
      { kind: "citation", ref: "ROC87", note: "cyclical monotonicity: implementability = no positive cycle" },
      { kind: "citation", ref: "MW01", note: "discrete Noether: exact momentum-map conservation for variational integrators" },
      { kind: "citation", ref: "KSS11", note: "the two-theorem structure — the gauge group C^infinity(Theta_-i) is a second-theorem class, its identity is the classification" },
      { kind: "citation", ref: "OLV86", note: "Helmholtz conditions / inverse problem — the allocation 1-form's closedness as the Euler-Lagrange face of the report action" },
      { kind: "citation", ref: "SPI65", note: "Green's theorem and the Poincare lemma — the [I] step's analytic content, executed as exact polynomial integration on a convex box" },
    ],
  },
  {
    id: "order-as-resource",
    problem: "Order as an optional resource — 'the quantum switch makes allocate-first-or-execute-first lose its definition; the scheduler no longer orders tasks'",
    family: "genealogy",
    classical: { cls: "fixed-order composition", note: "AB or BA — the order is a classical parameter of the circuit" },
    quantumUpper: "switched order carries information no fixed order can: zero+zero capacity channels transmit jointly under the switch (ESC18), machine-verified (T = 1/2 on replacers, exact linear law T_joint = p/4)",
    quantumLower: "no scheduling acceleration: realistic alloc/exec pairs — the best fixed order dominates at every gamma (D(switch) = (1-gamma)/2); admission only for crossing-type erasure payloads; mechanism direction order-free (U_sw = (U_def + U_BA)/2)",
    verdict: "HW-WAIT",
    rationale:
      "The epoch-2 flagship, split honestly: the switch's communication advantage is a certified theorem awaiting hardware (CDP13's supermap, ESC18's activation — both machine-verified in switch-sched); the 'scheduler no longer orders' half is walled three ways (measurement, advantage catalog, mechanism). Order is a superposable resource, not an abolishable variable — enrolled with its admission criterion.",
    certs: [
      { kind: "cross-prototype", ref: "switch-sched", note: "T1-T4: isometry certificate, capacity laws, scheduling contact surface, mechanism wall; T5 (v0.2.0) the process-witness face: the OCB causal inequality machine-checked at d = 2 per wire — the exhaustive classical census (8192 deterministic vertices, 4096 per order) caps at exactly ¾ with 256 achievers, the OCB process matrix W_OCB carries eigenvalues exactly {0, ½} (8-fold each) with the causal witness −(√2−1)/4, the isotropic family W(ν) violates iff ν > 1/√2 (bisected to 2.2e-16 of the closed form), and 120 random definite-order processes show no violation — the boundary 'process witnesses cited, not machine-checked' is now EXECUTED at bounded scope (one inequality, d=2, census-exhaustive on the classical side)" },
      { kind: "cross-prototype", ref: "causal-ineq", note: "the causal inequality executed: 8,192-strategy exhaustive 3/4 cap, W* violation exactly cos^2(pi/8), validity checker with derived pattern rules; v0.2.0: within ALL qubit-lab instruments the OCB functional F_q on W* has sup = cos^2(pi/8) EXACTLY (proven by functional relaxation, the OCB protocol attaining), W* ≡ OCB12 eq. (7) elementwise, and LC25's Tsirelson-type bound 1+1/sqrt(2) cited as the all-dimension anchor" },
      { kind: "cross-prototype", ref: "k-switch", note: "the 3-switch executed: parity-orthogonality readout fidelity 1 exact, structural plain-order blindness, six-order scheduling contact law D(fixed)/sqrt(2); v0.2.0 the k=4 face: the parity law <u|u_sgn> = 0 EXACT on all 24 orders (readout fidelities 1.0, 96-dim isometry M-dagger-M = I), the 256-census (136 Pauli sets readable with probability EXACTLY 1; fixed-order supersequence minimum 9 vs the switch's 4 uses), the honest NO-GO at d=4 (0 commuting Pauli quadruples in the 1365-census), and the halving law BREAKING at k=4: switch D = sqrt(10)/6 ~ 0.527, still below every fixed order's 1/sqrt(2)" },
      { kind: "cross-prototype", ref: "readout-wall", note: "the FIRST wall executed as its own object: the readout exchange ledger — ESC18 chi 0.048794940695399 lives entirely in the off-blocks and dies to exactly 0 under order readout, the bought order bit is input-blind (P=1/2), the dephased switch IS the fixed-order mixture (identity to 1e-15, second path), complementarity at the replacer pair, weak-readout curve as data, k=3 face included; v0.2.0 the E4 interior data->theorem: ESC18 chi and two more closed forms with dyadic-affine spectra certified STRICTLY decreasing and strictly convex by exact BigInt rational intervals, ln enclosed on two independent series (widths <= 1.6e-20, min gap 1.127e-4); the E6 complementarity frontier prices the first 1/20 of order knowledge at 0.00512 (ESC18) / 0.06511 (replacer) chi-bits; the k=3 chi closed form carries member spectrum {n/48}" },
      { kind: "citation", ref: "CDP13", note: "the switch as a higher-order supermap" },
      { kind: "citation", ref: "ESC18", note: "zero+zero capacity activation" },
    ],
  },
  {
    id: "quantum-network-sched",
    problem: "Quantum-network task allocation — entanglement distribution itself as the schedulable resource (relays, purification ladders, delivery deadlines)",
    family: "genealogy",
    classical: { cls: "engineering", note: "no complexity separation claimed; strategies differ in throughput, fidelity, and QoS" },
    quantumUpper: "ERS meets strict QoS windows where asap/late/TDM deliver zero (0.666/round at F-bar 0.979, three concurrent flows on a six-node ladder network)",
    quantumLower: "pathologies machine-verified: swap-asap freezes into deadlock without release as a first-class primitive; purification ladders need >= 4 storage slots per link below F = 0.95",
    verdict: "HEURISTIC",
    rationale:
      "The letter's epoch-1 'quantum networking' enrolled as engineering: scheduling entanglement itself (purification ladders, deficit arbitration, aging chains) is real and measured against Markov and exact-DTMC referees — throughput claims are sized, reproducible, and carry no complexity-class movement.",
    certs: [
      { kind: "cross-prototype", ref: "ent-sched", note: "round engine vs independent density-matrix and DTMC referees; v0.2.0 estimator+robustness layer: destructive-calibration tomography feeds per-link Welford estimator banks, the scheduler acts ONLY on the belief mirror while the physics referee books true values — robustness priced: systematic bias δ=+0.02 tears QoS (655.9 violations/1000 deliveries, worst true F 0.9395 < 0.95) and LCB z=2 does NOT protect (777.7/1000 — statistical margins shrink 1/√n and cannot absorb systematic bias); T₂ misbelief is asymmetric (optimistic ×2 → 90.0/1000 violations, pessimistic ÷2 → zero violations but throughput collapses to 0.114×); the freeze family pinned exactly (hops=6 ∧ slots=2 ∧ qSwap ≥ 0.8), release unfreezes it" },
    ],
  },
  {
    id: "subspace-exact-platform",
    problem: "The time capsule's own numbers — 'effective 80 qubits, NP-hard track 5/5'",
    family: "genealogy",
    classical: { cls: "exact at benchmarked sizes", note: "Hungarian parity point-for-point on the linear track; strongest classical heuristics 3/5 on the NP-hard coupling track (v1.11 unified accounting — the earlier 0/5 was a half-ledger artifact the platform's own erratum corrected; volatile counts are machine-audited THERE by npm test, never quoted here)" },
    quantumUpper: "exact constrained-subspace evolution at effective 80 qubits (full-space simulation would need ~10^15 TB); seeded, reproducible",
    quantumLower: "no complexity-class movement: exactness is at benchmarked sizes against exact classical referees — 'effective' is subspace equivalence, NOT 80 physical qubits",
    verdict: "HEURISTIC",
    rationale:
      "The capsule's buried numbers, exhumed and certified as ENGINEERING: real, reproducible, exact-at-size — with the boundary the platform README's honesty section demands (equivalent is not physical). Ownership stays with this epoch's git history; the numbers were always ours to audit.",
    certs: [
      { kind: "cross-prototype", ref: "ds_extracted/ds", note: "the platform repo: Hungarian parity, NP-hard 5/5 vs best classical 3/5 benchmarks (unified accounting; suite counts are machine-audited THERE by npm test, never quoted here)" },
      { kind: "cross-prototype", ref: "burial-record", note: "the capsule's true contents exhumed: the error-log registry — every error in two columns (wrong | right), dual-anchored to the repo it happened in and the memory file that records it; batch and error counts are machine-audited THERE and re-derived by its own gate, never quoted here" },
      { kind: "cross-prototype", ref: "wukong-crossval", note: "the physical-verification half, built to the Wukong-180 machine-time application's own spec: 20 instances (5 linear + 15 coupled, optima by enumeration with a separable second path), offline-only QAOA parameters (exact-statevector, tiered effort), dry-run QPU with stated synthetic readout noise, Qiskit-compatible export, and the application's falsifier executed — decay at the noise boundary is the result, reported as found; v0.2.0 the offline arm deepened: the 648-row power-allocation table with machine-verified Chernoff sufficiency 648/648 (135 rows honestly censored beyond the 1e7-shot cap, bound still attached), pricing the application's own hours — n=8 medians 12k-252k shots, n=16 ~11.4M, n=20 Chernoff 4.9e9-2.7e11, the arithmetic justification for the parameter-candidate x layer x seed arm; found, not assumed: the predicted sign is not always decay (+7% Hamming-1 inflow at n=8/f=0.02, both tails priced); the X8 discriminator's separability dies with size — 4.7-10 sigma at n=12 down to 0.08-0.20 sigma at n=20 (NOT separable at any planned budget), and the readout fit is only locally unique (a spurious global root f~0.37 disclosed); NO hardware claims — synthetic-provenance dry run throughout" },
      { kind: "cross-prototype", ref: "mutant-census", note: "the quality layer, closed to the last error: the burial record's defect classes replayed as nine mutants and killed by a ten-property battery (6 EXACT + 1 CRASH + 2 DATA kills, zero survivors, margins booked); the kernel family's byte-identity censused live across the workspace (the identical/divergent pair counts re-derived live on every run — unregistered drift fails the build, and so does a stale registration); the engineering hygiene machine-swept — the pre-batch-21 guard debt PAID in full (42 entries retrofitted, zero tolerated since), the platform repo censused under its registered exemption, `npm run total` judging the whole workspace (every repo's tests AND typecheck plus the platform suite) as one command; and the ENROLLMENT — the registry imported live on every run, every buried error wired to the guard that kills it now (counts re-derived live on every run; see mutant-census's own E7-audited self-description) — an error without an enforcement anchor can no longer be buried; and the A-board — every guard upgraded from a string to a registered object with evidence: firing-inject demos convicted in the sibling checkers' own code, firing-live shots on every run, or resolved machinery on disk — a guard that cannot fire is a false guard" },
    ],
  },
  {
    id: "choice-primitive",
    problem: "'Choice' as a language primitive — the desired world as a stable solution of the program",
    family: "genealogy",
    classical: { cls: "no classical model", note: "no CLASSICAL computational model with branching choice primitive and the desired branch a stable fixed point — the settled executable model is quantum-side (see below)" },
    quantumUpper: "the model now exists at BOTH layers: choice-lang compiles choose-as-primitive (denotation exact to 1.2e-16); stable-world makes the marked world the absorbing class of a fixed dissipative law — quiet on the world (deviation exactly 0), globally attractive (leakage (1-gamma)^k (1-p0) exact for every input), Lyapunov-certified (increment gamma(1-V) exact), robust at eps law-error (bounded by eps/(1-(1-eps)(1-gamma)))",
    quantumLower: "not applicable — the mechanism layer is settled; what remains is nature's instantiation, which is not a complexity question",
    verdict: "MECHANISM-SETTLED",
    rationale:
      "The open core was stability as PHYSICS, not compilation; that core is now executed. choice-lang had made the world stable by construction (engineered programs, charge conserved — the language layer); stable-world adds the physics layer: a fixed dissipative law whose absorbing class IS the marked world, reached from anywhere with no postselection and no arrival toll, held by a Lyapunov certificate on the same membership charge, robust under law-error, escape exactly impossible — and PAID FOR on both faces (the sector-erasure tariff on the settled #11 schedule, classical face; the coherent face priced at kT ln2 · C_rel per stabilization on the authored diagonal Hamiltonian — F(rho)-F(Delta rho) = kT ln2 · C_rel exactly, pure straddlers pay the full bit, erasure monotone at exactly twice the classical rate), READ in temperature (the thermal escape reading: Boltzmann logistic occupancy 1/(1+e^-beta-dE) exact, design rule beta-dE >= ln(K gamma/delta), 5 GHz at 10 mK reads 1-3.79e-11 in exact SI), and now DERIVED and BANKED (v0.3.0): the thermal rates are no longer authored — the microscopic collision model (resonant Gibbs qubits, energy-conserving exchange) derives detailed balance exactly and the law itself is the family's zero-temperature member (TD against applyLaw decaying as e^-beta-dE; the coherence factor cos theta is temperature-free); and the coherent shortcut (the same exchange at theta = pi/2 against a ground weight) reaches the law's k->infinity state in ONE step, conserves full-basis C_rel exactly, and banks the straddler's full sector bit on the weight with free-energy excess exactly kT ln2 — coherent protocols conserve what incoherent laws dissipate. The boundaries stay on the same line: the law is authored (machine layer; nature's instantiation not claimed, the vacuum-compiler precedent), the law selects the world never the contents (path-dependent), the shortcut needs a prepared coherent weight and harvesting beyond straddlers needs quantum side information (banked fraction 0.01-0.95 over the census), the continuum limit is EXECUTED as a discrete convergence theorem (finite coupling exact and closed-form, composition error O(t sin^2 theta), the Davies coherence rate 1/2 restored exactly), the generator is IDENTIFIED as the Lindblad operator with the Davies rates (O(theta^2) elementwise, uniform over states) — only the general-Hilbert-space operator-norm theorem stays cited (DAV74); the burn is audited (the three-term ledger exact, the inverse permutation restoring the input bit-exactly) and the QSI boundary is SPLIT — its one-shot incoherent core executed exactly (the phase-alignment l1 bank, up to 72.7% recovered), the genuine correlation coherence staying priced-and-cited (WY16), and the continuum Green-Laffont derivation stays excluded (#14/#16 unchanged). The row graduates OPEN -> MECHANISM-SETTLED because its stated open item — an executable model of stability as physics — now exists.",
    certs: [
      { kind: "citation", ref: "NOE18", note: "the symmetry frame the claim invokes — anchor, not support" },
      { kind: "cross-prototype", ref: "route-price", note: "D2: the route-and-price dossier — the choice toy's executable witnesses (clone mark, engineered-vs-random stability, the 1/P toll, no leakage of choice weights)" },
      { kind: "cross-prototype", ref: "choice-lang", note: "the language layer: choose compiles to controlled branching (denotation exact to 1.2e-16), engineered stability at the rounding floor vs random decay to the dimension ratio, toll E[attempts]=1/P machine-checked, covariance orders 1 vs 2, membership charge conserved for every input; v0.2.0 the language laws: composition associative S3 1.1e-16 BUT nested choice non-interchangeable — exact counterexample gap 0.464623528412 with closed form; certification toll MULTIPLIES exactly (0.093072*0.454094=0.042264, MC 23.61 vs 23.66); loop charge ledger telescopes exactly, total drift 0.0; two-player census: per-coin toll flat 1.1e-16 across 24 cells, attack window [0.2439, 0.7345]" },
      { kind: "cross-prototype", ref: "stable-world", note: "the physics layer: the desired world as the stable solution of a FIXED law — quiet on the world (deviation exactly 0), globally attractive (leakage (1-gamma)^k exact for every input, into-world collapse to 1.6e-13), the charge as Lyapunov function (gamma(1-V) exact; conserved under engineered programs — one functional, two regimes), eps-perturbation census under the exact bound, escape exactly 0, stabilization tariff on BOTH faces (classical h2 schedule + coherent kT ln2 · C_rel), thermal reading DERIVED microscopically (collision bath: the law = the T=0 member), coherent shortcut banked (one-step collapse, C_rel conserved, the straddler's bit on the weight at exactly kT ln2), continuum limit executed (discrete convergence theorem, Davies rate restored), audit ledger closed (three-term decomposition exact, inverse permutation bit-exact), generator identified (Lindblad with Davies rates, uniform), QSI core executed (phase-alignment l1 bank); v0.6.0 the bounded catalyst EXECUTED (the holder's Schmidt-purification memory rides the shortcut and harvests the correlation term rung by rung — alignment unlocks <= 0.238, the classical record <= 0.172, the bit ladder <= 0.469 bits, the cap log2 d_c TIGHT at d_c = 2, the gap census max 2.445e-21 J at 300 K), the two-world join law (qA + qB - qAB with qAB(k) = (1-gamma)^{2k} c0 to 7.41e-16, never a single geometric outside the trivial case), and the time-dependent error recursion priced exactly (the constant-eps limit meets AT4's bound to 8.33e-17)" },
      { kind: "cross-prototype", ref: "letter-audit", note: "the letter's own audit, graduated: v0.2.0 the frontier registry's OPEN face closed 2 -> 0 (#10 -> dtc-clock, #15 -> stable-world + choice-lang), every one of the 21 live pointers read from the siblings' reports on every suite run (the A6 live-pointer law — the same audit that caught its own needle quoting a sibling at the wrong precision)" },
    ],
  },
];
