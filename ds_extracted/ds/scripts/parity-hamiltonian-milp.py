"""Independent exact-integer XOR model (SciPy/HiGHS numerical MILP + witness)."""
import json
import math
import sys
import time


def solve(q):
    import scipy
    import numpy as np
    from scipy.optimize import Bounds, LinearConstraint, milp
    n, terms = q["qubits"], q["terms"]
    m = len(terms)
    if type(n) is not int or not 1 <= n <= 16 or not 1 <= m <= 64:
        raise ValueError("bounded parity MILP context")
    ids=set()
    for t in terms:
        if not isinstance(t["id"],str) or not t["id"].strip() or t["id"] in ids or not isinstance(t["support"],str) or len(t["support"])!=n or any(x not in "01" for x in t["support"]) or type(t["coefficient"]) is not int or not 0<abs(t["coefficient"])<=1000000:
            raise ValueError("invalid parity MILP term")
        ids.add(t["id"])
    # Integer parity equation sum_i H[j,i] x_i = z_j + 2*k_j.
    # E = sum c_j - 2 sum c_j*z_j.
    N=n+2*m
    A=np.zeros((m,N)); upper=np.ones(N); cost=np.zeros(N)
    constant=sum(t["coefficient"] for t in terms)
    for j,t in enumerate(terms):
        A[j,:n]=[int(b) for b in t["support"]];A[j,n+j]=-1;A[j,n+m+j]=-2
        upper[n+m+j]=t["support"].count("1")//2
        cost[n+j]=-2*t["coefficient"]
    constraints=LinearConstraint(A,np.zeros(m),np.zeros(m))
    bounds=Bounds(np.zeros(N),upper)
    def optimize(sense):
        start=time.perf_counter()
        result=milp(sense*cost,integrality=np.ones(N),bounds=bounds,constraints=constraints,options={"time_limit":10})
        elapsed=(time.perf_counter()-start)*1000
        if not result.success or result.x is None:
            return {"status":"unresolved","solverStatus":int(result.status),"wallClockMs":elapsed}
        bits=np.rint(result.x).astype(np.int64)
        if np.max(np.abs(result.x-bits))>1e-6 or np.any(bits<0) or np.any(bits>upper) or np.any(A@bits!=0):
            raise ValueError("invalid MILP parity witness")
        x=bits[:n];energy=sum(t["coefficient"]*(-1 if sum(int(b)*int(y) for b,y in zip(t["support"],x))%2 else 1) for t in terms)
        if not math.isfinite(result.fun) or abs(constant+sense*result.fun-energy)>1e-6:
            raise ValueError("MILP objective mismatch")
        return {"status":"optimal","energy":energy,"bits":"".join(str(int(b)) for b in x),"wallClockMs":elapsed}
    return {"solverVersion":scipy.__version__,"minimum":optimize(1),"maximum":optimize(-1)}


if __name__=="__main__":
    print(json.dumps(solve(json.load(sys.stdin))))
