"""Independent dimod interoperability oracle. No remote solver or credential."""
import base64
import io
import json
import sys
import dimod

def main():
    results = []
    for case in json.load(sys.stdin):
        bqm = dimod.BinaryQuadraticModel.from_file(io.BytesIO(base64.b64decode(case["bytes"])))
        assert bqm.vartype == dimod.SPIN and list(bqm.variables) == list(range(case["n"]))
        # Test reversed labels, also multiword packed sample matrices.
        labels = list(reversed(range(case["n"])))
        samples = [list(reversed(x)) for x in case["spins"]]
        energies = bqm.energies((samples, labels)).tolist()
        sample_set = dimod.SampleSet.from_samples((samples, labels), vartype=dimod.SPIN,
                         energy=energies, num_occurrences=list(range(1,len(samples)+1)),
                         sort_labels=False)
        results.append({
            "id": case["id"], "offset": float(bqm.offset),
            "linear": [float(bqm.linear[i]) for i in range(case["n"])],
            "quadratic": sorted([{"left":min(a,b),"right":max(a,b),"coefficient":float(v)}
                                 for (a,b),v in bqm.quadratic.items()],
                                key=lambda e:(e["left"],e["right"])),
            "packed": sample_set.to_serializable(pack_samples=True, use_bytes=False),
            "unpacked": sample_set.to_serializable(pack_samples=False, use_bytes=False),
        })
    print(json.dumps({"dimodVersion":dimod.__version__,"rows":results},allow_nan=False,separators=(",",":")))
if __name__ == "__main__":
    main()
