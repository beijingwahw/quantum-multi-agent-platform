# bqp-map — The BQP × NP Scheduling Complexity Atlas

Roadmap #7 / 7 (+ the genealogy enrollments): for every scheduling problem
class, annotate its quantum-reachable complexity class — **which can never be
accelerated** (in a stated model), **which only waits for hardware**.

The difference from a survey: every annotation is **certificate-backed**, and
the machine certificates are **re-executed by `npm test` and `npm run repro`**.
Claims without certificates do not ship — a discipline checker enforces it.
The same discipline now accepts far-future claims too: the genealogy family
enrolls them as verdicts with certificates and costs, manifestos not welcome.

## The one-paragraph answer

- **P-EXACT** (Johnson's F2||Cmax, linear assignment): exact polynomial classical baselines, not quantum runtime lower bounds.
- **CONDITIONAL-WALL** (P2||Cmax weak, P||Cmax strong, F3||Cmax): an exact
  polynomial quantum algorithm would imply NP ⊆ BQP — one shared, visible
  conditional; the reductions carrying it are executable here.
- **QUERY-WALL** (unique-mark unstructured search): uniform-average output
  success ≤ min(1,(2q+1)²/N) after q phase queries (BBBV97). Symmetric Grover
  and asymmetric weighted hybrids are checked; other oracle problems can have
  superquadratic separations (Childs–Gilani, arXiv:2612.41299).
- **HW-WAIT** (Grover exact search, Dürr-Høyer min-finding, quantum B&B and
  backtracking): certified quadratic speedups, executed with per-query
  accounting, waiting on logical qubits.
- **INFO-WALL** (online adversarial streams, online matching): the wall is
  informational — qram-sched machine-checked that quantum search leaves the
  decisions bit-identical.
- **VERIFICATION-GAP** (stoquastic vs non-stoquastic annealing, general local
  Hamiltonian): what changes is the witness structure — StoqMA vs QMA — and
  the exact boundary is located: max nonzero off-diagonal −Γ (stoquastic, any
  coupler signs) vs +κ (one XX edge).

## The genealogy family — far-future claims, same discipline

Every letter-claim enrolled under the same discipline (verdict → certificate →
wall model → cost, no manifestos; the full claim-by-claim register is rendered
by exp6 — every claim of the letter mapped to a verdict-carrying row, no claim
unenrolled, no row padded); quantum-binding stays as the audit-added no-go row:

- **postselect-sort** (CONDITIONAL-WALL): the many-worlds sorter is TRUE
  in-branch (fidelity 1.000000000000) and pays the depreciation ledger
  out-of-branch: P_success = t/N exactly, 1/P = N/t expected queries — the
  classical random-search rate; never better than Grover-with-restart at the
  same certain-answer standard, with the gap growing ~√(N/t) (measured 4.8×
  at n=4 → 184× at n=14, t=1). The counting power in-branch is the
  executable face of PostBQP = PP (AAR04).
- **retrocausal-cache** (INFO-WALL): correlations are real (singlet CHSH
  2√2 to 15 decimals) while B-side marginals stay at float zero under
  arbitrary local unitary AND CPTP maps — the cache hits 100%, withdrawal
  needs the classical channel (latency floor distance/c). GRW80.
- **vacuum-execution** (MECHANISM-SETTLED, positive): the Feynman–Kitaev deed
  machine-certified — H_prop|Ψ_hist⟩ = 0 to ~1e-15 for random circuits,
  degeneracy accounting, accept/reject witness semantics, and conditional
  readout with fidelity EXACTLY 1 at every clock step (vacuum-compiler T1/T3,
  FEY85 + KSV02).
- **readout-tariff** (MECHANISM-SETTLED): the second law's disclaimer clause
  has a tariff schedule — ground-state storage does no work, but every
  readout mode pays: static (T+1)·log2(T+1) expected erasure bits, fuel that
  buys delivery with the spectral gap closing as price (cargo stays exact —
  covariant-subspace law), or walk time-energy. Direct execution erases 0:
  the vacuum stores and attests, it never beats running (vacuum-compiler T4,
  LAND61).
- **dtc-clock** (MECHANISM-SETTLED): settled at the MODEL layer — an exact
  driven-echo family whose beat (F₊ Z F = −Z exactly, π-paired
  quasi-energies) clocks a universal reversible gate set with cargo
  fidelity 1 at every tick, at zero net work on the ideal beat (detuned
  beats pay exactly); the fewest-units tariff winner is the DTC-clocked
  Bennett machine — the clock is overhead, not engine. The WO15 tombstone
  ships in the same repo: equilibrium never beats. Boundaries: hardware
  instantiation NOT claimed (MI22 holds the hardware cells), noise/error
  correction unmodeled (dtc-clock + route-price D1).
- **bell-money-exclusivity** (MECHANISM-SETTLED, positive): double collateral
  tops out at 1/√2 on GHZ; a threshold above 1/2 admits at most one party —
  no-cloning is the notary (quantum-mech T3, WZ82).
- **quantum-binding** (MECHANISM-SETTLED, no-go): HJW steering lets the
  committer pick the decomposition after the fact; every reveal passes at
  exactly 1/2 — quantum buys privacy and detection, never binding
  (quantum-mech T4, HJW93).
- **dsic-noether** (MECHANISM-SETTLED): the symmetry group and its conserved
  charge are now exhibited, machine-verified on both sides of one algebra —
  the Groves gauge group (payments modulo h_i(b₋ᵢ), GL79) with the WELFARE GAP
  as the charge (bitwise gauge-invariant, ≤ 0, = 0 at truth); implementability
  = exactness of the payment 1-form (dp = −d(W₋ᵢ∘x) bitwise, Rochet cyclical
  monotonicity: no positive cycle); and the discrete Noether theorem executed
  on a variational integrator (charge drift 2.4e-14 symmetric vs 2.0 broken —
  fourteen orders of separation). Corner cases fold in: the charge survives
  quantum reports (quantum-mech T1) and never inverts direction under order
  superposition (switch-sched T4). NOT claimed: a literal derivation of
  Green-Laffont from Noether's 1918 continuum theorem — the unification is an
  isomorphism at the discrete-exactness level, stated as exactly that
  (dsic-noether T1-T4, NOE18 + GL79 + ROC87 + MW01).
- **order-as-resource** (HW-WAIT): the epoch-2 flagship — the switch's
  communication advantage is certified and machine-verified (ESC18, T_joint
  = p/4); the scheduling half is admission-gated (crossing-type erasure only),
  order superposable, not abolishable.
- **quantum-network-sched** (HEURISTIC): entanglement distribution as the
  schedulable resource — ERS meets strict QoS where baselines deliver zero
  (ent-sched).
- **subspace-exact-platform** (HEURISTIC): the capsule's own numbers, exhumed
  — effective 80 qubits = subspace equivalence (NOT physical), NP-hard 5/5 at
  benchmarked sizes, Hungarian parity (platform repo).
- **choice-primitive** (MECHANISM-SETTLED): the model now exists at BOTH
  layers — choice-lang compiles choose-as-primitive with engineered
  stability (the language layer), and stable-world makes the marked world
  the absorbing class of a fixed dissipative law: quiet on the world,
  globally attractive with no postselection and no arrival toll,
  Lyapunov-certified on the same membership charge, robust under law-error,
  stabilization priced on both faces. The row's stated open item — an
  executable model of stability as physics — now exists; nature's
  instantiation is not claimed (choice-lang + stable-world).

## Layout

- `src/core/` — the shared foundation: the seeded rng (every stochastic
  referee draws from it, so numbers regenerate bit-for-bit) and the stats
  helpers (fitSlope, hoeffdingShots, randInts — single-sourced)
- `src/reductions/` — T1: Partition→P2||Cmax, 3-Partition→P||Cmax (both
  directions machine-checked), FPTAS dichotomy, Johnson's rule, Ising parity
- `src/upper/` — T2: exact Grover (closed form == state-vector, 1e-12),
  DH-inspired heuristic with separate abstract query and simulator-read accounting; exact bounded minimum-deadline law
- `src/lower/` — T3: full decision-tree enumeration (all 2,097,152 trees at
  N=8,q=3: max verified-hit success = q/N exactly), final-guess output paths, and weighted
  BBBV hybrid checks on finite complex circuits
- `src/witness/` — T4: NP vs quantum witness verification (Hoeffding law,
  completeness + soundness), stoquastic dichotomy with exact anchors
- `src/atlas/` — T5: the typed registry + discipline checker
- `src/genealogy/` — T6: the postselection depreciation ledger and the
  no-signaling withdrawal clause (exact complex algebra, no sampling)
- `out/reports/atlas.md` + `atlas.json` + `exp6-genealogy.md` — the rendered deliverables
- `docs/theory.md` — theory layer, honest boundaries, verified bibliography

## The comparison-model walls (v0.3.0, `src/lower/comparison.ts`)

The atlas's P-EXACT island (sorting / assignment optimality) carried only citations; the comparison model is now executable, on three mutually cross-checking legs:

- **Find-max needs ≥ n−1 comparisons.** Flat exhaustive sweep: every canonical depth-q comparison tree audited on all n! inputs — zero correct trees at q = n−2 (n = 3, 4, 5; exact ordinal counts at the optimum: 3 correct trees at (3,2), 54 at (4,3)); game-tree DFS on memoized partial orders gives the exact optimum n−1 for n = 2..6 (17 states at n=4, 1107 at n=6); and the adversary argument as a machine-checked invariant: answers follow the transcript, else the undefeated element wins — every one of the exhaustive adaptive strategies at (n, k) = (4,2)/(5,3)/(6,4) (36/1000/50625 plays) keeps ≥ n−k undefeated, each with a verified witness total order crowning it. King-of-the-hill at depth n−1 audits correct for n = 3..6 — the bound is tight.
- **Sorting needs ≥ ⌈log₂(n!)⌉ comparisons.** The leaf-counting gate is exact BigInt (2^q ≥ n!, e.g. 2^29 ≥ 12! = 479001600); the flat sweep holds it as data — every correct depth-3 tree on n=3 (108 of 2187) sends 6 permutations to 6 distinct leaves, and all 27 depth-2 trees die; the game DFS confirms the optimum equals ⌈log₂(n!)⌉ at n = 2..5 (1, 3, 5, 7).
- **Why the adversary leg matters:** counting gives find-max only ⌈log₂ n⌉ (n possible maxima, n leaves — verified as data on every correct swept tree); the gap to n−1 is exactly what the adversary closes.
- **Smuggling trials:** a truncated king-of-the-hill (the n−2 forgery — champion over the first n−1 elements, anchors clean) is convicted BY NAME (n=4: leaf 0, wrong perm [0,1,3,2], true max 2 vs claimed 3); a shallow sorting tree dies on the pigeonhole AND by named permutation pair; degenerate inputs (self-pairs, non-canonical orientation, wrong ask length, out-of-range n) are refused with descriptive errors per house style.

The atlas entries/registry are untouched — enrolling these walls as atlas rows is left to a dedicated visit; this section ships the machinery and the trials.

## The second-largest wall (v0.4.0, `src/lower/second.ts`)

The comparison model's second executed theorem, on the same three mutually cross-checking legs: **finding the second largest of n distinct keys needs exactly n + ⌈log₂ n⌉ − 2 comparisons (n ≥ 2).**

- **LEG A (flat sweep):** every canonical depth-q tree audited on all n! inputs for a single true (max, second) pair per reached leaf — all 27 depth-2 trees on n=3 die at the forgery depth n + ⌈log₂ n⌉ − 3, as do all 279,936 depth-3 trees on n=4; depth 3 on n=3 carries correct trees with every leaf separating the n(n−1) ordered outcomes. The weak counting gate is exact BigInt: q ≥ ⌈log₂(n(n−1))⌉ — which leaves exactly the n=5 gap (5 vs 6) that the adversary leg closes.
- **LEG B (game DFS):** the terminal upgraded from find-max's unique maximum to "maximum AND second both determined" (a unique maximum with exactly one candidate whose only proven superior is the champion) — the exact optimum equals n + ⌈log₂ n⌉ − 2 at n = 2..6 (1, 3, 4, 6, 7).
- **LEG C (the weight adversary, at any n):** the classical tournament argument as a machine invariant — mass starts at 1 per element; live duels go to the heavier element and transfer its mass; an undefeated element never loses to a defeated one (mass never flows into the dead), so after the n−1 eliminations the unique champion holds all n mass; since a live win at most doubles the winner's mass, the champion directly beat ≥ ⌈log₂ n⌉ distinct elements, every one a possible second. The exhaustive sweep plays every adaptive strategy of k = n + ⌈log₂ n⌉ − 3 comparisons (n=4: all 216 sequences; n=5: all 100,000) and every one leaves the second undetermined — each with two machine-verified witness total orders consistent with every answer (same champion, different seconds).
- **Tightness, constructive:** `secondTreeWitness(n)` builds a correct flat tree at exactly the closed form's depth (the DFS oracle replayed; determined subtrees padded with already-decided pairs whose wrong branch no permutation reaches) — audited green at n = 3..5; and the balanced tournament + loser bracket played against the adversary itself determines the second at exactly n + ⌈log₂ n⌉ − 2 plays (n = 4, 6).
- **Smuggling trials:** the king-of-the-hill tree — optimal for find-max at n−1 — is convicted BY NAME as a second-largest forgery (the leaf, the killing permutation, and the two disagreeing (max, second) pairs); degenerate inputs (self-pairs, non-canonical orientation, wrong ask length, out-of-range n) are refused with descriptive errors per house style.

Honest boundary: n ≤ 6 is machine-enumerated; the all-n statement is the classical theorem carried by the machine invariant (Kislitsyn-1964 on the minimum comparisons for the second largest; Knuth-1973 *The Art of Computer Programming Vol. 3: Sorting and Searching* §5.3.3 — author-year-title keywords, awaiting dual sourcing). Deterministic comparison trees only — randomized or quantum models are other islands. The atlas entries/registry stay untouched, as with v0.3.0's walls.

## The min&max wall (v0.5.0, `src/lower/minmax.ts`)

The comparison model's third executed theorem, on the same three mutually cross-checking legs (the second-largest wall's DFS mechanics, a new terminal and a new adversary): **finding BOTH the minimum and the maximum of n distinct keys needs exactly ⌈3n/2⌉ − 2 comparisons (n ≥ 2)** — even n: 3n/2 − 2, odd n: (3n−3)/2. The R18 draft's prose "n = 2 special case: 3 comparisons" is machine-refuted: n = 2 needs exactly 1 (compare the two; the winner is the max, the loser the min — the closed form itself).

