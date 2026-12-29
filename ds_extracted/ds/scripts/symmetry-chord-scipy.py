"""Independent numerical minimization of the two corrected-channel chord."""
import json
import sys
import numpy as np
import scipy
from scipy.optimize import minimize_scalar

def solve(c):
    a=np.pi*c["alphaNumerator"]/c["alphaDenominator"]
    b=np.pi*c["betaNumerator"]/c["betaDenominator"]
    z1=np.exp(2j*a);z2=np.exp(-2j*b)
    def objective(p):
        z=(1-p)*z1+p*z2
        return ((z-1).real**2+(z-1).imag**2)
    r=minimize_scalar(objective,bounds=(0,1),method="bounded",options={"xatol":1e-14})
    if not r.success:raise RuntimeError(str(r.message))
    return {"id":c["id"],"weight":float(r.x),"distance":float(np.sqrt(r.fun))}
if __name__=="__main__":
    print(json.dumps({"scipyVersion":scipy.__version__,"rows":[solve(c) for c in json.load(sys.stdin)]},allow_nan=False))
