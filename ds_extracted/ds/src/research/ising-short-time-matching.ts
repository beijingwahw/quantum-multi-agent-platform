import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational as ser,
  type SignedRational as R,
} from './bounded-complex-rational.js';
import type { EffectiveHamiltonianRational as Rational } from './quasidegenerate-effective-hamiltonian.js';

export interface IsingMatchingEdge {
  readonly u: number;
  readonly v: number;
  readonly weight: Rational;
}
export interface IsingShortTimeMatchingRequest {
  readonly qubits: number;
  readonly edges: readonly IsingMatchingEdge[];
  readonly targetDown: readonly number[];
  /** Explicit balanced left partition; absence denotes general XX graph. */
  readonly bipartiteLeft?: readonly number[];
  readonly order: number;
  /** Optional independent commuting-edge product using this local Taylor degree. */
  readonly edgeProductOrder?: number;
  readonly time: Rational;
  readonly massWindow?: { readonly minimumPairs: number; readonly maximumPairs: number };
  readonly maxWork?: number;
  readonly maxIntegerBits?: number;
}
const abs = (x: bigint) => (x < 0n ? -x : x);
function gcd(a: bigint, b: bigint) {
  a = abs(a);
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}
function popcount(x: number) {
  let c = 0;
  while (x) {
    x &= x - 1;
    c++;
  }
  return c;
}
function factorial(k: number) {
  let p = 1n;
  for (let i = 2; i <= k; i++) p *= BigInt(i);
  return p;
}
function parse(A: ReturnType<typeof boundedComplexRational>, x: Rational) {
  return A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re;
}
/** Deterministic finite counterpart to arXiv:2612.40968v1, Eqs. 1–4.
 * H=sum J_uv X_u X_v, no implicit normalizing factor. Exact weighted XOR
 * propagation and an independent perfect-matching recursion verify the first
 * possible coefficient, even when signed matching contributions cancel.
 * Real-time unitary Taylor remainder is a rigorous finite operator bound.
 * The paper's Gaussian ensemble theorem uses a DIFFERENT damping scale. */
