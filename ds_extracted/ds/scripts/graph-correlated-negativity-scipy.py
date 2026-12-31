"""Independent dense partial transpose for arbitrary listed joint Z errors."""
import json
import sys
import numpy as np
import scipy
from scipy.linalg import eigvalsh

def solve(c):
    n=len(c["adjacency"])
    N=1<<n
    v=[]
    for x in range(N):
        phase=sum(1 for a in range(n) for b in range(a+1,n)
                  if c["adjacency"][a][b]=="1" and ((x>>a)&1) and ((x>>b)&1))
        v.append((-1)**phase/np.sqrt(N))
    v=np.asarray(v)
    rho=np.zeros((N,N))
    for category in c.get("pauliCategories",c.get("categories",[])):
        zmask=sum((1<<i) for i,b in enumerate(category.get("z",category.get("mask",""))) if b=="1")
        xmask=sum((1<<i) for i,b in enumerate(category.get("x","")) if b=="1")
        w=np.zeros(N)
        for x in range(N):
            w[x^xmask]=v[x]*((-1)**((x&zmask).bit_count()%2))
        rho+=int(category["weight"])/int(c["denominator"])*np.outer(w,w)
    cut=sum(1<<j for j in c["region"]);pt=np.zeros_like(rho)
    for a in range(N):
        for b in range(N):
            pt[(a&~cut)|(b&cut),(b&~cut)|(a&cut)]=rho[a,b]
    eig=eigvalsh(pt)
    return {"id":c["id"],"traceNorm":float(np.abs(eig).sum()),"trace":float(eig.sum())}
if __name__=="__main__":
    print(json.dumps({"scipyVersion":scipy.__version__,"rows":[solve(c) for c in json.load(sys.stdin)]},allow_nan=False))
