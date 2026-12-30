"""Numerical independent nested scalar optimization of the continuous binary commuting model."""
import json
import sys
import numpy as np
from scipy.optimize import minimize_scalar
cases = json.load(sys.stdin)
largest_width = 0.
largest_outside = 0.
for record in cases:
    m, r = record["model"], record["result"]
    W = np.array(m["rows"], dtype=float)
    W /= W.sum(axis=1)[:,None]
    s = m["order"]
    cap = min(1., m["costCap"]["numerator"] / m["costCap"]["denominator"] / m["costs"][1])
    def info(p):
        P = np.array([1-p,p])
        def objective(q):
            Q = np.array([1-q,q])
            return -np.dot(P, np.log(W**s @ Q**(1-s)))/(1-s)
        return minimize_scalar(objective, bounds=(1e-12,1-1e-12),method="bounded",options={"xatol":1e-13}).fun
    sol = minimize_scalar(lambda p:-info(p),bounds=(0,cap),method="bounded",options={"xatol":1e-12})
    value = max(-sol.fun, info(0.), info(cap))
    largest_width = max(largest_width, r["upperNats"]-r["lowerNats"])
    largest_outside = max(largest_outside, r["lowerNats"]-value, value-r["upperNats"])
if largest_outside > 1e-9:
    raise RuntimeError(f"continuous numerical optimum outside witness envelope: {largest_outside}")
print(json.dumps({"cases":len(cases),"largestWitnessGapNats":largest_width,"maxObservedOutsideNats":largest_outside}))
