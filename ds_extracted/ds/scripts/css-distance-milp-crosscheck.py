"""Independent integer parity-constraint CSS minimum-distance oracle."""
import json, random, subprocess
import numpy as np
import scipy
from scipy.optimize import milp, LinearConstraint, Bounds
rng=random.Random(261240289)
def row(v,n):return ''.join('1' if v&(1<<i) else '0' for i in range(n))
def parse(row):return int(row[::-1],2)
def parity(v):return v.bit_count()%2
def span(rows):
    s={0}
    for r in rows:s.update(x^r for x in list(s))
    return s
def kernel(rows,n):return [i for i in range(1<<n) if all(not parity(i&r) for r in rows)]
requests=[]
def add(n,x,z):requests.append(dict(qubits=n,xChecks=[row(v,n) for v in x],zChecks=[row(v,n) for v in z],maxWeight=n,maxCombinationsPerDirection=100000,maxHalfRecords=10000))
add(7,[15,51,85],[15,51,85])
add(4,[15],[15])
add(3,[],[3,6])
for i in range(16):
    n=5+i%3;x=[rng.randrange(1<<n) for _ in range(2)];ker=kernel(x,n)
    z=[rng.choice(ker) for _ in range(2)];add(n,x,z)
results=json.loads(subprocess.check_output(["node","--import","tsx","scripts/css-distance-milp-crosscheck.mts"],input=json.dumps(requests).encode()))
def oracle(same,opp,n):
    # Pick independent representatives of opposite logical quotient, via
    # exhaustive span in this independent small-instance oracle.
    basis=span(opp);logical=[]
    for v in kernel(same,n):
        if v not in basis:
            logical.append(v);basis.update(x^v for x in list(basis))
    if not logical:return None
    k=len(logical);m=len(opp)+k;size=n+m+k
    A=np.zeros((m+1,size));lo=np.zeros(m+1);hi=np.zeros(m+1)
    for i,v in enumerate(opp+logical):
        for j in range(n):
            A[i,j]=bool(v&(1<<j))
        A[i,n+i]=-2
        if i>=len(opp):A[i,n+m+i-len(opp)]=-1
    A[m,n+m:]=1;lo[m]=1;hi[m]=np.inf
    c=np.zeros(size);c[:n]=1
    ub=np.ones(size);ub[n:n+m]=n
    res=milp(c,integrality=np.ones(size),bounds=Bounds(0,ub),constraints=LinearConstraint(A,lo,hi),options={"mip_rel_gap":0})
    assert res.success and res.mip_gap==0
    witness=sum(int(round(res.x[j]))<<j for j in range(n))
    assert all(not parity(witness&v) for v in opp) and witness not in span(same)
    assert witness.bit_count()==round(res.fun)
    return witness.bit_count()
solves=0
for req,result in zip(requests,results):
    x=list(map(parse,req["xChecks"]));z=list(map(parse,req["zChecks"]));n=req["qubits"]
    for key,same,opp in (("x",x,z),("z",z,x)):
        expected=oracle(same,opp,n)
        assert result[key]["exactDistance"]==expected,(req,key,result[key],expected)
        if expected is not None:solves+=1
print(json.dumps(dict(codes=len(requests),directionalMilpOptima=solves,scipyVersion=scipy.__version__,maxMipGap=0)))
