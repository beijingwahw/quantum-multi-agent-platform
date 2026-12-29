"""Independent dense density-matrix Born evaluation and full strategy census."""
import json
import sys
import itertools
import numpy as np
import scipy
I=np.eye(2, dtype=complex)
pauli=[np.array([[0,1],[1,0]],complex),np.array([[0,-1j],[1j,0]],complex),np.diag([1,-1])]
psi=np.array([0,1,-1,0],complex)/np.sqrt(2)
rows=[]
for r in json.load(sys.stdin):
    vis=r["visibilityNumerator"]/r["visibilityDenominator"]
    rho=vis*np.outer(psi,psi.conj())+(1-vis)*np.eye(4)/4
    def mats(settings):
        return [[(e["alpha"]*I+sum(x*p for x,p in zip(e["beta"],pauli)))/r["effectDenominator"] for e in s] for s in settings]
    a,b=mats(r["alice"]),mats(r["bob"])
    score=0
    for t in r["terms"]:
        value=np.trace(rho@np.kron(a[t["x"]][t["a"]],b[t["y"]][t["b"]]))
        assert abs(value.imag)<1e-12
        score+=t["coefficient"]*value.real
    best=max(sum(t["coefficient"] for t in r["terms"] if aa[t["x"]]==t["a"] and bb[t["y"]]==t["b"])
             for aa in itertools.product(*(range(len(s)) for s in a)) for bb in itertools.product(*(range(len(s)) for s in b)))
    rows.append({"id":r["contextId"],"score":float(score),"localBound":best})
print(json.dumps({"scipyVersion":scipy.__version__,"rows":rows}))
