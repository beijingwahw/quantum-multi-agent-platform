"""Independent LP check of exact three-qubit equal-coupling echo durations."""
import json
import sys
import numpy as np
from scipy import __version__ as scipy_version
from scipy.optimize import linprog
SIGNS = np.array([[1,1,1],[-1,-1,1],[-1,1,-1],[1,-1,-1]], dtype=float).T
request=json.load(sys.stdin)
rows=[]
for case in request:
    # Units JT/pi, signed Hamiltonian already accounted for in the angles.
    theta=np.array(case["signedAngles"], dtype=float)
    out=linprog(np.ones(4),A_eq=SIGNS,b_eq=theta,bounds=(0,None),method="highs")
    if not out.success:
        raise RuntimeError(out.message)
    residual=float(np.max(np.abs(SIGNS @ out.x-theta)))
    mismatch=abs(float(out.fun)-case["expected"])
    rows.append({"id":case["id"],"objective":float(out.fun),"residual":residual,"mismatch":mismatch})
    assert residual<1e-8 and mismatch<1e-8
print(json.dumps({"solver":"scipy.optimize.linprog/HiGHS","version":scipy_version,
                  "cases":len(rows),"maxMismatch":max(x["mismatch"] for x in rows),
                  "maxResidual":max(x["residual"] for x in rows),"rows":rows}))
