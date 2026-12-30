"""Independent finite syndrome fixtures for optional C++ exact searches."""
import itertools
import json
import os
from pathlib import Path
import subprocess
import tempfile

def identity_case(n, dependent):
    rows=n-1 if dependent else n
    cols=[[int(i==j) for j in range(rows)] for i in range(rows)]
    if dependent:
        cols.append([1]*rows)
    return cols

def exact_witness(cols,weight):
    for inds in itertools.combinations(range(len(cols)),weight):
        for tail in itertools.product(range(1,7),repeat=weight-1):
            e=(1,*tail)
            if all(sum(cols[i][j]*x for i,x in zip(inds,e))%7==0 for j in range(len(cols[0]))):
                return True
    return False

def verify(cols,result):
    assert len(set(result["indices"]))==len(result["indices"])
    assert all(1<=x<=6 for x in result["errors"])
    assert all(sum(cols[i][j]*x for i,x in zip(result["indices"],result["errors"]))%7==0 for j in range(len(cols[0])))

with tempfile.TemporaryDirectory() as t:
    t=Path(t)
    exe1=t/("half.exe" if os.name=="nt" else "half")
    exe2=t/("sort.exe" if os.name=="nt" else "sort")
    for source,exe in [(str(Path(__file__).with_name("paired-cap-half-search.cpp")),exe1),(str(Path(__file__).with_name("paired-cap-weight6-sort.cpp")),exe2)]:
        subprocess.run([os.environ.get("CXX","g++"),"-O2","-std=c++17",source,"-o",str(exe)],check=True,timeout=60)
    checked=0
    for weight in (3,4,5):
        for dependent in (False,True):
            cols=identity_case(weight,dependent)
            body="\n".join(" ".join(map(str,c)) for c in cols)
            raw=f"{len(cols)} {len(cols[0])} {weight} 1000000\n"+body
            out=json.loads(subprocess.run([str(exe1)],input=raw,text=True,capture_output=True,check=True).stdout)
            assert (out["status"]=="witness")==exact_witness(cols,weight)
            if out["status"]=="witness":verify(cols,out)
            checked+=1
    for n,dep in ((6,False),(6,True),(7,True)):
        cols=identity_case(n,dep);d=t/f"sort-{n}-{dep}";d.mkdir()
        body="\n".join(" ".join(map(str,c)) for c in cols)
        raw=f"{n} {len(cols[0])} 1000000 10000000 4 100000\n"+body
        out=json.loads(subprocess.run([str(exe2),str(d)],input=raw,text=True,capture_output=True,check=True).stdout)
        assert (out["status"]=="witness")==exact_witness(cols,6)
        if out["status"]=="witness":verify(cols,out)
        checked+=1
    d=t/"tiny";d.mkdir()
    cols=identity_case(6,False)
    raw="6 6 1 10000 4 1000\n"+"\n".join(" ".join(map(str,c)) for c in cols)
    out=json.loads(subprocess.run([str(exe2),str(d)],input=raw,text=True,capture_output=True,check=True).stdout)
    assert out["status"]=="budget-exhausted"
    checked+=1
    print(json.dumps({"independentSmallFixtures":checked,"allExactMatches":True}))
