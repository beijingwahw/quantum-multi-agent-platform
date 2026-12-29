"""Independent dense Choi trace norm and one-qubit output singular value."""
import sys,json
import numpy as np
import scipy
from scipy.linalg import eigvalsh,svdvals
P={"I":np.eye(2,dtype=complex),"X":np.array([[0,1],[1,0]],complex),
   "Y":np.array([[0,-1j],[1j,0]],complex),"Z":np.diag([1,-1]).astype(complex)}
def pauli(word):
    m=np.array([[1]],complex)
    for c in word:m=np.kron(m,P[c])
    return m
def solve(c):
    n=len(c["reference"]["orderedQubits"]);d=1<<n
    def choi(m):
        C=np.zeros((d*d,d*d),complex)
        for e in m["outcomes"]:
            v=pauli(e["pauli"]).reshape(-1)/np.sqrt(d)
            C+=e["numerator"]/e["denominator"]*np.outer(v,v.conj())
        return C
    def output(m,rho):
        result=np.zeros_like(rho)
        for e in m["outcomes"]:
            A=pauli(e["pauli"])
            result+=e["numerator"]/e["denominator"]*A@rho@A.conj().T
        return result
    delta=choi(c["candidate"])-choi(c["reference"])
    vals=eigvalsh(delta)
    unassisted=None
    if n==1:
        M=np.array([[np.trace(P[a]@(output(c["candidate"],P[b])-output(c["reference"],P[b]))).real/2
                    for b in "XYZ"] for a in "XYZ"])
        unassisted=float(svdvals(M)[0])
    return {"id":c["id"],"spectrum":vals.tolist(),"diamondNorm":float(np.abs(vals).sum()),"unassisted":unassisted}
if __name__=="__main__":
    print(json.dumps({"scipyVersion":scipy.__version__,"rows":[solve(c) for c in json.load(sys.stdin)]},allow_nan=False))
