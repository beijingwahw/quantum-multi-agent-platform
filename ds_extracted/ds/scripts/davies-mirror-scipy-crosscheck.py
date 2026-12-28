"""Independent small full Pauli-error generator and orthogonal sector spectra."""
import json
import sys
import numpy as np
from scipy.linalg import eigh, null_space

def bits(p):
    x=sum((a in "XY")<<i for i,a in enumerate(p))
    z=sum((a in "ZY")<<i for i,a in enumerate(p))
    return x,z

def solve(c):
    n=c["qubits"]
    P=[bits(s["pauli"]) for s in c["stabilizers"]]
    N=1<<(2*n)
    G=[x|(z<<n) for x,z in P]
    span={0}
    for g in G:
        span|={x^g for x in list(span)}
    reps={min(x^g for g in span) for x in range(N)}
    mask=(1<<n)-1
    E=np.array([sum(((x&(v>>n))^(z&(v&mask))).bit_count()%2 for x,z in P) for v in range(N)])
    q=c["odds"]["numerator"]/c["odds"]["denominator"]
    Q=np.zeros((N,N))
    for i in range(N):
        for b in range(2*n):
            j=i^(1<<b)
            Q[i,j]=1/(1+q**int(E[j]-E[i]))
        Q[i,i]=-Q[i].sum()
    # Exact reversibility analytically; numerical symmetric form for reference.
    S=np.sqrt(np.maximum(Q*Q.T,0))
    np.fill_diagonal(S,np.diag(Q))
    U=np.zeros((N,len(reps)))
    for j,r in enumerate(sorted(reps)):
        for g in span: U[r^g,j]=1/np.sqrt(len(span))
    C=null_space(U.T)
    cross=np.max(np.abs(U.T@S@C)) if C.size else 0.0
    uncharged=eigh(-(U.T@S@U),eigvals_only=True)
    charged=eigh(-(C.T@S@C),eigvals_only=True) if C.size else []
    full=eigh(-S,eigvals_only=True)
    return {"id":c["id"],"fullStates":N,"quotientStates":len(reps),"crossNormMax":float(cross),
            "unchargedGap":float(uncharged[1]),"chargedGap":float(charged[0]) if len(charged) else None,
            "fullClassicalGap":float(full[1])}
if __name__=="__main__":
    print(json.dumps([solve(c) for c in json.load(sys.stdin)],allow_nan=False,separators=(",",":")))
