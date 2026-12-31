import numpy as np, itertools, json, subprocess, sys, tempfile, os
from pathlib import Path
r=json.load(sys.stdin)
assert r['zDistance']['lower']>=5 and r['pairCount']==47 and r['maxWeight']==4
source=Path(__file__).with_name('paired-cap-half-search.cpp')
workdir=tempfile.TemporaryDirectory()
exe=str(Path(workdir.name)/('search.exe' if os.name=='nt' else 'search'))
subprocess.run([os.environ.get('CXX','g++'),'-std=c++17','-O3',str(source),'-o',exe],check=True,timeout=90)
results=[]
points=np.array(list(itertools.product(range(7),repeat=3)),dtype=np.int64)
selected={tuple(x) for x in r['selectedY']}
punctures=[i for i,x in enumerate(points) if tuple(x) in selected]
remaining=[i for i in range(343) if i not in punctures]
for degree,weight in [(5,3),(6,5)]:
    basis=np.array([x for x in itertools.product(range(7),repeat=3) if sum(x)<=degree],dtype=np.int64)
    original=np.prod(np.power(points[None,:,:],basis[:,None,:]),axis=2)%7
    q=original.copy()
    for col in punctures:
        nz=np.flatnonzero(q[:,col]);assert len(nz)
        p=nz[0];v=q[:,col]*pow(int(q[p,col]),-1,7)%7
        q=(q-v[:,None]*q[p,None,:])%7
    sy=q[:,remaining];row_basis={};chosen=[]
    for i,raw in enumerate(sy):
        row=raw.copy()
        while np.any(row):
            pivot=int(np.flatnonzero(row)[0])
            if pivot not in row_basis:
                row_basis[pivot]=row*pow(int(row[pivot]),-1,7)%7;chosen.append(i);break
            row=(row-row[pivot]*row_basis[pivot])%7
    sy=sy[chosen]
    assert len(chosen)==(9 if degree==5 else 37)
    data=f"{len(remaining)} {len(chosen)} {weight} 200000000\n"+'\n'.join(' '.join(map(str,x)) for x in sy.T)
    p=subprocess.run([exe],input=data,text=True,capture_output=True,check=True,timeout=300)
    out=json.loads(p.stdout)
    if out['status']=='witness':
        idx=[remaining[i] for i in out['indices']];errs=np.array(out['errors'])
        assert not np.any(np.sum(q[:,idx]*errs,axis=1)%7)
        assert np.any(np.sum(original[:,idx]*errs,axis=1)%7)
        out['coordinates']=points[idx].tolist()
    results.append({'degree':degree,'targetWeight':weight,'quotientRank':len(chosen),**out})

# Eq.8: full lower >=5 implies half-layer d' >=3 and d'' >=5.
# A weight-3 word proves d'=3; exclusion of weight5 proves d''>=6,
# hence min(2*d',d'')=6. Verify its full doubled witness explicitly.
assert results[0]['status']=='witness' and results[1]['status']=='excluded'
y=results[0]['coordinates'];e=results[0]['errors']
coords=[[5,*x] for x in y]+[[6,*x] for x in y]
errors=e+[(-x)%7 for x in e]
full_points=np.array([[z,*x] for z in (5,6) for x in points.tolist()],dtype=np.int64)
basis=np.array([x for x in itertools.product(range(7),repeat=4) if sum(x)<=6],dtype=np.int64)
full=np.prod(np.power(full_points[None,:,:],basis[:,None,:]),axis=2)%7
quot=full.copy()
full_punctures=[i for i,x in enumerate(full_points) if tuple(x[1:]) in selected]
for col in full_punctures:
    nz=np.flatnonzero(quot[:,col]);assert len(nz)
    pivot=nz[0];v=quot[:,col]*pow(int(quot[pivot,col]),-1,7)%7
    quot=(quot-v[:,None]*quot[pivot,None,:])%7
indices=[int(np.flatnonzero(np.all(full_points==x,axis=1))[0]) for x in coords]
assert all(i not in full_punctures for i in indices)
assert not np.any(np.sum(quot[:,indices]*np.array(errors)[None,:],axis=1)%7)
assert np.any(np.sum(full[:,indices]*np.array(errors)[None,:],axis=1)%7)
print(json.dumps({'candidateZDistance':6,'halfSearch':results,'weightSixWitness':{'coordinates':coords,'errors':errors},'numpy':np.__version__}),flush=True)