- **LEG A (flat sweep):** every canonical depth-q tree audited on all n! inputs for a single true (min, max) pair per reached leaf — all 27 depth-2 trees on n=3 die at the forgery depth ⌈3n/2⌉−3, as do all 279,936 depth-3 trees on n=4; depth 3 on n=3 carries correct trees with every leaf separating the n(n−1) ordered outcomes.
- **LEG B (game DFS):** the terminal is "minimum AND maximum both determined" (a unique sink-source pair in the partial order) — the exact optimum equals ⌈3n/2⌉−2 at n = 2..6 (1, 3, 4, 6, 7).
- **LEG C (the pairing adversary, at any n):** the classical pairing argument as a machine invariant. Every element starts with TWO candidacies — max until it loses, min until it wins; classes NO/MAXC/MINC/OUT track them. NO-vs-NO is the only play that burns two candidacies at once (and at most ⌊n/2⌋ such plays exist), same-class duels burn one, cross-class duels burn ZERO (MAXC beats MINC and nothing is lost); after k plays the surviving pool is ≥ 2n − k − ⌊n/2⌋, so at k = ⌈3n/2⌉−3 the pool is ≥ 3 > 2 — either two elements never lost (the max is open) or two never won (the min is open), each carrying a machine-verified witness total order consistent with every answer. The exhaustive sweep plays every adaptive strategy of k = ⌈3n/2⌉−3 comparisons (n=4: all 216 sequences; n=5: all 100,000) and every one leaves both extrema undetermined; the drop law is held as data (n=6: exactly the three paired duels are the two-burn plays).
- **The counting gate, exact BigInt:** q ≥ ⌈log₂(n(n−1))⌉ — TIGHT at n = 4 (both read 4; the only wall in the family the leaf count touches), gapped at n = 5 (5 vs 6) and n = 6 (5 vs 7 — two comparisons wide, invisible to counting alone).
- **Tightness, constructive:** `minmaxTreeWitness(n)` builds a correct flat tree at exactly the closed form's depth (n = 2..5 audited green); and the pairing strategy itself (pair them up, king-of-the-hill the winners, king-of-the-hill the min bracket) played against the adversary determines both extrema at exactly ⌈3n/2⌉ − 2 plays (n = 2, 4, 5, 6 — even and odd).
- **Smuggling trials:** the king-of-the-hill tree — optimal for find-max at n−1 — is convicted BY NAME as a min&max forgery (n=4: the leaf, the killing permutation, the two disagreeing (min, max) pairs); the sequential tournament at n−1 plays against the adversary blocks on MIN-UNKNOWN with n−1 min candidates and two named min witnesses; degenerate inputs are refused with descriptive errors per house style.

