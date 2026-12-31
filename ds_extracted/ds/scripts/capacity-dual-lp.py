"""Independent HiGHS continuous LP for capacity assignment primal/dual witnesses."""
import json
import sys
import numpy as np
import scipy
from scipy.optimize import linprog

def solve(m):
    n = len(m["agentIds"])
    t = len(m["taskIds"])
    edges = [(i, j, score) for i, row in enumerate(m["scores"])
             for j, score in enumerate(row) if score is not None]
    if not edges:
        return {"assignment": [-1]*t, "agentPrices": [0]*n, "taskPrices": [0]*t}
    mat = np.zeros((n+t, len(edges)))
    for k, (i,j,_) in enumerate(edges):
        mat[j,k] = 1
        mat[n+i,k] = 1
    r = linprog([-score for _,_,score in edges], A_ub=mat,
                b_ub=m["capacities"]+[1]*t, bounds=(0,None), method="highs")
    if not r.success:
        raise RuntimeError(r.message)
    assignment = [-1]*t
    for x,(i,j,_) in zip(r.x,edges):
        if abs(x-round(x))>1e-7:
            raise RuntimeError("unexpected fractional bipartite HiGHS result")
        if round(x):
            if assignment[i]!=-1: raise RuntimeError("duplicate assignment")
            assignment[i]=j
    # Integral fixture prices can be reconstructed from numerical LP marginals;
    # the independent TypeScript verifier must then check them exactly.
    prices = [-float(p) for p in r.ineqlin.marginals]
    if any(abs(p-round(p))>1e-7 for p in prices):
        raise RuntimeError("unexpected fractional dual price")
    prices = [round(p) for p in prices]
    return {"assignment":assignment,"agentPrices":prices[:n],"taskPrices":prices[n:]}

if __name__=="__main__":
    models=json.load(sys.stdin)
    out=[]
    for m in models:
        w=solve(m)
        scores=[p-(i%2) for i,p in enumerate(w["agentPrices"])]
        ext={**m,"taskIds":m["taskIds"]+["extension"],"scores":m["scores"]+[scores]}
        out.append({"witness":w,"candidateScores":scores,"extendedWitness":solve(ext)})
    print(json.dumps({"scipyVersion":scipy.__version__,"results":out}))
