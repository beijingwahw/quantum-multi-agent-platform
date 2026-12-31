import {
  boundedComplexRational,
  serializeSignedRational,
  type GaussianRational,
} from './bounded-complex-rational.js';
import type { CanonicalGeneratorCovarianceRequest } from './canonical-generator-covariance.js';
import { verifyCanonicalGeneratorCovariance } from './canonical-generator-covariance-replay.js';
import type { certifyTimeLocalGeneratorGksl } from './time-local-generator-gksl.js';

type Evidence = ReturnType<typeof certifyTimeLocalGeneratorGksl>;
export interface TimeLocalGeneratorGkslReplayReport {
  readonly valid: boolean;
  readonly error: string | null;
}
/** Independently verify the canonical gauge, conditional Choi matrix, and
 * exact positivity/rank witness. Each claimed Schur residual is reconstructed
 * directly by solving against the original positive principal block. */
export function verifyTimeLocalGeneratorGksl(
  r: CanonicalGeneratorCovarianceRequest,
  e: Evidence,
): TimeLocalGeneratorGkslReplayReport {
  try {
    const canonical = verifyCanonicalGeneratorCovariance(r, e.canonical);
    if (!canonical.valid) throw new Error(canonical.error ?? 'Canonical replay failed');
    const d = r.dimension,
      n = d * d - 1,
      a = boundedComplexRational(r.maxRationalBits);
    const l = r.generatorImages.map((m) => m.map((row) => row.map(a.pc)));
    const nz = (x: GaussianRational) => x.re.n !== 0n || x.im.n !== 0n;
    const eq = (x: GaussianRational, y: GaussianRational) => !nz(a.cadd(x, a.cscale(y, -1n)));
    const sub = (x: GaussianRational, y: GaussianRational) => a.cadd(x, a.cscale(y, -1n));
    const div = (x: GaussianRational, y: GaussianRational) => {
      const norm = a.norm(y);
      if (norm.n === 0n) throw new Error('Singular positive principal block');
      return a.cscale(a.cmul(x, a.conj(y)), norm.d, norm.n);
    };
    const basis: Array<Array<{ index: number; coefficient: string }>> = [];
    for (let i = 0; i < d * d; i++)
      if (Math.floor(i / d) !== i % d) basis.push([{ index: i, coefficient: '1' }]);
    for (let i = 0; i < d - 1; i++)
      basis.push([
        { index: i * (d + 1), coefficient: '1' },
        { index: d * d - 1, coefficient: '-1' },
      ]);
    if (
      JSON.stringify(e.conditionalChoiBasis) !== JSON.stringify(basis) ||
      e.conditionalChoiForm.length !== n ||
      e.conditionalChoiForm.some((row) => row.length !== n)
    )
      throw new Error('Conditional Choi basis or dimensions mismatch');
    // Compute B^* J B via reconstruction of sparse basis coordinates.
    const form = basis.map((v) =>
      basis.map((w) => {
        let s = a.zero;
        for (const x of v)
          for (const y of w) {
            const p = Math.floor(x.index / d),
              q = Math.floor(y.index / d);
            s = a.cadd(
              s,
              a.cscale(
                l[p * d + q]![x.index % d]![y.index % d]!,
                BigInt(x.coefficient) * BigInt(y.coefficient),
              ),
            );
          }
        return s;
      }),
    );
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++)
        if (
          !eq(form[i]![j]!, a.pc(e.conditionalChoiForm[i]![j]!)) ||
          !eq(form[i]![j]!, a.conj(form[j]![i]!))
        )
          throw new Error('Conditional Choi form mismatch');
    const positive: number[] = [];
    // Solve using ordinary augmented-row elimination, not the producer's
    // recursive update of the entire trailing conditional matrix.
    const solve = (k: number) => {
      const m = positive.map((i) => [...positive.map((j) => form[i]![j]!), form[i]![k]!]);
      const size = positive.length;
      for (let i = 0; i < size; i++) {
        const pivot = m[i]![i]!;
        for (let j = i; j <= size; j++) m[i]![j] = div(m[i]![j]!, pivot);
        for (let j = 0; j < size; j++)
          if (j !== i) {
            const f = m[j]![i]!;
            for (let p = i; p <= size; p++) m[j]![p] = sub(m[j]![p]!, a.cmul(f, m[i]![p]!));
          }
      }
      return m.map((row) => row[size]!);
    };
    const pivots = [];
    let witness: Evidence['witness'] = null;
    for (let k = 0; k < n; k++) {
      const x = solve(k);
      const residual = (j: number) =>
        positive.reduce((s, p, i) => sub(s, a.cmul(a.conj(x[i]!), form[p]![j]!)), form[k]![j]!);
      const p = residual(k);
      if (p.im.n !== 0n) throw new Error('Nonreal conditional pivot');
      pivots.push(serializeSignedRational(p.re));
      if (p.re.n < 0n) {
        witness = { kind: 'negative-schur-pivot', index: k, value: serializeSignedRational(p.re) };
        break;
      }
      if (p.re.n === 0n) {
        for (let j = k + 1; j < n; j++) {
          const v = residual(j);
          if (nz(v)) {
            witness = { kind: 'zero-pivot-nonzero-row', index: k, other: j, value: a.serialize(v) };
            break;
          }
        }
        if (witness) break;
      } else positive.push(k);
    }
    if (
      JSON.stringify(e.pivots) !== JSON.stringify(pivots) ||
      JSON.stringify(e.witness) !== JSON.stringify(witness) ||
      e.status !== (witness ? 'not-gksl-at-declared-time' : 'gksl-at-declared-time') ||
      e.rank !== (witness ? null : positive.length) ||
      !Object.is(
        e.scope,
        'exact-instantaneous-conditional-complete-positivity-not-global-dynamics-or-hardware',
      )
    )
      throw new Error('Instantaneous GKSL status, rank, pivot or witness mismatch');
    return { valid: true, error: null };
  } catch (error) {
    return { valid: false, error: error instanceof Error ? error.message : String(error) };
  }
}
