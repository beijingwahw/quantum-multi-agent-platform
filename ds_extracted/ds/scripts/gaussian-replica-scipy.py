"""Independent dense and exterior-Fock replica expectation census."""
import itertools
import json
import sys
import numpy as np
import scipy
from scipy.linalg import eigh, det

rows=[]
for case in json.load(sys.stdin):
    P=(np.array(case["projectorRealNumerators"])+1j*np.array(case["projectorImagNumerators"]))/case["projectorDenominator"]
    s=P.shape[0]
    r=len(case["regionalPermutations"][0])
    n=s*r
    perm=case["regionalPermutations"]+[list(range(1,r+1))]
    O=np.zeros((n,n))
    image=[]
    sign=[]
    for i,reg in enumerate(case["siteRegions"]):
        for j,v in enumerate(perm[reg]):
            image.append(i*r+abs(v)-1)
            sign.append(1 if v>0 else -1)
            O[image[-1],i*r+j]=sign[-1]
    PP=np.kron(P,np.eye(r))
    dense=det(np.eye(n)-PP+PP@O@PP)
    eig,vec=eigh(P)
    V=np.kron(vec[:,eig>.5],np.eye(r))
    k=V.shape[1]
    coeff={ix:det(V[list(ix),:]) if k else 1 for ix in itertools.combinations(range(n),k)}
    fock=0j
    for ix,c in coeff.items():
        mapped=[image[i] for i in ix]
        parity=sum(mapped[i]>mapped[j] for i in range(k) for j in range(i+1,k))
        phase=(-1)**parity*np.prod([sign[i] for i in ix],dtype=int)
        fock+=np.conj(coeff[tuple(sorted(mapped))])*c*phase
    rows.append({"id":case["contextId"],"dense":[dense.real,dense.imag],"fock":[fock.real,fock.imag],"terms":len(coeff)})
print(json.dumps({"scipyVersion":scipy.__version__,"rows":rows}))
