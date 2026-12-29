"""Independent dense unitary and Kraus evolution for matched circuit probes."""
import json, sys
import numpy as np
import scipy
from scipy.linalg import hadamard
I=np.eye(2,dtype=complex)
local={"h":hadamard(2).astype(complex)/np.sqrt(2),"s":np.diag([1,1j]),"x":np.array([[0,1],[1,0]],complex),"z":np.diag([1,-1])}
out=[]
for case in json.load(sys.stdin):
    n=case["qubits"];N=2**n
    psi=np.array(case["initialRealNumerators"],float)+1j*np.array(case["initialImagNumerators"],float)
    psi/=np.linalg.norm(psi);rho=np.outer(psi,psi.conj())
    rs=[]
    for mode in ("coherent","incoherent-control","bypass"):
        A=rho.copy()
        for g in case["gates"]:
            if g["kind"]=="cnot":
                if mode=="bypass":continue
                C=np.zeros((N,N),complex)
                for i in range(N):
                    j=i^(1<<g["target"]) if (i>>g["control"])&1 else i
                    C[j,i]=1
                if mode=="incoherent-control":
                    P=np.diag([(i>>g["control"])&1 for i in range(N)]).astype(complex)
                    Q=np.eye(N)-P
                    A=P@A@P+Q@A@Q
                A=C@A@C.conj().T
            else:
                U=np.array([[1]],complex)
                for j in reversed(range(n)):U=np.kron(U,local[g["kind"]] if j==g["qubit"] else I)
                A=U@A@U.conj().T
        rs.append(float(sum(A[i,i].real for i in range(N) if (i>>case["readoutQubit"])&1==case["label"])))
    out.append({"id":case["contextId"],"probabilities":rs})
print(json.dumps({"scipyVersion":scipy.__version__,"rows":out}))
