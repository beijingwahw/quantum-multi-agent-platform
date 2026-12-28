"""Independent SciPy/HiGHS linearization of the platform's soft assignment QUBO.

The same binary polynomial is solved, not a stronger hard-assignment model.
Original variables are binary; auxiliary products are continuous in [0,1]
and enforced exactly by three linear inequalities. Numerical status is not
a proof of the dyadic optimum; the TypeScript verifier independently checks
the bitstring and bounded exhaustive reference. No implicit installation.
"""
from __future__ import annotations

import hashlib
import json
import math
import struct
import sys
import time
from fractions import Fraction

MODEL = "assignment-soft-qubo-v1"
MAX_VARIABLES = 128
MAX_COEFFICIENT = 1e12


def coefficient(value):
    if type(value) not in (int, float) or not math.isfinite(value) or abs(value) > MAX_COEFFICIENT:
        raise ValueError("QUBO coefficient outside bounded numerical MILP range")
    return float(value)


def bits_hex(value):
    return struct.pack(">d", 0.0 if value == 0 else value).hex()


def normalize(raw):
    n = raw["nVariables"]
    if raw.get("model") != MODEL or type(n) is not int or not 1 <= n <= MAX_VARIABLES:
        raise ValueError("invalid bounded assignment QUBO model")
    assignment_digest = raw["assignmentDigest"]
    if (not isinstance(assignment_digest, str) or len(assignment_digest) != 64
            or any(c not in "0123456789abcdef" for c in assignment_digest)):
        raise ValueError("invalid assignment interpretation digest")
    if not isinstance(raw["linear"], list) or len(raw["linear"]) != n:
        raise ValueError("QUBO linear coefficients must cover the declared variable order")
    linear = [coefficient(v) for v in raw["linear"]]
    offset = coefficient(raw["offset"])
    if not isinstance(raw["quadratic"], list) or len(raw["quadratic"]) > n*(n-1)//2:
        raise ValueError("invalid QUBO pair collection")
    pairs = []
    for item in raw["quadratic"]:
        i, j, c = item["left"], item["right"], coefficient(item["coefficient"])
        if type(i) is not int or type(j) is not int or not 0 <= i < j < n or c == 0:
            raise ValueError("invalid canonical QUBO pair")
        if pairs and (i,j) <= pairs[-1][:2]:
            raise ValueError("duplicate or unsorted canonical QUBO pair")
        pairs.append((i,j,c))
    canonical = [MODEL, assignment_digest, n, bits_hex(offset),
                 [bits_hex(x) for x in linear],
                 [[i,j,bits_hex(c)] for i,j,c in pairs]]
    digest = hashlib.sha256(json.dumps(canonical, separators=(",", ":"),
                                       ensure_ascii=True).encode("ascii")).hexdigest()
    if digest != raw["problemDigest"]:
        raise ValueError("QUBO digest mismatch")
    return n, linear, pairs, offset, digest


def exact_energy(bits, linear, pairs, offset):
    value = Fraction.from_float(offset)
    for i, c in enumerate(linear):
        if bits[i] == 1:
            value += Fraction.from_float(c)
    for i, j, c in pairs:
        if bits[i] == 1 and bits[j] == 1:
            value += Fraction.from_float(c)
    units = value * (1 << 1074)
    if units.denominator != 1:
        raise RuntimeError("non-dyadic canonical coefficient")
    return value, str(units.numerator)


def solve(request):
    start = time.perf_counter()
    n, linear, pairs, offset, digest = normalize(request["model"])
    limit = request.get("timeLimitSeconds", 10)
    if type(limit) not in (int,float) or not math.isfinite(limit) or not 0 < limit <= 60:
        raise ValueError("timeLimitSeconds must be in (0,60]")
    import numpy as np
    import scipy
    from scipy.optimize import Bounds, LinearConstraint, milp
    from scipy.sparse import coo_array

    num_vars = n + len(pairs)
    row_ids, col_ids, coefficients, uppers = [], [], [], []
    def add_row(terms, upper):
        row=len(uppers)
        for col, value in terms:
            row_ids.append(row); col_ids.append(col); coefficients.append(value)
        uppers.append(upper)
    for k,(i,j,_) in enumerate(pairs,n):
        # y <= x_i, y <= x_j, y >= x_i + x_j - 1
        add_row([(k,1),(i,-1)],0)
        add_row([(k,1),(j,-1)],0)
        add_row([(i,1),(j,1),(k,-1)],1)
    constraints = None
    if pairs:
        matrix = coo_array((np.array(coefficients,dtype=float),
                            (np.array(row_ids,dtype=np.int32),np.array(col_ids,dtype=np.int32))),
                           shape=(len(uppers),num_vars)).tocsc()
        constraints = LinearConstraint(matrix, -np.inf, np.array(uppers,dtype=float))
    c = np.array(linear+[v for _,_,v in pairs],dtype=float)
    integrality=np.zeros(num_vars,dtype=np.uint8); integrality[:n]=1
    solve_start=time.perf_counter()
    result=milp(c,integrality=integrality,bounds=Bounds(np.zeros(num_vars),np.ones(num_vars)),
                constraints=constraints,options={"time_limit":float(limit),"mip_rel_gap":0.0})
    solver_ms=(time.perf_counter()-solve_start)*1000
    bits=objective=exact_numerator=None
    reported_optimal=False
    if result.x is not None:
        x=result.x
        if len(x)!=num_vars or not np.all(np.isfinite(x)):
            raise RuntimeError("nonfinite or incomplete QUBO MILP incumbent")
        rounded=np.rint(x[:n])
        if np.max(np.abs(rounded-x[:n]))>1e-6 or np.any((rounded!=0)&(rounded!=1)):
            raise RuntimeError("QUBO MILP bitstring is not binary within tolerance")
        bits=[int(v) for v in rounded]
        for k,(i,j,_) in enumerate(pairs,n):
            if abs(x[k]-bits[i]*bits[j])>1e-6:
                raise RuntimeError("QUBO MILP auxiliary product witness mismatch")
        energy,exact_numerator=exact_energy(bits,linear,pairs,offset)
        objective=float(energy)
        scale=max(1.0,abs(offset)+sum(abs(v) for v in linear)+sum(abs(c) for _,_,c in pairs))
        if result.fun is None or not math.isfinite(result.fun) or abs(result.fun+offset-objective)>1e-6*scale:
            raise RuntimeError("QUBO MILP numerical objective contradicts independently evaluated incumbent")
        reported_optimal=bool(result.status==0)
    bound=getattr(result,"mip_dual_bound",None)
    bound=float(bound)+offset if bound is not None and math.isfinite(bound) else None
    return {
        "problemDigest":digest,"backend":"milp","solver":"SciPy/HiGHS","solverVersion":scipy.__version__,
        "objectiveSense":"minimize","bits":bits,"objective":objective,"exactObjectiveNumerator":exact_numerator,
        "solverReportedOptimal":reported_optimal,"solverStatus":int(result.status),"solverDualBound":bound,
        "wallClockMs":(time.perf_counter()-start)*1000,"solverTimeMs":solver_ms,"timeLimitSeconds":float(limit),
    }


if __name__ == "__main__":
    print(json.dumps(solve(json.load(sys.stdin)),allow_nan=False,separators=(",",":")))
