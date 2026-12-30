"""Independent NumPy SVD replay of exact certified temporal-rank bounds."""
import json
import sys
import numpy as np
cases = json.load(sys.stdin)
assert len(cases) == 64
worst = 0.0
for case in cases:
    r = case["r"]
    n = r["links"]
    A = 2**n
    B = r["centralOutcomes"]
    mass = np.array(r["weights"], dtype=float)
    p = mass / mass.sum(axis=1)[:, None]
    for i in range(n):
        def bits(v):
            return (v & ((1 << i) - 1)) | ((v >> (i + 1)) << i)
        M = np.zeros((4, A // 2 * (A // 2) * B))
        for x in range(A):
            for z in range(A):
                for b in range(B):
                    M[2 * ((x >> i) & 1) + ((z >> i) & 1), (bits(x) * (A // 2) + bits(z)) * B + b] = p[x, z * B + b]
        v = np.linalg.svd(M, compute_uv=False)
        a = case["result"]["results"][i]
        x = a["thirdSingularValueSquaredLower"]
        lower = int(x["numerator"]) / int(x["denominator"])
        assert lower <= v[2] ** 2 + 1e-15
        worst = max(worst, float(v[2] ** 2 - lower))
        assert a["empiricalOrExactRank"] == np.linalg.matrix_rank(M)
assert worst < 1 / 2**40 + 1e-15
print(json.dumps({"cases": len(cases), "maxCertifiedSquaredGap": worst}))
