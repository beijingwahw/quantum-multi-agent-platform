import {
  boundedComplexRational,
  serializeSignedRational,
  type GaussianRational,
} from './bounded-complex-rational.js';
import type { CanonicalGeneratorCovarianceRequest } from './canonical-generator-covariance.js';
import type { twirlFiniteGroupGenerator } from './finite-group-generator-twirl.js';
import { verifyTimeLocalGeneratorGksl } from './time-local-generator-gksl-replay.js';

type Evidence = ReturnType<typeof twirlFiniteGroupGenerator>;
type Matrix = GaussianRational[][];
export interface FiniteGroupGeneratorTwirlReplayReport {
  readonly valid: boolean;
  readonly error: string | null;
}
/** Independently check the complete matrix group and average of conjugation
 * superoperator matrices. Replay both instantaneous generator certificates. */
export function verifyFiniteGroupGeneratorTwirl(
  r: CanonicalGeneratorCovarianceRequest,
  e: Evidence,
): FiniteGroupGeneratorTwirlReplayReport {
  try {
    const original = verifyTimeLocalGeneratorGksl(r, e.original);
    if (!original.valid) throw new Error(original.error ?? 'Original GKSL replay failed');
    const projected = verifyTimeLocalGeneratorGksl(
      { ...r, generatorImages: e.twirledImages },
      e.projected,
    );
    if (!projected.valid) throw new Error(projected.error ?? 'Projected GKSL replay failed');
    const d = r.dimension,
      n = d * d,
      a = boundedComplexRational(r.maxRationalBits);
    const group = r.unitaryGenerators.map((g) => g.matrix.map((row) => row.map(a.pc))),
      order = group.length;
    if (e.groupOrder !== order) throw new Error('Full matrix group order mismatch');
    const eq = (x: GaussianRational, y: GaussianRational) =>
      a.sub(x.re, y.re).n === 0n && a.sub(x.im, y.im).n === 0n;
    const matEq = (x: Matrix, y: Matrix) =>
      x.every((row, i) => row.every((v, j) => eq(v, y[i]![j]!)));
    const mul = (x: Matrix, y: Matrix) =>
      x.map((row) =>
        Array.from({ length: y.length }, (_, j) =>
          row.reduce((s, v, k) => a.cadd(s, a.cmul(v, y[k]![j]!)), a.zero),
        ),
      );
    const dag = (x: Matrix) => x.map((row, i) => row.map((_, j) => a.conj(x[j]![i]!)));
    const eye = Array.from({ length: d }, (_, i) =>
      Array.from({ length: d }, (_, j) => (i === j ? a.one : a.zero)),
    );
    if (
      group.filter((u) => matEq(u, eye)).length !== 1 ||
      group.some((u, i) => group.some((v, j) => j > i && matEq(u, v)))
    )
      throw new Error('Matrix group identity or uniqueness mismatch');
    for (const u of group)
      for (const v of group) {
        const uv = mul(u, v);
        if (!group.some((w) => matEq(w, uv))) throw new Error('Matrix group not closed');
      }
    const asSuper = (images: CanonicalGeneratorCovarianceRequest['generatorImages']) =>
      Array.from({ length: n }, (_, i) => images.map((m) => a.pc(m[Math.floor(i / d)]![i % d]!)));
    const l = asSuper(r.generatorImages),
      p = asSuper(e.twirledImages);
    const sum = Array.from({ length: n }, () => Array<GaussianRational>(n).fill(a.zero));
    for (const u of group) {
      const s = Array.from({ length: n }, (_, i) =>
        Array.from({ length: n }, (_, j) =>
          a.cmul(u[Math.floor(i / d)]![Math.floor(j / d)]!, a.conj(u[i % d]![j % d]!)),
        ),
      );
      const t = mul(dag(s), mul(l, s));
      for (let i = 0; i < n; i++)
        for (let j = 0; j < n; j++) sum[i]![j] = a.cadd(sum[i]![j]!, t[i]![j]!);
    }
    if (
      !matEq(
        p,
        sum.map((row) => row.map((v) => a.cscale(v, 1n, BigInt(order)))),
      )
    )
      throw new Error('Complete group orbit average mismatch');
    const delta = l.flatMap((row, i) => row.map((v, j) => a.cadd(v, a.cscale(p[i]![j]!, -1n))));
    const overlap = a.dot(p.flat(), delta);
    if (
      overlap.re.n !== 0n ||
      overlap.im.n !== 0n ||
      JSON.stringify(e.squaredHilbertSchmidtChange) !==
        JSON.stringify(serializeSignedRational(a.normV(delta))) ||
      !Object.is(e.orthogonalProjectionVerified, true) ||
      !e.projected.canonical.covariantUnderDeclaredGenerators ||
      (e.original.status === 'gksl-at-declared-time' &&
        e.projected.status !== 'gksl-at-declared-time') ||
      !Object.is(
        e.scope,
        'full-finite-matrix-group-generator-projection-not-reconstructed-bath-or-hardware',
      )
    )
      throw new Error('Group projection witness, scope, or instantaneous positivity mismatch');
    return { valid: true, error: null };
  } catch (error) {
    return { valid: false, error: error instanceof Error ? error.message : String(error) };
  }
}
