"""Independent dense noisy graph-state partial transpose."""
import json
import sys
import numpy as np
import scipy
from scipy.linalg import eigvalsh

def solve(c):
    g=c["adjacency"]
    n=len(g)
    N=1<<n
    signs=[]
    for x in range(N):
        phase=sum(1 for a in range(n) for b in range(a+1,n)
                  if g[a][b]=="1" and ((x>>a)&1) and ((x>>b)&1))
        signs.append((-1)**phase)
    v=np.array(signs,dtype=float)/np.sqrt(N)
    rho=np.outer(v,v)
    rates=[p["numerator"]/p["denominator"] for p in c["independentZ"]]
    for a in range(N):
        for b in range(N):
            rho[a,b]*=np.prod([1-2*rates[j] for j in range(n) if ((a^b)>>j)&1])
    mask=sum(1<<j for j in c["region"])
    pt=np.zeros_like(rho)
    for a in range(N):
        for b in range(N):
            pt[(a&~mask)|(b&mask),(b&~mask)|(a&mask)]=rho[a,b]
    eig=eigvalsh(pt)
    return {"id":c["id"],"traceNorm":float(np.abs(eig).sum()),"trace":float(eig.sum()),"negative":int(np.sum(eig<-1e-10))}
if __name__=="__main__":
    print(json.dumps({"scipyVersion":scipy.__version__,"rows":[solve(c) for c in json.load(sys.stdin)]},allow_nan=False))
