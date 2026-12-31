"""Independent numerical covariance inverse, trace, and P-classicality spectrum."""
import json
import sys
import numpy as np
import scipy
from scipy.linalg import inv,eigvalsh
rows=[]
for c in json.load(sys.stdin):
    v=np.asarray(c["pureCovarianceNumerators"],float)/c["pureCovarianceDenominator"]
    r=np.asarray(c["displacementRNumerators"],float)/c["displacementRDenominator"]
    lam=eigvalsh(v+r/2-np.eye(v.shape[0])/2)
    rows.append({"id":c["contextId"],"trace":float(np.trace(inv(v)@r)),"minimumEigenvalue":float(lam[0])})
print(json.dumps({"scipyVersion":scipy.__version__,"rows":rows}))
