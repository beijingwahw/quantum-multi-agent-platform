"""Independent dense feasible-basis QAOA matrices and lower-tail census."""
import itertools
import json
import sys
import numpy as np
import scipy
from scipy.linalg import expm

results = []
for c in json.load(sys.stdin):
    m, n = c["m"], c["n"]
    basis = [x for x in itertools.product(range(n), repeat=m)
             if len(set(x)) == m and all(not c["ineligible"][t][a] for t, a in enumerate(x))]
    d = len(basis)
    assert 0 < d <= 128
    cost = []
    for x in basis:
        welfare = sum(c["weights"][t][a] for t, a in enumerate(x))
        for q1, q2, w in c["couplings"]:
            if x[q1 // n] == q1 % n and x[q2 // n] == q2 % n:
                welfare += w
        cost.append(-welfare)
    cost = np.asarray(cost, dtype=float)
    width = cost.max() - cost.min()
    phase = (cost - cost.min()) / width if width else np.zeros(d)
    groups = []
    if n > m:
        groups.extend(("move", t, -1) for t in range(m))
    if n == m or c["topology"] == "move-and-swap":
        groups.extend(("swap", t, u) for t in range(m) for u in range(t+1, m))
    matrices = []
    for kind,t,u in groups:
        a = np.zeros((d,d))
        for i,x in enumerate(basis):
            for j in range(i+1,d):
                y = basis[j]
                if kind == "move":
                    connected = x[t] != y[t] and all(x[k] == y[k] for k in range(m) if k != t)
                else:
                    connected = (x[t] == y[u] and x[u] == y[t]
                                 and all(x[k] == y[k] for k in range(m) if k not in (t,u)))
                if connected:
                    a[i,j] = a[j,i] = 1
        matrices.append(np.diag(a.sum(axis=1))-a if c["mixer"]=="laplacian" else a)
    state=np.ones(d,dtype=complex)/np.sqrt(d)
    for gamma,beta in zip(c["gammas"],c["betas"]):
        state*=np.exp(-1j*gamma*phase)
        for matrix in matrices:
            state=expm(-1j*beta*matrix)@state
    prob=np.abs(state)**2
    norm=prob.sum()
    assert abs(norm-1)<1e-11
    prob/=norm
    left=c["alpha"]
    tail=0.
    for i in np.argsort(phase):
        take=min(left,prob[i])
        tail+=take*phase[i]
        left-=take
        if left <= 1e-15:
            break
    assert abs(left)<1e-12
    results.append({"id":c["id"],"basis":basis,"probabilities":prob.tolist(),
                    "mean":float(prob@phase),"cvar":float(tail/c["alpha"]),
                    "targetMiss":None if c["target"] is None else float(prob[cost > -c["target"]].sum())})
print(json.dumps({"scipyVersion":scipy.__version__,"rows":results}))
