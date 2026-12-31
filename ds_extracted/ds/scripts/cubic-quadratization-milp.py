"""Independent SciPy/HiGHS Boolean monomial linearization reference."""
import json
import sys
import time
import numpy as np
import scipy
from scipy.optimize import Bounds, LinearConstraint, milp

def solve(model):
    n = int(model["variables"])
    terms = [(t["variables"], int(t["coefficient"])) for t in model["terms"]]
    if any(abs(c) > 10**8 for _, c in terms):
        raise ValueError("crosscheck coefficient outside conservative float domain")
    products = [v for v, _ in terms if len(v) >= 2]
    size = n + len(products)
    objective = np.zeros(size)
    constant = 0
    constraints = []
    lower = []
    upper = []
    j = n
    for variables, coefficient in terms:
        if len(variables) == 0:
            constant += coefficient
        elif len(variables) == 1:
            objective[variables[0]] += coefficient
        else:
            objective[j] += coefficient
            for i in variables:
                row = np.zeros(size)
                row[j] = 1
                row[i] = -1
                constraints.append(row)
                lower.append(-np.inf)
                upper.append(0)
            row = np.zeros(size)
            row[j] = 1
            for i in variables:
                row[i] -= 1
            constraints.append(row)
            lower.append(1 - len(variables))
            upper.append(np.inf)
            j += 1
    constraint = LinearConstraint(np.asarray(constraints), lower, upper) if constraints else None
    start = time.perf_counter()
    result = milp(objective, integrality=np.ones(size), bounds=Bounds(np.zeros(size), np.ones(size)),
                  constraints=constraint, options={"time_limit": 10, "mip_rel_gap": 0})
    elapsed = time.perf_counter() - start
    if result.status != 0 or result.x is None:
        raise RuntimeError(f"nonoptimal MILP: {result.status} {result.message}")
    bits = np.rint(result.x).astype(int)
    if np.max(np.abs(result.x - bits)) > 1e-6 or any(v not in (0, 1) for v in bits):
        raise RuntimeError("bad MILP integrality witness")
    for j, v in enumerate(products):
        if bits[n + j] != int(all(bits[i] == 1 for i in v)):
            raise RuntimeError("monomial linearization witness mismatch")
    energy = sum(c for v, c in terms if all(bits[i] == 1 for i in v))
    if abs(float(result.fun) + constant - energy) > 1e-5:
        raise RuntimeError("reported objective mismatch")
    return {"status": "solver-reported-optimal", "energy": str(energy),
            "bits": "".join(str(v) for v in bits[:n]), "seconds": elapsed,
            "nodeCount": int(result.mip_node_count or 0), "mipGap": float(result.mip_gap or 0)}

if __name__ == "__main__":
    cases = json.load(sys.stdin)
    print(json.dumps({"scipyVersion": scipy.__version__, "results": [solve(c) for c in cases]}))
