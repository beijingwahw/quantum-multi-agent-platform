import {
  boundedComplexRational,
  serializeSignedRational,
  type GaussianRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import type {
  FiniteFrohlichPolaronLlpMpoRequest,
  FrohlichLlpLocalOperator,
  compileFiniteFrohlichPolaronLlpMpo,
} from './finite-frohlich-polaron-llp-mpo.js';
export type FiniteFrohlichPolaronLlpMpoReport = ReturnType<
  typeof compileFiniteFrohlichPolaronLlpMpo
>;
/** Independently check d+2 virtual channel topology, all onsite
 * complex vertices, pair recoil coefficients and exact factorial metric.
 * This preserves physical ladder adjointness in the weighted coordinates. */
export function verifyFiniteFrohlichPolaronLlpMpo(
  input: FiniteFrohlichPolaronLlpMpoRequest,
  claimed: FiniteFrohlichPolaronLlpMpoReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    m = r.momenta.length,
    d = r.totalMomentum.length,
    b = r.maxIntegerBits,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    !safe(m, 1, 256) ||
    !safe(d, 1, 8) ||
    !safe(b, 1, 4096) ||
    !safe(r.maxModes, 1, 256) ||
    r.phononEnergies.length !== m ||
    r.couplings.length !== m ||
    r.localOccupationCutoffs.length !== m ||
    r.localOccupationCutoffs.some((x) => !safe(x, 1, 16)) ||
    r.momenta.some((x) => x.length !== d)
  )
    throw new RangeError('Invalid bounded Frohlich MPO replay');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    A = boundedComplexRational(b),
    end = d + 1,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    f = (x: { numerator: number | string; denominator: number | string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    real = (x: SignedRational): GaussianRational => ({ re: x, im: A.f(0n) }),
    eq = (x: GaussianRational, y: GaussianRational) =>
      x.re.n === y.re.n && x.re.d === y.re.d && x.im.n === y.im.n && x.im.d === y.im.d,
    key = (a: number, z: number, op: FrohlichLlpLocalOperator) => a + ':' + z + ':' + op;
  if (
    m > r.maxModes ||
    c.modes !== m ||
    c.spatialDimension !== d ||
    c.virtualBondDimension !== d + 2 ||
    c.leftBoundary !== 0 ||
    c.rightBoundary !== end ||
    c.sites.length !== m ||
    !Object.is(c.basis, 'unnormalized-boson-Fock-factorial-metric') ||
    !Object.is(c.stateBondDimensionBoundEstablished, false) ||
    !Object.is(c.hardwareExecuted, false)
  )
    return mismatch('finite bosonic MPO dimensions or basis differs');
  try {
    const mass = f(r.impurityMass);
    if (mass.n <= 0n) throw new RangeError('Impurity mass must be positive');
    const inv = A.f(mass.d, mass.n),
      P = r.totalMomentum.map(f),
      K = r.momenta.map((row) => row.map(f)),
      omega = r.phononEnergies.map(f),
      V = r.couplings.map(A.pc),
      dot = (x: readonly SignedRational[], y: readonly SignedRational[]) =>
        x.reduce((s, v, i) => A.add(s, A.mul(v, y[i]!)), A.f(0n)),
      allowed = new Set([
        key(0, 0, 'identity'),
        key(end, end, 'identity'),
        key(0, end, 'identity'),
        key(0, end, 'number'),
        key(0, end, 'number-squared'),
        key(0, end, 'create'),
        key(0, end, 'annihilate'),
      ]);
    for (let a = 1; a <= d; a++) {
      allowed.add(key(0, a, 'number'));
      allowed.add(key(a, a, 'identity'));
      allowed.add(key(a, end, 'number'));
    }
    const maps: Array<Map<string, GaussianRational>> = [];
    let offset = A.zero,
      count = 0;
    const get = (
      map: Map<string, GaussianRational>,
      a: number,
      z: number,
      op: FrohlichLlpLocalOperator,
    ) => map.get(key(a, z, op)) ?? A.zero;
    for (const [i, site] of c.sites.entries()) {
      const cap = r.localOccupationCutoffs[i]!;
      if (
        site.site !== i ||
        site.occupationCutoff !== cap ||
        site.basisMetricDiagonal.length !== cap + 1
      )
        return mismatch('local bosonic cutoff or metric shape differs');
      let metric = 1n;
      for (let j = 0; j <= cap; j++) {
        if (j > 0) metric *= BigInt(j);
        if (site.basisMetricDiagonal[j] !== A.f(metric).n.toString())
          return mismatch('factorial basis metric differs');
      }
      const map = new Map<string, GaussianRational>();
      for (const e of site.entries) {
        const k = key(e.from, e.to, e.operator),
          z = A.pc(e.coefficient);
        if (!allowed.has(k) || map.has(k) || (z.re.n === 0n && z.im.n === 0n))
          return mismatch('invalid sparse virtual transition');
        map.set(k, z);
        count++;
      }
      if (!eq(get(map, 0, 0, 'identity'), A.one) || !eq(get(map, end, end, 'identity'), A.one))
        return mismatch('boundary carry differs');
      for (let j = 1; j <= d; j++)
        if (!eq(get(map, j, j, 'identity'), A.one)) return mismatch('recoil carry differs');
      const k = K[i]!;
      if (
        !eq(get(map, 0, end, 'number'), real(A.sub(omega[i]!, A.mul(dot(P, k), inv)))) ||
        !eq(get(map, 0, end, 'number-squared'), real(A.scale(A.mul(dot(k, k), inv), 1n, 2n))) ||
        !eq(get(map, 0, end, 'create'), V[i]!) ||
        !eq(get(map, 0, end, 'annihilate'), A.conj(V[i]!))
      )
        return mismatch('local number/ladder coefficient differs');
      offset = A.cadd(offset, get(map, 0, end, 'identity'));
      maps.push(map);
    }
    const expected = A.scale(A.mul(dot(P, P), inv), 1n, 2n);
    if (
      !eq(offset, real(expected)) ||
      JSON.stringify(c.scalarEnergyOffset) !== JSON.stringify(serializeSignedRational(expected)) ||
      count !== c.totalNonzeroLocalEntries
    )
      return mismatch('scalar offset or entry count differs');
    for (let i = 0; i < m; i++)
      for (let j = i + 1; j < m; j++) {
        let coefficient = A.zero;
        for (let k = 1; k <= d; k++)
          coefficient = A.cadd(
            coefficient,
            A.cmul(get(maps[i]!, 0, k, 'number'), get(maps[j]!, k, end, 'number')),
          );
        if (!eq(coefficient, real(A.mul(dot(K[i]!, K[j]!), inv))))
          return mismatch('cross-recoil coefficient differs');
      }
    return {
      status: 'verified-finite-Frohlich-LLP-MPO' as const,
      certificate: {
        virtualBondDimension: d + 2,
        totalNonzeroLocalEntries: count,
        completePairCoefficientChecks: (m * (m - 1)) / 2,
        factorialBasisMetricVerified: true as const,
        stateBondDimensionBoundEstablished: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return { status: 'Frohlich-MPO-replay-integer-budget-exhausted' as const, certificate: null };
    throw e;
  }
}
