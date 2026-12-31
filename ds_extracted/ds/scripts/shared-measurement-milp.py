"""Independent finite-count time-budget baseline (requires installed SciPy)."""
import itertools
import json
import sys
from fractions import Fraction
import numpy as np
import scipy
from scipy.optimize import Bounds, LinearConstraint, milp

def solve(request):
    budget = request["timeBudgetTicks"]
    best = None
    for recipes in itertools.product(*(group["recipes"] for group in request["groups"])):
        streams = [s for recipe in recipes for s in recipe["streams"]]
        ticks = [sum(s["fragmentTicks"]) for s in streams]
        if sum(ticks) > budget:
            continue
        choices = [(i, n) for i, s in enumerate(streams)
                   for n in range(1, min(s["maxAttempts"], budget // ticks[i]) + 1)]
        a = np.zeros((len(streams) + 1, len(choices)))
        cost = np.zeros(len(choices))
        for j, (i, n) in enumerate(choices):
            a[i, j] = 1
            a[-1, j] = n * ticks[i]
            cost[j] = streams[i]["varianceNumerator"] / n
        result = milp(cost, integrality=np.ones(len(choices)), bounds=Bounds(0, 1),
                      constraints=LinearConstraint(a, [1] * len(streams) + [0],
                                                   [1] * len(streams) + [budget]),
                      options={"time_limit": 10., "mip_rel_gap": 0.})
        if result.status != 0 or result.x is None:
            raise RuntimeError(f"finite allocation MILP did not prove optimum: {result.message}")
        counts = [0] * len(streams)
        for x, (i, n) in zip(result.x, choices):
            if abs(x - round(x)) > 1e-6:
                raise RuntimeError("noninteger MILP witness")
            if round(x):
                if counts[i]:
                    raise RuntimeError("duplicate one-hot count")
                counts[i] = n
        if not all(counts) or sum(n * t for n, t in zip(counts, ticks)) > budget:
            raise RuntimeError("invalid MILP returned allocation")
        bias = sum(recipe["biasNumerator"] for recipe in recipes)
        risk = Fraction(bias**2) + sum(Fraction(s["varianceNumerator"], n)
                                        for s, n in zip(streams, counts))
        risk /= request["scoreScale"]**2
        if best is None or risk < best:
            best = risk
    return None if best is None else {"numerator": str(best.numerator), "denominator": str(best.denominator)}

if __name__ == "__main__":
    requests = json.load(sys.stdin)
    print(json.dumps({"scipyVersion": scipy.__version__, "risks": [solve(r) for r in requests]}))
