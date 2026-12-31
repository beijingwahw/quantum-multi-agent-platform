"""Dense Choi eigenvalue sandwich using orthonormal representation sectors."""
import sys,json
import numpy as np
import scipy
from scipy.linalg import eigvalsh
def normalized_choi(c):
    order=c["order"];d=2**order;C=np.zeros((d*d,d*d),complex)
    for e in c["ensemble"]:
        a,b,x,y=e["quaternion"]
        U=np.array([[a+1j*b,x+1j*y],[-x+1j*y,a-1j*b]],complex)/np.sqrt(a*a+b*b+x*x+y*y)
        V=U if order==1 else np.kron(U,U)
        vec=V.reshape(-1)/np.sqrt(d)
        C+=e["probabilityNumerator"]/e["probabilityDenominator"]*np.outer(vec,vec.conj())
    return C
def haar(order):
    if order==1:return np.eye(4)/4
    sym=np.array([[1,0,0,0],[0,1/np.sqrt(2),1/np.sqrt(2),0],[0,0,0,1]],complex)
    anti=np.array([[0,1/np.sqrt(2),-1/np.sqrt(2),0]],complex)
    H=np.zeros((16,16),complex)
    for sector in [sym,anti]:
        for a in sector:
            for b in sector:
                v=np.outer(a,b.conj()).reshape(-1)
                H+=np.outer(v,v.conj())/(4*len(sector))
    return H
def solve(c):
    C=normalized_choi(c);H=haar(c["order"]);eps=c["epsilonNumerator"]/c["epsilonDenominator"]
    lower=float(eigvalsh(C-(1-eps)*H)[0]);upper=float(eigvalsh((1+eps)*H-C)[0])
    return {"id":c["id"],"lower":lower,"upper":upper,"accepted":lower>=-1e-10 and upper>=-1e-10}
if __name__=="__main__":
    print(json.dumps({"scipyVersion":scipy.__version__,"rows":[solve(c) for c in json.load(sys.stdin)]},allow_nan=False))
