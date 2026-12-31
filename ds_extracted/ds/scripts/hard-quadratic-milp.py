"""Independent hard assignment MILP; original signed coupling welfare."""
import json,sys,time
import numpy as np
import scipy
from scipy.optimize import milp, Bounds, LinearConstraint
from scipy.sparse import lil_matrix
out=[]
for case in json.load(sys.stdin):
 m=len(case["taskIds"]);n=len(case["agentIds"]);N=m*n
 pairs=case["pairs"];K=N+len(pairs)
 c=-np.array([v for row in case["weights"] for v in row]+[p[2] for p in pairs])
 A=lil_matrix((m+n+3*len(pairs),K));lo=np.full(A.shape[0],-np.inf);hi=np.ones(A.shape[0])
 for t in range(m):
  A[t,t*n:(t+1)*n]=1;lo[t]=1
 for a in range(n):A[m+a,a:N:n]=1
 for i,(x,y,w) in enumerate(pairs):
  k=N+i;r=m+n+3*i
  A[r,k]=1;A[r,x]=-1;hi[r]=0
  A[r+1,k]=1;A[r+1,y]=-1;hi[r+1]=0
  A[r+2,x]=1;A[r+2,y]=1;A[r+2,k]=-1;hi[r+2]=1
 vmax=np.ones(K)
 for i,b in enumerate([x for row in case["ineligible"] for x in row]):
  if b:vmax[i]=0
 t0=time.perf_counter()
 result=milp(c,integrality=np.ones(K),bounds=Bounds(np.zeros(K),vmax),constraints=LinearConstraint(A.tocsr(),lo,hi),options={"time_limit":10,"mip_rel_gap":0})
 elapsed=(time.perf_counter()-t0)*1000
 assignment=None
 if result.x is not None:
  assert np.max(np.abs(result.x-np.rint(result.x)))<1e-6
  bits=np.rint(result.x[:N]).reshape((m,n))
  assert np.all(bits.sum(axis=1)==1) and np.all(bits.sum(axis=0)<=1)
  assignment=np.argmax(bits,axis=1).tolist()
 out.append({"id":case["id"],"status":int(result.status),"assignment":assignment,"objective":None if result.fun is None else float(-result.fun),"solverMs":elapsed})
print(json.dumps({"scipyVersion":scipy.__version__,"rows":out}))