Honest boundary: n ≤ 6 is machine-enumerated; the all-n statement is the classical theorem carried by the machine invariant (Pohl-1972 on simultaneous min-max; Knuth-1973 §5.3.3 — author-year-title keywords, awaiting dual sourcing). Deterministic comparison trees only. The atlas entries/registry stay untouched, as with every wall in this family.

## Reproduce

```
npm install
npm test        # 102/102 — includes re-running every machine certificate
npm run repro   # ~4 s — rebuilds all six experiment reports + the atlas
```

Key numbers (all regenerated by `repro`):

- Grover k*/√N → 0.7813 (→ π/4); success ≥ 0.9966 from N=64 up; classical
  output at the same query budget: min(1,(k*+1)/N)
- DH-inspired heuristic: 44/44 optimal runs across N=256..4096 (incl. real P2||Cmax
  assignment spaces where DH returns the exact DP optimum), queries ≈ 13×√N
- Classical wall: max uniform verified hit q/N over ALL decision trees (verified
  up to 2,097,152 trees); output with final guess min(1,(q+1)/N)
- BBBV: symmetric q=1 distance 2/√N; weighted asymmetric aggregate check; symmetric bounds hold at every probed
  (N, q) up to N=4096
- Witness: median estimation error slope −0.477 (1/√m law); coverage and
  soundness at 1−δ on both sides of the contract
