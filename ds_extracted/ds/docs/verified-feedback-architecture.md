# Verified declared-model quantum feedback pipeline

This document records the intended contract across source compilation,
declared error models, exact decoder evidence and scheduling. It describes
bounded research and planning artifacts, not a device calibration, physical
fault-tolerant threshold, execution benchmark, or permission to dispatch.

## Layered interfaces

| Layer | Primary artifacts | Independently established |
| --- | --- | --- |
| Original geometry and timing | Packed dual-spin conveyor timing/syndrome/repeated-fault artifacts | Original interaction order, abstract CSS canonical order, scoped idle intervals, exact declared resource ledger |
| Error model | Repeated abstract CSS fault census and decoder envelope | Original fault population, exact rational probability masses, declared conditional Pauli alternatives and disjoint location groups, perfect declared occurrence flags |
| Decoder decision | Joint MAP, scenario table bundle, deterministic robust scenario policy, Bayesian mixture, posterior, posterior-box policy, postselection | Same original detector/coset model; exact lower/upper bounds with unexamined tail; distinction between hidden, known and oblivious scenarios |
| Classical lowering | Reduced binary policy DAG, QPD1 bytecode, structural detector-bit order menu, lookup deadline | Exact known/unknown function on every bit word, encoded byte count, declared worst-case bit tests |
| Classical resource planning | Vector word batch, symbolic repeated-word batch, shared interval/precedence feedback-engine scheduler | Exact declared lane groups or symbolic counts, release/deadline/engine affinity, bounded optimal optional admission |
| Actual platform planning | Read-only pending spin decoder/feedback/engine plans | Complete current highest-ready population, original order, live spare task concurrency, explicit stale-snapshot rejection and canonical Pauli-frame intent |

```mermaid
flowchart TD
  A[Original timed dual-spin circuit] --> B[Canonical CSS circuit and declared idle locations]
  B --> C[Independent exact fault census]
  C --> D[Detector and stabilizer-coset mass envelope]
  D --> E[Verified fixed or robust policy]
  E --> F[Reduced decision DAG and QPD1 bytes]
  F --> G[Declared feedback deadline and engine schedule]
  B --> G
  G --> H[Read-only live ready-tier revalidation]
```

## Invariants

1. **Original model identity.** Geometry, gate order, check supports, idle
   location IDs and declared timing are derived from the original request.
   Scenario noise fields cannot replace a common circuit by JS object spread.
2. **Probability normalization.** Conditional Pauli alternatives sum exactly
   to one; disjoint pair matrices must preserve both original single-location
   Pauli marginals; all groups factor independently. Omitted fault weight
   probability is explicit and cross-checked by a generating-function
   recurrence and an independent tuple census.
3. **Correct decision semantics.** Detector records include the original
   syndrome prefix and optional declared occurrence flags. Unknown policy
   words remain withheld. Fixed deterministic minimax, oblivious private
   randomized selection and scenario-aware oracle are different objectives.
   Declared Bayesian observations assume independence conditional on the
   declared hidden scenario; posterior boxes are relaxations, not calibrated
   physical distributions.
4. **Timing is a separate proof.** A certified risk cap alone cannot admit
   a feedback plan that misses an independently derived declared deadline.
   QPD1 bytes are portable reference data, not RISC-V controller instructions.
   Finite bit-order candidates are exact original-record permutations, not a global ordering optimum. Vector packets are exact only in the declared grouping model. Symbolic
   counts do not assert that any record population was executed.
5. **Admission is not execution.** A read-only plan never reserves a QPU,
   sends control pulses or claims physical reliability. A stale live ready
   population, model digest, task concurrency or unverified deadline withholds
   record resolution. Selected Pauli-frame intent is a canonical class
   representative, never evidence of the actual unknown fault or an applied correction.
6. **Verification budgets are hard caps.** Withheld, unknown, resource-excluded,
   contradictory and actually verified candidates are not interchangeable.
   Every claimed exact optimum is limited to its declared finite population.

## Validation workflow

For development, run targeted producer/replay pairs and seeded cross-checks.
Before branch submission, run the complete unchanged local gate (format, lint,
typecheck, build, public API, real strict package consumer, coverage, correctness
shards and dedicated timing), authenticate its exact tracked commit and
independent semantic evidence, then check the previous exact remote CI.
Do not weaken performance thresholds or treat partial evidence as a pass.
Avoid concurrent CPU-heavy preflight work during uninstrumented timing and
dedicated long timing lanes. When a timing gate fails, retain evidence,
investigate source identity and rerun an exact corrected candidate.

## Selected research background

- Clifford deformation for biased, spatially variable and correlated noise:
  https://arxiv.org/abs/2612.16200
- Correlated decoding and sector soft information:
  https://arxiv.org/abs/2612.01694
- Disordered noise and misinformed decoding:
  https://arxiv.org/abs/2611.26506
- Classical side of fault-tolerant computation and vector modeling:
  https://arxiv.org/abs/2612.05937
- Compiler-visible proof and resource provenance:
  https://arxiv.org/abs/2609.13388
- Structured quantum programs rather than unnecessary unrolling:
  https://arxiv.org/abs/2609.16171

The implementations are independent finite or declared-model adaptations of
the indicated research themes, not reproductions of the papers' experimental
results or hardware claims.
