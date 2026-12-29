"""Direct dense Kronecker Hadamard reference for independent kernel overlaps."""
import json,sys
import numpy as np
import scipy
from scipy.linalg import hadamard
def solve(c):
    n=c["qubits"];D=1<<n;beta=c["bandwidth"]
    H=hadamard(D,dtype=float)/np.sqrt(D)
    def state(x,b=beta):
        psi=np.zeros(D,complex);psi[0]=1
        phase=np.zeros(D)
        for e in c["edges"]:
            support=e["support"]
            sign=np.array([(-1)**sum((w>>j)&1 for j in support) for w in range(D)])
            coef=b*x[support[0]] if len(support)==1 else e["coefficient"]*np.prod([np.pi-b*x[j] for j in support])
            phase+=sign*coef
        U=np.exp(1j*phase)
        for _ in range(c["repetitions"]):psi=U*(H@psi)
        return psi
    a,b=state(c["left"]),state(c["right"])
    h=1e-6;origin=state(c["left"],0)
    derivative=(state(c["left"],h)-state(c["left"],-h)-state(c["right"],h)+state(c["right"],-h))/(2*h)
    metric=float(np.vdot(derivative,derivative).real-abs(np.vdot(origin,derivative))**2)
    return {"id":c["id"],"fidelity":float(abs(np.vdot(a,b))**2),"metric":metric}
if __name__=="__main__":
    print(json.dumps({"scipyVersion":scipy.__version__,"rows":[solve(c) for c in json.load(sys.stdin)]},allow_nan=False))
