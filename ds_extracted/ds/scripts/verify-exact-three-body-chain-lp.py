"""Optional independent SciPy/HiGHS exact triplet-junction-tree LP comparison.
Run from any directory with the package dependencies and scipy installed.
These are seeded declared integer models, not measurements or advantage claims.
"""
import json, random, subprocess
from pathlib import Path
import numpy as np
from scipy.optimize import linprog
from scipy.sparse import coo_matrix
root=Path(__file__).resolve().parents[1]
# Actual independent local-clique marginal relaxation: no spin DP.
problems=[]
for n in [156,433]:
 for seed in range(6):
  rng=random.Random(261248077+seed+1000*n)
  a=lambda m:[rng.randrange(-7,8) for _ in range(m)]
  problems.append(dict(fields=a(n),nearestCouplings=a(n-1),nextNearestCouplings=a(n-2),tripletCouplings=a(n-2),maximumTransitions=10000))
node_code = """import {readFileSync} from 'node:fs';
import {solveExactThreeBodyChainGround} from './src/research/exact-three-body-chain-ground.js';
const problems=JSON.parse(readFileSync(0,'utf8'));
console.log(JSON.stringify(problems.map(x=>solveExactThreeBodyChainGround(x).certificate?.optimalEnergy)));"""
result=subprocess.run(
    ['node','--import','tsx','--input-type=module','-e',node_code],
    cwd=root,input=json.dumps(problems),text=True,capture_output=True,check=True)
exact=[int(x) for x in json.loads(result.stdout)]
spins=[(-1 if x&4==0 else 1,-1 if x&2==0 else 1,-1 if x&1==0 else 1) for x in range(8)]
rows=[]
for idx,p in enumerate(problems):
 h,J,L,K=(p[k] for k in ['fields','nearestCouplings','nextNearestCouplings','tripletCouplings'])
 n=len(h);m=n-2
 rr=[];cc=[];vv=[];rhs=[];row=0
 c=np.zeros(m*8)
 def add(col,v):
  rr.append(row);cc.append(col);vv.append(v)
 for i in range(m):
  for t,(a,b,d) in enumerate(spins):
   c[i*8+t]=h[i+2]*d+J[i+1]*b*d+L[i]*a*d+K[i]*a*b*d
   if i==0:c[i*8+t]+=h[0]*a+h[1]*b+J[0]*a*b
   add(i*8+t,1)
  rhs.append(1);row+=1
 for i in range(m-1):
  for a in [-1,1]:
   for b in [-1,1]:
    for t,x in enumerate(spins):
     if x[1:]==(a,b):add(i*8+t,1)
     if x[:2]==(a,b):add((i+1)*8+t,-1)
    rhs.append(0);row+=1
 A=coo_matrix((vv,(rr,cc)),shape=(row,m*8)).tocsr()
 import warnings
 with warnings.catch_warnings():
  warnings.simplefilter('ignore')
  ans=linprog(c,A_eq=A,b_eq=rhs,bounds=(0,None),method='highs',options={'threads':1})
 assert ans.success,(idx,ans.message)
 gap=abs(ans.fun-exact[idx]);assert gap<=1e-7,(idx,ans.fun,exact[idx])
 rows.append({'n':n,'seed':idx%6,'dp':exact[idx],'lp':float(ans.fun),'absGap':gap})
 print(json.dumps(rows[-1]),flush=True)
print(json.dumps({'verified':len(rows),'maxGap':max(x['absGap'] for x in rows)}),flush=True)
