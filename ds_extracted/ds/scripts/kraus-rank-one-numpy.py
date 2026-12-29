"""Independent spectral support and pseudoinverse check of rank-one PSD subtraction."""
import json
import sys
import numpy as np

def solve(case):
    chi = np.array([[complex(re, im) for re, im in row] for row in case["chi"]])
    coefficients = []
    for raw in case["directions"]:
        v = np.array([complex(re, im) for re, im in raw])
        eig, U = np.linalg.eigh(chi)
        if np.min(eig) < -1e-8:
            raise RuntimeError("Indefinite residual")
        support = eig > 1e-8
        proj = U[:, support]
        coordinates = proj.conj().T @ v
        if np.linalg.norm(v - proj @ coordinates) > 1e-7:
            c = 0.
        else:
            c = float(1 / np.sum(abs(coordinates)**2/eig[support]))
        chi -= c*np.outer(v, v.conj())
        coefficients.append(c)
    return {"coefficients": coefficients, "residual": [[[float(v.real), float(v.imag)] for v in row] for row in chi]}

print(json.dumps([solve(c) for c in json.load(sys.stdin)]))
