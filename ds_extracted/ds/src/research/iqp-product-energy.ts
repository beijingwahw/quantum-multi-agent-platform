import type { IqpOrthogonalGibbsRequest } from './iqp-orthogonal-gibbs.js';

/** Sparse Heisenberg evaluator for the IQP+1q product-input energy in
 * arXiv:2612.40139v1 Appendix A. ZZ gates conjugate Pauli strings by
 * branching only on edges with exactly one X/Y endpoint. No statevector
 * is allocated; bounded sparse growth is admitted explicitly.
 */
export interface IqpProductEnergyRequest extends Omit<
  IqpOrthogonalGibbsRequest,
  'beta' | 'candidateProbabilities'
> {
  readonly basisBits: string;
  readonly maxTerms: number;
  readonly maxOperations: number;
}
const isArray = (v: unknown): boolean => Array.isArray(v);
const angle = (v: number) => Number.isFinite(v) && Math.abs(v) <= 1e6;
const bit = (q: number) => 1n << BigInt(q);
type Triple = [number, number, number];
type Rotation = { readonly rx: number; readonly ry: number; readonly rz: number };
class WorkExhausted extends Error {}
function rotateX(v: Triple, a: number): Triple {
  const c = Math.cos(a),
    s = Math.sin(a);
  return [v[0], c * v[1] - s * v[2], s * v[1] + c * v[2]];
}
function rotateY(v: Triple, a: number): Triple {
  const c = Math.cos(a),
    s = Math.sin(a);
  return [c * v[0] + s * v[2], v[1], -s * v[0] + c * v[2]];
}
function rotateZ(v: Triple, a: number): Triple {
  const c = Math.cos(a),
    s = Math.sin(a);
  return [c * v[0] - s * v[1], s * v[0] + c * v[1], v[2]];
}
const forward = (v: Triple, r: Rotation) => rotateZ(rotateY(rotateX(v, r.rx), r.ry), r.rz);
const inverse = (v: Triple, r: Rotation) => rotateX(rotateY(rotateZ(v, -r.rz), -r.ry), -r.rx);
const xAxis: Triple = [1, 0, 0],
  zAxis: Triple = [0, 0, 1];
