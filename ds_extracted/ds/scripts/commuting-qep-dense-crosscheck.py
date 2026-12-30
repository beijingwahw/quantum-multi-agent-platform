"""Small independent dense joint-Hamiltonian/reset oracle; requires scipy and numpy."""
import json
import sys
import numpy as np
from scipy.linalg import expm

cases = json.load(sys.stdin)
assert len(cases) == 64
worst, worst_grad = 0.0, 0.0
for case in cases:
    r = case["r"]
    n = 2 ** r["qubits"]
    identity = np.eye(n)
    P = np.zeros((n, n))
    for i in range(n):
        P[i ^ r["flipMask"], i] = 1
    A = np.array([[(-1) ** ((t["zMask"] & i).bit_count()) for i in range(n)] for t in r["terms"]])

    def simulate(theta):
        H = np.diag(theta @ A)
        joint_H = (
            np.kron(H, np.eye(2))
            - r["ancillaGap"] / 2 * np.kron(identity, np.diag([1, -1]))
            + r["coupling"] * np.kron(P, np.array([[0, 1], [1, 0]]))
        )
        U = expm(-1j * r["interactionTime"] * joint_H)
        rho = identity / n
        ground = np.diag([1, 0])
        for _ in range(r["rounds"]):
            joint = U @ np.kron(rho, ground) @ U.conj().T
            rho = np.trace(joint.reshape(n, 2, n, 2), axis1=1, axis2=3)
        return A @ np.real(np.diag(rho))

    theta = np.array([t["coefficient"] for t in r["terms"]])
    expected = np.array([t["expectation"] for t in case["result"]["terms"]])
    worst = max(worst, float(np.max(np.abs(simulate(theta) - expected))))
    for j in range(len(theta)):
        shift = np.zeros(len(theta))
        shift[j] = 1e-5
        derivative = (simulate(theta + shift)[0] - simulate(theta - shift)[0]) / (2e-5)
        worst_grad = max(worst_grad, abs(float(derivative) - case["result"]["terms"][j]["instantOutputDerivative"]))
assert worst < 1e-12 and worst_grad < 1e-8
print(json.dumps({"cases": len(cases), "maxExpectationError": worst, "maxDerivativeError": worst_grad}))
