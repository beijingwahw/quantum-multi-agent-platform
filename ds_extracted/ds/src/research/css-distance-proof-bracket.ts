import { createHash } from 'node:crypto';
import { verifyCssLowerBoundProof, type CssLowerBoundProof } from './css-proof-checker.js';

export interface CssDistanceProofBracketModel {
  readonly qubits: number;
  readonly xChecks: readonly string[];
  readonly zChecks: readonly string[];
}
export interface CssDistanceProofSectorEvidence {
  readonly weightCutoff: number;
  readonly lowerProof: CssLowerBoundProof;
  readonly upperWitness?: string;
}
export interface CssDistanceProofBracketEvidence {
  readonly x: CssDistanceProofSectorEvidence;
  readonly z: CssDistanceProofSectorEvidence;
}

/** Independently bind two explicit lower proofs and optional nontrivial logical
 * witnesses to one CSS code. This checks witnesses using row rank, not the
 * lower-proof producer or its bitmask pruning. */
export function verifyCssDistanceProofBracket(
  input: CssDistanceProofBracketModel,
  claimed: CssDistanceProofBracketEvidence,
) {
  const m = structuredClone(input),
    e = structuredClone(claimed),
    n = m.qubits;
  if (
    !Number.isSafeInteger(n) ||
    n < 1 ||
    n > 128 ||
    m.xChecks.length > 128 ||
    m.zChecks.length > 128
  )
    throw new RangeError('Invalid bounded CSS bracket model');
  const parse = (row: string) => {
    if (typeof row !== 'string' || row.length !== n || /[^01]/.test(row))
      throw new RangeError('Invalid CSS bracket row');
    return Array.from(row, (bit) => (bit === '1' ? 1 : 0));
  };
  function rank(inputRows: readonly number[][]) {
    const rows = inputRows.map((r) => [...r]);
    let i = 0;
    for (let column = 0; column < n; column++) {
      const pivot = rows.findIndex((r, j) => j >= i && r[column] === 1);
      if (pivot < 0) continue;
      [rows[i], rows[pivot]] = [rows[pivot]!, rows[i]!];
      for (let j = i + 1; j < rows.length; j++)
        if (rows[j]![column] === 1)
          for (let c = column; c < n; c++) rows[j]![c] = rows[j]![c]! ^ rows[i]![c]!;
      i++;
    }
    return i;
  }
  const x = m.xChecks.map(parse),
    z = m.zChecks.map(parse);
  const commutes = (a: readonly number[], b: readonly number[]) =>
    a.reduce((parity, bit, i) => parity ^ (bit & b[i]!), 0) === 0;
  if (x.some((a) => z.some((b) => !commutes(a, b))))
    throw new RangeError('Noncommuting CSS bracket');
  const k = n - rank(x) - rank(z);
  if (k <= 0) throw new RangeError('CSS bracket requires at least one logical qubit');
  const sector = (
    checks: readonly string[],
    stabilizers: readonly string[],
    opposite: readonly number[][],
    same: readonly number[][],
    ev: CssDistanceProofSectorEvidence,
  ) => {
    const lower = verifyCssLowerBoundProof(
      { qubits: n, checks, stabilizers, weightCutoff: ev.weightCutoff },
      ev.lowerProof,
    );
    if (lower.lowerBound > n)
      throw new RangeError('CSS lower bound contradicts nonempty logical quotient');
    let upperBound: number | null = null;
    if (ev.upperWitness !== undefined) {
      const witness = parse(ev.upperWitness);
      if (opposite.some((h) => !commutes(h, witness)) || rank([...same, witness]) === rank(same))
        throw new RangeError('Invalid nontrivial CSS upper witness');
      upperBound = witness.reduce<number>((w, bit) => w + bit, 0);
      if (upperBound < lower.lowerBound)
        throw new RangeError('Upper witness contradicts lower proof');
    }
    return { lowerBound: lower.lowerBound, upperBound, verifiedRecords: lower.verifiedRecords };
  };
  const X = sector(m.zChecks, m.xChecks, z, x, e.x);
  const Z = sector(m.xChecks, m.zChecks, x, z, e.z);
  const lowerBound = Math.min(X.lowerBound, Z.lowerBound);
  const upperBound =
    X.upperBound === null
      ? Z.upperBound
      : Z.upperBound === null
        ? X.upperBound
        : Math.min(X.upperBound, Z.upperBound);
  return {
    status:
      upperBound === lowerBound
        ? ('verified-exact-css-distance' as const)
        : ('verified-css-distance-bracket' as const),
    modelDigest: createHash('sha256')
      .update(JSON.stringify([n, m.xChecks, m.zChecks]))
      .digest('hex'),
    encodedQubits: k,
    x: X,
    z: Z,
    lowerBound,
    upperBound,
    guaranteedCorrectableWeight: Math.floor((lowerBound - 1) / 2),
    scope: 'verified-explicit-bounded-css-distance-not-decoder-performance' as const,
    hardwareExecuted: false as const,
  };
}
