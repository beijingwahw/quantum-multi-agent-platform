"""Independent complex dense encoded-channel oracle, ideal flag/syndrome model."""
import itertools
import json
import numpy as np

I = np.eye(2)
X = np.array([[0., 1.], [1., 0.]])
Z = np.diag([1., -1.])
K = [np.array([[1., 0.], [0., 0.]]), np.array([[0., 1.], [0., 0.]])]

def tensor(ops):
    result = np.array([[1.]])
    for op in ops:
        result = np.kron(result, op)
    return result


def local(op, site, n=8):
    return tensor([op if i == site else I for i in range(n)])


def stabilize(p, n=4):
    return tensor([{"I": I, "X": X, "Z": Z}[c] for c in p])


checks4 = [stabilize("XXII"), stabilize("IIXX"), stabilize("ZZZZ")]
code0 = np.eye(16)[:, 0]
for S in checks4:
    code0 = (code0 + S @ code0) / 2
code0 /= np.linalg.norm(code0)
code1 = stabilize("XIXI") @ code0
encoded = np.column_stack([np.kron(a, b) for a in [code0, code1] for b in [code0, code1]])
desired = encoded[:, [0, 1, 3, 2]]
checks = [np.kron(s, np.eye(16)) for s in checks4] + [np.kron(np.eye(16), s) for s in checks4]
identity = np.eye(256)
projectors = [(identity+s)/2 for s in checks], [(identity-s)/2 for s in checks]
X_site = [local(X, j) for j in range(8)]
Z_site = [local(Z, j) for j in range(8)]
reset = [[local(k, j) for k in K] for j in range(8)]


def transversal(mat, skip=None):
    # A site is a tensor axis; conditionally flip the target slice.
    out = mat.reshape((2,)*8 + (4,)).copy()
    for site in range(4):
        if site == skip:
            continue
        sl = [slice(None)]*9
        sl[site] = 1
        occupied = tuple(sl)
        out[occupied] = np.flip(out[occupied], axis=site+3)
    return out.reshape(256, 4)


def syndromes(mat):
    current = {(): mat}
    for i in range(6):
        new = {}
        for s, v in current.items():
            for bit in (0, 1):
                pv = projectors[bit][i] @ v
                if np.max(np.abs(pv)) > 1e-13:
                    new[s+(bit,)] = pv
        current = new
    return current


def local_correct(v, s, block, site):
    off = 3*block
    physical = 4*block+site
    if s[off+2]:
        v = X_site[physical] @ v
    if s[off+(site//2)]:
        v = Z_site[physical] @ v
    return v


def fidelity(v):
    return abs(np.trace(desired.conj().T @ v))**2 / 16


def one_case(block, site, before):
    corrected = naive = 0.
    completeness = np.zeros((4,4))
    for k in reset[block*4+site]:
        faulty = transversal(k @ encoded, site) if before else k @ transversal(encoded)
        for s, v in syndromes(faulty).items():
            completeness += v.conj().T @ v
            local_v = local_correct(v, s, block, site)
            if block == 0 and s[5]:
                aware_v = X_site[4+site] @ local_v
                fixed_v = X_site[4] @ local_v
            elif block == 1 and (s[0] or s[1]):
                aware_v = Z_site[site] @ local_v
                fixed_v = Z_site[0 if s[0] else 2] @ local_v
            else:
                aware_v = fixed_v = local_v
            corrected += fidelity(aware_v)
            naive += fidelity(fixed_v)
    assert np.max(np.abs(completeness-np.eye(4))) < 1e-12
    return [corrected, naive]


def double_case(a, b):
    ent = 0.
    for ka, kb in itertools.product(reset[a], reset[4+b]):
        for s,v in syndromes(kb @ ka @ transversal(encoded)).items():
            ent += fidelity(local_correct(local_correct(v,s,0,a),s,1,b))
    return ent


assert np.max(np.abs(transversal(encoded)-desired)) < 1e-12
print(json.dumps({
    "single": [one_case(block,site,before) for block in range(2) for before in (True,False) for site in range(4)],
    "double": [double_case(a,b) for a in range(4) for b in range(4)],
}))
