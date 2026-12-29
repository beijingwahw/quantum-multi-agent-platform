"""Independent dense stabilizer projectors and Hermitian positivity."""
import sys,json,itertools
import numpy as np
import scipy
from scipy.linalg import eigvalsh
P={"I":np.eye(2,dtype=complex),"X":np.array([[0,1],[1,0]],complex),
   "Y":np.array([[0,-1j],[1j,0]],complex),"Z":np.diag([1,-1]).astype(complex)}
def matrix(word):
    r=np.array([[1]],complex)
    for c in word:r=np.kron(r,P[c])
    return r
def solve(c):
    n=c["qubits"];D=1<<n;I=np.eye(D);R=np.zeros((D,D),complex)
    for e in c["coefficients"]:R+=e["numerator"]*matrix(e["pauli"])/(D*c["denominator"])
    labels=["".join(x) for x in itertools.product("IXYZ",repeat=n) if any(y!="I" for y in x)]
    projectors={}
    for generators in itertools.combinations(labels,n):
        A=[matrix(p) for p in generators]
        if any(not np.array_equal(a@b,b@a) for a,b in itertools.combinations(A,2)):continue
        for signs in itertools.product([-1,1],repeat=n):
            M=I.copy().astype(complex)
            for a,s in zip(A,signs):M=M@(I+s*a)/2
            if abs(np.trace(M)-1)>1e-10:continue
            key=tuple(np.round(M.real*D).astype(int).flatten())+tuple(np.round(M.imag*D).astype(int).flatten())
            projectors[key]=M
    ev=eigvalsh(R);minimum=min(np.trace(R@M).real for M in projectors.values())
    return {"id":c["id"],"census":len(projectors),"minimum":float(minimum),"negative":int(sum(ev<-1e-10)),
       "zero":int(sum(abs(ev)<=1e-10)),"positive":int(sum(ev>1e-10))}
if __name__=="__main__":
    print(json.dumps({"scipyVersion":scipy.__version__,"rows":[solve(c) for c in json.load(sys.stdin)]},allow_nan=False))
