# EXP1 — qRAM bucket-brigade: addressing exactness, streaming, error exposure

## A. Addressing semantics (noiseless)

| address bits n | cells N | max |bus1 - x_a| over addresses | max |bus1(uniform) - mean| over trials |
| --- | --- | --- | --- |
| 1 | 2 | 0.000000000000000 | 0.000000000000000 |
| 2 | 4 | 0.000000000000000 | 0.000000000000000 |
| 3 | 8 | 0.000000000000000 | 0.000000000000000 |
| 4 | 16 | 0.000000000000000 | 0.000000000000000 |

Unitarity monitor over all basis queries: |norm - 1| <= 0.000000000000000. The addressing map is an exact isometry: per-address readout returns the stored value, and a uniform address superposition plus one query amplitude-encodes the whole stream (bus-one probability = mean).

## B. Streaming: online task updates

| quantity | value |
| --- | --- |
| mean before update | 0.448336 |
| mean after writing cell 17 <- 0.95 | 0.453639 |
| bus-one probability of re-encoded stream | 0.453639 |
| residual |bus1 - mean| | 0.000000000000000 |
| write cost (routing activations) | 6 |
| rewrite-all-cells path tariff | 384 |

One write costs 6 routing activations (one per level) versus 384 for rewriting every cell; the encoded stream reflects the update immediately on the next query — the online task flow still needs fresh coherent preparation for a new estimation call.

## C. Independent flagged-node path tariff vs installed fanout

| node failure p | address bits n | basis path nodes (bucket) | failure formula | failure enumerated | |diff| |
| --- | --- | --- | --- | --- | --- |
| 0.01 | 2 | 2 | 0.019900 | 0.019900 | 0.000000000000000 |
| 0.01 | 3 | 3 | 0.029701 | 0.029701 | 0.000000000000000 |
| 0.01 | 4 | 4 | 0.039404 | 0.039404 | 0.000000000000000 |
| 0.01 | 5 | 5 | 0.049010 | 0.049010 | 0.000000000000000 |
| 0.01 | 6 | 6 | 0.058520 | 0.058520 | 0.000000000000000 |
| 0.05 | 2 | 2 | 0.097500 | 0.097500 | 0.000000000000000 |
| 0.05 | 3 | 3 | 0.142625 | 0.142625 | 0.000000000000000 |
| 0.05 | 4 | 4 | 0.185494 | 0.185494 | 0.000000000000000 |
| 0.05 | 5 | 5 | 0.226219 | 0.226219 | 0.000000000000000 |
| 0.05 | 6 | 6 | 0.264908 | 0.264908 | 0.000000000000000 |
| 0.10 | 2 | 2 | 0.190000 | 0.190000 | 0.000000000000000 |
| 0.10 | 3 | 3 | 0.271000 | 0.271000 | 0.000000000000000 |
| 0.10 | 4 | 4 | 0.343900 | 0.343900 | 0.000000000000000 |
| 0.10 | 5 | 5 | 0.409510 | 0.409510 | 0.000000000000000 |
| 0.10 | 6 | 6 | 0.468559 | 0.468559 | 0.000000000000001 |

| node failure p | address bits n | exposed switches (fanout) | fanout failure | enumerated | fanout/bucket failure ratio |
| --- | --- | --- | --- | --- | --- |
| 0.01 | 2 | 3 | 0.02970100 | 0.02970100 | 1.5 |
| 0.01 | 3 | 7 | 0.06793465 | 0.06793465 | 2.3 |
| 0.01 | 4 | 15 | 0.13994165 | 0.13994165 | 3.6 |
| 0.05 | 2 | 3 | 0.14262500 | 0.14262500 | 1.5 |
| 0.05 | 3 | 7 | 0.30166270 | 0.30166270 | 2.1 |
| 0.05 | 4 | 15 | 0.53670877 | 0.53670877 | 2.9 |
| 0.10 | 2 | 3 | 0.27100000 | 0.27100000 | 1.4 |
| 0.10 | 3 | 7 | 0.52170310 | 0.52170310 | 1.9 |
| 0.10 | 4 | 15 | 0.79410887 | 0.79410887 | 2.3 |

Installed-switch count vs basis-path tariff grows as 1.5 -> 2.3 -> 3.8 for n = 2, 3, 4: exactly (2^n - 1)/n, exponential in address length. Formula matches exhaustive enumeration to 1e-15 (bucket, n<=6) and (fanout, n<=4).

## C2. Coherent support and resource-efficient walker architectures

| variant | carriers | internal dimension | stationary routing gates | occupied prefixes / tree | path extent / tree | paper depth | data bits |
| --- | --- | --- | --- | --- | --- | --- | --- |
| dual-rail-long | 29 | 2 | 4194300 | 1048575 | 350 | 378 | 8388608 |
| dual-rail-short | 84 | 2 | 6291450 | 1048575 | 80 | 316 | 8388608 |
| qudit-short | 28 | 4 | 3145725 | 1048575 | 40 | 116 | 8388608 |

For 20-bit dense support and independent per-node flag probability 1e-6, an arbitrary measured address path is flagged with probability 0.0000199998, while at least one occupied prefix is flagged with probability 0.649563. Neither event is an entanglement-fidelity measurement. The architecture ledger follows arXiv:2609.40020v1, Sections VII–IX; local-carrier counts and paper-step depth cannot be treated as physical qubits or wall-clock latency.

