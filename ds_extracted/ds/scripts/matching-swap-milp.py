"""Independent binary token-flow MILP for fixed-boundary SWAP routing.
Input is a JSON list of small instances. Each horizon starts from scratch.
Flow along both orientations is tied to one edge activation, and active edges
form a matching. HiGHS must prove infeasibility at all lower horizons and
optimal SWAP count at the first feasible horizon. Integer replay is separate.
"""
import json
import sys
import time
import numpy as np
from scipy.optimize import Bounds, LinearConstraint, milp
from scipy.sparse import coo_matrix


def solve_at_horizon(n, edges, destinations, horizon):
    index = {}
    costs = []

    def var(label, cost=0):
        index[label] = len(costs)
        costs.append(cost)
        return index[label]

    for t in range(horizon + 1):
        for token in range(n):
            for site in range(n):
                var(("x", t, token, site))
    arcs = [(q, q) for q in range(n)] + [(a, b) for a, b in edges] + [(b, a) for a, b in edges]
    for t in range(horizon):
        for a, b in edges:
            var(("y", t, a, b), 1)
        for token in range(n):
            for a, b in arcs:
                var(("f", t, token, a, b))
    rr, cc, vv, low, high = [], [], [], [], []

    def constraint(terms, lower, upper):
        row = len(low)
        for label, coef in terms:
            rr.append(row)
            cc.append(index[label])
            vv.append(coef)
        low.append(lower)
        high.append(upper)

    for t in range(horizon + 1):
        for q in range(n):
            constraint([(("x", t, q, v), 1) for v in range(n)], 1, 1)
            constraint([(("x", t, u, q), 1) for u in range(n)], 1, 1)
    for token in range(n):
        constraint([(("x", 0, token, token), 1)], 1, 1)
        constraint([(("x", horizon, token, destinations[token]), 1)], 1, 1)
    for t in range(horizon):
        for site in range(n):
            constraint([(("y", t, a, b), 1) for a, b in edges if site in (a, b)], 0, 1)
        for a, b in edges:
            for u, v in ((a, b), (b, a)):
                constraint([(("f", t, token, u, v), 1) for token in range(n)] +
                           [(("y", t, a, b), -1)], 0, 0)
        for token in range(n):
            for site in range(n):
                constraint([(("f", t, token, a, b), 1) for a, b in arcs if a == site] +
                           [(("x", t, token, site), -1)], 0, 0)
                constraint([(("f", t, token, a, b), 1) for a, b in arcs if b == site] +
                           [(("x", t + 1, token, site), -1)], 0, 0)
    matrix = coo_matrix((vv, (rr, cc)), shape=(len(low), len(costs))).tocsc()
    outcome = milp(np.array(costs), integrality=np.ones(len(costs)), bounds=Bounds(0, 1),
                   constraints=LinearConstraint(matrix, low, high),
                   options={"time_limit": 10, "mip_rel_gap": 0})
    if outcome.status == 2:
        return None
    if outcome.status != 0 or outcome.x is None:
        raise RuntimeError(f"Unproven horizon {horizon}: status {outcome.status}")
    rounded = np.rint(outcome.x).astype(int)
    if np.max(np.abs(rounded - outcome.x)) > 1e-6:
        raise RuntimeError("Nonintegral solver witness")
    occupants = list(range(n))
    layers = []
    for t in range(horizon):
        layer = [(a, b) for a, b in edges if rounded[index[("y", t, a, b)]]]
        if len(set(sum(([a, b] for a, b in layer), []))) != 2 * len(layer):
            raise RuntimeError("Matching witness violated")
        for a, b in layer:
            occupants[a], occupants[b] = occupants[b], occupants[a]
        layers.append(layer)
    if any(destinations[token] != site for site, token in enumerate(occupants)):
        raise RuntimeError("Boundary replay failed")
    count = sum(map(len, layers))
    if abs(count - outcome.fun) > 1e-6 or abs(count - outcome.mip_dual_bound) > 1e-6:
        raise RuntimeError("Unproven objective bound")
    return {"depth": horizon, "swapCount": count, "layers": layers, "mipGap": outcome.mip_gap}


def solve(case):
    n = case["sites"]
    edges = [tuple(e) for e in case["edges"]]
    destinations = case["destinations"]
    if not 1 <= n <= 6 or sorted(destinations) != list(range(n)) or len(edges) != len(set(edges)):
        raise ValueError("Malformed small oracle input")
    start = time.monotonic()
    for horizon in range(16):
        witness = solve_at_horizon(n, edges, destinations, horizon)
        if witness is not None:
            witness["lowerInfeasibleHorizons"] = horizon
            witness["seconds"] = time.monotonic() - start
            return witness
    raise RuntimeError("Bounded horizon exhausted without proof")


if __name__ == "__main__":
    print(json.dumps([solve(case) for case in json.load(sys.stdin)]))
