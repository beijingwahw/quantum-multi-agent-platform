"""Independent integer multicover MILP for systematic binary codes."""
import json
import sys
import numpy as np
import scipy
from scipy.optimize import milp, Bounds, LinearConstraint

def solve(c):
    k,d=c["dimension"],c["distance"]
    messages=list(range(1,1<<k))
    matrix=np.array([[(u&v).bit_count()%2 for v in messages] for u in messages],dtype=float)
    need=np.array([max(0,d-u.bit_count()) for u in messages],dtype=float)
    r=milp(np.ones(len(messages)),integrality=np.ones(len(messages)),bounds=Bounds(0,np.full(len(messages),c["maxRedundancy"])),
           constraints=[LinearConstraint(matrix,need,np.inf),LinearConstraint(np.ones((1,len(messages))),0,c["maxRedundancy"])],
           options={"mip_rel_gap":0.0,"time_limit":10})
    if r.status==0:
        x=np.rint(r.x).astype(int)
        assert np.max(np.abs(r.x-x))<1e-6 and np.all(matrix@x>=need)
        return {"id":c["id"],"status":"optimal","redundancy":int(x.sum()),"dualBound":float(r.mip_dual_bound),"mipGap":float(r.mip_gap),"columns":[v for v,count in zip(messages,x) for _ in range(count)]}
    return {"id":c["id"],"status":"infeasible" if r.status==2 else "unresolved","redundancy":None,"dualBound":None,"mipGap":None,"columns":None}
if __name__=="__main__":
    print(json.dumps({"version":scipy.__version__,"rows":[solve(c) for c in json.load(sys.stdin)]},allow_nan=False,separators=(",",":")))
