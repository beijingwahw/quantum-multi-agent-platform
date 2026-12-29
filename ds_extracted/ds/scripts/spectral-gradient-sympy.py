"""Independent exact rational nullspace/commutator crosscheck."""
import sys,json,itertools
import sympy as s
def solve(c):
    n=len(c["coordinates"])
    rows=s.Matrix([[g*x for g in p["gradient"] for x in p["direction"]] for p in c["probes"]])
    null=rows.nullspace()
    closed=True
    for a,b in itertools.combinations(null,2):
        A=s.Matrix(n,n,list(a));B=s.Matrix(n,n,list(b))
        v=s.Matrix(list(A*B-B*A))
        if rows*v!=s.zeros(rows.rows,1):
            closed=False
            break
    return {"id":c["id"],"rank":rows.rank(),"nullity":len(null),"closed":closed}
if __name__=="__main__":
    print(json.dumps({"sympyVersion":s.__version__,"rows":[solve(c) for c in json.load(sys.stdin)]}))
