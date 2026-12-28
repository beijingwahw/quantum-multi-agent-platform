import scipy, numpy as np, json, subprocess, math, mpmath as mp
from scipy.special import betaincinv,betainc
rng=np.random.default_rng(1436)
cases=[[1e-20,2,3],[1e-100,2,3],[1e-250,2,3],[1e-100,12,50],[1e-40,.8,10],[1e-200,2.5,3.2],[1e-12,50000,50000],[.05,99999,1],[.95,1,99999],[.6,.01,100],[.95,.01,100]]
for i in range(40):
    a,b=np.exp(rng.uniform(-1,10,size=2));p=10**rng.uniform(-30,-.31)
    if i%3==0:p=1-p
    cases.append([p,a,b])
values=json.loads(subprocess.check_output(["node","--import","tsx","scripts/beta-tail-crosscheck.mts"],input=json.dumps(cases).encode()))
max_abs=max_rel=0;comparable=0;fallback=0
for (p,a,b),v in zip(cases,values):
    ref=betaincinv(a,b,p);x=v["x"]
    if not np.isfinite(ref):
        fallback+=1;mp.mp.dps=90
        aa,bb,pp=mp.mpf(a),mp.mpf(b),mp.mpf(p)
        guess=(mp.log(pp)+mp.log(aa)+mp.log(mp.beta(aa,bb)))/aa
        ref=float(mp.exp(mp.findroot(lambda l:mp.log(mp.betainc(aa,bb,0,mp.exp(l),regularized=True))-mp.log(pp),guess)))
    abs_err=abs(x-ref);max_abs=max(max_abs,abs_err)
    assert abs_err<2e-8,(p,a,b,x,ref)
    if 1e-280<ref<.1:
        rel_err=abs_err/ref;max_rel=max(max_rel,rel_err);comparable+=1
        assert rel_err<2e-7,(p,a,b,x,ref,rel_err)
print(json.dumps(dict(cases=len(cases),scipyVersion=scipy.__version__,relativeCases=comparable,mpmathFallbacks=fallback,maxAbsoluteDifference=max_abs,maxRelativeDifference=max_rel)))