export function certifyIsingShortTimeMatching(o: IsingShortTimeMatchingRequest) {
  const n = o.qubits,
    k = o.order,
    local = o.edgeProductOrder,
    bits = o.maxIntegerBits ?? 4096,
    work = o.maxWork ?? 5_000_000;
  if (
    !Number.isSafeInteger(n) ||
    n < 2 ||
    n > 16 ||
    !Number.isSafeInteger(k) ||
    k < 1 ||
    k > 12 ||
    (local !== undefined && (!Number.isSafeInteger(local) || local < 1 || local > 12)) ||
    !Number.isSafeInteger(work) ||
    work < 1 ||
    work > 5_000_000 ||
    o.edges.length > (n * (n - 1)) / 2
  )
    throw new RangeError('Invalid bounded Ising matching reference');
  const dim = 2 ** n,
    workUpper =
      (k + 1) * dim * (o.edges.length + 6) +
      n * dim +
      (local === undefined
        ? 0
        : 8 * dim * o.edges.length + 4 * dim + 4 * o.edges.length * (local + 1) ** 2);
  if (workUpper > work) throw new RangeError('Ising matching work bound exceeded');
  const A = boundedComplexRational(bits),
    { f, add, sub, mul, scale } = A,
    z = f(0n),
    one = f(1n);
  const checked = (x: bigint) => {
    if (abs(x).toString(2).length > bits) throw new RangeError('Ising integer budget exceeded');
    return x;
  };
  const cmp = (a: R, b: R) => a.n * b.d - b.n * a.d;
  const div = (a: R, b: R) => {
    if (b.n <= 0n) throw new RangeError('Ising rescaling denominator must be positive');
    return f(a.n * b.d, a.d * b.n);
  };
  const max = (a: R, b: R) => (cmp(a, b) >= 0n ? a : b),
    min = (a: R, b: R) => (cmp(a, b) <= 0n ? a : b);
  const absR = (a: R) => f(abs(a.n), a.d);
  const power = (a: R, p: number) => {
    let v = one;
    for (let i = 0; i < p; i++) v = mul(v, a);
    return v;
  };
  const mask = (s: readonly number[]) => {
    let v = 0;
    for (const q of s) {
      if (!Number.isSafeInteger(q) || q < 0 || q >= n || v & (1 << q))
        throw new RangeError('Invalid Ising vertex census');
      v |= 1 << q;
    }
    return v;
  };
  const target = mask(o.targetDown),
    left = o.bipartiteLeft === undefined ? null : mask(o.bipartiteLeft);
  if (left !== null && 2 * popcount(left) !== n)
    throw new RangeError('Ising bipartition must be balanced');
  const pairs = popcount(target) / 2;
  if (!Number.isInteger(pairs) || pairs > k || (left !== null && popcount(target & left) !== pairs))
    throw new RangeError('Output target incompatible with Ising matching order or partition');
  const time = parse(A, o.time);
  if (time.n <= 0n) throw new RangeError('Positive Ising propagation time required');
  const seen = new Set<number>();
  const edges = o.edges
    .map((e) => {
      if (
        !Number.isSafeInteger(e.u) ||
        !Number.isSafeInteger(e.v) ||
        e.u < 0 ||
        e.v < 0 ||
        e.u >= n ||
        e.v >= n ||
        e.u === e.v
      )
        throw new RangeError('Invalid Ising edge');
      const u = Math.min(e.u, e.v),
        v = Math.max(e.u, e.v),
        flip = (1 << u) | (1 << v);
      if (seen.has(flip) || (left !== null && popcount(flip & left) !== 1))
        throw new RangeError('Duplicate or invalid within-partition Ising edge');
      seen.add(flip);
      return { u, v, flip, weight: parse(A, e.weight) };
    })
    .sort((a, b) => a.u - b.u || a.v - b.v);
  let denominator = 1n;
  for (const e of edges)
    denominator = checked((denominator / gcd(denominator, e.weight.d)) * e.weight.d);
  const integerEdges = edges.map((e) => ({
    ...e,
    coefficient: checked(e.weight.n * (denominator / e.weight.d)),
  }));
  const matchingWeights = new Map(integerEdges.map((e) => [e.flip, e.coefficient]));
  const matchingMemo = new Map<number, bigint>([[0, 1n]]);
  function matching(s: number): bigint {
    const known = matchingMemo.get(s);
    if (known !== undefined) return known;
    const i = s & -s,
      rest = s ^ i;
    let total = 0n;
    for (let q = rest; q; q &= q - 1) {
      const j = q & -q,
        w = matchingWeights.get(i | j) ?? 0n;
      if (w) total = checked(total + w * matching(rest ^ j));
    }
    matchingMemo.set(s, total);
    return total;
  }
  const match = matching(target),
    matchDen = checked(denominator ** BigInt(pairs));
  const matchValue = f(match, matchDen);
  const betaDen = checked(time.d * denominator),
    common = checked(betaDen ** BigInt(k) * factorial(k));
  const re = Array<bigint>(dim).fill(0n),
    im = Array<bigint>(dim).fill(0n);
  let current = Array<bigint>(dim).fill(0n);
  current[0] = 1n;
  const momentCoefficients: R[] = [];
  for (let j = 0; j <= k; j++) {
    const moment = current[target]!;
    if ((j < pairs || (left !== null && j % 2 !== pairs % 2)) && moment !== 0n)
      throw new Error('Ising matching parity identity failed');
    if (j === pairs && moment !== match * factorial(pairs))
      throw new Error('Ising exact matching coefficient identity failed');
    momentCoefficients.push(f(moment, checked(denominator ** BigInt(j) * factorial(j))));
    const factor = checked(
      time.n ** BigInt(j) * betaDen ** BigInt(k - j) * (factorial(k) / factorial(j)),
    );
    const dest = j % 2 === 0 ? re : im,
      sign = j % 4 === 0 || j % 4 === 3 ? 1n : -1n;
    for (let s = 0; s < dim; s++)
      if (current[s] !== 0n) dest[s] = checked(dest[s]! + sign * current[s]! * factor);
    if (j === k) break;
    const next = Array<bigint>(dim).fill(0n);
    for (let s = 0; s < dim; s++)
      if (current[s] !== 0n)
        for (const e of integerEdges)
          next[s ^ e.flip] = checked(next[s ^ e.flip]! + current[s]! * e.coefficient);
    current = next;
  }
  const norm = edges.reduce((s, e) => add(s, absR(e.weight)), z);
  const remainder = scale(power(mul(time, norm), k + 1), 1n, factorial(k + 1));
  const commonSquared = checked(common * common);
  const mass = (s: number) => checked(re[s]! * re[s]! + im[s]! * im[s]!);
  const q = f(mass(target), commonSquared),
    ampL1 = f(abs(re[target]!) + abs(im[target]!), common);
  const interval = (center: R, sqrtUpper: R, errorRemainder: R = remainder) => {
    const error = add(
      scale(mul(sqrtUpper, errorRemainder), 2n),
      mul(errorRemainder, errorRemainder),
    );
    const lo = max(z, sub(center, error)),
      hi = min(one, add(center, error));
    if (cmp(lo, hi) > 0n) throw new Error('Ising probability enclosure inconsistent');
    return { lo, hi };
  };
  const targetBounds = interval(q, ampL1),
    timePower = power(time, 2 * pairs),
    rescaledLo = div(targetBounds.lo, timePower),
    rescaledHi = div(targetBounds.hi, timePower),
    matchSquared = mul(matchValue, matchValue);
  const window =
    o.massWindow === undefined
      ? null
      : (() => {
          const { minimumPairs: lo, maximumPairs: hi } = o.massWindow;
          if (
            !Number.isSafeInteger(lo) ||
            !Number.isSafeInteger(hi) ||
            lo < 0 ||
            lo > hi ||
            hi > Math.floor(n / 2)
          )
            throw new RangeError('Invalid Ising probability mass window');
          let sum = 0n,
            count = 0;
          for (let s = 0; s < dim; s++) {
            const m = popcount(s) / 2;
            if (
              Number.isInteger(m) &&
              m >= lo &&
              m <= hi &&
              (left === null || popcount(s & left) === m)
            ) {
              sum = checked(sum + mass(s));
              count++;
            }
          }
          const center = f(sum, commonSquared);
          // ||projection polynomial|| <= min((1+q)/2, 1+R); use a single
          // projected-state remainder rather than multiplying the error by states.
          const bound = interval(center, min(scale(add(one, center), 1n, 2n), add(one, remainder)));
          return {
            minimumPairs: lo,
            maximumPairs: hi,
            outcomes: count,
            taylorMass: ser(center),
            massLower: ser(bound.lo),
            massUpper: ser(bound.hi),
          };
        })();
  // Independent product of commuting XX edges, each with a local unitary
  // Taylor remainder. The product error is at most prod(1+e_i)-1 even
  // though the approximate scalar gates are not exactly unitary.
  const edgeProduct =
    local === undefined
      ? null
      : (() => {
          try {
            let real = Array<bigint>(dim).fill(0n),
              imag = Array<bigint>(dim).fill(0n),
              scaleDen = 1n,
              errorFactor = one;
            real[0] = 1n;
            for (const e of edges) {
              const theta = mul(time, e.weight),
                localDen = checked(theta.d ** BigInt(local) * factorial(local));
              let c = 0n,
                s = 0n;
              for (let j = 0; j <= local; j++) {
                const term = checked(
                  theta.n ** BigInt(j) *
                    theta.d ** BigInt(local - j) *
                    (factorial(local) / factorial(j)),
                );
                if (j % 2 === 0) c = checked(c + (j % 4 === 0 ? term : -term));
                else s = checked(s + (j % 4 === 1 ? term : -term));
              }
              const g = gcd(gcd(c, s), localDen);
              const cn = c / g,
                sn = s / g;
              const nr = Array<bigint>(dim),
                ni = Array<bigint>(dim);
              for (let q = 0; q < dim; q++) {
                nr[q] = checked(cn * real[q]! + sn * imag[q ^ e.flip]!);
                ni[q] = checked(cn * imag[q]! - sn * real[q ^ e.flip]!);
              }
              real = nr;
              imag = ni;
              scaleDen = checked(scaleDen * (localDen / g));
              const eBound = scale(power(absR(theta), local + 1), 1n, factorial(local + 1));
              errorFactor = mul(errorFactor, add(one, eBound));
            }
            const error = sub(errorFactor, one),
              den2 = checked(scaleDen * scaleDen);
            const mass = (q: number) => checked(real[q]! * real[q]! + imag[q]! * imag[q]!);
            const center = f(mass(target), den2),
              targetAmp = f(abs(real[target]!) + abs(imag[target]!), scaleDen);
            const bounds = interval(center, targetAmp, error),
              intersectionLo = max(targetBounds.lo, bounds.lo),
              intersectionHi = min(targetBounds.hi, bounds.hi);
            if (cmp(intersectionLo, intersectionHi) > 0n)
              throw new Error('Ising independent probability bounds inconsistent');
            const win =
              o.massWindow === undefined
                ? null
                : (() => {
                    let sum = 0n;
                    for (let q = 0; q < dim; q++) {
                      const m = popcount(q) / 2;
                      if (
                        Number.isInteger(m) &&
                        m >= o.massWindow.minimumPairs &&
                        m <= o.massWindow.maximumPairs &&
                        (left === null || popcount(q & left) === m)
                      )
                        sum = checked(sum + mass(q));
                    }
                    const q = f(sum, den2),
                      b = interval(q, min(scale(add(one, q), 1n, 2n), add(one, error)), error);
                    if (window === null) throw new Error('Missing Ising window reference');
                    const lo = max(b.lo, parse(A, window.massLower)),
                      hi = min(b.hi, parse(A, window.massUpper));
                    if (cmp(lo, hi) > 0n)
                      throw new Error('Ising independent window bounds inconsistent');
                    return {
                      massLower: ser(b.lo),
                      massUpper: ser(b.hi),
                      jointMassLower: ser(lo),
                      jointMassUpper: ser(hi),
                    };
                  })();
            return {
              candidateAvailable: true as const,
              localOrder: local,
              operatorRemainderUpper: ser(error),
              approximateTargetProbability: ser(center),
              probabilityLower: ser(bounds.lo),
              probabilityUpper: ser(bounds.hi),
              jointProbabilityLower: ser(intersectionLo),
              jointProbabilityUpper: ser(intersectionHi),
              narrowerThanGlobalTaylor:
                cmp(sub(bounds.hi, bounds.lo), sub(targetBounds.hi, targetBounds.lo)) < 0n,
              ...(win === null ? {} : { window: win }),
            };
          } catch (error) {
            if (error instanceof RangeError && error.message.includes('integer budget exceeded'))
              return {
                candidateAvailable: false as const,
                localOrder: local,
                rejectionReason: 'integer-budget' as const,
              };
            throw error;
          }
        })();
  const modelDigest = createHash('sha256')
    .update(
      JSON.stringify({ n, left, edges: edges.map((e) => ({ u: e.u, v: e.v, j: ser(e.weight) })) }),
    )
    .digest('hex');
  return {
    modelDigest,
    qubits: n,
    targetDown: [...o.targetDown].sort((a, b) => a - b),
    order: k,
    time: ser(time),
    workUpper,
    matchingKind: left === null ? 'hafnian' : 'permanent',
    matchingValue: ser(matchValue),
    matchingSquared: ser(matchSquared),
    firstPossiblePower: pairs,
    exactLeadingCoefficientVerified: true as const,
    hamiltonianMomentOverFactorial: momentCoefficients.map(ser),
    fullHamiltonianNormUpper: ser(norm),
    unitaryTaylorRemainderUpper: ser(remainder),
    taylorAmplitude: { real: ser(f(re[target]!, common)), imaginary: ser(f(im[target]!, common)) },
    taylorProbability: ser(q),
    probabilityLower: ser(targetBounds.lo),
    probabilityUpper: ser(targetBounds.hi),
    finiteUndampedRescaledProbability: {
      lower: ser(rescaledLo),
      upper: ser(rescaledHi),
      absoluteDeviationFromMatchingSquaredUpper: ser(
        max(absR(sub(rescaledLo, matchSquared)), absR(sub(rescaledHi, matchSquared))),
      ),
    },
    ...(window === null ? {} : { window }),
    ...(edgeProduct === null ? {} : { edgeProduct }),
    gaussianEnsembleTheoremReproduced: false as const,
    hardnessClaimAllowed: false as const,
  };
}

