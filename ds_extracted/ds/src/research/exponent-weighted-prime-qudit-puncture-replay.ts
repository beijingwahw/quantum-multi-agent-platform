import { createHash } from 'node:crypto';
import type {
  ExponentWeightedPrimeQuditPunctureRequest,
  deriveExponentWeightedPrimeQuditPuncture,
} from './exponent-weighted-prime-qudit-puncture.js';
export interface ExponentWeightedPrimeQuditPunctureReplayReport {
  readonly valid: boolean;
  readonly error: string | null;
}
/** Independently verify claimed transform against original basis and
 * canonical RREF, then weighted remaining pair/triple identities and
 * every reference cube-class/normalization/output resource label. */
export function verifyExponentWeightedPrimeQuditPuncture(
  r: ExponentWeightedPrimeQuditPunctureRequest,
  e: ReturnType<typeof deriveExponentWeightedPrimeQuditPuncture>,
): ExponentWeightedPrimeQuditPunctureReplayReport {
  try {
    const p = r.prime,
      h = r.rows.length,
      n = r.rows[0]?.length ?? 0,
      k = r.punctures.length;
    const mod = (x: number) => ((x % p) + p) % p,
      field = (x: number) => Number.isSafeInteger(x) && x >= 0 && x < p;
    if (
      ![5, 7, 11, 13, 17, 19, 23, 29, 31].includes(p) ||
      h < 2 ||
      h > 16 ||
      n < 3 ||
      n > 2048 ||
      k < 1 ||
      k >= h ||
      k >= n ||
      r.exponents.length !== n ||
      r.exponents.some((x) => !field(x) || x === 0) ||
      r.rows.some((row) => row.length !== n || !row.every(field)) ||
      new Set(r.punctures).size !== k ||
      r.punctures.some((x) => !Number.isSafeInteger(x) || x < 0 || x >= n) ||
      e.basisTransform.length !== h ||
      e.basisTransform.some((row) => row.length !== h || !row.every(field)) ||
      e.canonicalRows.length !== h ||
      e.canonicalRows.some((row) => row.length !== n || !row.every(field))
    )
      throw new Error('Invalid original weighted algebra or transform dimensions');
    const remaining = Array.from({ length: n }, (_, i) => i).filter(
        (i) => !r.punctures.includes(i),
      ),
      columns = [...r.punctures, ...remaining];
    let last = -1;
    for (let i = 0; i < h; i++) {
      const row = e.canonicalRows[i]!;
      for (let j = 0; j < n; j++) {
        const derived = e.basisTransform[i]!.reduce(
          (sum, v, z) => mod(sum + v * r.rows[z]![j]!),
          0,
        );
        if (row[j] !== derived)
          throw new Error('Claimed canonical row not original basis transform');
      }
      const pivot = columns.findIndex((j) => row[j] !== 0);
      if (
        pivot <= last ||
        pivot < 0 ||
        row[columns[pivot]!] !== 1 ||
        e.canonicalRows.some((x, j) => j !== i && x[columns[pivot]!] !== 0) ||
        (i < k && pivot !== i)
      )
        throw new Error('Original rank, puncture identity or reduced row echelon mismatch');
      last = pivot;
    }
    // Full-rank transformed RREF implies both original row rank and
    // transform invertibility. Check the weighted residual tensor directly:
    // punctured columns contribute only the matching diagonal coefficient.
    for (let i = 0; i < h; i++)
      for (let j = i; j < h; j++) {
        const expected = i === j && i < k ? mod(-r.exponents[r.punctures[i]!]!) : 0;
        const pair = remaining.reduce(
          (sum, c) =>
            mod(sum + r.exponents[c]! * e.canonicalRows[i]![c]! * e.canonicalRows[j]![c]!),
          0,
        );
        if (pair !== expected) throw new Error('Weighted residual pair identity differs');
        for (let z = j; z < h; z++) {
          const triple = remaining.reduce(
            (sum, c) =>
              mod(
                sum +
                  r.exponents[c]! *
                    e.canonicalRows[i]![c]! *
                    e.canonicalRows[j]![c]! *
                    e.canonicalRows[z]![c]!,
              ),
            0,
          );
          if (triple !== (z === i && j === i && i < k ? expected : 0))
            throw new Error('Weighted residual triple identity differs');
        }
      }
    const checks = e.canonicalRows.slice(k).map((row) => remaining.map((i) => row[i]!)),
      logical = e.canonicalRows.slice(0, k).map((row) => remaining.map((i) => row[i]!));
    const physicalInputExponents = remaining.map((i) => r.exponents[i]!),
      logicalCubicExponents = r.punctures.map((i) => mod(-r.exponents[i]!));
    const logicalNormalizationRoots = logicalCubicExponents.map((x) => {
      for (let s = 1; s < p; s++) if (mod(x * s * s * s) === 1) return s;
      throw new Error('Original puncture outside nonzero reference cube class');
    });
    const representative = (x: number) => {
      for (let rep = 1; rep < p; rep++)
        for (let s = 1; s < p; s++) if (mod(rep * s * s * s) === x) return rep;
      throw new Error('Unclassified original exponent');
    };
    const classes = physicalInputExponents.map(representative);
    const inputTypeClasses = [...new Set(classes)]
      .sort((a, b) => a - b)
      .map((representative) => ({
        representative,
        count: classes.filter((x) => x === representative).length,
      }));
    const distanceAtLeastTwo = remaining.every(
      (_, i) => checks.some((row) => row[i] !== 0) || logical.every((row) => row[i] === 0),
    );
    const certificate = {
      prime: p,
      physicalInputs: remaining.length,
      logicalOutputs: k,
      remaining,
      canonicalRows: e.canonicalRows,
      basisTransform: e.basisTransform,
      checks,
      logical,
      physicalInputExponents,
      logicalCubicExponents,
      logicalNormalizationRoots,
      inputTypeClasses,
      distanceAtLeastTwo,
    };
    const digest = createHash('sha256')
      .update(JSON.stringify([r, certificate]))
      .digest('hex');
    if (
      JSON.stringify(e) !==
      JSON.stringify({
        ...certificate,
        digest,
        scope: 'exact-weighted-prime-qudit-puncture-algebra-not-circuit-fault-proof',
      })
    )
      throw new Error(
        'Original weighted puncture resource, normalization, single-site indicator or digest mismatch',
      );
    return { valid: true, error: null };
  } catch (error) {
    return { valid: false, error: error instanceof Error ? error.message : String(error) };
  }
}
