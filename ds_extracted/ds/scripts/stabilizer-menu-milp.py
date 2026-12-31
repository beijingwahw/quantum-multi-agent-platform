"""Independent finite product-Pauli measurement set-cover MILP."""
import json
import sys
import time
import numpy as np
import scipy
from scipy.optimize import Bounds, LinearConstraint, milp
cases = json.load(sys.stdin)
rows = []
for case in cases:
    patterns, terms = case["bases"], case["terms"]
    matrix = np.array([[int(all(p == "I" or p == b for p, b in zip(term, basis)))
                        for basis in patterns] for term in terms], dtype=float)
    start = time.perf_counter()
    result = milp(c=np.ones(len(patterns)), integrality=np.ones(len(patterns)),
        bounds=Bounds(np.zeros(len(patterns)), np.ones(len(patterns))),
        constraints=LinearConstraint(matrix, np.ones(len(terms)), np.full(len(terms), np.inf)),
        options={"time_limit": 10.0, "mip_rel_gap": 0.0})
    elapsed = (time.perf_counter() - start) * 1000
    if result.status == 2:
        rows.append({"id": case["id"], "status": "infeasible", "selected": None, "objective": None,
                     "dualBound": None, "mipGap": None, "wallClockMs": elapsed})
        continue
    if result.status != 0 or result.x is None or result.fun is None:
        raise RuntimeError(f'Unresolved independent MILP for {case["id"]}: {result.message}')
    rounded = np.rint(result.x).astype(int)
    if np.max(np.abs(rounded-result.x)) > 1e-7 or np.any(matrix @ rounded < 1):
        raise RuntimeError("Invalid integer cover from MILP")
    objective = int(np.sum(rounded))
    dual, gap = float(result.mip_dual_bound), float(result.mip_gap)
    if abs(result.fun-objective) > 1e-7 or abs(dual-objective) > 1e-7 or gap > 1e-7:
        raise RuntimeError("MILP optimum not fully certified")
    rows.append({"id": case["id"], "status": "optimal", "selected": [p for p, v in zip(patterns, rounded) if v],
                 "objective": objective, "dualBound": dual, "mipGap": gap, "wallClockMs": elapsed})
print(json.dumps({"solver": "scipy.optimize.milp/HiGHS", "scipyVersion": scipy.__version__, "rows": rows}))
