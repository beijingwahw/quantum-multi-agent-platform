"""Independent dense single-photon POVM and full-outcome Born census."""
import json
import sys
import numpy as np
import scipy
I=np.eye(2,dtype=complex)
pauli=[np.array([[0,1],[1,0]],complex),np.array([[0,-1j],[1j,0]],complex),np.diag([1,-1])]
psi=np.array([0,1,-1,0],complex)/np.sqrt(2)
def p(x):return x["numerator"]/x["denominator"]
def effects(s):
    direction=np.array(s["directionNumerators"])/s["directionDenominator"]
    operator=sum(q*m for q,m in zip(direction,pauli))
    plus=(I+operator)/2
    minus=(I-operator)/2
    a=p(s["plusDelivery"])*(I-p(s["plusIndistinguishability"])*minus)/4
    b=p(s["minusDelivery"])*(I-p(s["minusIndistinguishability"])*plus)/4
    return [a,b,I-a-b]
rows=[]
for case in json.load(sys.stdin):
    v=p(case["visibility"]);rho=v*np.outer(psi,psi.conj())+(1-v)*np.eye(4)/4
    A=list(map(effects,case["alice"]));B=list(map(effects,case["bob"]))
    post=0;raw=0;supports=[]
    for x in range(2):
        for y in range(2):
            w=np.array([[np.trace(rho@np.kron(a,b)).real for b in B[y]] for a in A[x]])
            assert w.min()>-1e-13 and abs(w.sum()-1)<1e-12
            s=-1 if (x,y)==(1,1) else 1
            q=w[:2,:2].sum();supports.append(float(q))
            raw+=s*np.array([1,-1,1])@w@np.array([1,-1,1])
            if q>1e-15 and post is not None:
                post+=s*np.array([1,-1])@w[:2,:2]@np.array([1,-1])/q
            else:post=None
    rows.append({"id":case["contextId"],"raw":float(raw),"post":None if post is None else float(post),"supports":supports})
print(json.dumps({"scipyVersion":scipy.__version__,"rows":rows}))
