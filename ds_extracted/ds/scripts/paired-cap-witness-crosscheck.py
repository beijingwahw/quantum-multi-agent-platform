"""Independent column decomposition of the declared paired-cap candidate."""
import json,sys,itertools
import numpy as np
r=json.load(sys.stdin)
points=np.array([[x,*y] for x in (5,6) for y in itertools.product(range(7), repeat=3)],dtype=np.int64)
basis=np.array([e for e in itertools.product(range(7),repeat=4) if sum(e)<=6],dtype=np.int64)
mat=np.prod(np.power(points[None,:,:],basis[:,None,:]),axis=2)%7
selected={tuple(y) for y in r['selectedY']}
punctures=[i for i,x in enumerate(points) if tuple(x[1:]) in selected]
remaining=[i for i in range(len(points)) if i not in punctures]
assert len(punctures)==r['logicalOutputs']
# Project columns into the exact quotient of the span of puncture columns.
q=mat.copy()
rank=0
for col in punctures:
    nonzero=np.flatnonzero(q[:,col])
    assert len(nonzero)>0
    pivot=nonzero[0]
    v=q[:,col]*pow(int(q[pivot,col]),-1,7)%7
    q=(q-v[:,None]*q[pivot,None,:])%7
    rank+=1
assert rank==r['punctureRank']
weight1=sum(bool(np.any(mat[:,i])) and not np.any(q[:,i]) for i in remaining)
w=r['lowWeightWitness']
if w is not None:
    indices=[int(np.flatnonzero(np.all(points==x,axis=1))[0]) for x in w['coordinates']]
    assert all(i in remaining for i in indices)
    v=np.sum(mat[:,indices]*np.array(w['errors'])[None,:],axis=1)%7
    residue=np.sum(q[:,indices]*np.array(w['errors'])[None,:],axis=1)%7
    assert np.any(v) and not np.any(residue)
print(json.dumps({'numpy':np.__version__,'punctureRank':rank,'weightOneLogicalCount':int(weight1),'witnessWeight':None if w is None else len(w['coordinates'])}))
# A second optional census uses the exact quotient residual, not the
# systematic G0/H1 rows from the TypeScript construction.
if r.get('maxWeight',2) >= 3 and w is None:
    sy_full=q[:,remaining]
    row_basis={}
    chosen=[]
    for i,raw in enumerate(sy_full):
        row=raw.copy()
        while np.any(row):
            pivot=int(np.flatnonzero(row)[0])
            if pivot not in row_basis:
                row_basis[pivot]=row*pow(int(row[pivot]),-1,7)%7
                chosen.append(i)
                break
            row=(row-row[pivot]*row_basis[pivot])%7
    sy=sy_full[chosen]
    original=mat[:,remaining]
    inverse=np.array([0,1,4,5,2,3,6],dtype=np.int64)
    signatures={}
    for i in range(sy.shape[1]):
        nz=np.flatnonzero(sy[:,i])
        if len(nz):
            first=int(sy[nz[0],i])
            key=((sy[:,i]*inverse[first])%7).astype(np.uint8).tobytes()
            signatures.setdefault(key,[]).append((i,first))
    weight2=weight3=weight4=0
    pair_table={}
    for group in signatures.values():
        for index,(i,a) in enumerate(group):
            for j,b in group[index+1:]:
                logical=(b*original[:,i]-a*original[:,j])%7
                weight2+=int(bool(np.any(logical)))
    nonzero=np.flatnonzero(np.any(sy,axis=0))
    coeff=np.arange(1,7,dtype=np.int64)
    for at,i in enumerate(nonzero[:-1]):
        js=nonzero[at+1:]
        # Vectorize all pair syndromes with first coefficient one.
        pairs=(sy[:,i,None,None]+sy[:,js,None]*coeff[None,None,:])%7
        sums=pairs.transpose(1,2,0).reshape(-1,sy.shape[0])
        nonempty=np.any(sums,axis=1)
        leading=sums[np.arange(len(sums)),np.argmax(sums!=0,axis=1)]
        normalized=(sums*inverse[leading,None]%7).astype(np.uint8)
        for row in np.flatnonzero(nonempty):
            j=int(js[row//6]);e=int(coeff[row%6]);first=int(leading[row])
            key=normalized[row].tobytes()
            if r.get('maxWeight')==4:
                prior=pair_table.get(key)
                if prior is None:
                    pair_table[key]=(i,j,e,first)
                else:
                    a,b,f,scale=prior
                    v=(first*original[:,a]+first*f*original[:,b]-scale*original[:,i]-scale*e*original[:,j])%7
                    if np.any(v):
                        assert len({a,b,i,j})==4
                        weight4+=1
            for k,scale in signatures.get(key,[]):
                if k<=j:continue
                third=(-first*int(inverse[scale]))%7
                if np.any((original[:,i]+e*original[:,j]+third*original[:,k])%7):
                    weight3+=1
    print(json.dumps({'quotientRank':len(chosen),'weightTwoLogicalClasses':weight2,'weightThreeLogicalClasses':weight3,'pairEntries':len(pair_table),'weightFourLogicalCollisions':weight4}))

if 'lineUpperWitness' in r:
    w=r['lineUpperWitness']
    indices=[int(np.flatnonzero(np.all(points==x,axis=1))[0]) for x in w['coordinates']]
    assert all(i in remaining for i in indices)
    assert np.any(np.sum(mat[:,indices]*np.array(w['errors'])[None,:],axis=1)%7)
    assert not np.any(np.sum(q[:,indices]*np.array(w['errors'])[None,:],axis=1)%7)
    print(json.dumps({'lineWitnessWeight':len(indices)}))
