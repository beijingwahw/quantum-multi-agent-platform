"""Independent balanced graph edge-cut MILP (not GF(2) rank objective)."""
import json
import sys
import numpy as np
import scipy
from scipy.optimize import milp, Bounds, LinearConstraint

def solve(c):
    g=c["adjacency"]
    n=len(g)
    E=[(i,j) for i in range(n) for j in range(i+1,n) if g[i][j]=="1"]
    N=n+len(E)
    rows=[];lo=[];hi=[]
    balance=np.zeros(N);balance[:n]=1
    rows.append(balance);lo.append(c["regionSize"]);hi.append(c["regionSize"])
    # y_ij == |x_i - x_j| for integral membership x,y.
    for k,(i,j) in enumerate(E):
        for a,b,z,l,h in [(1,-1,-1,-np.inf,0),(-1,1,-1,-np.inf,0),(-1,-1,1,-np.inf,0),(1,1,1,-np.inf,2)]:
            row=np.zeros(N);row[i]=a;row[j]=b;row[n+k]=z
            rows.append(row);lo.append(l);hi.append(h)
    lower=np.zeros(N);upper=np.ones(N)
    for i in c["required"]:lower[i]=1
    for i in c["excluded"]:upper[i]=0
    objective=np.zeros(N);objective[n:]=1
    r=milp(objective,integrality=np.ones(N),bounds=Bounds(lower,upper),
        constraints=LinearConstraint(np.array(rows),np.array(lo),np.array(hi)),
        options={"mip_rel_gap":0,"time_limit":30})
    if r.status!=0 or r.x is None:
        raise RuntimeError(str(r.message))
    return {"id":c["id"],"region":[i for i,x in enumerate(r.x[:n]) if round(x)==1],
            "edges":int(round(r.fun)),"gap":float(r.mip_gap)}
if __name__=="__main__":
    print(json.dumps({"scipyVersion":scipy.__version__,"rows":[solve(c) for c in json.load(sys.stdin)]},allow_nan=False))
