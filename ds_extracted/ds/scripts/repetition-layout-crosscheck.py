from fractions import Fraction as F
from itertools import permutations
import json,random,subprocess
rng=random.Random(261236532)
S=10**6
requests=[]
for k in range(24):
    n=6+k%3
    q=[dict(id=f'q{i}',x=i%3,y=i//3,t1Ns=rng.randrange(20000,70000),t2Ns=rng.randrange(10000,50000),readoutErrorPpm=rng.randrange(500,10000),rbErrorPpm=rng.randrange(100,3000),simultaneousRbErrorPpm=rng.randrange(100,7000)) for i in range(n)]
    e=[dict(a=f'q{i}',b=f'q{j}',czErrorPpm=rng.randrange(100,20000)) for i in range(n) for j in range(i) if rng.random()<.45]
    requests.append(dict(calibrationId=f'seed{k}',distance=3,rounds=1+k%5,qubits=q,couplers=e,cutoffPpm=15000,t1ReferenceNs=50000,t2ReferenceNs=30000,weights=dict(twoQubitPpm=600000,readoutPpm=200000,rbPpm=150000,t1Ppm=50000,t2Ppm=50000,crosstalkPpm=200000,bendPpm=(k%3)*10000000),beamWidth=2,maxBeamWork=100000,maxExactWork=1000000))
def p(v):return F(v,S)
def oracle(m):
    q={v['id']:v for v in m['qubits']};e={frozenset([v['a'],v['b']]):v['czErrorPpm'] for v in m['couplers'] if v['czErrorPpm']<=m['cutoffPpm']};w={k:p(v) for k,v in m['weights'].items()};R=m['rounds']
    # Direct full-path formula, independent of partial bounding.
    def sense(v):return p(max(0,v['simultaneousRbErrorPpm']-v['rbErrorPpm']))
    best=None
    for path in permutations(q,2*m['distance']-1):
        if any(frozenset(pair) not in e for pair in zip(path,path[1:])):continue
        cost=R*sum(w['twoQubitPpm']*p(e[frozenset(pair)]) for pair in zip(path,path[1:]))
        for i,vid in enumerate(path):
            v=q[vid]
            cost+=(R if i%2 else 1)*w['readoutPpm']*p(v['readoutErrorPpm'])
            cost+=R*(w['rbPpm']*p(v['rbErrorPpm'])+w['crosstalkPpm']*sense(v)+w['t1Ppm']*max(F(0),1-F(v['t1Ns'],m['t1ReferenceNs']))+w['t2Ppm']*max(F(0),1-F(v['t2Ns'],m['t2ReferenceNs'])))
            contacts=[sense(q[u])+sense(v) for u in path[:max(0,i-1)] if abs(q[u]['x']-v['x'])+abs(q[u]['y']-v['y'])==1]
            if contacts:cost+=R*w['bendPpm']*max(contacts)
        if best is None or cost<best:best=cost
    return best
def frac(x):return F(int(x['numerator']),int(x['denominator']))
bounded=[dict(r,maxExactWork=8) for r in requests]
values=json.loads(subprocess.check_output(["node","--import","tsx","scripts/repetition-layout-crosscheck.mts"],input=json.dumps(requests+bounded).encode()))
feasible=0
for r,c,b in zip(requests,values[:len(requests)],values[len(requests):]):
    opt=oracle(r);exact=c['exact'];small=b['exact']
    if opt is None:assert exact['status']=='infeasible-certified';continue
    feasible+=1
    assert exact['status']=='optimal-certified' and frac(exact['layout']['cost'])==opt
    assert frac(exact['lowerBound'])==opt
    if small['layout']:assert frac(small['layout']['cost'])>=opt
    if small['lowerBound']:assert frac(small['lowerBound'])<=opt
    if c['beam']['layout']:assert frac(c['beam']['layout']['cost'])>=opt
print(json.dumps(dict(cases=len(requests),feasible=feasible,boundedChecks=len(requests),oracle='independent exhaustive full-path fractions')))
