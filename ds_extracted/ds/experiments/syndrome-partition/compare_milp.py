"""Independent classical MILP for the shared synthetic syndrome fixtures.

Runs with SciPy/HiGHS. No quantum device assumed, no hardware advantage claim.
On nonoptimal solver status the report does not invent an optimality gap.
"""
import json
import sys
import time
import numpy as np
import scipy
from scipy.optimize import Bounds, LinearConstraint, milp
from scipy.sparse import coo_matrix


def solve_phase(checks):
    n = len(checks)
    if n == 0:
        return {"status": "OPTIMAL", "groups": 0, "solverMs": 0, "mipGap": 0}
    # x[i,c] = check i uses color c; y[c] = color is in use.
    variables = n * n + n
    rows, cols, vals, lower, upper = [], [], [], [], []

    def constraint(coeffs, low, high):
        index = len(lower)
        for j, v in coeffs:
            rows.append(index)
            cols.append(j)
            vals.append(v)
        lower.append(low)
        upper.append(high)

    for i in range(n):
        constraint([(i*n+c, 1) for c in range(n)], 1, 1)
        for c in range(n):
            constraint([(i*n+c, 1), (n*n+c, -1)], -np.inf, 0)
    supports = [set(c["modules"]) for c in checks]
    for i in range(n):
        for j in range(i+1, n):
            if supports[i] & supports[j]:
                for c in range(n):
                    constraint([(i*n+c, 1), (j*n+c, 1)], -np.inf, 1)
    for c in range(n-1):
        constraint([(n*n+c, 1), (n*n+c+1, -1)], 0, np.inf)
    objective = np.r_[np.zeros(n*n), np.ones(n)]
    matrix = coo_matrix((vals, (rows, cols)), shape=(len(lower), variables)).tocsc()
    start = time.perf_counter()
    result = milp(objective, integrality=np.ones(variables),
                  bounds=Bounds(0, 1), constraints=LinearConstraint(matrix, lower, upper),
                  options={"time_limit": 10.0, "mip_rel_gap": 0.0})
    elapsed = (time.perf_counter() - start) * 1000
    if result.status != 0 or result.x is None:
        return {"status": "UNPROVEN", "groups": None, "solverMs": elapsed, "mipGap": None}
    if np.max(np.abs(result.x - np.rint(result.x))) > 1e-6:
        raise ValueError("MILP returned nonintegral witness")
    colors = np.rint(result.x[:n*n]).reshape(n, n).astype(int)
    if not np.all(colors.sum(axis=1) == 1):
        raise ValueError("MILP witness violates assignment")
    for i in range(n):
        for j in range(i+1, n):
            if supports[i] & supports[j] and np.any(colors[i] & colors[j]):
                raise ValueError("MILP witness violates support disjointness")
    used = int(np.count_nonzero(colors.sum(axis=0)))
    if abs(used - result.fun) > 1e-6:
        raise ValueError("MILP objective does not match feasible witness")
    return {"status": "OPTIMAL", "groups": used, "solverMs": elapsed,
            "mipGap": float(result.mip_gap)}


def compare(fixture):
    checks = {c["id"]: c for c in fixture["checks"]}
    seen = set()
    comparisons = []
    for phase in fixture["partition"]["phases"]:
        phase_name = phase["phase"]
        for group in phase["groups"]:
            used = set()
            if group["phase"] != phase_name or not group["checkIds"]:
                raise ValueError("invalid planner phase group")
            for identifier in group["checkIds"]:
                c = checks[identifier]
                support = set(c["modules"])
                if identifier in seen or c["phase"] != phase_name or used & support:
                    raise ValueError("planner witness invalid")
                seen.add(identifier)
                used |= support
        if phase["upperBound"] != len(phase["groups"]):
            raise ValueError("planner upper bound does not match witness")
        baseline = solve_phase([c for c in checks.values() if c["phase"] == phase_name])
        gap = None
        if baseline["status"] == "OPTIMAL":
            optimum = baseline["groups"]
            if not phase["lowerBound"] <= optimum <= phase["upperBound"]:
                raise ValueError("planner bounds contradict certified MILP optimum")
            gap = phase["upperBound"] - optimum
            if phase["optimality"] == "proven-optimal" and gap != 0:
                raise ValueError("planner optimum claim contradicted")
        comparisons.append({"phase": phase_name, "plannerGroups": phase["upperBound"],
                            "plannerProof": phase["optimality"], "plannerLowerBound": phase["lowerBound"],
                            "searchNodes": phase["searchNodes"], "milp": baseline, "gap": gap})
    if seen != set(checks):
        raise ValueError("planner omitted checks")
    return {"id": fixture["id"], "plannerMs": fixture["plannerMs"], "phases": comparisons}


if __name__ == "__main__":
    report = {"scipyVersion": scipy.__version__, "evidence": "synthetic-classical-comparison",
              "results": [compare(f) for f in json.load(sys.stdin)]}
    print(json.dumps(report, indent=2, allow_nan=False))