- Stoq dichotomy: −Γ / +κ exact across (Γ, κ) grid
- Genealogy: postselection ledger/E* = 4.85 (n=4, t=1) → 184.27 (n=14) —
  the √N depreciation; B-marginals ≤ 2.8e-16 under unitary+CPTP while joint
  HS ≥ 0.66; singlet CHSH 2.828427124746189 (err 8.9e-16) with marginals I/2
  to 1.7e-16

## Honest boundaries

1. No new complexity-class separations — every "never" is model-relative
   (trivial / conditional on NP ⊄ BQP / black-box / information-theoretic),
   and each atlas row labels its model.
2. Finite machine checks anchor cited theorems at concrete sizes; the
   all-sizes statements are the theorems'.
3. The atlas deliberately avoids strong-NP-hardness claims for FIXED machine
   counts m ≥ 3 — the classic trap in this corner.
4. QMA vs NP is open; VERIFICATION-GAP rows describe witness structure, not
   separation.

## Related

- `../ft-qaoa` (#1), `../nonstoq-anneal` (#2 — the sign barrier whose
  complexity-class face is measured here), `../ent-sched` (#3),
  `../quantum-mech` (#4 — the MECHANISM-SETTLED certificates live there),
  `../qverify` (#5), `../qram-sched` (#6), `../switch-sched` (#8 — the
  order-resource contact surface cited by two genealogy rows),
  `../causal-ineq` (#9 — the causal inequality executed: the decision-primitive
  layer where indefinite order provably beats every causal strategy),
  `../k-switch` (#10 — order superposition over k! topological sorts,
  k=3: the parity-orthogonality law and the six-order contact surface)
- Platform: `../ds_extracted/ds` (github.com/beijingwahw/quantum-multi-agent-platform)

MIT. TypeScript strict mode, zero runtime dependencies, NodeNext, node:test.

### Numerical estimators and frozen validation (2026-12-29)

The finite reference in `src/upper/numerical-estimator.ts` follows
[arXiv:2611.26606v1](https://arxiv.org/abs/2611.26606), distinguishing
true values from noisy scores, inclusive tied tails, exact multinomial
validation and strict weighted ranks. Twenty independently enumerated
complex proposal/validation cases and a two-world indistinguishability
control verify the exact finite law and the 2ε error floor. The
predeclared confidence bank additionally calibrates 256 fresh samples
with both inclusive tail counts ≥99 for the declared 5% soundness /
90% completeness contract. The finite policy is not the paper's
optimized theorem algorithm, and no hardware speedup is inferred.
