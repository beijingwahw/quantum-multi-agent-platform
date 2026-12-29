# Experiment 3 — Real-time decoder scheduling for the deep-QAOA syndrome stream

Work-conserving FIFO event simulation, seeded; utilization is a declared full-window service/arrival capacity ratio. A final partial window contains only its actual syndrome rounds. P95 is sampled; a truncated prefix is not a full-horizon correction estimate. Unserved blocks have no finite fleet correction estimate.
Regenerate with `npm run exp:decoder`.

Circuit: gross [[144,12,12]], L=80, p=128 -> 614,400 syndrome rounds,
1008 bits/round, sustained 1008.0 Mb/s across 7 blocks.

| scenario | units/block | unserved blocks | utilization | max backlog (rounds) | p95 backlog | verdict |
|---|---|---|---|---|---|---|
| cpu-bposd-1u | 0 | 6 | 7875.000 | 160,000 | 152,008 | backlog-grows |
| cpu-bposd-64u | 9 | 0 | 125.000 | 158,688 | 150,752 | backlog-grows |
| fpga-100us-32u | 4 | 0 | 15.625 | 149,752 | 142,280 | backlog-grows |
| asic-10us-32u | 4 | 0 | 1.563 | 57,544 | 54,680 | backlog-grows |
| asic-1us-16u | 2 | 0 | 0.313 | 0 | 0 | realtime |
| fpga-256u | 36 | 0 | 1.736 | 67,720 | 64,280 | backlog-grows |
| fpga-512u | 73 | 0 | 0.856 | 0 | 0 | realtime |

## Window-size policy sweep (batching tradeoff priced as data)

| fleet | W | utilization | verdict | served max e2e delay (us) | fleet correction latency (us) |
|---|---|---|---|---|---|
| fpga-512u | 1 | 2.055 | backlog-grows | 21,251 | 21,252 |
| fpga-512u | 2 | 1.370 | backlog-grows | 15,026 | 15,028 |
| fpga-512u | 4 | 1.027 | backlog-grows | 2,580 | 2,584 |
| fpga-512u | 8 | 0.856 | realtime | 600 | 608 |
| fpga-512u | 16 | 0.771 | realtime | 1,080 | 1,096 |
| fpga-512u | 32 | 0.728 | realtime | 2,040 | 2,072 |
| fpga-32u | 1 | 37.500 | backlog-grows | 730,855 | 730,856 |
| fpga-32u | 2 | 25.000 | backlog-grows | 960,097 | 960,099 |
| fpga-32u | 4 | 18.750 | backlog-grows | 1,422,333 | 1,422,337 |
| fpga-32u | 8 | 15.625 | backlog-grows | 2,341,847 | 2,341,855 |
| fpga-32u | 16 | 14.063 | backlog-grows | 4,175,703 | 4,175,719 |
| fpga-32u | 32 | 13.281 | backlog-grows | 7,546,495 | 7,546,527 |
| asic-1us-16u | 1 | 0.750 | realtime | 2 | 3 |
| asic-1us-16u | 2 | 0.500 | realtime | 2 | 4 |
| asic-1us-16u | 4 | 0.375 | realtime | 4 | 8 |
| asic-1us-16u | 8 | 0.313 | realtime | 6 | 14 |
| asic-1us-16u | 16 | 0.281 | realtime | 11 | 27 |
| asic-1us-16u | 32 | 0.266 | realtime | 20 | 52 |

- fpga-512u: minimum-latency realtime window = 8
- fpga-32u: minimum-latency realtime window = none (backlog at every window size)
- asic-1us-16u: minimum-latency realtime window = 1
