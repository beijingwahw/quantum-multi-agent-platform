import scipy, numpy as np, json, subprocess
from scipy.stats import betabinom
from scipy.special import logsumexp
rng=np.random.default_rng(2612)
cases=[[1,1,1,1],[50001,49999,50000,50000],[1,99999,99999,1],[99999,1,1,99999],[10000,90000,9999,90001]]
for _ in range(30):
    n=int(rng.integers(2,100000));m=int(rng.integers(2,100000))
    fraction=rng.uniform(.05,.95); a=max(1,min(n-1,round(n*fraction)));b=max(1,min(m-1,round(m*(fraction+rng.normal(0,.007)))))
    cases.append([a,n-a,b,m-b])
values=json.loads(subprocess.check_output(["node","--import","tsx","scripts/backend-probability-crosscheck.mts"],input=json.dumps(cases).encode()))
maxerr=0
for (a,b,c,d),v in zip(cases,values):
    N=c+d-1
    logs=betabinom.logpmf(np.arange(N+1),N,a,b)
    p=np.exp(logsumexp(logs[c:])-logsumexp(logs))
    assert abs(v-p)<2e-8,(a,b,c,d,v,p)
    maxerr=max(maxerr,abs(v-p))
print(json.dumps(dict(cases=len(cases),scipyVersion=scipy.__version__,maxAbsoluteDifference=maxerr)))
