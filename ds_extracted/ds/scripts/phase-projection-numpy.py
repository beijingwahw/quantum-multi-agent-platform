"""Independent two-branch dense ancilla rotation and basis measurement."""
import json
import sys
import numpy as np

def simulate(case):
    alpha = complex(*case["alpha"]) / 10
    beta = complex(*case["beta"]) / 10
    psi = np.array([alpha, np.sqrt(max(0, 1-abs(alpha)**2))])
    phi = np.array([1., 0.])
    phase = beta/abs(beta) if beta else 1
    initial = np.concatenate([psi, phase*phi])/np.sqrt(2)
    theta = np.arctan(abs(beta))
    rotation = np.array([[np.cos(theta), -np.sin(theta)], [np.sin(theta), np.cos(theta)]])
    rotated = np.kron(rotation, np.eye(2)) @ initial
    selected = rotated[:2]
    probability = float(np.vdot(selected, selected).real)
    orthogonal = float(abs(selected[1])**2)
    return {"success": probability, "orthogonalJointMass": orthogonal, "residual": float(abs(selected[0])**2/probability) if probability>1e-15 else None, "direct": float(abs(psi[1])**2)}

print(json.dumps([simulate(c) for c in json.load(sys.stdin)]))
