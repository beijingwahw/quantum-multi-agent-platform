"""Independent dense Pauli evolution reference for digital coherent cores."""
import json,sys
import numpy as np
import scipy
from scipy.linalg import expm
I=np.eye(2,dtype=complex); X=np.array([[0,1],[1,0]],complex);Y=np.array([[0,-1j],[1j,0]]);Z=np.diag([1,-1]);paulis={"I":I,"X":X,"Y":Y,"Z":Z}
def kron(m):
 out=np.array([[1]],complex)
 for x in reversed(m):out=np.kron(out,x)
 return out
rows=[]
for c in json.load(sys.stdin):
 rho=kron([(I+sum(a*b for a,b in zip(v["numerators"],[X,Y,Z]))/v["denominator"])/2 for v in c["initialBloch"]])
 for g in c["gates"]:
  theta=np.arctan2(g["sinNumerator"],g["cosNumerator"])
  U=expm(-.5j*theta*kron([paulis[x] for x in g["pauli"]]))
  rho=U@rho@U.conj().T
 rows.append({"id":c["contextId"],"value":np.trace(rho@kron([paulis[x] for x in c["observable"]])).real})
print(json.dumps({"scipyVersion":scipy.__version__,"rows":rows}))
