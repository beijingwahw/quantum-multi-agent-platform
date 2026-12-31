import {
  boundedComplexRational,
  serializeSignedRational,
  type GaussianRationalInput,
  type GaussianRational,
  type SignedRational,
} from './bounded-complex-rational.js';
type RationalInput = { readonly numerator: number | string; readonly denominator: number | string };
export interface FiniteFrohlichPolaronLlpMpoRequest {
  readonly momenta: ReadonlyArray<readonly RationalInput[]>;
  readonly phononEnergies: readonly RationalInput[];
  readonly couplings: readonly GaussianRationalInput[];
  readonly localOccupationCutoffs: readonly number[];
  readonly totalMomentum: readonly RationalInput[];
  readonly impurityMass: RationalInput;
  readonly maxModes: number;
  readonly maxIntegerBits: number;
}
export type FrohlichLlpLocalOperator =
  'identity' | 'number' | 'number-squared' | 'create' | 'annihilate';
export interface FrohlichLlpMpoEntry {
  readonly from: number;
  readonly to: number;
  readonly operator: FrohlichLlpLocalOperator;
  readonly coefficient: GaussianRationalInput;
}
/** Compact Fröhlich LLP operator using the exact unnormalized bosonic
 * basis (a†)^n|0>. Raising has coefficient 1, lowering n; physical
 * inner product has metric n!. This avoids approximate square roots.
 * Local cutoffs are explicit; state bond dimension is not certified. */
export function compileFiniteFrohlichPolaronLlpMpo(input: FiniteFrohlichPolaronLlpMpoRequest) {
  const r = structuredClone(input),
    m = r.momenta.length,
    d = r.totalMomentum.length,
    b = r.maxIntegerBits,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h,
    scope = 'finite-Frohlich-LLP-MPO-weighted-bosonic-basis' as const;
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
    throw new RangeError('Invalid bounded Frohlich MPO request');
  if (m > r.maxModes)
    return { status: 'Frohlich-MPO-mode-budget-withheld' as const, scope, certificate: null };
  const A = boundedComplexRational(b),
    f = (x: RationalInput) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    real = (x: SignedRational): GaussianRational => ({ re: x, im: A.f(0n) }),
    dot = (x: readonly SignedRational[], y: readonly SignedRational[]) =>
      x.reduce((s, v, i) => A.add(s, A.mul(v, y[i]!)), A.f(0n));
  try {
    const mass = f(r.impurityMass);
    if (mass.n <= 0n) throw new RangeError('Impurity mass must be positive');
    const inv = A.f(mass.d, mass.n),
      K = r.momenta.map((row) => row.map(f)),
      P = r.totalMomentum.map(f),
      omega = r.phononEnergies.map(f),
      V = r.couplings.map(A.pc),
      end = d + 1,
      constant = A.scale(A.mul(dot(P, P), inv), 1n, 2n),
      sites = [];
    for (const [i, k] of K.entries()) {
      const entries: FrohlichLlpMpoEntry[] = [];
      function add(
        from: number,
        to: number,
        operator: FrohlichLlpLocalOperator,
        value: GaussianRational,
      ) {
        if (value.re.n !== 0n || value.im.n !== 0n)
          entries.push({ from, to, operator, coefficient: A.serialize(value) });
      }
      add(0, 0, 'identity', A.one);
      add(end, end, 'identity', A.one);
      for (let j = 0; j < d; j++) {
        add(0, j + 1, 'number', real(k[j]!));
        add(j + 1, j + 1, 'identity', A.one);
        add(j + 1, end, 'number', real(A.mul(k[j]!, inv)));
      }
      add(0, end, 'number', real(A.sub(omega[i]!, A.mul(dot(P, k), inv))));
      add(0, end, 'number-squared', real(A.scale(A.mul(dot(k, k), inv), 1n, 2n)));
      add(0, end, 'create', V[i]!);
      add(0, end, 'annihilate', A.conj(V[i]!));
      if (i === 0) add(0, end, 'identity', real(constant));
      let factorial = 1n;
      const metric = ['1'];
      for (let j = 1; j <= r.localOccupationCutoffs[i]!; j++) {
        factorial *= BigInt(j);
        metric.push(A.f(factorial).n.toString());
      }
      sites.push({
        site: i,
        occupationCutoff: r.localOccupationCutoffs[i]!,
        basisMetricDiagonal: metric,
        entries,
      });
    }
    return {
      status: 'compiled-finite-Frohlich-LLP-MPO' as const,
      scope,
      certificate: {
        modes: m,
        spatialDimension: d,
        virtualBondDimension: d + 2,
        leftBoundary: 0,
        rightBoundary: end,
        sites,
        totalNonzeroLocalEntries: sites.reduce((s, x) => s + x.entries.length, 0),
        scalarEnergyOffset: serializeSignedRational(constant),
        basis: 'unnormalized-boson-Fock-factorial-metric' as const,
        stateBondDimensionBoundEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return { status: 'Frohlich-MPO-integer-budget-exhausted' as const, scope, certificate: null };
    throw e;
  }
}
