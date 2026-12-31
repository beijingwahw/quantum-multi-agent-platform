import random,json,subprocess
from fractions import Fraction
from math import floor
rng=random.Random(261240289)
def pair(x,y):return dict(x=x,y=y)
req=[]
for i in range(32):
    while True:
        a,b,c,d=[rng.randint(-4,4) for _ in range(4)]
        if 0<abs(a*d-b*c)<=32:break
    req.append(dict(periodA=pair(a,b),periodB=pair(c,d),f=[pair(rng.randint(-5,5),rng.randint(-5,5)) for _ in range(5)],g=[pair(rng.randint(-5,5),rng.randint(-5,5)) for _ in range(6)]))
outputs=json.loads(subprocess.check_output(["node","--import","tsx","scripts/twisted-bicycle-crosscheck.mts"],input=json.dumps(req).encode()))
def rank(rows):
    piv={}
    for v in rows:
        while v:
            b=v.bit_length()-1
            if b not in piv:piv[b]=v;break
            v^=piv[b]
    return len(piv)
for r,result in zip(req,outputs):
    a,b=r["periodA"]["x"],r["periodA"]["y"];c,d=r["periodB"]["x"],r["periodB"]["y"];det=a*d-b*c
    def reduce(x,y):
        u=floor(Fraction(d*x-c*y,det));v=floor(Fraction(-b*x+a*y,det))
        return x-u*a-v*c,y-u*b-v*d
    xs=[0,a,c,a+c];ys=[0,b,d,b+d]
    reps=[]
    for x in range(min(xs),max(xs)+1):
        for y in range(min(ys),max(ys)+1):
            if reduce(x,y)==(x,y):reps.append((x,y))
    assert len(reps)==abs(det)==result["cellCount"]
    def id_of(block,v):
        x,y=v
        return f"{block}:{(d*x-c*y)%abs(det)}:{(-b*x+a*y)%abs(det)}"
    index={s:i for i,s in enumerate(result["dataQubits"])}
    def row(origin,left,right,sign):
        v=0
        for block,terms in (("f",left),("g",right)):
            for m in terms:
                xy=reduce(origin[0]+sign*m["x"],origin[1]+sign*m["y"])
                v^=1<<index[id_of(block,xy)]
        return v
    X=[row(o,r["f"],r["g"],1) for o in reps]
    Z=[row(o,r["g"],r["f"],-1) for o in reps]
    parse=lambda s:int(s[::-1],2)
    assert sorted(X)==sorted(map(parse,result["xChecks"]))
    assert sorted(Z)==sorted(map(parse,result["zChecks"]))
    assert rank(X)==result["rankX"] and rank(Z)==result["rankZ"]
print(json.dumps(dict(cases=len(req),exactSupportMatches=len(req),oracle="integer fundamental-parallelogram reduction")))
