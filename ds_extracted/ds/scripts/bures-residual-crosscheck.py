import numpy as np, json, subprocess
from fractions import Fraction
rng=np.random.default_rng(261239783)
requests=[]
for k in range(36):
    n=2+k%7
    def density():
        w=rng.integers(-4,5,size=(n,n))
        a=w@w.T+np.eye(n,dtype=int)*8
        return {"numerators":a.tolist(),"denominator":int(np.trace(a))}
    t=rng.integers(-4,5,size=(n,n))
    t=t+t.T;t[-1,-1]-=np.trace(t)
    requests.append(dict(reference=density(),current=density(),tangent=dict(denominator=100,numerators=t.tolist()),referenceLowerNumerator=4,currentLowerNumerator=4,factorDenominator=10**10,maxFactorErrorNumerator=1,maxFactorErrorDenominator=10000))
data=subprocess.check_output(["node","--import","tsx","scripts/bures-residual-crosscheck.mts"],input=json.dumps(requests).encode())
results=json.loads(data)
def f(a):return float(Fraction(int(a["numerator"]),int(a["denominator"])))
def matrix(a):return np.array(a["numerators"])/a["denominator"]
def root(a,p):
    v,u=np.linalg.eigh(a);return (u*v**p)@u.T
max_error=0
for i,(r,c) in enumerate(zip(requests,results)):
    assert c["status"]=="certified",(i,c)
    z=c["certificate"];b=matrix(r["reference"]);a=matrix(r["current"]);t=matrix(r["tangent"])
    sqrt=root(b,.5); x=sqrt@a@sqrt
    g=np.trace(root(x,.5)); omega=g*sqrt@root(x,-.5)@sqrt
    rate=np.trace(omega@t)
    o=np.linalg.eigvalsh(omega);tv=np.linalg.eigvalsh(t);sv=np.sort(abs(tv))[::-1]
    exact={"spectralParentUpper":o[::-1]@sv,"operatorNormUpper":sum(o)*sv[0],"traceNormUpper":max(o)*sum(sv),"hilbertSchmidtUpper":np.linalg.norm(o)*np.linalg.norm(tv),"signedAlignmentUpper":max(abs(o@tv),abs(o@tv[::-1]))}
    for key,v in [("fidelity",g*g),("fidelityRate",rate)]:
        lo,hi=f(z[key]["lower"]),f(z[key]["upper"]);assert lo-1e-12<=v<=hi+1e-12,(i,key,v,lo,hi)
    for key,v in exact.items():
        assert v<=f(z[key])+1e-12,(i,key,v,f(z[key]))
    max_error=max(max_error,f(z["factorFrobeniusErrorUpper"]))
print(json.dumps(dict(cases=len(results),numpy=np.__version__,maxCertifiedFactorError=max_error)))
