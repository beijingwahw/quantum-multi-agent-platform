"""Independent dense spectral and ordered-moment witness for restricted observables."""
import json,sys
import numpy as np
import scipy
from scipy.linalg import eigvalsh,expm,eigh
X=np.array([[0,1],[1,0]],complex)
Y=np.array([[0,-1j],[1j,0]],complex)
Z=np.diag([1,-1]).astype(complex)
def C(i,j):
    r=np.zeros((3,3),complex);r[i,j]=r[j,i]=1
    return r
def D(i,j):
    r=np.zeros((3,3),complex);r[i,j]=-1j;r[j,i]=1j
    return r
basis=[C(0,1),D(0,1),C(0,2)]
rng=np.random.default_rng(261240167)
def solve(c):
    a,b=c["visibleCoupling"],c["extraCoupling"]
    v,V=eigh(a*basis[2]+b*C(1,2))
    z=int(np.argmin(np.abs(v)))
    weights=np.abs(V[0,:])**2
    x=rng.uniform(-2,2,3)
    A=sum(k*P for k,P in zip(x,[X,Y,Z]))
    B=sum(k*P for k,P in zip(x,basis))
    f=np.trace(expm(1j*A))/2
    g=expm(1j*B)[0,0]
    qubit=np.trace(X@Y)/2
    qutrit=(basis[0]@basis[1])[0,0]
    return {"id":c["id"],"zeroWeight":float(weights[z]),"otherWeights":[float(weights[i]) for i in range(3) if i!=z],
      "radius":float(np.max(np.abs(v))),"restrictedCharacteristicError":float(abs(f-g)),"orderedMomentDifferenceImag":float((qutrit-qubit).imag)}
if __name__=="__main__":
    print(json.dumps({"scipyVersion":scipy.__version__,"rows":[solve(c) for c in json.load(sys.stdin)]},allow_nan=False))