export interface GaussianBipartiteIsingTimeRequest {
  readonly spinsPerGroup: number;
  readonly minimumPairs: number;
  readonly maximumPairs: number;
  readonly time: Rational;
  readonly delta: Rational;
  readonly epsilon: Rational;
}
/** Arithmetic premise of Theorem 2 in arXiv:2612.40968v1. The declared
 * i.i.d. real unit-Gaussian ensemble is a necessary premise, not inferred
 * from a finite observed matrix. Individual fixed-target guarantees do not
 * become a simultaneous guarantee over an entire output window. */
export function checkGaussianBipartiteIsingTime(r: GaussianBipartiteIsingTimeRequest) {
  const n = r.spinsPerGroup,
    lo = r.minimumPairs,
    hi = r.maximumPairs;
  if (
    !Number.isSafeInteger(n) ||
    n < 2 ||
    !Number.isSafeInteger(lo) ||
    !Number.isSafeInteger(hi) ||
    lo < 2 ||
    hi < lo ||
    hi > n
  )
    throw new RangeError('Invalid Gaussian bipartite output window');
  const A = boundedComplexRational(4096),
    { f, mul, add, sub, scale } = A,
    one = f(1n);
  const t = parse(A, r.time),
    delta = parse(A, r.delta),
    epsilon = parse(A, r.epsilon);
  if (t.n <= 0n || delta.n <= 0n || delta.n >= delta.d || epsilon.n <= 0n || epsilon.n >= epsilon.d)
    throw new RangeError('Invalid Gaussian Ising time or confidence premises');
  const kappa = scale(mul(t, t), BigInt(n) * BigInt(hi));
  const de = mul(delta, epsilon),
    de2 = mul(de, de);
  const left = mul(mul(kappa, kappa), add(de2, f(20n)));
  const admitted = left.n * de2.d <= de2.n * left.d;
  return {
    spinsPerGroup: n,
    minimumPairs: lo,
    maximumPairs: hi,
    worstWindowKappa: ser(kappa),
    squaredPremiseLeft: ser(left),
    squaredPremiseRight: ser(de2),
    arithmeticPremiseMet: admitted,
    conditionalFixedTargetProbabilityLower: admitted ? ser(sub(one, delta)) : null,
    additiveErrorFactor: ser(epsilon),
    rescalingIncludesGaussianDamping: true as const,
    iidRealUnitGaussianEnsembleRequired: true as const,
    ensembleVerified: false as const,
    simultaneousAllTargetsGuarantee: false as const,
    hardnessClaimAllowed: false as const,
  };
}
