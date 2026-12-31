"""Independent SciPy/HiGHS integer maximum-weight matching oracle."""
import json, subprocess, random
from fractions import Fraction
import numpy as np
import scipy
from scipy.optimize import milp, LinearConstraint, Bounds
rng=random.Random(260939705)
requests=[]
for k in range(32):
    n=5+k%8
    ids=[f"q{i}" for i in range(n)]
    edges=[{"a":ids[i],"b":ids[j]} for i in range(n) for j in range(i) if rng.random()<.35]
    cuts=[{"id":x,"side":[x],"availableSharedBellPairs":0} for x in ids]
    stabilizers=[{"x":"0"*n,"z":"".join("1" if j in (i,i+1) else "0" for j in range(n))} for i in range(n-1)]
    requests.append(dict(dataSites=ids,physicalSites=ids,stabilizers=stabilizers,couplers=edges,cuts=cuts,
        boundaryOperation="operator-schmidt-rank-at-most-two",targetDepth=1,maxMatchingWork=100000,
        minimumReferenceFidelity=dict(numerator=1,denominator=1),cutWeights=[dict(cutId=x,weight=rng.randint(1,5)) for x in ids],
        maxExactMatchingStates=100000))
outputs=json.loads(subprocess.check_output(["node","--import","tsx","scripts/syndrome-weighted-cut-crosscheck.mts"],input=json.dumps(requests).encode()))
for req,out in zip(requests,outputs):
    ids=req["physicalSites"]; weights={x["cutId"]:x["weight"] for x in req["cutWeights"]}
    edges=req["couplers"];m=len(edges)
    if not m: optimum=0
    else:
        A=np.zeros((len(ids),m));c=np.zeros(m)
        for j,e in enumerate(edges):
            A[ids.index(e["a"]),j]=1;A[ids.index(e["b"]),j]=1
            c[j]=-(weights[e["a"]]+weights[e["b"]])
        res=milp(c,integrality=np.ones(m),bounds=Bounds(0,1),constraints=LinearConstraint(A,0,1),options={"mip_rel_gap":0})
        assert res.success and res.mip_gap==0,(res.message,res.mip_gap)
        optimum=round(-res.fun)
    assert out["exactMatchingStatus"]=="certified" and int(out["exactMaximumWeight"])==optimum
    cert=out["dualUpperBound"]["capacity"];assert Fraction(int(cert["numerator"]),int(cert["denominator"]))>=optimum
print(json.dumps(dict(cases=len(requests),scipyVersion=scipy.__version__,optimalMatches=len(requests),maxMipGap=0)))
