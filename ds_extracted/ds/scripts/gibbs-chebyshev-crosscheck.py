"""Independent dense Pauli and matrix-exponential verification."""
import json
import sys
import numpy as np
from scipy.linalg import expm
PAULI = {
    "I": np.eye(2, dtype=complex),
    "X": np.array([[0, 1], [1, 0]], dtype=complex),
    "Y": np.array([[0, -1j], [1j, 0]], dtype=complex),
    "Z": np.diag([1, -1]).astype(complex),
}
def rational(x):
    return int(x["numerator"]) / int(x["denominator"])
def pauli(s):
    a = np.array([[1]], dtype=complex)
    for p in s:
        a = np.kron(a, PAULI[p])
    return a
cases = json.load(sys.stdin)
max_error = 0.
max_trace = 0.
max_uniform_fraction = 0.
min_success_slack = 1.
for record in cases:
    q, r = record["request"], record["result"]
    D = 2**q["qubits"]
    I = np.eye(D)
    H = sum((rational(t["coefficient"]) * pauli(t["pauli"]) for t in q["terms"]), np.zeros((D,D), complex))
    H -= np.trace(H).real / D * I
    norm = np.linalg.norm(H, 2)
    alpha = rational(r["alpha"])
    tau = rational(r["tau"])
    if norm > alpha + 1e-11:
        raise RuntimeError("Pauli normalization violated")
    coeff = [rational(c) for c in r["polynomial"]["coefficients"]]
    x = H / alpha if alpha else np.zeros_like(H)
    t0, t1 = I, x
    P = coeff[0] * I
    if len(coeff) > 1:
        P = P + coeff[1] * x
    for c in coeff[2:]:
        t0, t1 = t1, 2*x@t1-t0
        P = P + c*t1
    exact = expm(-tau*(I+x))
    err = np.linalg.norm(P-exact, 2)
    uniform = rational(r["polynomial"]["uniformError"])
    if err > uniform + 1e-12:
        raise RuntimeError("operator approximation exceeded exact Chebyshev bound")
    rhop = P @ P.conj().T
    rhoe = exact @ exact.conj().T
    success = np.trace(rhop).real / D
    trace = .5*np.sum(np.abs(np.linalg.eigvalsh(rhop/np.trace(rhop).real-rhoe/np.trace(rhoe).real)))
    lower = rational(r["successProbabilityLower"])
    trace_upper = rational(r["normalizedTraceDistanceUpper"])
    if success + 1e-12 < lower or trace > trace_upper + 1e-12:
        raise RuntimeError("postselection or normalized-state bound violated")
    max_error = max(max_error, float(err))
    max_trace = max(max_trace, float(trace))
    max_uniform_fraction = max(max_uniform_fraction, float(err/uniform) if uniform else 0.)
    min_success_slack = min(min_success_slack, float(success-lower))
print(json.dumps({"cases": len(cases), "maxOperatorError":max_error, "maxTraceDistance":max_trace,"maxUniformBoundFraction":max_uniform_fraction,"minSuccessLowerSlack":min_success_slack}))
