"""Dense independent two-spin partial transpose and characteristic-function replay."""
import json
import numpy as np
import scipy
from scipy.linalg import eigvalsh,expm
P={"I":np.eye(2,dtype=complex),"X":np.array([[0,1],[1,0]],complex),
   "Y":np.array([[0,-1j],[1j,0]],complex),"Z":np.diag([1,-1]).astype(complex)}
G={(a+b):np.kron(A,B) for a,A in P.items() for b,B in P.items()}
rng=np.random.default_rng(261240167)
def solve(i):
    if i%4==0:
        a=rng.integers(-2,3,2)+1j*rng.integers(-2,3,2);b=rng.integers(-2,3,2)+1j*rng.integers(-2,3,2)
        v=np.kron(a,b)
    else:v=rng.integers(-2,3,4)+1j*rng.integers(-2,3,4)
    if not np.any(v):v[0]=1
    r=np.outer(v,v.conj())
    if i%4==2:r+=4*np.eye(4)
    if i%4==3:r+=64*np.eye(4)
    denominator=int(round(np.trace(r).real))
    coeff=[{"pauli":p,"numerator":int(round(np.trace(r@A).real))} for p,A in G.items()]
    rho=r/denominator
    def pt(M,mask):
        axes=[0,1,2,3]
        for q in range(2):
            if mask&(1<<q):axes[q],axes[q+2]=axes[q+2],axes[q]
        return M.reshape(2,2,2,2).transpose(axes).reshape(4,4)
    cases=[]
    xi=rng.normal(size=6)
    H=sum(xi[j]*G[p] for j,p in enumerate(["XI","YI","ZI","IX","IY","IZ"]))
    target=np.trace(rho@expm(1j*H))
    for mask in range(4):
        M=pt(rho,mask);ev=eigvalsh(M)
        transformed=np.trace(M@expm(1j*pt(H,mask)))
        cases.append({"negative":int(np.sum(ev<-1e-10)),"positive":int(np.sum(ev>1e-10)),
                      "zero":int(np.sum(np.abs(ev)<=1e-10)),"characteristicError":float(abs(target-transformed))})
    return {"request":{"contextId":str(i),"factors":["A","B"],"denominator":denominator,"coefficients":coeff},"cases":cases}
if __name__=="__main__":
    print(json.dumps({"scipyVersion":scipy.__version__,"rows":[solve(i) for i in range(32)]},allow_nan=False))
