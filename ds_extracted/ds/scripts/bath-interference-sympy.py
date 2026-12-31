"""Independent exact resolvent numerator oracle at declared finite dimensions."""
import json
import sys
import sympy as sp

z = sp.Symbol("z")
cases = json.load(sys.stdin)
rows = []
for case in cases:
    source, upper, lower = (case[k] for k in ("source", "upperArm", "lowerArm"))
    mat = sp.Matrix(case["hoppingNumerators"]) / case["denominator"]
    variants = [None] + case["candidateGates"]
    for gate in variants:
        m = mat.copy()
        if gate is not None:
            m[gate["site"], gate["site"]] += sp.Rational(gate["shiftNumerator"], case["denominator"])
        g = (z * sp.eye(m.rows) - m).inv()
        def moment(i, j):
            num, den = (sp.Poly(x,z) for x in sp.fraction(sp.cancel(g[i, j])))
            if num.is_zero:
                return None
            coefficient = num.LC() / den.LC()
            return {"order": den.degree() - num.degree() - 1, "coefficient": str(coefficient)}
        rows.append({"id": case["contextId"], "gate": gate,
                     "sourceToUpper": moment(source, upper),
                     "sourceToLower": moment(source, lower),
                     "interarm": moment(upper, lower)})
print(json.dumps({"sympyVersion": sp.__version__, "rows": rows}))
