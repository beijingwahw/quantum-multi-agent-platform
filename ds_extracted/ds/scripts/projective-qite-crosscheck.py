"""Independent dense NumPy constrained and projective tangent projections."""
import json
import sys
import numpy as np

def cx(v):
    return complex(int(v["realNumerator"]), int(v["imaginaryNumerator"])) / int(v["denominator"])

def rr(v):
    return int(v["numerator"]) / int(v["denominator"])

def rvec(v):
    v = np.asarray(v)
    return np.concatenate([v.real, v.imag])

def project(target, columns):
    if columns.shape[1] == 0:
        return np.zeros_like(target)
    coeff, *_ = np.linalg.lstsq(columns, target, rcond=1e-11)
    return columns @ coeff

max_gap = 0.0
max_constraint = 0.0
cases = json.load(sys.stdin)
for record in cases:
    req, exact = record["request"], record["result"]
    psi = np.array([cx(v) for v in req["state"]])
    mat = lambda m: np.array([[cx(v) for v in row] for row in m])
    def center(m):
        act = mat(m) @ psi
        return act - np.vdot(psi, act).real * psi
    h = rvec(center(req["hamiltonian"]))
    B = np.column_stack([rvec(center(m)) for m in req["constraints"]]) if req["constraints"] else np.empty((len(h), 0))
    target = -h - project(-h, B)
    raw = np.column_stack([rvec(-1j * mat(m) @ psi) for m in req["generatorPool"]])
    joint = np.column_stack([raw, rvec(-1j * psi)])
    D = B.T @ joint
    if D.shape[0]:
        _, singular, vt = np.linalg.svd(D, full_matrices=True)
        rank = int(np.sum(singular > 1e-10))
        feasible_basis = joint @ vt[rank:].T
        # Numerical nullspace can contain near-zero physical columns, whose
        # contribution must be dropped by absolute rather than relative rank.
        u, s, _ = np.linalg.svd(feasible_basis, full_matrices=False)
        feasible_basis = u[:, s > 1e-10]
    else:
        feasible_basis = joint
    fits = {"zeroPhase": project(target, raw), "jointPhase": project(target, joint), "constraintPreservingJoint": project(target, feasible_basis)}
    max_gap = max(max_gap, float(np.max(np.abs(target - rvec([cx(v) for v in exact["exactTangent"]])))))
    for key, tangent in fits.items():
        result = exact[key]
        observed = rvec([cx(v) for v in result["tangent"]])
        residual = np.linalg.norm(target-tangent)**2
        energy = 2*h@tangent
        max_gap = max(max_gap, float(np.max(np.abs(tangent-observed))), float(abs(residual-rr(result["residualSquared"]))), float(abs(energy-rr(result["energyRate"]))))
        if key == "constraintPreservingJoint" and B.shape[1]:
            max_constraint = max(max_constraint, float(np.max(np.abs(2*B.T@tangent))))
if max_gap > 1e-8 or max_constraint > 1e-8:
    raise RuntimeError(f"independent CQITE cross-check failed: {max_gap}, {max_constraint}")
print(json.dumps({"cases":len(cases),"maxTangentResidualEnergyGap":max_gap,"maxFeasibleConstraintRate":max_constraint}))
