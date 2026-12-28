"""Optional independent SciPy/HiGHS MILP reference for event scheduling.

Input: JSON {"operations":[...], "timeLimitSeconds": 10}; stdout: JSON.
No implicit solver installation. Non-overlap is a big-M disjunction bounded
by the serial feasible horizon; every numerical incumbent is rounded only
near integers and independently checked with exact Python integer arithmetic.
HiGHS' numerical optimal status/dual bound are reported separately from the
elementary, independently justified integer lower bound.
"""
from __future__ import annotations

import hashlib
import itertools
import json
import math
import sys
import time


def normalize(operations):
    if not isinstance(operations, list) or len(operations) > 128:
        raise ValueError("operations must be a bounded list (<=128)")
    result = {}
    for raw in operations:
        ident, duration = raw["id"], raw["durationCycles"]
        resources, deps = raw["resources"], raw.get("dependencies", [])
        if not isinstance(ident, str) or not ident.strip() or ident in result:
            raise ValueError("invalid or duplicate operation id")
        if type(duration) is not int or duration <= 0:
            raise ValueError("duration must be a positive integer")
        for values in (resources, deps):
            if not isinstance(values, list) or any(
                not isinstance(v, str) or not v.strip() for v in values
            ) or len(set(values)) != len(values):
                raise ValueError("invalid or duplicate resource/dependency")
        if not resources or len(resources) > 64:
            raise ValueError("invalid resource count")
        result[ident] = {
            "id": ident, "durationCycles": duration,
            "resources": sorted(resources), "dependencies": sorted(deps),
        }
    if any(dep not in result for op in result.values() for dep in op["dependencies"]):
        raise ValueError("unknown dependency")
    ordered = [result[k] for k in sorted(result)]
    horizon = sum(op["durationCycles"] for op in ordered)
    if horizon > 1_000_000:
        raise ValueError("serial horizon exceeds bounded numerical scale")
    return ordered, horizon


def exact_lower_bound(operations):
    """Exact DAG longest path and whole-resource workload bound."""
    completion = {}
    work = {}
    while len(completion) < len(operations):
        ready = [op for op in operations if op["id"] not in completion
                 and all(d in completion for d in op["dependencies"])]
        if not ready:
            raise ValueError("cyclic dependencies")
        for op in ready:
            completion[op["id"]] = max(
                (completion[d] for d in op["dependencies"]), default=0
            ) + op["durationCycles"]
    for op in operations:
        for resource in op["resources"]:
            work[resource] = work.get(resource, 0) + op["durationCycles"]
    return max([0, *completion.values(), *work.values()])


def verify_incumbent(operations, schedule):
    actual = {entry["id"]: entry for entry in schedule["scheduled"]}
    if len(actual) != len(schedule["scheduled"]) or set(actual) != {op["id"] for op in operations}:
        return False
    for op in operations:
        entry = actual[op["id"]]
        start, end = entry["startCycle"], entry["endCycle"]
        if (type(start) is not int or type(end) is not int or start < 0
                or end - start != op["durationCycles"]
                or entry["resources"] != op["resources"]):
            return False
        if any(actual[d]["endCycle"] > start for d in op["dependencies"]):
            return False
    for a, b in itertools.combinations(schedule["scheduled"], 2):
        if set(a["resources"]) & set(b["resources"]) and (
            max(a["startCycle"], b["startCycle"]) < min(a["endCycle"], b["endCycle"])
        ):
            return False
    return schedule["makespanCycles"] == max(
        (entry["endCycle"] for entry in schedule["scheduled"]), default=0
    )


