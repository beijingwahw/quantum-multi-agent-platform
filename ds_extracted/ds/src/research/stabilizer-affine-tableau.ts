/** Exact signed Pauli tableau certificate for an ideal pure stabilizer state. */
import { parseBinaryRow, binaryMaskToRow, gf2Rank, oddParity } from './binary-linear.js';
import type { AffineZSupport, AffineZPhaseTerm } from './affine-z-phase.js';
import {
  classifyAffineZStabilizerAction,
  type AffineZStabilizerCertificate,
} from './affine-z-stabilizer.js';

export interface SignedStabilizerGenerator {
  readonly xMask: string;
  readonly zMask: string;
  /** Operator i^phaseExponent X^x Z^z, with the +1 eigenvalue imposed. */
  readonly phaseExponent: number;
}

export interface PureStabilizerAffineCertificate {
  readonly scope: 'exact-ideal-pure-stabilizer-tableau';
  readonly physicalQubits: number;
  readonly normalizedGenerators: readonly SignedStabilizerGenerator[];
  readonly support: AffineZSupport;
  readonly diagonalConstraints: ReadonlyArray<{ zMask: string; parity: 0 | 1 }>;
  /** Relative amplitude i^(sum_j linear[j] y_j) (-1)^(sum_(j,k) y_j*y_k). */
  readonly linearPhaseExponents: readonly number[];
  readonly quadraticPhasePairs: ReadonlyArray<readonly [number, number]>;
}

interface PauliRow {
  readonly x: bigint;
  readonly z: bigint;
  readonly phase: number;
}
function mod4(x: number): number {
  return ((x % 4) + 4) % 4;
}
function product(left: PauliRow, right: PauliRow): PauliRow {
  return {
    x: left.x ^ right.x,
    z: left.z ^ right.z,
    phase: mod4(left.phase + right.phase + (oddParity(left.z & right.x) ? 2 : 0)),
  };
}
function highestBit(x: bigint): number {
  return x.toString(2).length - 1;
}

/** Computational amplitudes on the occupied affine support follow Eq. S38–S41 of
 * arXiv:2612.39792: eliminate X-flip columns while retaining Pauli multiplication
 * phases; the remaining signed diagonal checks fix the offset, and the
 * independent flips generate the full support. The exact n commuting independent
 * Hermitian generators define a one-dimensional common +1 eigenspace. No
 * arbitrary statevector, hardware preparation, or noisy stabilizer is certified.
 */
export function certifyPureStabilizerAffineSupport(
  physicalQubits: number,
  generators: readonly SignedStabilizerGenerator[],
): PureStabilizerAffineCertificate {
  const n = physicalQubits;
  if (!Number.isSafeInteger(n) || n < 1 || n > 256 || generators.length !== n) {
    throw new RangeError(
      'A pure stabilizer certificate requires exactly n generators for 1..256 physical qubits',
    );
  }
  const rows = Array.from(generators, (row): PauliRow => {
    if (!Number.isSafeInteger(row.phaseExponent))
      throw new RangeError('Invalid signed Pauli phase exponent');
    const x = parseBinaryRow(row.xMask, n, 'stabilizer X');
    const z = parseBinaryRow(row.zMask, n, 'stabilizer Z');
    const phase = mod4(row.phaseExponent);
    if ((phase % 2 === 1) !== oddParity(x & z))
      throw new RangeError('Stabilizer generator must be Hermitian');
    return { x, z, phase };
  });
  if (gf2Rank(rows.map((row) => row.x | (row.z << BigInt(n)))) !== n) {
    throw new RangeError(
      'Pure stabilizer generators must be independent nonidentity Pauli vectors',
    );
  }
  for (let i = 0; i < rows.length; i++)
    for (let j = i + 1; j < rows.length; j++) {
      if (oddParity((rows[i]!.x & rows[j]!.z) ^ (rows[i]!.z & rows[j]!.x)))
        throw new RangeError('Pure stabilizer generators must commute');
    }
  const pivots = new Map<number, PauliRow>();
  const diagonal: PauliRow[] = [];
  for (const original of rows) {
    let row = original;
    while (row.x !== 0n) {
      const bit = highestBit(row.x);
      const known = pivots.get(bit);
      if (!known) {
        pivots.set(bit, row);
        break;
      }
      row = product(row, known);
    }
    if (row.x === 0n) diagonal.push(row);
  }
  const flips = [...pivots.values()];
  const equations = new Map<number, { z: bigint; rhs: boolean }>();
  for (const row of diagonal) {
    let z = row.z;
    let rhs = row.phase === 2;
    while (z !== 0n) {
      const bit = highestBit(z);
      const known = equations.get(bit);
      if (!known) {
        equations.set(bit, { z, rhs });
        break;
      }
      z ^= known.z;
      rhs = rhs !== known.rhs;
    }
    if (z === 0n)
      throw new Error(
        'Independent stabilizer tableau produced a dependent signed diagonal constraint',
      );
  }
  if (equations.size + flips.length !== n)
    throw new Error('Stabilizer support dimension invariant violated');
  let offset = 0n;
  for (const [bit, equation] of [...equations.entries()].sort((a, b) => a[0] - b[0])) {
    if (oddParity(offset & equation.z) !== equation.rhs) offset |= 1n << BigInt(bit);
  }
  if (
    diagonal.some(
      (row) =>
        oddParity(offset & row.z) !== (row.phase === 2) ||
        flips.some((f) => oddParity(f.x & row.z)),
    )
  ) {
    throw new Error('Derived stabilizer affine support violates signed diagonal constraints');
  }
  const linearPhaseExponents = flips.map((row) =>
    mod4(row.phase + (oddParity(row.z & offset) ? 2 : 0)),
  );
  const quadraticPhasePairs: Array<readonly [number, number]> = [];
  for (let i = 0; i < flips.length; i++)
    for (let j = i + 1; j < flips.length; j++) {
      if (oddParity(flips[i]!.z & flips[j]!.x)) quadraticPhasePairs.push([i, j]);
    }
  return {
    scope: 'exact-ideal-pure-stabilizer-tableau',
    physicalQubits: n,
    normalizedGenerators: rows.map((row) => ({
      xMask: binaryMaskToRow(row.x, n),
      zMask: binaryMaskToRow(row.z, n),
      phaseExponent: row.phase,
    })),
    support: {
      offset: binaryMaskToRow(offset, n),
      generators: flips.map((row) => binaryMaskToRow(row.x, n)),
    },
    diagonalConstraints: diagonal.map((row) => ({
      zMask: binaryMaskToRow(row.z, n),
      parity: row.phase === 2 ? 1 : 0,
    })),
    linearPhaseExponents,
    quadraticPhasePairs,
  };
}

/** Full signed tableau validation discharges the initial-state assumption of the
 * affine modular-phase classifier for the exact ideal state that it declares. */
export function classifyStabilizerTableauZAction(
  physicalQubits: number,
  generators: readonly SignedStabilizerGenerator[],
  terms: readonly AffineZPhaseTerm[],
  maxMonomialUpdates: number,
): {
  readonly initialState: PureStabilizerAffineCertificate;
  readonly action: AffineZStabilizerCertificate;
} {
  const initialState = certifyPureStabilizerAffineSupport(physicalQubits, generators);
  return {
    initialState,
    action: classifyAffineZStabilizerAction(initialState.support, terms, maxMonomialUpdates),
  };
}
