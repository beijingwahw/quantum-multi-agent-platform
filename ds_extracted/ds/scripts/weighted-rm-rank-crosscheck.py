import json
import numpy as np
from itertools import product
def rank_mod(a,p=7):
    a=np.array(a,dtype=np.int64,copy=True)
    rank=0
    for col in range(a.shape[1]):
        candidates=np.flatnonzero(a[rank:,col])
        if not len(candidates): continue
        pivot=rank+candidates[0]
        a[[rank,pivot]]=a[[pivot,rank]]
        a[rank]=a[rank]*pow(int(a[rank,col]),-1,p)%p
        # Independent column-pivot elimination via vectorized trailing rows.
        a[rank+1:]=(a[rank+1:]-a[rank+1:,col,None]*a[rank])%p
        rank+=1
        if rank==a.shape[0]: break
    return rank
points=np.array(list(product(range(7),repeat=4)),dtype=np.int64)
results=[]
for name,r in [('paired-cap',6),('sphere',7)]:
    if name=='paired-cap':
        weights=np.prod([points[:,0]-j for j in range(5)],axis=0)%7
    else:
        weights=np.sum(points*points,axis=1)%7
    exps=np.array([x for x in product(range(7),repeat=4) if sum(x)<=r],dtype=np.int64)
    matrix=np.prod(np.power(points[None,:,:],exps[:,None,:]),axis=2)%7
    results.append(dict(name=name,support=int(sum(weights!=0)),rank=rank_mod(matrix[:,weights!=0]),output=int(sum(np.isin(weights,[1,6]))),output_rank=rank_mod(matrix[:,np.isin(weights,[1,6])])))
print(json.dumps(dict(numpy=np.__version__, rows=results)))
