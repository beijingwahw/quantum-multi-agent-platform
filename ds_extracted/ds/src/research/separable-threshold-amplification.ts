/** Direct threshold repetition for declared fully separable laboratories,
 * arXiv:2612.47141v1 Cor. 3.6–3.7. Soundness allows entanglement across
 * repeats *within* each laboratory; no independence assumption there. */
interface Ratio {
  readonly numerator: number;
  readonly denominator: number;
}
interface Rat {
  n: bigint;
  d: bigint;
}
function gcd(a: bigint, b: bigint) {
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}
const frac = (n: bigint, d: bigint): Rat => {
  const g = gcd(n, d);
  return { n: n / g, d: d / g };
};
const wire = (x: Rat) => ({ numerator: x.n.toString(), denominator: x.d.toString() });
const cmp = (a: Rat, b: Rat) => a.n * b.d - b.n * a.d;
const bounded = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
function prob(r: Ratio) {
  if (
    !bounded(r.numerator, 0, 1_000_000) ||
    !bounded(r.denominator, 1, 1_000_000) ||
    r.numerator > r.denominator
  )
    throw new RangeError('Invalid repetition probability');
  return frac(BigInt(r.numerator), BigInt(r.denominator));
}
function squaredSoundnessBound(n: number, m: number, s: Rat): Rat {
  const N = BigInt(n),
    M = BigInt(m);
  if (M * s.d <= N * s.n) return frac(1n, 1n);
  if (s.n === 0n) return frac(0n, 1n);
  if (m === n) return frac(s.n ** N, s.d ** N);
  const left = N - M;
  // exp[-n D(m/n || s)]; its square root is the theorem's
  // separable-laboratory bound. Compare its square to target² exactly.
  return frac((s.n * N) ** M * ((s.d - s.n) * N) ** left, (s.d * M) ** M * (s.d * left) ** left);
}
export interface SeparableThresholdAmplificationRequest {
  readonly singleTestSoundnessUpper: Ratio;
  readonly independentHonestSuccessLower: Ratio;
  readonly falseAcceptanceTarget: Ratio;
  readonly falseRejectionTarget: Ratio;
  readonly maxRepetitions: number;
  readonly witnessQubitsPerTest: number;
}
export function planSeparableThresholdAmplification(r: SeparableThresholdAmplificationRequest) {
  if (!bounded(r.maxRepetitions, 1, 512) || !bounded(r.witnessQubitsPerTest, 1, 1_000_000))
    throw new RangeError('Invalid bounded repetition resources');
  const s = prob(r.singleTestSoundnessUpper),
    a = prob(r.independentHonestSuccessLower),
    alpha = prob(r.falseAcceptanceTarget),
    beta = prob(r.falseRejectionTarget);
  if (cmp(a, s) <= 0n || alpha.n === 0n || alpha.n >= alpha.d || beta.n === 0n || beta.n >= beta.d)
    throw new RangeError('Invalid strict repetition gap or targets');
  const alpha2 = frac(alpha.n ** 2n, alpha.d ** 2n);
  const scope =
    'exact-sufficient-threshold-certificate-fully-separable-labs-not-arbitrary-entangled-adversary' as const;
  let mass = [1n],
    tot = 1n;
  for (let n = 1; n <= r.maxRepetitions; n++) {
    const next = Array<bigint>(n + 1).fill(0n);
    for (let k = 0; k < mass.length; k++) {
      next[k]! += mass[k]! * (a.d - a.n);
      next[k + 1]! += mass[k]! * a.n;
    }
    mass = next;
    tot *= a.d;
    if (cmp(squaredSoundnessBound(n, n, s), alpha2) > 0n) continue;
    let lo = 0,
      hi = n;
    while (lo + 1 < hi) {
      const m = Math.floor((lo + hi) / 2);
      if (cmp(squaredSoundnessBound(n, m, s), alpha2) <= 0n) hi = m;
      else lo = m;
    }
    const bound2 = squaredSoundnessBound(n, hi, s),
      reject = frac(
        mass.slice(0, hi).reduce((x, y) => x + y, 0n),
        tot,
      );
    if (cmp(reject, beta) > 0n) continue;
    if (
      cmp(bound2, alpha2) > 0n ||
      (hi > 1 && cmp(squaredSoundnessBound(n, hi - 1, s), alpha2) <= 0n)
    )
      throw new Error('Threshold boundary replay failed');
    return {
      status: 'minimum-repetitions-for-declared-bounds' as const,
      repetitions: n,
      acceptAtLeast: hi,
      witnessQubits: n * r.witnessQubitsPerTest,
      separableFalseAcceptanceUpperSquared: wire(bound2),
      independentHonestFalseRejectionUpper: wire(reject),
      upperBoundRequiresSquareRoot: true,
      scope,
    };
  }
  return {
    status: 'no-certified-threshold-within-cap' as const,
    repetitionsChecked: r.maxRepetitions,
    scope,
  };
}

export interface HeterogeneousSeparableThresholdRequest {
  readonly tests: ReadonlyArray<{
    readonly id: string;
    readonly soundnessUpper: Ratio;
    readonly honestSuccessLower: Ratio;
    readonly witnessQubits: number;
  }>;
  /** z=e^(2t), explicit rational tilt grid. */
  readonly rationalTilts: readonly Ratio[];
  readonly falseAcceptanceTarget: Ratio;
  readonly falseRejectionTarget: Ratio;
}
/** Heterogeneous product MGF retains each supplied soundness bound instead
 * of collapsing all tests to their arithmetic mean. Exact finite grid
 * comparison; adversarial register correlations are allowed within labs. */
