"""Independent SciPy/HiGHS assignment MILP for bounded magic batches."""
import json
import math
import sys
import time


def solve(q):
    import scipy
    import numpy as np
    from scipy.optimize import Bounds, LinearConstraint, milp
    from scipy.sparse import lil_matrix
    start = time.perf_counter()
    rotations, F, qubits = q["rotations"], q["factories"], q["qubits"]
    n = len(rotations)
    if not 1 <= n <= 16 or type(F) is not int or not 1 <= F <= 512 or type(qubits) is not int or not 1 <= qubits <= 128:
        raise ValueError("bounded rotation MILP context")
    ids = set()
    for r in rotations:
        if not isinstance(r["id"], str) or not r["id"].strip() or r["id"] in ids or len(r["pauli"]) != qubits or any(a not in "IXYZ" for a in r["pauli"]) or set(r["pauli"]) == {"I"}:
            raise ValueError("invalid rotation")
        ids.add(r["id"])
    pairs = [(i,j) for j in range(n) for i in range(j)
             if sum(a != "I" and b != "I" and a != b for a,b in zip(rotations[i]["pauli"],rotations[j]["pauli"])) % 2]
    # x[i,b] binary: operation i uses batch b; continuous C is maximum batch index + 1.
    m = n*n + 1
    A = lil_matrix((3*n+len(pairs),m),dtype=float)
    lo = np.full(A.shape[0],-np.inf)
    hi = np.full(A.shape[0],np.inf)
    for i in range(n):
        A[i,i*n:(i+1)*n]=1;lo[i]=hi[i]=1
        for b in range(n): A[n+b,i*n+b]=1
        A[2*n+i,i*n:(i+1)*n]=np.arange(1,n+1)
        A[2*n+i,-1]=-1
        hi[2*n+i]=0
    hi[n:2*n]=F
    for k,(i,j) in enumerate(pairs):
        row=3*n+k
        A[row,i*n:(i+1)*n]=np.arange(n)
        A[row,j*n:(j+1)*n]=-np.arange(n)
        hi[row]=-1
    c=np.zeros(m);c[-1]=1
    integrality=np.ones(m,dtype=int);integrality[-1]=0
    upper=np.ones(m);upper[-1]=n
    result=milp(c,integrality=integrality,bounds=Bounds(np.zeros(m),upper),
                constraints=LinearConstraint(A.tocsr(),lo,hi),options={"time_limit":15})
    elapsed=(time.perf_counter()-start)*1000
    if not result.success or result.x is None:
        return {"status":"unresolved","solverStatus":int(result.status),"solverVersion":scipy.__version__,"wallClockMs":elapsed}
    matrix=result.x[:-1].reshape((n,n)); rounded=np.rint(matrix)
    if np.max(np.abs(matrix-rounded))>1e-6 or not np.all(rounded.sum(axis=1)==1):
        raise ValueError("invalid MILP bit witness")
    at=np.argmax(rounded,axis=1)
    if any(at[i]>=at[j] for i,j in pairs) or any(sum(at==b)>F for b in range(n)):
        raise ValueError("invalid MILP constraints")
    count=int(max(at)+1)
    if not math.isfinite(result.fun) or abs(result.fun-count)>1e-6:
        raise ValueError("invalid MILP objective")
    # Compress any idle batches; an optimal witness cannot have an idle one.
    batches=[[r["id"] for i,r in enumerate(rotations) if at[i]==b] for b in range(count)]
    if any(not batch for batch in batches): raise ValueError("unexpected idle optimal batch")
    return {"status":"optimal","batchCount":count,"batches":batches,"solverVersion":scipy.__version__,"wallClockMs":elapsed}


if __name__ == "__main__":
    print(json.dumps(solve(json.load(sys.stdin))))
