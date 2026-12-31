import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
type RationalInput = { readonly numerator: number | string; readonly denominator: number | string };
export interface FiniteFermiPolaronLlpMpoRequest {
  readonly momenta: ReadonlyArray<readonly RationalInput[]>;
  readonly bathDispersions: readonly RationalInput[];
  readonly totalMomentum: readonly RationalInput[];
  readonly impurityMass: RationalInput;
  /** Already discretized constant contact amplitude g/V. */
  readonly contactAmplitude: RationalInput;
  readonly maxModes: number;
  readonly maxIntegerBits: number;
}
export type FermiLlpLocalOperator = 'identity' | 'number' | 'annihilate' | 'create' | 'parity';
export interface FermiLlpMpoEntry {
  readonly from: number;
  readonly to: number;
  readonly operator: FermiLlpLocalOperator;
  readonly coefficient: { numerator: string; denominator: string };
}
/** Construct the finite LLP Hamiltonian as sparse local MPO tensors with
 * d recoil channels, two Jordan-Wigner transfer channels and two boundary
 * channels. No exponentially large Hamiltonian matrix is needed. This is
 * an operator representation and does not bound MPS state entanglement. */
export function compileFiniteFermiPolaronLlpMpo(input: FiniteFermiPolaronLlpMpoRequest) {
  const r = structuredClone(input),
    m = r.momenta.length,
    d = r.totalMomentum.length,
    b = r.maxIntegerBits,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h,
    scope = 'finite-Fermi-polaron-LLP-exact-sparse-MPO' as const;
  if (
    !safe(m, 1, 256) ||
    !safe(d, 1, 8) ||
    !safe(b, 1, 4096) ||
    !safe(r.maxModes, 1, 256) ||
    r.bathDispersions.length !== m ||
    r.momenta.some((x) => x.length !== d)
  )
    throw new RangeError('Invalid bounded Fermi LLP MPO request');
  if (m > r.maxModes)
    return { status: 'Fermi-LLP-MPO-mode-budget-withheld' as const, scope, certificate: null };
  const A = boundedComplexRational(b),
    f = (x: RationalInput) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    ser = serializeSignedRational,
    one = A.f(1n),
    zero = A.f(0n);
  try {
    const mass = f(r.impurityMass);
    if (mass.n <= 0n) throw new RangeError('Impurity mass must be positive');
    const inv = A.f(mass.d, mass.n),
      gamma = f(r.contactAmplitude),
      P = r.totalMomentum.map(f),
      K = r.momenta.map((row) => row.map(f)),
      eps = r.bathDispersions.map(f),
      dot = (x: readonly SignedRational[], y: readonly SignedRational[]) =>
        x.reduce((s, v, i) => A.add(s, A.mul(v, y[i]!)), zero),
      constant = A.scale(A.mul(dot(P, P), inv), 1n, 2n),
      end = d + 3,
      creation = d + 1,
      annihilation = d + 2;
    const sites = [];
    for (const [i, k] of K.entries()) {
      const entries: FermiLlpMpoEntry[] = [];
      function add(
        from: number,
        to: number,
        operator: FermiLlpLocalOperator,
        value: SignedRational,
      ) {
        if (value.n !== 0n) entries.push({ from, to, operator, coefficient: ser(value) });
      }
      add(0, 0, 'identity', one);
      add(end, end, 'identity', one);
      for (let a = 0; a < d; a++) {
        add(0, a + 1, 'number', k[a]!);
        add(a + 1, a + 1, 'identity', one);
        add(a + 1, end, 'number', A.mul(k[a]!, inv));
      }
      add(0, creation, 'create', one);
      add(creation, creation, 'parity', one);
      add(creation, end, 'annihilate', gamma);
      add(0, annihilation, 'annihilate', one);
      add(annihilation, annihilation, 'parity', one);
      add(annihilation, end, 'create', gamma);
      const h = A.add(
        A.add(eps[i]!, gamma),
        A.scale(A.mul(A.sub(dot(k, k), A.scale(dot(P, k), 2n)), inv), 1n, 2n),
      );
      add(0, end, 'number', h);
      if (i === 0) add(0, end, 'identity', constant);
      sites.push({ site: i, entries });
    }
    return {
      status: 'compiled-finite-Fermi-polaron-LLP-MPO' as const,
      scope,
      certificate: {
        modes: m,
        spatialDimension: d,
        virtualBondDimension: d + 4,
        leftBoundary: 0,
        rightBoundary: end,
        sites,
        totalNonzeroLocalEntries: sites.reduce((s, x) => s + x.entries.length, 0),
        scalarEnergyOffset: ser(constant),
        stateBondDimensionBoundEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'Fermi-LLP-MPO-integer-budget-exhausted' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