export function evaluateIqpProductEnergy(r: IqpProductEnergyRequest) {
  const {
    qubits: n,
    basisBits,
    before,
    after,
    iqp,
    zz,
    xCoefficients,
    maxTerms,
    maxOperations,
  } = r;
  if (
    !Number.isSafeInteger(n) ||
    n < 1 ||
    n > 256 ||
    typeof basisBits !== 'string' ||
    basisBits.length !== n ||
    /[^01]/.test(basisBits) ||
    !isArray(before) ||
    before.length !== n ||
    !isArray(after) ||
    after.length !== n ||
    !isArray(iqp) ||
    iqp.length > (n * (n - 1)) / 2 ||
    !isArray(zz) ||
    zz.length > (n * (n - 1)) / 2 ||
    !isArray(xCoefficients) ||
    xCoefficients.length !== n ||
    !Array.from(xCoefficients).every(Number.isFinite) ||
    !Number.isSafeInteger(maxTerms) ||
    maxTerms < 1 ||
    maxTerms > 262144 ||
    !Number.isSafeInteger(maxOperations) ||
    maxOperations < 1 ||
    maxOperations > 5_000_000
  )
    throw new RangeError('Invalid bounded sparse IQP energy');
  for (const a of [...before, ...after])
    if (![a.rx, a.ry, a.rz].every(angle))
      throw new RangeError('Invalid single-site rotation angle');
  function validateEdges(edges: ReadonlyArray<{ left: number; right: number }>) {
    const seen = new Set<string>();
    for (const e of edges) {
      if (
        !Number.isSafeInteger(e.left) ||
        !Number.isSafeInteger(e.right) ||
        e.left < 0 ||
        e.right < 0 ||
        e.left >= n ||
        e.right >= n ||
        e.left === e.right
      )
        throw new RangeError('Invalid IQP edge support');
      const key = [e.left, e.right].sort((a, b) => a - b).join(':');
      if (seen.has(key)) throw new RangeError('Duplicate IQP edge support');
      seen.add(key);
    }
  }
  validateEdges(iqp);
  validateEdges(zz);
  if (iqp.some((e) => !angle(e.angle)) || zz.some((e) => !Number.isFinite(e.coefficient)))
    throw new RangeError('Invalid IQP or Hamiltonian coefficient');
  const bloch = before.map((v, i) => forward([0, 0, basisBits[i] === '0' ? 1 : -1], v));
  const outX = after.map((v) => inverse(xAxis, v)),
    outZ = after.map((v) => inverse(zAxis, v));
  const incident = Array.from({ length: n }, () => [] as number[]);
  iqp.forEach((e, i) => {
    incident[e.left]!.push(i);
    incident[e.right]!.push(i);
  });
  const gate = iqp.map((e) => ({
    ...e,
    mask: bit(e.left) | bit(e.right),
    cos: Math.cos(e.angle),
    sin: Math.sin(e.angle),
  }));
  let operations = 0,
    peakTerms = 0,
    energy = 0;
  const charge = (c = 1) => {
    if (c > maxOperations - operations) throw new WorkExhausted();
    operations += c;
  };
  const sites = (mask: bigint) => {
    const out: number[] = [];
    for (let m = mask; m !== 0n; m &= m - 1n) {
      const b = m & -m;
      out.push(b.toString(2).length - 1);
    }
    return out;
  };
  function expectation(x: bigint, z: bigint): number {
    let p = 1;
    for (const q of sites(x | z)) {
      charge();
      const a = (x & bit(q)) !== 0n,
        b = (z & bit(q)) !== 0n;
      p *= bloch[q]![a ? (b ? 1 : 0) : 2];
    }
    return p;
  }
  function add(p: Map<bigint, number>, z: bigint, c: number) {
    charge();
    const v = (p.get(z) ?? 0) + c;
    if (!Number.isFinite(v)) throw new RangeError('Sparse IQP coefficient overflow');
    if (v === 0) p.delete(z);
    else p.set(z, v);
    peakTerms = Math.max(peakTerms, p.size);
    if (p.size > maxTerms) throw new WorkExhausted();
  }
  function evolve(x: bigint, z: bigint): number {
    let p = new Map<bigint, number>([[z, 1]]);
    peakTerms = Math.max(peakTerms, 1);
    const possible = new Set<number>();
    for (const q of sites(x)) for (const j of incident[q]!) possible.add(j);
    for (const i of [...possible].sort((a, b) => a - b)) {
      charge();
      const e = gate[i]!,
        a = (x & bit(e.left)) !== 0n,
        b = (x & bit(e.right)) !== 0n;
      if (a === b) continue;
      const anti = a ? e.left : e.right,
        antiBit = bit(anti),
        next = new Map<bigint, number>();
      for (const [mask, c] of p) {
        add(next, mask, c * e.cos);
        // i*Z*X=-Y, i*Z*Y=X on the single anti-commuting endpoint.
        add(next, mask ^ e.mask, c * e.sin * ((mask & antiBit) !== 0n ? 1 : -1));
      }
      p = next;
    }
    let total = 0;
    for (const [mask, c] of p) total += c * expectation(x, mask);
    return total;
  }
  function hTerm(support: number[], axis: Triple[], coefficient: number) {
    function visit(i: number, x: bigint, z: bigint, c: number) {
      if (c === 0) return;
      if (i === support.length) {
        charge();
        energy += c * evolve(x, z);
        return;
      }
      const b = bit(support[i]!),
        v = axis[i]!;
      visit(i + 1, x | b, z, c * v[0]);
      visit(i + 1, x | b, z | b, c * v[1]);
      visit(i + 1, x, z | b, c * v[2]);
    }
    visit(0, 0n, 0n, coefficient);
  }
  try {
    for (let i = 0; i < n; i++) hTerm([i], [outX[i]!], xCoefficients[i]!);
    for (const e of zz) hTerm([e.left, e.right], [outZ[e.left]!, outZ[e.right]!], e.coefficient);
  } catch (e) {
    if (!(e instanceof WorkExhausted)) throw e;
    return {
      status: 'budget-exceeded' as const,
      energy: null,
      operations,
      peakTerms,
      allocatedStatevector: false,
    };
  }
  if (!Number.isFinite(energy)) throw new RangeError('Sparse IQP energy overflow');
  return {
    status: 'evaluated' as const,
    energy,
    operations,
    peakTerms,
    allocatedStatevector: false,
  };
}
