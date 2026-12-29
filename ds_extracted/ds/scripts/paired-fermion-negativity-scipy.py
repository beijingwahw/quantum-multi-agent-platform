"""Independent dense Fock-annihilation 2-RDM and particle partial transpose."""
import sys,json
import numpy as np
import scipy
from scipy.linalg import eigvalsh
def annihilate(mask,i):
    if not mask&(1<<i):return None
    return mask^(1<<i),(-1)**((mask&((1<<i)-1)).bit_count())
def state_vector(c,d):
    psi={}
    for a in c["amplitudes"]:
        mask=sum(3<<(2*i) for i in range(d) if a["mask"]&(1<<i))
        psi[mask]=a["real"]+1j*a["imaginary"]
    norm=np.sqrt(sum(abs(v)**2 for v in psi.values()))
    return {m:v/norm for m,v in psi.items()}
def solve(c):
    d=c["pairModes"];n=2*d;N=2*c["occupiedPairs"]
    rho=np.zeros((n*n,n*n),complex)
    for component in c["components"]:
        psi=state_vector(component,d);p=component["probabilityNumerator"]/component["probabilityDenominator"]
        # Columns are c_j c_i |psi>; Gram is the ordered-particle RDM
        # (the orientation of conjugation does not change trace norm).
        V=np.zeros((1<<n,n*n),complex)
        for mask,a in psi.items():
            for i in range(n):
                u=annihilate(mask,i)
                if u is None:continue
                for j in range(n):
                    v=annihilate(u[0],j)
                    if v is not None:V[v[0],i*n+j]+=a*u[1]*v[1]
        rho+=p*(V.T@V.conj())/(N*(N-1))
    pt=rho.reshape(n,n,n,n).transpose(0,3,2,1).reshape(n*n,n*n)
    ev=eigvalsh(pt)
    pure=None
    nonzero=[a for a in c["components"] if a["probabilityNumerator"]>0]
    if len(nonzero)==1:
        psi=state_vector(nonzero[0],d);W=np.zeros((1<<n,n),complex)
        for mask,a in psi.items():
            for i in range(n):
                u=annihilate(mask,i)
                if u is not None:W[u[0],i]+=u[1]*a
        spectrum=np.maximum(eigvalsh(W.T@W.conj()/N),0)
        pure=float((np.sqrt(spectrum).sum()**2-1)/2)
    return {"id":c["id"],"negativity":float(np.sum(-ev[ev<0])),"traceDeviation":float(abs(np.trace(rho)-1)),"pureFullNegativity":pure}
if __name__=="__main__":
    print(json.dumps({"scipyVersion":scipy.__version__,"rows":[solve(c) for c in json.load(sys.stdin)]},allow_nan=False))
