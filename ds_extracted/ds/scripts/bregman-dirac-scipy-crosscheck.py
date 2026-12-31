"""Independent time-varying dense Dirac ODE oracle, dimension 2N only."""
import json
import sys
import numpy as np
import scipy
from scipy.integrate import solve_ivp

def solve(c):
    n=len(c["objective"])
    t0=c["startTime"]
    t1=c["endTime"]
    i=np.arange(n)
    F=np.exp(-2j*np.pi*np.outer(i,i)/n)/np.sqrt(n)
    k=2*np.pi*np.fft.fftfreq(n,d=c["length"]/n)
    derivative=F.conj().T@np.diag(k)@F
    X=np.kron(derivative,[[0,1],[1,0]])
    Z=np.kron(np.eye(n),np.diag([1,-1]))
    V=np.kron(np.diag(c["objective"]),np.eye(2))
    psi=np.asarray(c["initialReal"])+1j*np.asarray(c["initialImag"])
    def rhs(t,y):
        g1=0.1*np.sin(t)
        g2=0.2*np.log(t)
        g3=-0.1*t
        return -1j*(c["speedOfLight"]*np.exp(g1)*(X@y)+c["mass"]*c["speedOfLight"]**2*np.exp(g1+g3)*(Z@y)+np.exp(g1+g2+g3)*(V@y))
    r=solve_ivp(rhs,[t0,t1],psi,method="DOP853",rtol=1e-12,atol=1e-13,t_eval=[t1])
    if not r.success:
        raise RuntimeError(r.message)
    v=r.y[:,-1]
    return {"id":c["id"],"real":v.real.tolist(),"imag":v.imag.tolist(),"norm":float(np.linalg.norm(v))}
if __name__=="__main__":
    print(json.dumps({"scipyVersion":scipy.__version__,"rows":[solve(c) for c in json.load(sys.stdin)]},allow_nan=False))
