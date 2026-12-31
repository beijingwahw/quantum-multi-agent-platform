"""Optional exact half-layer census of the directed paired-cap fixture.

Requires NumPy, a C++17 compiler, and at least 2.7 GB scratch space.
Hashes only select candidates; all syndrome coordinates are compared.
"""
import itertools
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import numpy as np

r=json.load(sys.stdin)
Y={tuple(x) for x in r["selectedY"]}
assert len(Y)==47 and r["punctureRank"]==94 and r["heaviestLine"]==3
assert r["lineUpperWitness"]["weight"]==8
points=np.array(list(itertools.product(range(7), repeat=3)),dtype=np.int64)
P=[i for i,x in enumerate(points) if tuple(x) in Y]
R=[i for i in range(343) if i not in P]
scripts=Path(__file__).parent
cxx=os.environ.get("CXX","g++")
scratch=Path(os.environ.get("PAIR_CAP_SCRATCH",os.getcwd()))
if shutil.disk_usage(scratch).free<2_700_000_000:
    raise RuntimeError("Directed weight-six proof requires 2.7 GB free scratch space")
results=[]
with tempfile.TemporaryDirectory(dir=scratch,prefix="paired-cap-distance-") as tmp:
    tmp=Path(tmp)
    suffix=".exe" if os.name=="nt" else ""
    half=tmp/("half"+suffix)
    sort=tmp/("weight6"+suffix)
    for source,exe in [("paired-cap-half-search.cpp",half),("paired-cap-weight6-sort.cpp",sort)]:
        subprocess.run([cxx,"-std=c++17","-O3",str(scripts/source),"-o",str(exe)],check=True,timeout=120)
    for degree in [5,6]:
        basis=np.array([x for x in itertools.product(range(7),repeat=3) if sum(x)<=degree],dtype=np.int64)
        original=np.prod(np.power(points[None,:,:],basis[:,None,:]),axis=2)%7
        q=original.copy()
        for col in P:
            nz=np.flatnonzero(q[:,col]);assert len(nz)
            pivot=nz[0];v=q[:,col]*pow(int(q[pivot,col]),-1,7)%7
            q=(q-v[:,None]*q[pivot,None,:])%7
        sy=q[:,R]
        independent={};chosen=[]
        for i,raw in enumerate(sy):
            row=raw.copy()
            while np.any(row):
                pivot=int(np.flatnonzero(row)[0])
                if pivot not in independent:
                    independent[pivot]=row*pow(int(row[pivot]),-1,7)%7;chosen.append(i);break
                row=(row-row[pivot]*independent[pivot])%7
        sy=sy[chosen]
        sig=set()
        for col in sy.T:
            lead=np.flatnonzero(col);assert len(lead)
            key=(col*pow(int(col[lead[0]]),-1,7)%7).astype(np.uint8).tobytes()
            assert key not in sig
            sig.add(key)
        assert len(chosen)==(9 if degree==5 else 37)
        results.append(dict(degree=degree,weight="1-and-2",status="excluded",quotientRank=len(chosen)))
        for weight in ([3] if degree==5 else [3,4,5,6]):
            if weight==6:
                directory=tmp/"shards";directory.mkdir()
                header=f"{len(R)} {len(chosen)} 155000000 2500000000 64 4000000"
                cmd=[str(sort),str(directory)]
                deadline=600
            else:
                header=f"{len(R)} {len(chosen)} {weight} 200000000"
                cmd=[str(half)]
                deadline=300
            data=header+"\n"+"\n".join(" ".join(map(str,row)) for row in sy.T)
            proc=subprocess.run(cmd,input=data,text=True,capture_output=True,check=True,timeout=deadline)
            out=json.loads(proc.stdout)
            if out["status"]=="witness":
                indices=[R[i] for i in out["indices"]];errs=np.array(out["errors"])
                assert np.any(np.sum(original[:,indices]*errs,axis=1)%7)
                assert not np.any(np.sum(q[:,indices]*errs,axis=1)%7)
                out["coordinates"]=points[indices].tolist()
            results.append(dict(degree=degree,weight=weight,**out))
            if out["status"]!="excluded":break
# Eq.8: d'=4 follows from weight1..3 exclusion and three-per-line
# upper witness. For d'', retain only a fully checked contiguous lower bound.
d5=next(x for x in results if x["degree"]==5 and x["weight"]==3)
assert d5["status"]=="excluded"
lower2=3;upper2=None
for row in results:
    if row["degree"]!=6 or not isinstance(row["weight"],int):continue
    if row["status"]=="excluded" and row["weight"]==lower2:lower2+=1
    elif row["status"]=="witness":upper2=row["weight"];break
    else:break
lower=min(8,lower2)
upper=min(8,upper2) if upper2 else 8
# Independent full matrix replay of the line witness.
full_points=np.array([[z,*x] for z in (5,6) for x in points.tolist()],dtype=np.int64)
basis=np.array([x for x in itertools.product(range(7),repeat=4) if sum(x)<=6],dtype=np.int64)
full=np.prod(np.power(full_points[None,:,:],basis[:,None,:]),axis=2)%7
fullQ=full.copy()
fullP=[i for i,x in enumerate(full_points) if tuple(x[1:]) in Y]
for col in fullP:
    nz=np.flatnonzero(fullQ[:,col]);assert len(nz)
    pivot=nz[0];v=fullQ[:,col]*pow(int(fullQ[pivot,col]),-1,7)%7
    fullQ=(fullQ-v[:,None]*fullQ[pivot,None,:])%7
w=r["lineUpperWitness"]
idx=[int(np.flatnonzero(np.all(full_points==x,axis=1))[0]) for x in w["coordinates"]]
assert all(i not in fullP for i in idx)
errs=np.array(w["errors"])
assert not np.any(np.sum(fullQ[:,idx]*errs,axis=1)%7)
assert np.any(np.sum(full[:,idx]*errs,axis=1)%7)
print(json.dumps(dict(candidateDistance={"lower":lower,"upper":upper},halfDistance1=4,
    halfDistance2={"lower":lower2,"upper":upper2},sublogarithmicOverheadCertified=592<94*lower,
    lineWitnessWeight=len(idx),results=results,numpy=np.__version__)))
