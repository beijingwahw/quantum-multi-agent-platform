from collections import defaultdict
from fractions import Fraction
import json,subprocess
def params(num,den):return dict(numerator=num,denominator=den)
requests=[]
for i in range(8):
    requests.append(dict(distance=3,rounds=1+i%3,gateDepolarizing=params(i+1,1000),dataReadoutFlip=params(i+2,100),ancillaReadoutFlip=params(i+1,100),idleDataFlip=params(i,500),measurementDurationNs=1000,maxObservationBits=14,maxWork=1000000,maxRationalBits=4096))
def p(x):return x["numerator"],x["denominator"]
def exact(r):
    d=r["distance"];R=r["rounds"]
    gp,gq=p(r["gateDepolarizing"]);dp,dq=p(r["dataReadoutFlip"]);ap,aq=p(r["ancillaReadoutFlip"]);ip,iq=p(r["idleDataFlip"])
    w={(0,0,0):1};den=1
    def transition(fn,fd):
        nonlocal w,den
        nxt=defaultdict(int)
        for state,weight in w.items():
            for to,p in fn(state):
                if p:nxt[to]+=weight*p
        w=nxt;den*=fd
    for k in range(R):
        for layer in (0,1):
            for j in range(d-1):
                i=j+layer
                def gate(s):
                    D,A,z=s
                    A^=((D>>i)&1)<<j
                    f=4*gp
                    for x,y,v in ((0,0,15*gq-3*f),(1,0,f),(0,1,f),(1,1,f)):
                        yield (D^(x<<i),A^(y<<j),z),v
                transition(gate,15*gq)
        for j in range(d-1):
            def meas(s):
                D,A,z=s;value=(A>>j)&1;offset=d+k*(d-1)+j
                return [((D,A,z|(value<<offset)),aq-ap),((D,A,z|((value^1)<<offset)),ap)]
            transition(meas,aq)
        if k<R-1:
            for i in range(d):
                transition(lambda s:[(s,iq-ip),((s[0]^(1<<i),s[1],s[2]),ip)],iq)
    for i in range(d):
        def meas(s):
            D,A,z=s;value=(D>>i)&1
            return [((D,A,z|(value<<i)),dq-dp),((D,A,z|((value^1)<<i)),dp)]
        transition(meas,dq)
    out=defaultdict(int)
    for (_,_,z),weight in w.items():out[z]+=weight
    mask=(1<<d)-1
    return Fraction(sum(min(v,out.get(z^mask,0)) for z,v in out.items()),2*den)
results=json.loads(subprocess.check_output(["node","--import","tsx","scripts/repetition-measurement-crosscheck.mts"],input=json.dumps(requests).encode()))
for i,(r,c) in enumerate(zip(requests,results)):
    assert c["status"]=="certified"
    v=c["fullRecord"]["mapRisk"]
    assert Fraction(int(v["numerator"]),int(v["denominator"]))==exact(r),i
print(json.dumps({"cases":len(results),"oracle":"forward latent-state dynamic programming","exactMatches":len(results)}))
