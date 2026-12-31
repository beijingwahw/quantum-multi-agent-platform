import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import type {
  FiniteFermiPolaronLlpMpoRequest,
  FermiLlpLocalOperator,
  compileFiniteFermiPolaronLlpMpo,
} from './finite-fermi-polaron-llp-mpo.js';
export type FiniteFermiPolaronLlpMpoReport = ReturnType<typeof compileFiniteFermiPolaronLlpMpo>;
/** Independently verify every legal virtual transition and its contraction
 * support. Reconstruct all onsite coefficients and all i<j density and
 * transfer coefficients directly from physical LLP formula, allowing
 * harmless rescalings of internal channels only if the complete operator
 * remains exact. No exponential Hilbert-space expansion is required. */
export function verifyFiniteFermiPolaronLlpMpo(
  input: FiniteFermiPolaronLlpMpoRequest,
  claimed: FiniteFermiPolaronLlpMpoReport,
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
    r.bathDispersions.length !== m ||
    r.momenta.some((x) => x.length !== d)
  )
    throw new RangeError('Invalid bounded Fermi LLP MPO replay');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    A = boundedComplexRational(b),
    zero = A.f(0n),
    one = A.f(1n),
    end = d + 3,
    create = d + 1,
    ann = d + 2,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    f = (x: { numerator: number | string; denominator: number | string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    eq = (x: SignedRational, y: SignedRational) => x.n === y.n && x.d === y.d,
    key = (from: number, to: number, op: FermiLlpLocalOperator) => from + ':' + to + ':' + op;
  if (
    m > r.maxModes ||
    c.modes !== m ||
    c.spatialDimension !== d ||
    c.virtualBondDimension !== d + 4 ||
    c.sites.length !== m ||
    c.leftBoundary !== 0 ||
    c.rightBoundary !== end ||
    !Object.is(c.stateBondDimensionBoundEstablished, false) ||
    !Object.is(c.hardwareExecuted, false)
  )
    return mismatch('finite MPO channel dimensions or scope differ');
  try {
    const mass = f(r.impurityMass);
    if (mass.n <= 0n) throw new RangeError('Impurity mass must be positive');
    const inv = A.f(mass.d, mass.n),
      P = r.totalMomentum.map(f),
      momenta = r.momenta.map((row) => row.map(f)),
      eps = r.bathDispersions.map(f),
      gamma = f(r.contactAmplitude),
      dot = (x: readonly SignedRational[], y: readonly SignedRational[]) =>
        x.reduce((s, v, k) => A.add(s, A.mul(v, y[k]!)), zero),
      allowed = new Set<string>([
        key(0, 0, 'identity'),
        key(end, end, 'identity'),
        key(0, end, 'identity'),
        key(0, end, 'number'),
        key(0, create, 'create'),
        key(create, create, 'parity'),
        key(create, end, 'annihilate'),
        key(0, ann, 'annihilate'),
        key(ann, ann, 'parity'),
        key(ann, end, 'create'),
      ]);
    for (let a = 1; a <= d; a++) {
      allowed.add(key(0, a, 'number'));
      allowed.add(key(a, a, 'identity'));
      allowed.add(key(a, end, 'number'));
    }
    const maps: Array<Map<string, SignedRational>> = [];
    let count = 0,
      offset = zero;
    const get = (
      map: Map<string, SignedRational>,
      from: number,
      to: number,
      op: FermiLlpLocalOperator,
    ) => map.get(key(from, to, op)) ?? zero;
    for (const [i, site] of c.sites.entries()) {
      if (site.site !== i) return mismatch('MPO site order differs');
      const map = new Map<string, SignedRational>();
      for (const item of site.entries) {
        const k = key(item.from, item.to, item.operator),
          value = f(item.coefficient);
        if (!allowed.has(k) || map.has(k) || value.n === 0n)
          return mismatch('unknown, duplicate or zero sparse transition');
        map.set(k, value);
        count++;
      }
      if (
        !eq(get(map, 0, 0, 'identity'), one) ||
        !eq(get(map, end, end, 'identity'), one) ||
        !eq(get(map, create, create, 'parity'), one) ||
        !eq(get(map, ann, ann, 'parity'), one)
      )
        return mismatch('boundary or parity-string transition differs');
      for (let a = 1; a <= d; a++)
        if (!eq(get(map, a, a, 'identity'), one))
          return mismatch('recoil carry transition differs');
      const k = momenta[i]!,
        expected = A.add(
          A.add(eps[i]!, gamma),
          A.mul(inv, A.sub(A.scale(dot(k, k), 1n, 2n), dot(P, k))),
        );
      if (!eq(get(map, 0, end, 'number'), expected)) return mismatch('onsite LLP term differs');
      offset = A.add(offset, get(map, 0, end, 'identity'));
      maps.push(map);
    }
    const expectedOffset = A.scale(A.mul(dot(P, P), inv), 1n, 2n);
    if (
      !eq(offset, expectedOffset) ||
      !eq(f(c.scalarEnergyOffset), expectedOffset) ||
      count !== c.totalNonzeroLocalEntries
    )
      return mismatch('scalar offset or sparse count differs');
    for (let i = 0; i < m; i++)
      for (let j = i + 1; j < m; j++) {
        const a = maps[i]!,
          z = maps[j]!;
        let density = zero;
        for (let k = 1; k <= d; k++)
          density = A.add(density, A.mul(get(a, 0, k, 'number'), get(z, k, end, 'number')));
        if (
          !eq(density, A.mul(dot(momenta[i]!, momenta[j]!), inv)) ||
          !eq(A.mul(get(a, 0, create, 'create'), get(z, create, end, 'annihilate')), gamma) ||
          !eq(A.mul(get(a, 0, ann, 'annihilate'), get(z, ann, end, 'create')), gamma)
        )
          return mismatch('cross-mode density or Jordan-Wigner transfer coefficient differs');
      }
    return {
      status: 'verified-finite-Fermi-polaron-LLP-MPO' as const,
      certificate: {
        virtualBondDimension: d + 4,
        totalNonzeroLocalEntries: count,
        scalarEnergyOffset: serializeSignedRational(offset),
        completePairCoefficientChecks: (m * (m - 1)) / 2,
        stateBondDimensionBoundEstablished: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'Fermi-LLP-MPO-replay-integer-budget-exhausted' as const,
        certificate: null,
      };
    throw e;
  }
}
