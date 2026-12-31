"""Independent simple-path binary MILP for the declared edgewise Bell protocol."""
import json
import sys
import numpy as np
import scipy
from scipy.optimize import milp, Bounds, LinearConstraint

def solve(c):
    n=len(c["adjacency"])
    placement=c["placement"]
    demands=[(placement[a],placement[b]) for a in range(n) for b in range(a+1,n)
             if placement[a]!=placement[b] and c["adjacency"][a][b]=="1"]
    links=c["links"]
    if not demands:
        return {"id":c["id"],"status":"optimal","rounds":0,"pairs":0,"gap":0}
    graph=[[] for _ in c["modules"]]
    for i,l in enumerate(links):
        if l["initialPairs"] or l["pairsPerRound"]:
            graph[l["left"]].append((l["right"],i))
            graph[l["right"]].append((l["left"],i))
    def paths(src,dst):
        def rec(node,visited):
            if node==dst:
                yield ()
                return
            for nxt,e in graph[node]:
                if nxt not in visited:
                    for tail in rec(nxt,visited|{nxt}):
                        yield (e,)+tail
        return list(rec(src,{src}))
    menus=[paths(*d) for d in demands]
    if any(not p for p in menus):
        return {"id":c["id"],"status":"infeasible"}
    candidates=[(i,p) for i,menu in enumerate(menus) for p in menu]
    N=len(candidates)
    D=np.zeros((len(demands),N))
    L=np.zeros((len(links),N))
    for j,(i,p) in enumerate(candidates):
        D[i,j]=1
        for e in p:
            L[e,j]=1
    base_rows=[D,L]
    base_lower=[np.ones(len(demands)),np.zeros(len(links))]
    mem_caps=c.get("modulePeakMemoryCaps")
    if mem_caps is not None:
        P=np.zeros((len(c["modules"]),N))
        for e,l in enumerate(links):
            P[l["left"]]+=L[e]
            P[l["right"]]+=L[e]
        base_rows.append(P)
        base_lower.append(np.zeros(len(c["modules"])))
    A=np.concatenate(base_rows,axis=0)
    lower=np.concatenate(base_lower)
    def solve_at(t):
        cap=[l["initialPairs"]+l["pairsPerRound"]*max(0,t-l["startupRounds"]) for l in links]
        if "linkLoadCaps" in c:
            cap=[min(a,b) for a,b in zip(cap,c["linkLoadCaps"])]
        limits=[np.ones(len(demands)),np.array(cap)]
        if mem_caps is not None:
            limits.append(np.array(mem_caps))
        upper=np.concatenate(limits)
        result=milp(np.array([len(p) for i,p in candidates]),integrality=np.ones(N),bounds=Bounds(0,1),
                    constraints=LinearConstraint(A,lower,upper),options={"mip_rel_gap":0,"time_limit":20})
        if result.status==2:
            return None
        if result.status!=0 or result.x is None:
            raise RuntimeError(str(result.message))
        chosen=np.rint(result.x).astype(int)
        if not (np.all(D@chosen==1) and np.all(A@chosen<=upper)):
            raise RuntimeError("Solver primal path witness is infeasible")
        return int(round(result.fun)),float(result.mip_gap)
    hi=max((l["startupRounds"] for l in links),default=0)+len(demands)
    first=solve_at(hi)
    if first is None:
        return {"id":c["id"],"status":"infeasible"}
    lo=-1
    while hi-lo>1:
        mid=(lo+hi)//2
        if solve_at(mid) is None:
            lo=mid
        else:
            hi=mid
    pairs,gap=solve_at(hi)
    return {"id":c["id"],"status":"optimal","rounds":hi,"pairs":pairs,"gap":gap}
if __name__=="__main__":
    print(json.dumps({"scipyVersion":scipy.__version__,"rows":[solve(c) for c in json.load(sys.stdin)]},allow_nan=False))