export function planHeterogeneousSeparableThreshold(r: HeterogeneousSeparableThresholdRequest) {
  if (
    r.tests.length < 1 ||
    r.tests.length > 128 ||
    r.rationalTilts.length < 1 ||
    r.rationalTilts.length > 64
  )
    throw new RangeError('Invalid bounded heterogeneous repetition');
  const alpha = prob(r.falseAcceptanceTarget),
    beta = prob(r.falseRejectionTarget);
  if (alpha.n === 0n || alpha.n >= alpha.d || beta.n === 0n || beta.n >= beta.d)
    throw new RangeError('Invalid strict repetition targets');
  const alpha2 = frac(alpha.n ** 2n, alpha.d ** 2n),
    ids = new Set<string>();
  const terms = r.tests.map((t) => {
    if (
      typeof t.id !== 'string' ||
      !t.id.trim() ||
      t.id.length > 128 ||
      ids.has(t.id) ||
      !bounded(t.witnessQubits, 1, 1_000_000)
    )
      throw new RangeError('Invalid heterogeneous identity or witness count');
    ids.add(t.id);
    const s = prob(t.soundnessUpper),
      a = prob(t.honestSuccessLower);
    if (cmp(a, s) <= 0n) throw new RangeError('Invalid heterogeneous test gap');
    return { s, a, w: t.witnessQubits };
  });
  const n = terms.length;
  let mass = [1n],
    total = 1n,
    productS = frac(1n, 1n);
  for (const { s, a } of terms) {
    productS = frac(productS.n * s.n, productS.d * s.d);
    const next = Array<bigint>(mass.length + 1).fill(0n);
    for (const [k, v] of mass.entries()) {
      next[k]! += v * (a.d - a.n);
      next[k + 1]! += v * a.n;
    }
    mass = next;
    total *= a.d;
  }
  const tilts = r.rationalTilts.map((z) => {
    if (
      !bounded(z.numerator, 1, 1_000_000) ||
      !bounded(z.denominator, 1, 1_000_000) ||
      z.numerator < z.denominator
    )
      throw new RangeError('Invalid rational tilt');
    const q = frac(BigInt(z.numerator), BigInt(z.denominator));
    const product = terms.reduce(
      (p, { s }) => frac(p.n * (q.d * s.d + (q.n - q.d) * s.n), p.d * q.d * s.d),
      frac(1n, 1n),
    );
    return { q, product };
  });
  let rejectMass = 0n;
  const scope =
    'bounded-heterogeneous-mgf-grid-fully-separable-labs-not-arbitrary-entangled-adversary' as const;
  for (let m = 1; m <= n; m++) {
    rejectMass += mass[m - 1]!;
    let bound2 = frac(1n, 1n),
      selectedTilt: Rat | null = null,
      allSuccess = false;
    for (const { q, product } of tilts) {
      const b = frac(product.n * q.d ** BigInt(m), product.d * q.n ** BigInt(m));
      if (cmp(b, bound2) < 0n) {
        bound2 = b;
        selectedTilt = q;
      }
    }
    if (m === n && cmp(productS, bound2) < 0n) {
      bound2 = productS;
      selectedTilt = null;
      allSuccess = true;
    }
    if (cmp(bound2, alpha2) > 0n) continue;
    const reject = frac(rejectMass, total);
    if (cmp(reject, beta) > 0n)
      return { status: 'no-certified-threshold-in-grid' as const, tests: n, scope };
    return {
      status: 'minimum-acceptance-threshold-in-grid' as const,
      tests: n,
      acceptAtLeast: m,
      witnessQubits: terms.reduce((v, t) => v + t.w, 0),
      separableFalseAcceptanceUpperSquared: wire(bound2),
      independentHonestFalseRejectionUpper: wire(reject),
      selectedTilt: selectedTilt === null ? null : wire(selectedTilt),
      exactAllSuccessTheoremUsed: allSuccess,
      upperBoundRequiresSquareRoot: true,
      scope,
    };
  }
  return { status: 'no-certified-threshold-in-grid' as const, tests: n, scope };
}

/** Corollary 3.4 special family: exact antisymmetric-projector even powers,
 * with local entanglement between copies inside each separable lab. */
export function evaluateAntisymmetricPairedTest(
  dimension: number,
  parties: number,
  copyPairs: number,
) {
  if (
    !bounded(dimension, 2, 1_000_000) ||
    !bounded(parties, 2, Math.min(dimension, 64)) ||
    !bounded(copyPairs, 1, 512)
  )
    throw new RangeError('Invalid bounded antisymmetric repetition');
  const d = BigInt(dimension),
    k = BigInt(parties),
    m = BigInt(copyPairs);
  let factorial = 1n,
    falling = 1n;
  for (let j = 0n; j < k; j++) {
    factorial *= j + 1n;
    falling *= d - j;
  }
  const rank = falling / factorial,
    base = frac(rank, d ** k),
    single = frac(1n, factorial);
  const paired = frac(base.n ** m, base.d ** m),
    independent = frac(1n, factorial ** (2n * m)),
    half = frac(1n, factorial ** m);
  if (cmp(paired, independent) < 0n || cmp(paired, half) > 0n)
    throw new Error('Antisymmetric paired support certificate inconsistent');
  return {
    dimension,
    parties,
    repetitions: 2 * copyPairs,
    projectorRank: rank.toString(),
    singleSeparableAcceptance: wire(single),
    independentCopyProductAcceptance: wire(independent),
    exactSeparableAcrossLabsAcceptance: wire(paired),
    universalHalfExponentUpper: wire(half),
    strictFailureOfIndependentProduct: cmp(paired, independent) > 0n,
    scope: 'published-antisymmetric-projector-family-exact-not-arbitrary-test' as const,
  };
}
