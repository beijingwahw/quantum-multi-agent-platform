"""Truth-table BFS over all 4-bit invertible maps, independent of row masks."""
import itertools,json,random
from collections import deque,Counter
def solve(arcs,graph):
    n=4
    layers=[L for k in (1,2) for L in itertools.combinations(arcs,k) if len(set(sum((list(a) for a in L),[])))==2*k]
    def apply(w,layer):
        for c,t in layer:
            if w&(1<<c):w^=1<<t
        return w
    tables=[bytes([apply(w,L) for w in range(16)]+list(range(16,256))) for L in layers]
    root=bytes(range(16));dist={root:0};queue=deque([root])
    while queue:
        state=queue.popleft();depth=dist[state]+1
        for table in tables:
            candidate=state.translate(table)
            if candidate not in dist:dist[candidate]=depth;queue.append(candidate)
    rng=random.Random(260724195+len(arcs))
    cases=[]
    for state in rng.sample(list(dist),min(24,len(dist))):
        rows=[sum(((state[1<<j]>>k)&1)<<j for j in range(n)) for k in range(n)]
        cases.append({"rows":rows,"depth":dist[state]})
    return {"graph":graph,"arcs":[{"control":c,"target":t} for c,t in arcs],"states":len(dist),"depthHistogram":dict(Counter(dist.values())),"cases":cases}
if __name__=="__main__":
    print(json.dumps([solve([(c,t) for c in range(4) for t in range(4) if c!=t],"complete"),
                      solve([(c,(c+1)%4) for c in range(4)],"one-way-cycle")]))
