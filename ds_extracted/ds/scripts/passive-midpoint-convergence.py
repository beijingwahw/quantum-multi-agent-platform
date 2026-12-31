"""Independent small noncommuting constant-generator convergence study."""
import json
import sys
import numpy as np
from scipy.linalg import expm
data = json.load(sys.stdin)
cases = data["midpoint"]
assert [c["count"] for c in cases] == [2, 4, 8, 16, 32]
target = expm(-np.array([[.5, 1j], [1j, 1.5]])) @ np.array([1.0, 0.0])
errors = []
def value(x):
    return int(x["numerator"]) / int(x["denominator"])
for case in cases:
    r = case["result"]
    state = np.array([value(x) for x in r["finalReal"]]) + 1j * np.array([value(x) for x in r["finalImaginary"]])
    errors.append(float(np.linalg.norm(state - target)))
ratios = [errors[i] / errors[i + 1] for i in range(len(errors) - 1)]
assert all(3.5 < v < 4.5 for v in ratios)
decay = []
for item in data["decay"]:
    s = item["decayRoot"]
    r = item["result"]
    assert value(r["weightedCouplingScale"]) == 1
    exact = float((expm(-np.array([[0, 1j*s], [1j*s, s*s]])) @ np.array([1., 0.]))[0].real)
    discrete = value(r["trajectory"]["finalReal"][0])
    assert abs(exact-discrete) < 1e-4
    decay.append({"decayRoot": s, "exactContinuousSlow": exact, "discreteSlow": discrete,
                  "effectiveLimit": float(np.exp(-1)), "absoluteMidpointError": abs(exact-discrete)})
print(json.dumps({"counts": [c["count"] for c in cases], "errors": errors, "successiveRatios": ratios,
                  "decayCases": decay}))
