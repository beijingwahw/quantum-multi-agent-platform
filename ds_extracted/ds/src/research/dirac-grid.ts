/** Bounded one-dimensional, periodic, frozen-coefficient Dirac evolution.
 * arXiv:2612.40265v1 Sec. 3.3 and 5.2. The free Fourier blocks are evaluated
 * analytically, not via first-order Trotter between mass and transport.
 * A scalar potential is split either Lie or symmetric Strang. This is a
 * classical reference for a declared finite spectral model, not a
 * quantum speedup or a global optimization guarantee.
 */
export interface DiracGridRequest {
  readonly length: number;
  readonly kineticSpeed: number;
  readonly massEnergy: number;
  readonly potential: readonly number[];
  readonly initialReal: readonly number[];
  readonly initialImag: readonly number[];
  readonly time: number;
  readonly steps: number;
  readonly scheme: 'lie' | 'strang';
}
const isArray = (v: unknown): boolean => Array.isArray(v);
function finiteArray(v: readonly number[], n: number): boolean {
  return isArray(v) && v.length === n && Array.from(v).every(Number.isFinite);
}
export function evolveDiracGrid(r: DiracGridRequest) {
  const {
    length: L,
    kineticSpeed: c,
    massEnergy: m,
    potential,
    initialReal,
    initialImag,
    time,
    steps,
    scheme,
  } = r;
  if (
    !isArray(potential) ||
    potential.length < 2 ||
    potential.length > 64 ||
    !Number.isFinite(L) ||
    L <= 0 ||
    !Number.isFinite(c) ||
    c < 0 ||
    !Number.isFinite(m) ||
    m < 0 ||
    !Number.isFinite(time) ||
    time < 0 ||
    !Number.isSafeInteger(steps) ||
    steps < 1 ||
    !['lie', 'strang'].includes(scheme)
  )
    throw new RangeError('Invalid bounded Dirac spectral model');
  const n = potential.length,
    dim = 2 * n;
  if (
    (steps + 1) * n * n > 2_000_000 ||
    !finiteArray(potential, n) ||
    !finiteArray(initialReal, dim) ||
    !finiteArray(initialImag, dim)
  )
    throw new RangeError('Invalid Dirac grid state or work budget');
  let re = Array.from(initialReal),
    im = Array.from(initialImag);
  const norm = () => re.reduce((s, a, i) => s + a * a + im[i]! * im[i]!, 0);
  const initialNorm = norm();
  if (!Number.isFinite(initialNorm) || Math.abs(initialNorm - 1) > 1e-10)
    throw new RangeError('Expected normalized spinor');
  const dt = time / steps;
  // Fourier basis uses physical wave numbers 2*pi*k/L and the conventional
  // negative Nyquist frequency for an even number of grid points.
  const momenta = Array.from(
    { length: n },
    (_, k) => (2 * Math.PI * (k < Math.ceil(n / 2) ? k : k - n)) / L,
  );
  const entries = momenta.map((k) => {
    const a = c * k,
      omega = Math.hypot(a, m),
      theta = dt * omega;
    if (!Number.isFinite(theta) || !Number.isFinite(a) || Math.abs(theta) > 1e10)
      throw new RangeError('Dirac phase outside finite reference domain');
    const sin = Math.sin(theta);
    return {
      axisX: omega === 0 ? 0 : a / omega,
      axisZ: omega === 0 ? 0 : m / omega,
      degenerate: omega === 0,
      cos: Math.cos(theta),
      sx: omega === 0 ? 0 : sin * (a / omega),
      sz: omega === 0 ? 0 : sin * (m / omega),
    };
  });
  const potentialPhase = potential.map((v) => {
    const phi = dt * v * (scheme === 'strang' ? 0.5 : 1);
    if (!Number.isFinite(phi) || Math.abs(phi) > 1e10)
      throw new RangeError('Potential phase outside finite reference domain');
    return { cos: Math.cos(phi), sin: Math.sin(phi) };
  });
  const scale = 1 / Math.sqrt(n);
  const cos = Array.from({ length: n }, (_, k) =>
    Array.from({ length: n }, (_, j) => Math.cos((2 * Math.PI * k * j) / n) * scale),
  );
  const sin = Array.from({ length: n }, (_, k) =>
    Array.from({ length: n }, (_, j) => Math.sin((2 * Math.PI * k * j) / n) * scale),
  );
  function transform(inverse: boolean) {
    const outRe = new Array<number>(dim).fill(0),
      outIm = new Array<number>(dim).fill(0);
    for (let k = 0; k < n; k++)
      for (let j = 0; j < n; j++) {
        const a = cos[k]![j]!,
          b = sin[k]![j]! * (inverse ? 1 : -1);
        for (let s = 0; s < 2; s++) {
          const src = 2 * j + s,
            dst = 2 * k + s;
          outRe[dst]! += a * re[src]! - b * im[src]!;
          outIm[dst]! += a * im[src]! + b * re[src]!;
        }
      }
    re = outRe;
    im = outIm;
  }
  function free() {
    transform(false);
    for (let k = 0; k < n; k++) {
      const { cos: u, sx, sz } = entries[k]!,
        i = 2 * k,
        j = i + 1;
      const a = re[i]!,
        b = im[i]!,
        d = re[j]!,
        e = im[j]!;
      re[i] = u * a + sz * b + sx * e;
      im[i] = u * b - sz * a - sx * d;
      re[j] = u * d + sx * b - sz * e;
      im[j] = u * e - sx * a + sz * d;
    }
    transform(true);
  }
  function potentialStep() {
    for (let x = 0; x < n; x++) {
      const { cos: u, sin: v } = potentialPhase[x]!;
      for (let s = 0; s < 2; s++) {
        const i = 2 * x + s,
          a = re[i]!,
          b = im[i]!;
        re[i] = u * a + v * b;
        im[i] = u * b - v * a;
      }
    }
  }
  function branchMass() {
    const saveRe = re,
      saveIm = im;
    transform(false);
    let positive = 0,
      negative = 0,
      zero = 0;
    for (let k = 0; k < n; k++) {
      const { axisX, axisZ, degenerate } = entries[k]!,
        i = 2 * k,
        j = i + 1;
      const a = re[i]!,
        b = im[i]!,
        d = re[j]!,
        e = im[j]!;
      const up = a * a + b * b,
        down = d * d + e * e,
        mass = up + down;
      if (degenerate) {
        zero += mass;
        continue;
      }
      const expectation = axisZ * (up - down) + axisX * 2 * (a * d + b * e);
      positive += Math.max(0, (mass + expectation) / 2);
      negative += Math.max(0, (mass - expectation) / 2);
    }
    re = saveRe;
    im = saveIm;
    return { positive, negative, zero };
  }
  const initialBranches = branchMass();
  let maxNormDrift = 0;
  for (let t = 0; t < steps; t++) {
    if (scheme === 'strang') potentialStep();
    free();
    potentialStep();
    maxNormDrift = Math.max(maxNormDrift, Math.abs(norm() - initialNorm));
  }
  const probabilities = Array.from(
    { length: n },
    (_, x) => re[2 * x]! ** 2 + im[2 * x]! ** 2 + re[2 * x + 1]! ** 2 + im[2 * x + 1]! ** 2,
  );
  if (!Number.isFinite(maxNormDrift) || maxNormDrift > 1e-8)
    throw new RangeError('Dirac reference lost numerical normalization');
  const expectedPotential = probabilities.reduce((s, p, i) => s + p * potential[i]!, 0);
  if (!Number.isFinite(expectedPotential))
    throw new RangeError('Dirac expectation outside finite reporting domain');
  const finalBranches = branchMass();
  return {
    real: re,
    imag: im,
    probabilities,
    expectedPotential,
    maxNormDrift,
    initialBranches,
    finalBranches,
    model: 'periodic-fourier-dirac-1d' as const,
    scheme,
    steps,
    gridPoints: n,
    encodingQubitLowerBound: 1 + Math.ceil(Math.log2(n)),
  };
}
