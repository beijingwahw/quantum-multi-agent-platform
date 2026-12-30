"""Independent time-indexed integer MILP reference for public OR-Library ft06."""
import json
import numpy as np
from scipy import __version__ as scipy_version
from scipy.optimize import Bounds, LinearConstraint, milp
from scipy.sparse import lil_matrix
from time import perf_counter

DATA = [
    [2,1,0,3,1,6,3,7,5,3,4,6],
    [1,8,2,5,4,10,5,10,0,10,3,4],
    [2,5,3,4,5,8,0,9,1,1,4,7],
    [1,5,0,5,2,5,3,3,4,8,5,9],
    [2,9,1,3,4,5,5,4,0,3,3,1],
    [1,3,3,3,5,9,0,10,4,4,2,1],
]
ops = [(j,k,row[2*k],row[2*k+1]) for j,row in enumerate(DATA) for k in range(6)]
def solve(h):
    # No window propagation: independent binary start variables for every
    # nonnegative start completing within the horizon.
    cols = [(j,k,m,d,t) for j,k,m,d in ops for t in range(h-d+1)]
    rows, lower, upper = [], [], []
    def constraint(coeffs,lo,hi):
        rows.append(coeffs)
        lower.append(lo)
        upper.append(hi)
    for j,k,m,d in ops:
        constraint({i:1 for i,(jj,kk,_,_,_) in enumerate(cols) if (jj,kk)==(j,k)},1,1)
        if k<5:
            constraint({i:(-t if kk==k else t) for i,(jj,kk,_,_,t) in enumerate(cols)
                        if jj==j and kk in (k,k+1)},d,np.inf)
    for m in range(6):
        for t in range(h):
            constraint({i:1 for i,(_,_,mm,d,s) in enumerate(cols) if mm==m and s<=t<s+d},0,1)
    matrix = lil_matrix((len(rows),len(cols)))
    for i,row in enumerate(rows):
        for col,value in row.items(): matrix[i,col]=value
    begin=perf_counter()
    res=milp(np.zeros(len(cols)),integrality=np.ones(len(cols)),
             bounds=Bounds(np.zeros(len(cols)),np.ones(len(cols))),
             constraints=LinearConstraint(matrix.tocsr(),lower,upper),
             options={"time_limit":90.0,"mip_rel_gap":0.0})
    elapsed=perf_counter()-begin
    report={"horizon":h,"solver":"scipy.optimize.milp/HiGHS","scipy":scipy_version,
            "variables":len(cols),"constraints":len(rows),"status":int(res.status),
            "seconds":elapsed,"starts":None}
    if res.status==0:
        assert np.max(np.abs(res.x-np.rint(res.x)))<1e-6
        starts={(j,k):t for (j,k,m,d,t),v in zip(cols,res.x) if v>0.5}
        assert len(starts)==36
        assert all(0<=starts[j,k]<=h-d for j,k,m,d in ops)
        assert all(starts[j,k]+d<=starts[j,k+1] for j,k,m,d in ops if k<5)
        for m in range(6):
            intervals=sorted((starts[j,k],starts[j,k]+d) for j,k,mm,d in ops if mm==m)
            assert all(e<=s2 for (_,e),(s2,_) in zip(intervals,intervals[1:]))
        report["starts"]=[[starts[j,k] for k in range(6)] for j in range(6)]
        report["makespan"]=max(starts[j,k]+d for j,k,m,d in ops)
    return report
if __name__=="__main__":
    results=[solve(h) for h in (54,55)]
    print(json.dumps(results,indent=2))
    assert results[0]["status"]==2 and results[1]["status"]==0 and results[1]["makespan"]==55
