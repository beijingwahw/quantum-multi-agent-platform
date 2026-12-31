import { createHash } from 'node:crypto';
import { verifyCssSectorParityDistanceProof } from './css-sector-parity-distance-proof.js';
import type { CssDistanceProofBracketModel } from './css-distance-proof-bracket.js';
import type { CssLowerBoundProof } from './css-proof-checker.js';
export interface CssDualSectorDistanceProofRequest extends CssDistanceProofBracketModel {
  readonly xzDualityPermutation: readonly number[];
  readonly provedSector: 'X' | 'Z';
  readonly weightCutoff: number;
  readonly lowerProof: CssLowerBoundProof;
  readonly upperWitness?: string;
}
/** Independently verify a weight-preserving exchange of both CSS row spaces. */
export function verifyCssXzDualityPermutation(
  input: CssDistanceProofBracketModel,
  permutation: readonly number[],
) {
  const r = structuredClone(input),
    n = r.qubits,
    p = structuredClone(permutation);
  if (
    !Number.isSafeInteger(n) ||
    n < 1 ||
    n > 128 ||
    r.xChecks.length > 128 ||
    r.zChecks.length > 128 ||
    p.length !== n ||
    new Set(p).size !== n ||
    p.some((q) => !Number.isSafeInteger(q) || q < 0 || q >= n)
  )
    throw new RangeError('Invalid CSS duality permutation');
  const parse = (s: string) => {
    if (typeof s !== 'string' || s.length !== n || /[^01]/.test(s))
      throw new RangeError('Invalid CSS duality row');
    return Array.from(s, (x) => x === '1');
  };
  const X = r.xChecks.map(parse),
    Z = r.zChecks.map(parse);
  if (X.some((x) => Z.some((z) => x.reduce((odd, b, i) => odd !== (b && z[i]!), false))))
    throw new RangeError('Noncommuting CSS duality model');
  const rank = (rows: readonly boolean[][]) => {
    const a = rows.map((x) => [...x]);
    let row = 0;
    for (let c = 0; c < n; c++) {
      const at = a.findIndex((x, i) => i >= row && x[c]);
      if (at < 0) continue;
      [a[row], a[at]] = [a[at]!, a[row]!];
      for (let i = row + 1; i < a.length; i++)
        if (a[i]![c]) for (let j = c; j < n; j++) a[i]![j] = a[i]![j] !== a[row]![j];
      row++;
    }
    return row;
  };
  const permute = (row: readonly boolean[]) => {
    const out = Array<boolean>(n).fill(false);
    for (let i = 0; i < n; i++) out[p[i]!] = row[i]!;
    return out;
  };
  const rx = rank(X),
    rz = rank(Z);
  if (
    rx !== rz ||
    X.some((x) => rank([...Z, permute(x)]) !== rz) ||
    Z.some((z) => rank([...X, permute(z)]) !== rx)
  )
    throw new RangeError('Permutation does not exchange both CSS row spaces');
  const encodedQubits = n - rx - rz;
  if (encodedQubits <= 0) throw new RangeError('CSS duality model requires logical qubits');
  return {
    modelDigest: createHash('sha256')
      .update(JSON.stringify([n, r.xChecks, r.zChecks, p]))
      .digest('hex'),
    encodedQubits,
    permutation: p,
    scope: 'verified-XZ-row-space-exchange' as const,
  };
}
/** Distcert §2.3: a verified weight-preserving permutation exchanging both
 * complete stabilizer row spaces transports one sector proof to the other. */
export function verifyCssDualSectorDistanceProof(input: CssDualSectorDistanceProofRequest) {
  const r = structuredClone(input),
    n = r.qubits;
  if (!['X', 'Z'].includes(r.provedSector)) throw new RangeError('Invalid CSS proved sector');
  const duality = verifyCssXzDualityPermutation(r, r.xzDualityPermutation);
  const xSector = r.provedSector === 'X';
  const v = verifyCssSectorParityDistanceProof({
    model: {
      qubits: n,
      checks: xSector ? r.zChecks : r.xChecks,
      stabilizers: xSector ? r.xChecks : r.zChecks,
      weightCutoff: r.weightCutoff,
    },
    lowerProof: r.lowerProof,
    ...(r.upperWitness === undefined ? {} : { upperWitness: r.upperWitness }),
  });
  return {
    status:
      v.status === 'verified-exact-css-sector-parity-distance'
        ? ('verified-exact-css-dual-sector-distance' as const)
        : ('verified-css-dual-sector-distance-bracket' as const),
    modelDigest: duality.modelDigest,
    provedSector: r.provedSector,
    encodedQubits: v.encodedQubits,
    lowerBound: v.lowerBound,
    upperBound: v.upperBound,
    guaranteedCorrectableWeight: v.sectorCorrectableWeight,
    parityClass: v.parityClass,
    hardwareExecuted: false as const,
    scope:
      'verified-XZ-duality-and-single-sector-explicit-distance-proof-not-decoder-performance' as const,
  };
}
