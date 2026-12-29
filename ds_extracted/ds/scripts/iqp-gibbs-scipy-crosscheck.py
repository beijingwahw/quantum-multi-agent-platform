"""Independent dense matrix IQP basis and exact finite Gibbs free energy."""
import json
import sys
import numpy as np
import scipy
from scipy.linalg import expm, eigvalsh
from scipy.special import logsumexp
X=np.array([[0,1],[1,0]],complex)
Y=np.array([[0,-1j],[1j,0]],complex)
Z=np.diag([1,-1]).astype(complex)
I=np.eye(2,dtype=complex)
def kron_many(mats):
    v=np.array([[1]],complex)
    for m in reversed(mats):v=np.kron(v,m)
    return v
def solve(c):
    n=c["qubits"];N=1<<n;beta=c["beta"]
    def one(a):
        return expm(-.5j*a["rz"]*Z)@expm(-.5j*a["ry"]*Y)@expm(-.5j*a["rx"]*X)
    def term(sites,op):
        return kron_many([op if q in sites else I for q in range(n)])
    H=np.zeros((N,N),complex);P=np.zeros_like(H)
    for e in c["zz"]:H+=e["coefficient"]*term([e["left"],e["right"]],Z)
    for q,h in enumerate(c["xCoefficients"]):H+=h*term([q],X)
    for e in c["iqp"]:P+=e["angle"]/2*term([e["left"],e["right"]],Z)
    U=kron_many([one(a) for a in c["after"]])@expm(-1j*P)@kron_many([one(a) for a in c["before"]])
    energies=np.diag(U.conj().T@H@U).real
    F=-logsumexp(-beta*energies)/beta
    globalF=-logsumexp(-beta*eigvalsh(H))/beta
    return {"id":c["id"],"energies":energies.tolist(),"optimalFreeEnergy":float(F),"globalFreeEnergy":float(globalF),
      "unitaryDeviation":float(np.linalg.norm(U.conj().T@U-np.eye(N)))}
if __name__=="__main__":
    print(json.dumps({"scipyVersion":scipy.__version__,"rows":[solve(c) for c in json.load(sys.stdin)]},allow_nan=False))
