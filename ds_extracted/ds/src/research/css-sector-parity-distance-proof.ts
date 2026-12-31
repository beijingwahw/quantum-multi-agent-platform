import {
  verifyCssLowerBoundProof,
  type CssSectorProofModel,
  type CssLowerBoundProof,
} from './css-proof-checker.js';
export interface CssSectorParityDistanceEvidence {
  readonly model: CssSectorProofModel;
  readonly lowerProof: CssLowerBoundProof;
  readonly upperWitness?: string;
}
function parityData(m: CssSectorProofModel) {
  const n = m.qubits;
  if (
    !Number.isSafeInteger(n) ||
    n < 1 ||
    n > 128 ||
    m.checks.length > 128 ||
    m.stabilizers.length > 128
  )
    throw new RangeError('Invalid CSS parity sector');
  const parse = (s: string) => {
    if (typeof s !== 'string' || s.length !== n || /[^01]/.test(s))
      throw new RangeError('Invalid CSS parity proof row');
    return Array.from(s, (x) => x === '1');
  };
  const H = m.checks.map(parse),
    G = m.stabilizers.map(parse);
  if (H.some((h) => G.some((g) => h.reduce((odd, x, i) => odd !== (x && g[i]!), false))))
    throw new RangeError('Noncommuting CSS sector');
  const rank = (rows: readonly boolean[][]) => {
    const a = rows.map((x) => [...x]);
    let pivot = 0;
    for (let c = 0; c < n; c++) {
      const i = a.findIndex((x, j) => j >= pivot && x[c]);
      if (i < 0) continue;
      [a[pivot], a[i]] = [a[i]!, a[pivot]!];
      for (let j = pivot + 1; j < a.length; j++)
        if (a[j]![c]) for (let l = c; l < n; l++) a[j]![l] = a[j]![l] !== a[pivot]![l];
      pivot++;
    }
    return pivot;
  };
  const rh = rank(H),
    rg = rank(G),
    k = n - rh - rg;
  if (k <= 0) throw new RangeError('CSS parity proof requires a nontrivial logical quotient');
  const ones = Array<boolean>(n).fill(true),
    allKernelEven = rank([...H, ones]) === rh;
  const nontrivialOdd =
    !allKernelEven && k === 1 && G.every((x) => x.filter(Boolean).length % 2 === 0);
  const parityClass = allKernelEven
    ? ('all-kernel-even' as const)
    : nontrivialOdd
      ? ('all-nontrivial-logicals-odd' as const)
      : ('unrestricted' as const);
  return { n, H, G, rank, parse, rg, k, allKernelEven, nontrivialOdd, parityClass };
}
export function deriveCssSectorWeightParity(model: CssSectorProofModel) {
  const p = parityData(structuredClone(model));
  return { encodedQubits: p.k, parityClass: p.parityClass };
}
/** Verify a sector lower tree and independently derive the possible weight
 * parity of every logical. The parity exclusion can advance one level
 * without rerunning the lower-bound producer (Distcert §2.2). */
export function verifyCssSectorParityDistanceProof(input: CssSectorParityDistanceEvidence) {
  const r = structuredClone(input),
    m = r.model,
    n = m.qubits;
  const verified = verifyCssLowerBoundProof(m, r.lowerProof);
  const { H, G, rank, parse, rg, k, allKernelEven, nontrivialOdd, parityClass } = parityData(m);
  const advance =
    (allKernelEven && m.weightCutoff % 2 === 0) || (nontrivialOdd && m.weightCutoff % 2 === 1);
  const lowerBound = verified.lowerBound + (advance ? 1 : 0);
  if (lowerBound > n)
    throw new RangeError('CSS parity-derived bound contradicts nontrivial logical quotient');
  let upperBound: number | null = null;
  if (r.upperWitness !== undefined) {
    const w = parse(r.upperWitness);
    if (
      H.some((h) => h.reduce((odd, x, i) => odd !== (x && w[i]!), false)) ||
      rank([...G, w]) === rg
    )
      throw new RangeError('Invalid CSS sector parity upper witness');
    upperBound = w.filter(Boolean).length;
    if (upperBound < lowerBound)
      throw new RangeError('CSS parity upper witness contradicts lower evidence');
  }
  return {
    status:
      upperBound === lowerBound
        ? ('verified-exact-css-sector-parity-distance' as const)
        : ('verified-css-sector-parity-distance-bracket' as const),
    modelDigest: verified.modelDigest,
    encodedQubits: k,
    lowerBound,
    upperBound,
    parityClass,
    advancedOneLevel: advance,
    sectorCorrectableWeight: Math.floor((lowerBound - 1) / 2),
    hardwareExecuted: false as const,
    scope: 'verified-css-sector-distance-parity-not-decoder-performance' as const,
  };
}
