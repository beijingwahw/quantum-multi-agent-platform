"""Independent integration of the original single-excitation cascaded ODE."""
import json
import sys
import numpy as np
from scipy.integrate import solve_ivp
def rr(v):
    return int(v["numerator"]) / int(v["denominator"])
cases = json.load(sys.stdin)
max_gap = 0.
max_second_singular = 0.
for row in cases:
    req, design, flow = row["request"], row["designed"], row["trajectory"]
    p0 = np.array([rr(v) for v in design["initialCouplingMasses"]])
    n = len(p0)
    F0 = np.cumsum(p0)[:-1]
    tau = np.log(rr(design["oddsMultiplier"]))
    target = np.array([0., *[np.sqrt(rr(v)) for v in req["downstreamDistribution"]]])
    dark = np.array([np.sqrt(1-p0[0]), *(-np.sqrt(p0[0]*p0[1:]/(1-p0[0])))])
    def rhs(t, flattened):
        z = np.exp(t)
        F = z*F0/(1-F0+z*F0)
        p = np.diff(np.array([0., *F, 1.]))
        b = np.sqrt(p)
        # Cascaded lower-triangular effective amplitude evolution.
        K_eff = -np.tril(np.outer(b,b), -1)-np.diag(p/2)
        return (K_eff @ flattened.reshape((n,n))).ravel()
    result = solve_ivp(rhs,(0.,tau),np.eye(n).ravel(),rtol=2e-11,atol=1e-12)
    if not result.success:
        raise RuntimeError(result.message)
    U = result.y[:,-1].reshape((n,n))
    physical = U[:,0]
    protected = U @ dark
    gap = max(abs(float((target@physical)**2)-rr(design["physicalNodeTargetFidelity"])),
              abs(float(1-physical@physical)-rr(design["physicalNodeRadiativeLoss"])),
              abs(float((target@protected)**2)-rr(design["protectedTargetFidelity"])),
              abs(float(protected@protected)-1))
    if n == 4:
        singular = np.linalg.svd(U[2:4,0:2],compute_uv=False)
        max_second_singular=max(max_second_singular,float(singular[1]))
        gap=max(gap,abs(float(singular[0]**2)-rr(flow["fourNodeTransfer"]["squaredSingularValues"][0])))
    max_gap=max(max_gap,gap)
if max_gap>1e-8 or max_second_singular>1e-8:
    raise RuntimeError(f"cascaded ODE discrepancy: {max_gap}, {max_second_singular}")
print(json.dumps({"cases":len(cases),"maxObservableGap":max_gap,"maxForbiddenSecondSingular":max_second_singular}))
