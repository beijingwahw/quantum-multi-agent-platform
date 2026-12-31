"""Independent finite-window Schrödinger reference for arXiv:2612.47324v1.
No raw paper data or device execution. Requires NumPy and SciPy.
"""
from math import cos, cosh, exp, pi, sin, sqrt
import numpy as np
from scipy.integrate import solve_ivp


def formula(model, coupling, detuning, scale):
    beta = pi * scale * detuning / 2
    if model == "rosen-zener":
        return (sin(pi * scale * coupling / 2) / cosh(beta)) ** 2
    if coupling >= detuning:
        return (cos(pi * scale * sqrt(coupling**2 - detuning**2) / 2) / cosh(beta)) ** 2
    return (cosh(pi * scale * sqrt(detuning**2 - coupling**2) / 2) / cosh(beta)) ** 2


def finite_window(model, coupling, detuning, scale, window):
    def rhs(t, state):
        z = detuning * (np.tanh(t) if model == "allen-eberly" else 1)
        x = coupling / np.cosh(t)
        return -0.5j * scale * np.array([[z, x], [x, -z]]) @ state

    result = solve_ivp(
        rhs, (-window, window), np.array([1.0 + 0.0j, 0.0j]),
        method="DOP853", rtol=2e-12, atol=2e-14,
    )
    if not result.success:
        raise RuntimeError(result.message)
    state = result.y[:, -1]
    index = 1 if model == "rosen-zener" else 0
    return float(abs(state[index]) ** 2), float(np.linalg.norm(state) ** 2)


def main():
    rng = np.random.default_rng(261247324)
    records = []
    for model in ("rosen-zener", "allen-eberly"):
        for k in range(32):
            coupling = float(rng.uniform(0.08, 2.5))
            detuning = float(rng.uniform(0.1, 2.0))
            if model == "allen-eberly" and k % 8 == 0:
                coupling = detuning
            if model == "rosen-zener" and k % 8 == 0:
                detuning = 0.0
            scale = float(rng.uniform(0.3, 2.0))
            window = 24.0
            actual, norm = finite_window(model, coupling, detuning, scale, window)
            exact = formula(model, coupling, detuning, scale)
            error = abs(actual - exact)
            tail = min(1.0, 4 * coupling * scale * exp(-window))
            assert abs(norm - 1.0) < 2e-9
            assert error <= tail + 2e-9, (model, coupling, detuning, scale, error)
            records.append((model, error, abs(norm - 1.0), tail))
    print(f"Independent SciPy DOP853: {len(records)}/{len(records)} finite-window checks passed")
    print(f"max closed-form difference: {max(x[1] for x in records):.12g}")
    print(f"max norm defect: {max(x[2] for x in records):.12g}")
    print(f"max analytic omitted coupling tail: {max(x[3] for x in records):.12g}")
    print("Finite-window numerical agreement only; not an error-certified device pulse.")


if __name__ == "__main__":
    main()
