"""Independent finite binary-factor heat bath spectral reference."""
import json
import sys
import scipy
import numpy as np
from scipy.linalg import eigh

def gap(factor,q):
    n=factor["bits"]
    checks=[int(x[::-1],2) for x in factor["checks"]]
    N=1<<n
    energy=[sum((x&v).bit_count()%2 for v in checks) for x in range(N)]
    Q=np.zeros((N,N))
    for x in range(N):
        for j in range(n):
            y=x^(1<<j)
            Q[x,y]=1/(1+q**(energy[y]-energy[x]))
        Q[x,x]=-Q[x].sum()
    S=np.sqrt(np.maximum(Q*Q.T,0))
    np.fill_diagonal(S,np.diag(Q))
    return float(eigh(-S,eigvals_only=True)[1])
def solve(c):
    o=c["odds"]
    q=o["numerator"]/o["denominator"]
    return {"id":c["id"],"gapA":gap(c["factorA"],q),"gapB":gap(c["factorB"],q)}
if __name__=="__main__":
    print(json.dumps({"scipyVersion":scipy.__version__,"rows":[solve(c) for c in json.load(sys.stdin)]},allow_nan=False,separators=(",",":")))
