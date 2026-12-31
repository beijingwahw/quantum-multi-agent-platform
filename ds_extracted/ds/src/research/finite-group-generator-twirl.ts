import {
  boundedComplexRational,
  serializeSignedRational,
  type GaussianRational,
} from './bounded-complex-rational.js';
import type { CanonicalGeneratorCovarianceRequest } from './canonical-generator-covariance.js';
import { certifyTimeLocalGeneratorGksl } from './time-local-generator-gksl.js';

type Matrix = GaussianRational[][];
/** The full supplied finite matrix group is validated, not inferred from
 * generators. Group averaging is an orthogonal superoperator projection;
 * certify exact symmetry and instantaneous GKSL status independently. */
export function twirlFiniteGroupGenerator(r: CanonicalGeneratorCovarianceRequest) {
  const initial = certifyTimeLocalGeneratorGksl(r),
    d = r.dimension;
  const a = boundedComplexRational(r.maxRationalBits);
  const zero = (): Matrix =>
    Array.from({ length: d }, () => Array<GaussianRational>(d).fill(a.zero));
  const basis = (j: number, k: number) => {
    const e = zero();
    e[j]![k] = a.one;
    return e;
  };
  const parse = (m: CanonicalGeneratorCovarianceRequest['generatorImages'][number]) =>
    m.map((row) => row.map(a.pc));
  const add = (x: Matrix, y: Matrix) => x.map((row, i) => row.map((v, j) => a.cadd(v, y[i]![j]!)));
  const scale = (x: Matrix, c: GaussianRational) => x.map((row) => row.map((v) => a.cmul(v, c)));
  const mul = (x: Matrix, y: Matrix) =>
    x.map((row) =>
      Array.from({ length: d }, (_, j) =>
        row.reduce((sum, v, k) => a.cadd(sum, a.cmul(v, y[k]![j]!)), a.zero),
      ),
    );
  const dagger = (x: Matrix) => x.map((row, i) => row.map((_, j) => a.conj(x[j]![i]!)));
  const key = (x: Matrix) => JSON.stringify(x.map((row) => row.map(a.serialize)));
  const orig = r.generatorImages.map(parse),
    group = r.unitaryGenerators.map((g) => parse(g.matrix)),
    keys = new Set(group.map(key));
  const id = zero();
  for (let i = 0; i < d; i++) id[i]![i] = a.one;
  if (keys.size !== group.length || !keys.has(key(id)))
    throw new RangeError('Full group must contain a unique identity and distinct matrices');
  for (const u of group)
    for (const v of group)
      if (!keys.has(key(mul(u, v))))
        throw new RangeError('Full matrix group must be closed under multiplication');
  const apply = (x: Matrix) => {
    let result = zero();
    for (let j = 0; j < d; j++)
      for (let k = 0; k < d; k++) result = add(result, scale(orig[j * d + k]!, x[j]![k]!));
    return result;
  };
  const twirled = Array.from({ length: d * d }, (_, l) => {
    const e = basis(Math.floor(l / d), l % d);
    let sum = zero();
    for (const u of group) {
      const ud = dagger(u);
      sum = add(sum, mul(mul(ud, apply(mul(mul(u, e), ud))), u));
    }
    return scale(sum, { re: a.f(1n, BigInt(group.length)), im: a.f(0n) });
  });
  const twirledImages = twirled.map((m) => m.map((row) => row.map(a.serialize)));
  const projected = certifyTimeLocalGeneratorGksl({ ...r, generatorImages: twirledImages });
  if (!projected.canonical.covariantUnderDeclaredGenerators)
    throw new Error('Finite group average covariance invariant violated');
  if (initial.status === 'gksl-at-declared-time' && projected.status !== 'gksl-at-declared-time')
    throw new Error('Convex GKSL preservation invariant violated');
  const neg = { re: a.f(-1n), im: a.f(0n) };
  const difference = orig.flatMap((m, i) => add(m, scale(twirled[i]!, neg)).flat());
  const projection = twirled.flatMap((m) => m.flat());
  const dot = a.dot(projection, difference);
  if (dot.re.n !== 0n || dot.im.n !== 0n)
    throw new Error('Twirl Hilbert-Schmidt projection orthogonality invariant violated');
  return {
    groupOrder: group.length,
    original: initial,
    projected,
    twirledImages,
    squaredHilbertSchmidtChange: serializeSignedRational(a.normV(difference)),
    orthogonalProjectionVerified: true as const,
    scope:
      'full-finite-matrix-group-generator-projection-not-reconstructed-bath-or-hardware' as const,
  };
}
