"""Independent dynamical-projector and truncated bosonic-Fock spectral references."""
import itertools
import json
import sys
import numpy as np
import scipy
from scipy.linalg import norm

rows = []
for c in json.load(sys.stdin):
    n = len(c["energies"])
    e = np.array(c["energies"], dtype=float) / c["energyDenominator"]
    lv = np.r_[e, -e]
    sigma = np.diag(np.r_[np.ones(n), -np.ones(n)])
    selected = c["mode"]
    deriv = []
    blocks = []
    for direction in ("mu", "nu"):
        a = np.zeros((n, n), complex)
        b = a.copy()
        for t in c["transitions"]:
            i, j = t["first"], t["second"]
            x = complex(*t[direction]) / c["couplingDenominator"]
            if t["sector"] == "number":
                a[i, j] = x
                a[j, i] = x.conjugate()
            else:
                b[i, j] = b[j, i] = x
        blocks.append((a, b))
        h = np.block([[a,b],[b.conjugate(),a.conjugate()]])
        d = sigma @ h
        p = np.zeros_like(d)
        for m in range(2*n):
            if m == selected:
                continue
            p[m, selected] = d[m, selected] / (lv[selected]-lv[m])
            p[selected, m] = d[selected, m] / (lv[selected]-lv[m])
        deriv.append(p)
    sector = []
    for indices in [range(n), range(n,2*n)]:
        complement = np.diag([int(i in indices and i != selected) for i in range(2*n)])
        q = np.array([[np.trace(d1@complement@d2) for d2 in deriv] for d1 in deriv])
        sector.append(q)
    # Dense bosonic Fock matrices, no occupation-weight formula.
    capacity = max(c["occupations"] + [1])+3
    basis = list(itertools.product(range(capacity), repeat=n))
    index = {v:i for i,v in enumerate(basis)}
    lowers = []
    for k in range(n):
        lowering = np.zeros((len(basis),len(basis)), complex)
        for col, occupation in enumerate(basis):
            if occupation[k]:
                out = list(occupation)
                out[k]-=1
                lowering[index[tuple(out)],col] = np.sqrt(occupation[k])
        lowers.append(lowering)
    energies = np.asarray(basis)@e
    def fock_metric(occupation):
        idx = index[tuple(occupation)]
        psi = []
        for a,b in blocks:
            vec = np.zeros(len(basis),complex)
            for i,j in itertools.product(range(n),repeat=2):
                # Multiply matrix columns directly; no assumption about pair weights.
                vec += a[i,j]*(lowers[i].conj().T@lowers[j][:,idx])
                vec += .5*b[i,j]*(lowers[i].conj().T@lowers[j].conj().T[:,idx])
                vec += .5*b[i,j].conjugate()*(lowers[i]@lowers[j][:,idx])
            gap=energies[idx]-energies
            vec[idx]=0
            assert norm(vec[gap==0])<1e-12
            psi.append(np.divide(vec,gap,out=np.zeros_like(vec),where=gap!=0))
        return np.real(np.array([[np.vdot(a,b) for b in psi] for a in psi])).tolist()
    def pack(q):
        return [float(q[0,0].real),float(q[0,1].real),float(q[1,1].real),float(q[0,1].imag)]
    single = [int(i==selected) for i in range(n)]
    rows.append({"id":c["contextId"],"plus":pack(sector[0]),"minusMagnitude":pack(-sector[1]),
                 "manyBody":fock_metric(c["occupations"]),"vacuum":fock_metric([0]*n),"single":fock_metric(single)})
print(json.dumps({"scipyVersion":scipy.__version__,"rows":rows}))