def solve(request):
    start_time = time.perf_counter()
    operations, horizon = normalize(request["operations"])
    time_limit = request.get("timeLimitSeconds", 10)
    if (type(time_limit) not in (float, int) or not math.isfinite(time_limit)
            or not 0 < time_limit <= 60):
        raise ValueError("timeLimitSeconds must be in (0,60]")
    lower = exact_lower_bound(operations)
    if not operations:
        raise ValueError("MILP reference requires at least one operation")
    import numpy as np
    import scipy
    from scipy.optimize import Bounds, LinearConstraint, milp
    from scipy.sparse import coo_array

    n = len(operations)
    ids = {op["id"]: i for i, op in enumerate(operations)}
    pairs = [(i, j) for i, j in itertools.combinations(range(n), 2)
             if set(operations[i]["resources"]) & set(operations[j]["resources"])]
    num_vars = n + 1 + len(pairs)
    row_ids, col_ids, coeffs, row_lows = [], [], [], []
    def add_row(terms, minimum):
        row = len(row_lows)
        row_lows.append(minimum)
        for col, coeff in terms.items():
            row_ids.append(row); col_ids.append(col); coeffs.append(coeff)
    for i, op in enumerate(operations):
        add_row({n: 1, i: -1}, op["durationCycles"])
        for dep in op["dependencies"]:
            j = ids[dep]
            add_row({i: 1, j: -1}, operations[j]["durationCycles"])
    # y=1 -> i then j; y=0 -> j then i.
    for k, (i, j) in enumerate(pairs, n + 1):
        add_row({j: 1, i: -1, k: -horizon}, operations[i]["durationCycles"] - horizon)
        add_row({i: 1, j: -1, k: horizon}, operations[j]["durationCycles"])
    matrix = coo_array((np.array(coeffs, dtype=float),
                        (np.array(row_ids, dtype=np.int32), np.array(col_ids, dtype=np.int32))),
                       shape=(len(row_lows), num_vars)).tocsc()
    objective = np.zeros(num_vars); objective[n] = 1
    upper = np.array([horizon - op["durationCycles"] for op in operations]
                     + [horizon] + [1] * len(pairs), dtype=float)
    solver_start = time.perf_counter()
    result = milp(
        objective, integrality=np.ones(num_vars, dtype=np.uint8),
        bounds=Bounds(np.zeros(num_vars), upper),
        constraints=LinearConstraint(matrix, np.array(row_lows), np.inf),
        options={"time_limit": float(time_limit), "mip_rel_gap": 0.0},
    )
    solver_ms = (time.perf_counter() - solver_start) * 1000
    schedule = None
    if result.x is not None:
        values = result.x
        if len(values) != num_vars or not np.all(np.isfinite(values)):
            raise RuntimeError("nonfinite or incomplete MILP incumbent")
        rounded = np.rint(values)
        if np.max(np.abs(values - rounded)) > 1e-6:
            raise RuntimeError("MILP incumbent not integral within declared tolerance")
        entries = [{"id": op["id"], "startCycle": int(rounded[i]),
                    "endCycle": int(rounded[i]) + op["durationCycles"],
                    "resources": op["resources"]} for i, op in enumerate(operations)]
        makespan = max(entry["endCycle"] for entry in entries)
        schedule = {"makespanCycles": makespan, "scheduled": entries}
        if not verify_incumbent(operations, schedule) or makespan > int(rounded[n]):
            raise RuntimeError("independent integer feasibility verification failed")
    def finite_or_none(value):
        return float(value) if value is not None and math.isfinite(value) else None
    objective_value = schedule["makespanCycles"] if schedule else None
    solver_optimal = bool(result.status == 0 and schedule and
                          result.fun is not None and abs(result.fun - objective_value) <= 1e-6)
    if objective_value is not None and objective_value < lower:
        raise RuntimeError("incumbent contradicts exact integer lower bound")
    body = {"objectiveSense": "minimize", "model": "event-exclusive-integer-v1",
            "operations": operations}
    digest = hashlib.sha256(json.dumps(body, sort_keys=True, separators=(",", ":"),
                                       ensure_ascii=True).encode("ascii")).hexdigest()
    return {
        "backend": "milp", "solver": "SciPy/HiGHS", "scipyVersion": scipy.__version__,
        "objectiveSense": "minimize", "problemDigest": digest,
        "objective": objective_value, "feasible": schedule is not None,
        "provenOptimal": objective_value is not None and objective_value == lower,
        "objectiveBound": lower, "solverReportedOptimal": solver_optimal,
        "solverStatus": int(result.status), "solverDualBound": finite_or_none(getattr(result, "mip_dual_bound", None)),
        "solverMipGap": finite_or_none(getattr(result, "mip_gap", None)),
        "solverNodes": finite_or_none(getattr(result, "mip_node_count", None)),
        "solverTimeMs": solver_ms, "wallClockMs": (time.perf_counter() - start_time) * 1000,
        "timeLimitSeconds": time_limit, "schedule": schedule,
    }


if __name__ == "__main__":
    try:
        print(json.dumps(solve(json.load(sys.stdin)), allow_nan=False, sort_keys=True))
    except (ValueError, KeyError, TypeError, ImportError, RuntimeError) as exc:
        print(f"event-schedule-milp: {exc}", file=sys.stderr)
        sys.exit(2)