## D. Historical path-tariff illustration (unmatched confidence; not a speedup certificate)

Charging model (the bucket-brigade's OWN ledgers from sections A/B, in the spirit of Jaques-Rattew, arXiv:2305.10310 / Quantum 9, 1922 (2025)): one write = n_b routing-node activations; one qRAM query = n_b activations (it is NOT free hardware time); a classical array op = 1. Task: estimate one stream mean to median error <= eps. Quantum queries: the smallest phase register m whose exact QAE median error clears eps; classical samples: the Hoeffding count at failure budget 0.05 (the EXP4-B convention). This historical unmatched-confidence census asks when the metered quantum total (insert N·n_b + T·queries·n_b) undercuts the classical total (N + T·samples).

| address bits n_b | cells N | eps | QAE m | queries | classical samples | insert cost (activations) | per-task quantum (activations) | break-even T* (tasks) | verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 6 | 64 | 0.05 | 5 | 31 | 738 | 384 | 186 | 1 | survives at T=1 |
| 6 | 64 | 0.01 | 8 | 255 | 18445 | 384 | 1530 | 1 | survives at T=1 |
| 10 | 1024 | 0.05 | 5 | 31 | 738 | 10240 | 310 | 22 | needs T >= 22 |
| 10 | 1024 | 0.01 | 8 | 255 | 18445 | 10240 | 2550 | 1 | survives at T=1 |
| 16 | 65536 | 0.05 | 5 | 31 | 738 | 1048576 | 496 | 4063 | needs T >= 4063 |
| 16 | 65536 | 0.01 | 8 | 255 | 18445 | 1048576 | 4080 | 69 | needs T >= 69 |
| 20 | 1048576 | 0.05 | 5 | 31 | 738 | 20971520 | 620 | 168839 | needs T >= 168839 |
| 20 | 1048576 | 0.01 | 8 | 255 | 18445 | 20971520 | 5100 | 1493 | needs T >= 1493 |

The historical tariff illustration above counts only controlled Grover calls, not both preparation and inverse; it also matches QAE median error against a 95% classical confidence budget. These rows are not evidence of matched performance.

## E. Matched 95% readout plans and distinct qRAM tariffs

| n | eps | phase bits | odd repetitions | A + A inverse qRAM calls | classical reads | baseline | basis-path tariff | sustained path payback | sustained dense payback |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 6 | 1/100 | 9 | 7 | 7161 | 64 | exact-scan | 42966 | none | none |
| 6 | 1/10000 | 15 | 7 | 458745 | 64 | exact-scan | 2752470 | none | none |
| 10 | 1/100 | 9 | 7 | 7161 | 1024 | exact-scan | 71610 | none | none |
| 10 | 1/10000 | 15 | 7 | 458745 | 1024 | exact-scan | 4587450 | none | none |
| 16 | 1/100 | 9 | 7 | 7161 | 21000 | hoeffding | 114576 | none | none |
| 16 | 1/10000 | 15 | 7 | 458745 | 65536 | exact-scan | 7339920 | none | none |
| 20 | 1/100 | 9 | 7 | 7161 | 21000 | hoeffding | 143220 | none | none |
| 20 | 1/10000 | 15 | 7 | 458745 | 1048576 | exact-scan | 9174900 | none | none |
| 30 | 1/100 | 9 | 7 | 7161 | 21000 | hoeffding | 214830 | none | none |
| 30 | 1/10000 | 15 | 7 | 458745 | 210000000 | hoeffding | 13762350 | 159 | none |

Both sides satisfy the same sufficient uniform error and confidence target. QAE uses BHMT Theorem 12 and exact binomial majority-failure arithmetic; the classical plan selects the smaller of sufficient Hoeffding sampling and a complete table scan. One initial state preparation plus each A/A inverse in G is counted. Both routing tariffs are modeled costs, not wall-clock claims. See arXiv:2612.35380v1 Section 2, Eqs 13 and 16–19.

## F. Accepted coherence under a declared shared-prefix flag channel

| support | acceptance | probability-weighted accepted fidelity | conditional accepted ensemble fidelity |
| --- | --- | --- | --- |
| basis | 729/1000 | 729/1000 | 1/1 |
| dense | 729/1000 | 8019/12500 | 22/25 |

A single independent flag per internal prefix is shared across every address that traverses it. The accepted ideal-query state is projected onto clean paths. Its acceptance is the expected clean Born mass, while probability-weighted fidelity is the expected squared clean Born mass. Conditioning divides the latter by the former. This is a flagged projection model, not a general qRAM infidelity bound or a physical device claim.

## Honest boundaries

- Routing failures are modeled as independent, flagged (detectable) per-active-node events. Coherent noise on stored amplitudes is strictly harder; see Arunachalam et al., New J. Phys. 17, 123010 (2015) for the robustness analysis of bucket-brigade qRAM.
- The addressing unitary here is the effect-level model (block-diagonal rotation per cell). The physical tree circuit (trit routing nodes, prepare/erase cycles) is not simulated gate-by-gate.
- No device measurements are supplied for this model; EXP3/EXP4 condition on ideal access.
- Section D's activation metering is bucket-brigade-specific (n_b activations per query/write) and ignores fault-tolerance, decoherence and hardware-opportunity costs — the full Jaques-Rattew critique is broader than this census; the numbers bound only the insertion-amortization question.
