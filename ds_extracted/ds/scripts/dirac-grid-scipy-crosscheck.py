"""Independent dense Fourier Hamiltonian exponential for the finite 1D Dirac model."""
import json
import sys
import numpy as np
import scipy
from scipy.linalg import expm

def solve(c):
    n=len(c["potential"])
    x=np.arange(n)
    F=np.exp(-2j*np.pi*np.outer(x,x)/n)/np.sqrt(n)
    p=2*np.pi*np.fft.fftfreq(n,d=c["length"]/n)
    derivative=F.conj().T@np.diag(p)@F
    H=np.kron(c["kineticSpeed"]*derivative,[[0,1],[1,0]])+np.kron(np.eye(n),np.diag([c["massEnergy"],-c["massEnergy"]]))+np.kron(np.diag(c["potential"]),np.eye(2))
    psi=np.asarray(c["initialReal"])+1j*np.asarray(c["initialImag"])
    v=expm(-1j*c["time"]*H)@psi
    free=H-np.kron(np.diag(c["potential"]),np.eye(2))
    eig,vec=np.linalg.eigh(free)
    weights=np.abs(vec.conj().T@v)**2
    return {"id":c["id"],"real":v.real.tolist(),"imag":v.imag.tolist(),"norm":float(np.linalg.norm(v)),
            "positive":float(weights[eig>1e-12].sum()),"negative":float(weights[eig< -1e-12].sum())}
if __name__=="__main__":
    print(json.dumps({"scipyVersion":scipy.__version__,"rows":[solve(c) for c in json.load(sys.stdin)]},allow_nan=False))
