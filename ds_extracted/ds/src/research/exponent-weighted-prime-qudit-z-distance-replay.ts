import type {
  ExponentWeightedPrimeQuditZDistanceRequest,
  certifyExponentWeightedPrimeQuditZDistance,
} from './exponent-weighted-prime-qudit-z-distance.js';
import { verifyExponentWeightedPrimeQuditPuncture } from './exponent-weighted-prime-qudit-puncture-replay.js';
export interface ExponentWeightedPrimeQuditZDistanceReplayReport {
  readonly valid: boolean;
  readonly error: string | null;
}
/** Independent support predicate by rank augmentation: a nontrivial
 * accepted logical error exists on S exactly when rank([G0;H1]_S) >
 * rank(G0_S). Verify the original witness and all completed lower weights. */
export function verifyExponentWeightedPrimeQuditZDistance(
  r: ExponentWeightedPrimeQuditZDistanceRequest,
  e: ReturnType<typeof certifyExponentWeightedPrimeQuditZDistance>,
): ExponentWeightedPrimeQuditZDistanceReplayReport {
  try {
    const code = e.code,
      replay = verifyExponentWeightedPrimeQuditPuncture(r.code, code);
    if (!replay.valid || JSON.stringify(replay) !== JSON.stringify(e.independentCodeReplay))
      throw new Error('Original weighted code replay mismatch');
    const p = code.prime,
      n = code.physicalInputs,
      h = code.checks.length,
      k = code.logicalOutputs,
      safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b,
      mod = (x: number) => ((x % p) + p) % p;
    if (
      !safe(r.cutoff, 1, Math.min(n, 16)) ||
      !safe(r.maxSupportChecks, 1, 1000000) ||
      !safe(r.maxEliminationWork, 1, 20000000)
    )
      throw new Error('Invalid original bounded Z support replay');
    const normalized = code.logical.map((row, i) =>
      row.map((x) => mod(x * code.logicalNormalizationRoots[i]!)),
    );
    // Insert each restricted column into a forward pivot-vector basis.
    const rank = (matrix: readonly number[][], support: readonly number[]) => {
      const basis = new Map<number, number[]>();
      for (const site of support) {
        let v = matrix.map((row) => row[site]!);
        for (let i = 0; i < v.length; i++) {
          if (v[i] === 0) continue;
          const old = basis.get(i);
          if (old) {
            const scale = v[i]!;
            v = v.map((x, j) => mod(x - scale * old[j]!));
          } else {
            let inverse = 1;
            while (mod(v[i]! * inverse) !== 1) inverse++;
            basis.set(
              i,
              v.map((x) => mod(x * inverse)),
            );
            break;
          }
        }
      }
      return basis.size;
    };
    const rows: typeof e.rows = [];
    let checkedSupports = 0,
      work = 0,
      lower = 1,
      upper: number | null = null,
      expectedWitness: typeof e.witness = null,
      status: typeof e.status = 'weighted-Z-distance-lower-bound';
    outer: for (let w = 1; w <= r.cutoff; w++) {
      let checked = 0;
      const perSupport = (h + k + 1) * (w + 1) * (w + 1) * p,
        indices = Array.from({ length: w }, (_, i) => i);
      for (;;) {
        if (checkedSupports >= r.maxSupportChecks || work + perSupport > r.maxEliminationWork) {
          rows.push({ weight: w, checked, complete: false });
          status = 'weighted-Z-distance-work-exhausted';
          break outer;
        }
        checked++;
        checkedSupports++;
        work += perSupport;
        if (rank([...code.checks, ...normalized], indices) > rank(code.checks, indices)) {
          const witness = e.witness;
          if (
            witness?.sites.length !== w ||
            witness.sites.some((x, i) => x.site !== indices[i] || !safe(x.value, 1, p - 1))
          )
            throw new Error('Missing original first nontrivial support witness');
          const evalRow = (row: number[]) =>
            witness.sites.reduce((sum, x) => mod(sum + row[x.site]! * x.value), 0);
          const logical = normalized.map(evalRow);
          if (
            code.checks.some((row) => evalRow(row) !== 0) ||
            logical.every((x) => x === 0) ||
            JSON.stringify(logical) !== JSON.stringify(witness.normalizedLogicalResponse)
          )
            throw new Error('Original weighted Z witness syndrome or logical response differs');
          expectedWitness = witness;
          lower = w;
          upper = w;
          status = 'weighted-Z-distance-exact';
          rows.push({ weight: w, checked, complete: false });
          break outer;
        }
        let j = w - 1;
        while (j >= 0 && indices[j] === n - w + j) j--;
        if (j < 0) break;
        indices[j] = indices[j]! + 1;
        for (let i = j + 1; i < w; i++) indices[i] = indices[i - 1]! + 1;
      }
      rows.push({ weight: w, checked, complete: true });
      lower = w + 1;
      if (w === n) status = 'weighted-Z-no-nontrivial-accepted-error';
    }
    if (
      e.status !== status ||
      !Object.is(
        e.scope,
        'bounded-exact-weighted-prime-qudit-Z-distance-not-circuit-fault-proof',
      ) ||
      e.checkedSupports !== checkedSupports ||
      e.work !== work ||
      e.distanceLowerBound !== lower ||
      e.distanceUpperBound !== upper ||
      JSON.stringify(e.rows) !== JSON.stringify(rows) ||
      JSON.stringify(e.witness) !== JSON.stringify(expectedWitness)
    )
      throw new Error('Original weighted Z support population, bounds, work or scope mismatch');
    return { valid: true, error: null };
  } catch (error) {
    return { valid: false, error: error instanceof Error ? error.message : String(error) };
  }
}
