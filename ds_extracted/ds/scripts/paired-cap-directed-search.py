import numpy as np,itertools,json,random,time,sys
p=7
points=np.array(list(itertools.product(range(p),repeat=3)),dtype=np.int64)
basis=np.array([x for x in itertools.product(range(p),repeat=3) if sum(x)<=5],dtype=np.int64)
A=np.prod(np.power(points[None,:,:],basis[:,None,:]),axis=2)%7
lookup={tuple(x):i for i,x in enumerate(points)}
inv=np.array([0,1,4,5,2,3,6],dtype=np.int64)
powers=7**np.arange(9,dtype=np.int64)
directions=np.array([v for v in points[1:] if v[np.flatnonzero(v)[0]]==1])
line_keys=[]
for x in points:
 keys=[]
 for i,v in enumerate(directions):
  lead=np.flatnonzero(v)[0]
  keys.append((i,*((x-x[lead]*v)%7)))
 line_keys.append(keys)

def calc(Y):
 Y=sorted(Y);P=Y;R=[i for i in range(343) if i not in set(Y)]
 Q=A.copy();D=np.zeros((len(Y),343),dtype=np.int64)
 for j,c in enumerate(P):
  nz=np.flatnonzero(Q[:,c])
  if not len(nz):return (10**9,None,None)
  pivot=nz[0];scale=inv[Q[pivot,c]]
  qrow=Q[pivot,:].copy()*scale%7
  v=Q[:,c].copy();d=-D[:,c].copy();d[j]+=1
  Q=(Q-v[:,None]*qrow[None,:])%7
  D=(D+d[:,None]*qrow[None,:])%7
 # Pick independent rows of quotient.
 basis2={};chosen=[]
 for i,raw in enumerate(Q[:,R]):
  row=raw.copy()
  while np.any(row):
   j=np.flatnonzero(row)[0]
   if j not in basis2:basis2[j]=row*inv[row[j]]%7;chosen.append(i);break
   row=(row-row[j]*basis2[j])%7
 sy=Q[chosen][:,R].T
 if sy.shape[1]!=9:return (10**9,None,None)
 if np.any(~np.any(sy,axis=1)):return (10**8,None,None)
 lead=sy[np.arange(len(sy)),np.argmax(sy!=0,axis=1)]
 key=(sy*inv[lead,None]%7)@powers
 if len(set(key.tolist()))!=len(key):return (10**8,None,None)
 sortedIndex=np.argsort(key);sortedKeys=key[sortedIndex]
 # All (i,j,e) with i<j; vectorized hash lookup of required earlier singleton.
 ii,jj=np.triu_indices(len(R),1)
 ss=(sy[ii,:,None]+sy[jj,:,None]*np.arange(1,7)[None,None,:])%7
 sums=ss.transpose(0,2,1).reshape(-1,9)
 leads=sums[np.arange(len(sums)),np.argmax(sums!=0,axis=1)]
 norm=(sums*inv[leads,None]%7)@powers
 pos=np.searchsorted(sortedKeys,norm)
 clipped=np.minimum(pos,len(sortedKeys)-1)
 match=(pos<len(sortedKeys))&(sortedKeys[clipped]==norm)&(leads!=0)&(sortedIndex[clipped]<np.repeat(ii,6))
 hits=np.flatnonzero(match)
 if len(hits)==0:return (0,None,None)
 # Map a chosen witness to selected punctures which carry nonzero dual support.
 row=hits[0];u=sortedIndex[clipped[row]];i=ii[row//6];j=jj[row//6];e=row%6+1
 errors=[(-int(leads[row])*int(inv[lead[u]]))%7,1,e]
 cols=[R[u],R[i],R[j]]
 alpha=np.sum(D[:,cols]*np.array(errors)[None,:],axis=1)%7
 bad=[Y[i] for i,v in enumerate(alpha) if v]
 return (len(hits),bad,cols)

rng=random.Random(20261230)
sets=[]
for r in json.load(sys.stdin):
 Y={lookup[tuple(y)] for y in r['selectedY']}
 score,bad,off=calc(Y);sets.append((score,Y,bad,off,r['seed']))
sets.sort(key=lambda x:x[0])
print('initial scores',[(x[4],x[0]) for x in sets],file=sys.stderr,flush=True)
best=sets[0];score,Y,bad,off,seed=best
start=time.time()
for step in range(500):
 counts={}
 for q in Y:
  for line in line_keys[q]:counts[line]=counts.get(line,0)+1
 old=rng.choice(bad if bad else list(Y))
 allowed=[]
 for q in range(343):
  if q in Y or q in (off or []):continue
  if all(counts.get(line,0)-int(line in line_keys[old])<3 for line in line_keys[q]):allowed.append(q)
 if not allowed:continue
 new=rng.choice(allowed);candidate=(Y-{old})|{new}
 s,b,o=calc(candidate)
 # Greedy improvement plus occasional deterministic annealing move.
 if s<=score or (s<10**8 and rng.random()<0.06):
  Y,score,bad,off=candidate,s,b,o
 if score<best[0]:
  best=(score,set(Y),bad,off,seed)
  print('best',step,score,'elapsed',round(time.time()-start,1),file=sys.stderr,flush=True)
  best_step=step
 if score==0:
  print('FOUND exact half-layer dprime>=4',step,file=sys.stderr,flush=True)
  break
 if step%100==99 and score>best[0]:
  score,Y,bad,off,seed=best[0],set(best[1]),best[2],best[3],best[4]
print(json.dumps({'seed':best[4],'step':best_step if 'best_step' in locals() else -1,'score':best[0],'selectedY':[points[i].tolist() for i in sorted(best[1])]}),flush=True)
