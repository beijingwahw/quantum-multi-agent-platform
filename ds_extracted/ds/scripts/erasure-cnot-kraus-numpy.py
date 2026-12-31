"""Independent dense matrix replay of the six two-qubit Kraus groups."""
import json
import sys
import numpy as np

I = np.eye(2)
X = np.array([[0, 1], [1, 0]])
Y = np.array([[0, -1j], [1j, 0]])
Z = np.diag([1, -1])
k = np.kron
groups = [
    [k(I, I)],
    [k(I, I), k(X, X), k(Y, Y), k(Z, Z)],
    [k(I, X), k(X, I)],
    [k(I, Z), k(Z, I)],
    [k(X, Y), -k(Y, X)],
    [k(Y, Z), -k(Z, Y)],
]

def solve(case):
    w = np.array(case["rates"]) / case["denominator"]
    psi = np.array([complex(a, b) / 2 for a, b in case["input"]])
    phi = np.array([complex(a, b) / 2 for a, b in case["probe"]])
    rho = np.outer(psi, psi.conj())
    grouped = [sum(g) for g in groups]
    out = sum(c * (op @ rho @ op.conj().T) for c, op in zip(w, grouped))
    twirl = sum(c * (op @ rho @ op.conj().T) for c, g in zip(w, groups) for op in g)
    effect = sum(c * (op.conj().T @ op) for c, op in zip(w, grouped))
    return {
        "spectrum": np.linalg.eigvalsh(effect).tolist(),
        "groupedEvent": float(np.vdot(phi, out @ phi).real),
        "twirledEvent": float(np.vdot(phi, twirl @ phi).real),
        "groupedSurvival": float(np.trace(out).real),
        "twirledSurvival": float(np.trace(twirl).real),
    }

print(json.dumps([solve(c) for c in json.load(sys.stdin)]))
