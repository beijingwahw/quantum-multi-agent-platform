"""Independent dense SciPy matrix exponentiation and analytic tangent oracle."""
import json
import sys
import numpy as np
from scipy import __version__ as scipy_version
from scipy.linalg import expm
X=np.array([[0,1],[1,0]],dtype=complex)
Z=np.diag([1,-1]).astype(complex)
I=np.eye(2,dtype=complex)
def operator(n,i,p):
    # Computational index bit zero is the least-significant tensor factor.
    out=np.array([[1]],dtype=complex)
    for q in reversed(range(n)):
        out=np.kron(out,p if q==i else I)
    return out
results=[]
for case in json.load(sys.stdin):
    n=len(case["fields"])
    d=2**n
    C=np.zeros((d,d),dtype=complex)
    B=np.zeros_like(C)
    for i,h in enumerate(case["fields"]):
        C+=h*operator(n,i,Z)
        B+=operator(n,i,X)
    for e in case["couplings"]:
        C+=e["coefficient"]*operator(n,e["left"],Z)@operator(n,e["right"],Z)
    gates=[C if i%2==0 else B for i in range(len(case["angles"]))]
    U=[expm(-1j*a*G) for a,G in zip(case["angles"],gates)]
    psi=np.ones(d,dtype=complex)/np.sqrt(d)
    prefix=[psi]
    for gate in U:
        prefix.append(gate@prefix[-1])
    final=prefix[-1]
    derivatives=[]
    for i,G in enumerate(gates):
        tangent=-1j*G@prefix[i+1]
        for gate in U[i+1:]:
            tangent=gate@tangent
        derivatives.append(tangent)
    D=np.stack(derivatives,axis=1)
    D=D-np.outer(final,final.conj()@D)
    F=4*(D.conj().T@D).real
    grad=2*(D.conj().T@C@final).real
    E=float((final.conj()@C@final).real)
    results.append({"energy":E,"gradient":grad.tolist(),"metric":F.tolist()})
print(json.dumps({"scipy":scipy_version,"rows":results}))
