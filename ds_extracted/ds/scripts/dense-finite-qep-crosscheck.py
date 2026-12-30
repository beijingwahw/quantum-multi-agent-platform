"""Independent small noncommuting QEP reset oracle, requires NumPy and SciPy."""
import json
import sys
import numpy as np
from scipy.linalg import expm
xs = json.load(sys.stdin)
assert len(xs) == 48
paulis = {"I": np.eye(2), "X": np.array([[0, 1], [1, 0]]), "Y": np.array([[0, -1j], [1j, 0]]), "Z": np.diag([1, -1])}
def pauli(word):
    a = np.array([[1]])
    for c in word:
        a = np.kron(a, paulis[c])
    return a

worst = 0.0
worst_grad = 0.0
for case in xs:
    r = case["r"]
    n = 2 ** r["qubits"]
    I = np.eye(n)
    A = [pauli(t["pauli"]) for t in r["terms"]]
    def sim(probe):
        H = sum((t["coefficient"] + (probe if i == 0 else 0)) * A[i] for i, t in enumerate(r["terms"]))
        joint = np.kron(H, paulis["I"]) - r["ancillaGap"] / 2 * np.kron(I, paulis["Z"]) + r["coupling"] * np.kron(pauli(r["flipPauli"]), paulis["X"])
        U = expm(-1j * r["interactionTime"] * joint)
        rho = I / n
        for _ in range(r["rounds"]):
            j = U @ np.kron(rho, np.diag([1, 0])) @ U.conj().T
            rho = np.trace(j.reshape(n, 2, n, 2), axis1=1, axis2=3)
        return np.real([np.trace(rho @ x) for x in A])
    expected = sim(0)
    g = (sim(r["probeHalfWidth"]) - sim(-r["probeHalfWidth"])) / (2 * r["probeHalfWidth"])
    actual = np.array([t["expectation"] for t in case["result"]["terms"]])
    ga = np.array([t["fieldAveragedOutputDerivative"] for t in case["result"]["terms"]])
    worst = max(worst, float(np.max(np.abs(actual - expected))))
    worst_grad = max(worst_grad, float(np.max(np.abs(ga - g))))
assert worst < 1e-10 and worst_grad < 1e-9
print(json.dumps({"cases": len(xs), "maxExpectationError": worst, "maxFieldAveragedGradientError": worst_grad}))
