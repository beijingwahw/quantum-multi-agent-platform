# EXP7 — Exact finite deadline swap/discard policy

| nodes | cutoff | rounds | p_e | p_s | mode | exact deadline success | states | work | swap policy | discard policy |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 4 | 2 | 3 | 1/4 | 1/4 | joint | 8247601/1073741824 | 25 | 1129 | 74 | 90 |
| 4 | 2 | 3 | 1/4 | 1/4 | forced-swap | 7888177/1073741824 | 15 | 505 | 60 | 37 |
| 4 | 2 | 3 | 1/4 | 1/4 | never-discard | 7933105/1073741824 | 25 | 768 | 74 | 90 |
| 4 | 2 | 3 | 1/4 | 1/4 | swap-asap | 7564465/1073741824 | 15 | 445 | 60 | 37 |
| 4 | 4 | 5 | 2/4 | 3/4 | joint | 165738789/268435456 | 234 | 8110 | 439 | 483 |
| 4 | 4 | 5 | 2/4 | 3/4 | forced-swap | 21207272841/34359738368 | 73 | 2039 | 230 | 121 |
| 4 | 4 | 5 | 2/4 | 3/4 | never-discard | 158784453/268435456 | 234 | 5306 | 439 | 483 |
| 4 | 4 | 5 | 2/4 | 3/4 | swap-asap | 20078165385/34359738368 | 73 | 1795 | 230 | 121 |
| 5 | 4 | 4 | 3/4 | 2/4 | joint | 673344234261/2199023255552 | 686 | 57252 | 1551 | 1803 |
| 5 | 4 | 4 | 3/4 | 2/4 | forced-swap | 4710256584255/17592186044416 | 138 | 7264 | 624 | 270 |
| 5 | 4 | 4 | 3/4 | 2/4 | never-discard | 631039932693/2199023255552 | 686 | 31861 | 1551 | 1803 |
| 5 | 4 | 4 | 3/4 | 2/4 | swap-asap | 4469618510559/17592186044416 | 138 | 6184 | 624 | 270 |

All rows replay the frozen policy by forward probability propagation with exact conservation. The first fixture's joint optimum strictly exceeds both restricted optima. This is a deadline probability in a declared finite model, not the infinite-horizon expected delivery time or measured hardware gain. Connected simultaneous swaps fail together if any constituent BSM fails; a combined age at or above the cutoff is rejected before delivery. Classical communication delays are not modeled.

Same one-pair inventory, different age: discard 252585/67108864; retain younger 701541/134217728; retain older 491661/134217728. At an equal age mixture, observing the age improves deadline-success probability by 13509/268435456 relative to the best inventory-only action.
