"""Independent quadrature of the symmetrized time-domain correlation kernel."""
import json
import sys
import mpmath as mp

mp.mp.dps = 110
rows = []
for case in json.load(sys.stdin):
    time = mp.pi * case["holdPiNumerator"] / case["holdPiDenominator"]
    lines = [(mp.mpf(l["frequencyNumerator"]) / case["frequencyDenominator"],
              mp.mpf(l["upperMass"] + l["lowerMass"] - 2*l["crossMass"]) / case["massDenominator"])
             for l in case["lines"]]
    def corr(t):
        return sum(mass * mp.cos(w * t) for w, mass in lines)
    chi = mp.quad(lambda x: (time-x)*corr(x), [0, time]) if time else mp.mpf(0)
    interval = case["interval"]
    lower = mp.mpf(interval["lowerNumerator"]) / mp.mpf(interval["denominator"])
    upper = mp.mpf(interval["upperNumerator"]) / mp.mpf(interval["denominator"])
    # Quad at 110 decimal digits; tolerance accounts for numerical integration at exact zero.
    assert lower-mp.mpf("1e-100") <= chi <= upper+mp.mpf("1e-100"), (case["contextId"], str(chi),str(lower),str(upper))
    rows.append({"id":case["contextId"],"width":mp.nstr(upper-lower,15)})
print(json.dumps({"mpmathVersion":mp.__version__,"cases":len(rows),"maxIntervalWidth":max(float(r["width"]) for r in rows)}))
