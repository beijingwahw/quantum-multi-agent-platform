# EXP9 — Prepare-and-swap causal memory exposure

| τ (ticks) | mode | generation mass | success mass | quality lower mass | boundary mass | cycle ticks (exact) | swap exposure | log-negativity/tick | history bins |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 10 | parallel | 50625/65536 | 405/1024 | 0/1 | 0/1 | 133117/8192 | 7 | 0.000000000000 | 22 |
| 10 | nested | 50625/65536 | 405/1024 | 0/1 | 0/1 | 145267/8192 | 14 | 0.000000000000 | 22 |
| 20 | parallel | 50625/65536 | 405/1024 | 0/1 | 0/1 | 133117/8192 | 7 | 0.000000000000 | 22 |
| 20 | nested | 50625/65536 | 405/1024 | 0/1 | 0/1 | 145267/8192 | 14 | 0.000000000000 | 22 |
| 40 | parallel | 50625/65536 | 405/1024 | 5773/25600 | 0/1 | 133117/8192 | 7 | 0.004157615685 | 22 |
| 40 | nested | 50625/65536 | 405/1024 | 6553/128000 | 0/1 | 145267/8192 | 14 | 0.001259056444 | 22 |

All generation failure tails and early-abort times are charged; successful composition stage duration includes the declared global causal outcome broadcast. The weighted log-negativity is evaluated per generation history, not at average fidelity. These are model-specific prepare-and-swap rates, not hardware measurements or universal policy rankings.

Complete composition bank at τ=40 ticks: 13 ordered partitions, chosen model rate 0.004157615685, numerical strict separation true.
