"""Independent SciPy/HiGHS one-hot coefficient model for dyadic support."""
import json
import sys
import numpy as np
import scipy
from scipy.optimize import milp, Bounds, LinearConstraint

def solve(c):
    M=1<<c["precision"]
    A=np.array(c["matrix"],dtype=int)%M
    b=np.array(c["rhs"],dtype=int)%M
    m,n=A.shape
    # One binary for each nonzero coefficient value, at most one per
    # column. Reduce all coefficients modulo M before forming nonnegative
    # integer quotient constraints. This differs from the direct TS solver.
    values=np.arange(1,M)
    coeff=(A[:,:,None]*values[None,None,:])%M
    B=np.concatenate([coeff.reshape(m,-1),-M*np.eye(m)],axis=1)
    C=np.concatenate([np.repeat(np.eye(n),M-1,axis=1),np.zeros((n,m))],axis=1)
    upper_z=np.floor(coeff.max(axis=2).sum(axis=1)/M)
    lo=np.zeros(n*(M-1)+m)
    hi=np.concatenate([np.ones(n*(M-1)),upper_z])
    cost=np.concatenate([np.ones(n*(M-1)),np.zeros(m)])
    result=milp(cost,integrality=np.ones(len(cost)),bounds=Bounds(lo,hi),
       constraints=[LinearConstraint(B,b,b),LinearConstraint(C,0,1)],options={"mip_rel_gap":0,"time_limit":20,"presolve":False})
    if result.status==2:
        return {"id":c["id"],"status":"infeasible"}
    if result.status!=0 or result.x is None:
        raise RuntimeError(str(result.message))
    x=(np.rint(result.x[:n*(M-1)]).reshape(n,M-1)@values).astype(int)
    return {"id":c["id"],"status":"optimal","support":int(round(result.fun)),"solution":x.tolist(),"gap":float(result.mip_gap)}
def signed_quotient_negative_control():
    # Known feasible point x_3=7 modulo 8. A signed-quotient big-M model
    # reported infeasible with presolve in SciPy 1.17.0 on this precise fixture.
    # Retain the explicit primal witness, and report (not require) that
    # external solver outcome; later HiGHS versions may fix it.
    A=np.array([[-4,-3,2,-3,-4,-2],[-1,1,-4,-3,-2,-3],[-2,-2,1,-3,0,-2]],dtype=float)
    b=np.array([3,3,3],dtype=float)
    M=8
    m,n=A.shape
    B=np.concatenate([A,np.zeros((m,n)),-M*np.eye(m)],axis=1)
    C=np.concatenate([np.eye(n),-(M-1)*np.eye(n),np.zeros((n,m))],axis=1)
    limit=np.ceil((np.abs(A).sum(axis=1)*(M-1)+np.abs(b))/M)+1
    lo=np.concatenate([np.zeros(2*n),-limit])
    hi=np.concatenate([np.full(n,M-1),np.ones(n),limit])
    cost=np.concatenate([np.zeros(n),np.ones(n),np.zeros(m)])
    witness=np.array([0,0,0,7,0,0,0,0,0,1,0,0,-3,-3,-3])
    primal=bool(np.all(B@witness==b) and np.all(C@witness<=0) and np.all(witness>=lo) and np.all(witness<=hi))
    if not primal:
        raise RuntimeError("Known signed-model witness failed")
    statuses=[]
    for presolve in [True,False]:
        result=milp(cost,integrality=np.ones(2*n+m),bounds=Bounds(lo,hi),
            constraints=[LinearConstraint(B,b,b),LinearConstraint(C,-np.inf,0)],
            options={"mip_rel_gap":0,"time_limit":20,"presolve":presolve})
        statuses.append({"presolve":presolve,"solverStatus":int(result.status),
            "objective":None if result.fun is None else float(result.fun)})
    return {"knownPrimalFeasible":primal,"knownSupport":1,"statuses":statuses}

if __name__=="__main__":
    print(json.dumps({"scipyVersion":scipy.__version__,"negativeControl":signed_quotient_negative_control(),"rows":[solve(c) for c in json.load(sys.stdin)]},allow_nan=False))
