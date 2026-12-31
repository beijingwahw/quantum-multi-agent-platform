/** Rational passive-feedback midpoint certificate, arXiv:2612.47144v1
 * Sec.2.1–2.2. Real skew transport (including real embeddings of complex
 * states) and shifted symmetric contractive loss access. Not a quantum
 * block-encoding or a proof of continuous-time discretization error. */
interface Rat {
  n: bigint;
  d: bigint;
}
interface Ratio {
  readonly numerator: number;
  readonly denominator: number;
}
function gcd(a: bigint, b: bigint) {
  a = a < 0n ? -a : a;
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}
function frac(n: bigint, d: bigint): Rat {
  if (d === 0n) throw new Error('Zero passive rational denominator');
  if (d < 0n) {
    n = -n;
    d = -d;
  }
  const g = gcd(n, d);
  return { n: n / g, d: d / g };
}
const z = () => frac(0n, 1n),
  integer = (n: number) => frac(BigInt(n), 1n);
const add = (a: Rat, b: Rat) => frac(a.n * b.d + b.n * a.d, a.d * b.d);
const neg = (a: Rat) => frac(-a.n, a.d);
const sub = (a: Rat, b: Rat) => add(a, neg(b));
const mul = (a: Rat, b: Rat) => frac(a.n * b.n, a.d * b.d);
const div = (a: Rat, b: Rat) => frac(a.n * b.d, a.d * b.n);
const equal = (a: Rat, b: Rat) => a.n * b.d === b.n * a.d;
const out = (a: Rat) => ({ numerator: a.n.toString(), denominator: a.d.toString() });
const bounded = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
function dot(a: readonly Rat[], b: readonly Rat[]) {
  return a.reduce((s, v, i) => add(s, mul(v, b[i]!)), z());
}
function apply(a: ReadonlyArray<readonly Rat[]>, b: readonly Rat[]) {
  return a.map((row) => dot(row, b));
}
function determinant(a: ReadonlyArray<readonly bigint[]>): bigint {
  if (a.length === 0) return 1n;
  if (a.length === 1) return a[0]![0]!;
  return a[0]!.reduce(
    (s, x, j) =>
      s +
      BigInt(j % 2 === 0 ? 1 : -1) *
        x *
        determinant(a.slice(1).map((row) => row.filter((_v, k) => k !== j))),
    0n,
  );
}
function solve(M: Rat[][], rhs: Rat[]) {
  const n = rhs.length,
    a = M.map((row, i) => [...row, rhs[i]!]);
  for (let j = 0; j < n; j++) {
    const pivot = a.findIndex((row, k) => k >= j && row[j]!.n !== 0n);
    if (pivot < 0) throw new Error('Passive midpoint inverse missing');
    if (pivot !== j) [a[pivot], a[j]] = [a[j]!, a[pivot]!];
    const p = a[j]![j]!;
    a[j] = a[j]!.map((v) => div(v, p));
    for (let i = 0; i < n; i++)
      if (i !== j) {
        const f = a[i]![j]!;
        if (f.n !== 0n) a[i] = a[i]!.map((v, k) => sub(v, mul(f, a[j]![k]!)));
      }
  }
  return a.map((row) => row[n]!);
}
export interface PassiveMidpointRequest {
  readonly dimension: number;
  readonly initial: readonly number[];
  readonly initialDenominator: number;
  readonly steps: ReadonlyArray<{
    readonly stepSize: Ratio;
    /** beta=portScale², avoiding unverified square roots in exact ledger. */
    readonly portScale: number;
    readonly skewTransport: ReadonlyArray<readonly number[]>;
    readonly transportDenominator: number;
    readonly shiftedLoss: ReadonlyArray<readonly number[]>;
    readonly lossDenominator: number;
  }>;
}
export function certifyPassiveMidpointTrajectory(r: PassiveMidpointRequest) {
  const multi = certifyMultiPortPassiveMidpoint({
    dimension: r.dimension,
    initial: r.initial,
    initialDenominator: r.initialDenominator,
    steps: r.steps.map((s) => ({
      stepSize: s.stepSize,
      skewTransport: s.skewTransport,
      transportDenominator: s.transportDenominator,
      ports: [
        {
          id: 'loss',
          portScale: s.portScale,
          shiftedLoss: s.shiftedLoss,
          lossDenominator: s.lossDenominator,
        },
      ],
    })),
  });
  return {
    scope: 'exact-discrete-passive-midpoint-not-quantum-circuit-or-continuous-error-proof' as const,
    initialEnergy: multi.initialEnergy,
    finalEnergy: multi.finalEnergy,
    cumulativePortPowerLoss: multi.cumulativePortLoss,
    cumulativeUnusedPassivitySlack: multi.cumulativeUnusedSlack,
    finalState: multi.finalState,
    steps: multi.steps.map((s) => ({
      step: s.step,
      energyBefore: s.before,
      energyAfter: s.after,
      portPowerLoss: s.portLedger[0]!.portLoss,
      unusedPassivitySlack: s.portLedger[0]!.unusedSlack,
    })),
    contractiveDiscreteTrajectory: true,
  };
}

export interface PassiveQueryScaleRequest {
  readonly duration: number;
  readonly coherentRateBound: number;
  readonly shiftedLossRateBound: number;
  readonly couplingOmegaSquaredBound: number;
  readonly absoluteError: number;
  readonly prescribedDecay?: { readonly couplingNormBound: number; readonly decayRate: number };
}
/** Evaluates the paper's dimensionless degree functions as asymptotic
 * resource proxies, preserving distinct oracle access models. The
 * unspecified O/Theta constants are not executable query counts. */
export function evaluatePassiveQueryScales(r: PassiveQueryScaleRequest) {
  const rate = (x: number) => Number.isFinite(x) && (x === 0 || x >= 1e-9) && x <= 1e9;
  if (
    !rate(r.duration) ||
    r.duration <= 0 ||
    ![r.coherentRateBound, r.shiftedLossRateBound, r.couplingOmegaSquaredBound].every(rate) ||
    !Number.isFinite(r.absoluteError) ||
    r.absoluteError < 1e-15 ||
    r.absoluteError > Math.exp(-2)
  )
    throw new RangeError('Invalid passive query scales');
  const L = Math.log(1 / r.absoluteError),
    a = r.coherentRateBound * r.duration,
    b = r.shiftedLossRateBound * r.duration,
    mu = r.couplingOmegaSquaredBound * r.duration;
  const precision = (u: number) => (u === 0 ? 0 : L / Math.log(Math.E + L / u));
  const h = (u: number) => (u === 0 ? 0 : 1 + u + precision(u));
  const d = (u: number) => (u === 0 ? 0 : 1 + Math.sqrt(u * L) + precision(u));
  let crossover: {
    coherentScale: number;
    decayWeightedScale: number;
    coherentDegreeProxy: number;
    weightedDegreeProxy: number;
    preferredDegreeProxy: number;
    theoremLowerBoundRegime: boolean;
  } | null = null;
  if (r.prescribedDecay !== undefined) {
    const { couplingNormBound: J, decayRate: gamma } = r.prescribedDecay;
    if (!rate(J) || !rate(gamma) || gamma <= 0) throw new RangeError('Invalid prescribed decay');
    const s = J * r.duration,
      g = gamma * r.duration,
      u = (s * s) / g;
    if (!Number.isFinite(u)) throw new RangeError('Nonfinite prescribed coupling scale');
    crossover = {
      coherentScale: s,
      decayWeightedScale: u,
      coherentDegreeProxy: h(s),
      weightedDegreeProxy: d(u),
      preferredDegreeProxy: Math.min(h(s), d(u)),
      theoremLowerBoundRegime: Math.min(s, u) >= 1,
    };
  }
  return {
    scope: 'published-asymptotic-degree-functions-not-executable-query-counts' as const,
    logPrecision: L,
    scales: { a, b, mu },
    separateDegreeProxies: { coherent: h(a), shiftedLoss: d(b), weightedCoupling: d(mu) },
    ordinaryLossDegreeProxy: b >= 1 ? b * L : null,
    ordinaryLossTheoremRegime: b >= 1,
    combinedDegreeProxy:
      a + b + mu >= 1 ? 1 + a + Math.sqrt((b + mu) * L) + precision(a + b + mu) : null,
    prescribedDecayCrossover: crossover,
  };
}

interface ComplexIntegerMatrix {
  readonly real: ReadonlyArray<readonly number[]>;
  readonly imaginary: ReadonlyArray<readonly number[]>;
}
export interface ComplexPassiveMidpointRequest {
  readonly dimension: number;
  readonly initialReal: readonly number[];
  readonly initialImaginary: readonly number[];
  readonly initialDenominator: number;
  readonly steps: ReadonlyArray<{
    readonly stepSize: Ratio;
    readonly portScale: number;
    readonly hamiltonian: ComplexIntegerMatrix;
    readonly hamiltonianDenominator: number;
    readonly shiftedLoss: ComplexIntegerMatrix;
    readonly lossDenominator: number;
  }>;
}
/** Algebraic real embedding of complex Hermitian H and B. Multiplication
 * by iH becomes a real skew matrix and B a real symmetric contraction. */
export function certifyComplexPassiveMidpointTrajectory(r: ComplexPassiveMidpointRequest) {
  const n = r.dimension;
  if (!bounded(n, 1, 3) || r.initialReal.length !== n || r.initialImaginary.length !== n)
    throw new RangeError('Invalid complex passive dimension');
  function embed(m: ComplexIntegerMatrix, multiplyByI: boolean) {
    const { real, imaginary } = m;
    if (
      real.length !== n ||
      imaginary.length !== n ||
      [...real, ...imaginary].some(
        (row) => row.length !== n || row.some((x) => !bounded(x, -1000, 1000)),
      )
    )
      throw new RangeError('Invalid complex passive matrix');
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++)
        if (real[i]![j] !== real[j]![i] || imaginary[i]![j] !== -imaginary[j]![i]!)
          throw new RangeError('Complex matrix must be exactly Hermitian');
    const A = multiplyByI ? imaginary.map((row) => row.map((x) => -x)) : real,
      B = multiplyByI ? real : imaginary;
    return [
      ...A.map((row, i) => [...row, ...B[i]!.map((x) => -x)]),
      ...B.map((row, i) => [...row, ...A[i]!]),
    ];
  }
  const real = certifyPassiveMidpointTrajectory({
    dimension: 2 * n,
    initial: [...r.initialReal, ...r.initialImaginary],
    initialDenominator: r.initialDenominator,
    steps: r.steps.map((s) => ({
      stepSize: s.stepSize,
      portScale: s.portScale,
      skewTransport: embed(s.hamiltonian, true),
      transportDenominator: s.hamiltonianDenominator,
      shiftedLoss: embed(s.shiftedLoss, false),
      lossDenominator: s.lossDenominator,
    })),
  });
  return {
    ...real,
    finalReal: real.finalState.slice(0, n),
    finalImaginary: real.finalState.slice(n),
    complexDimension: n,
  };
}

export interface OracleClockDelayRequest {
  readonly ports: ReadonlyArray<{ readonly id: string; readonly maximumPassages: number }>;
  /** Explicit required passage-count vectors, each ordered like ports. */
  readonly requiredPaths: ReadonlyArray<readonly number[]>;
  readonly maximumClockLength: number;
  readonly maxWork: number;
}
/** Exact finite auxiliary-clock delay planning, motivated by
 * arXiv:2612.47144v1 Eq. (3.1) passage accounting. For fixed K, the
 * smallest delay enforcing floor(K/r)<=cap is floor(K/(cap+1))+1.
 * Increasing any delay only worsens every declared required path.
 * This certifies the scheduling model, NOT analytic truncation error
 * or the paper's full quantum dilation construction. */
export function chooseOracleClockDelays(r: OracleClockDelayRequest) {
  if (
    r.ports.length < 1 ||
    r.ports.length > 8 ||
    r.requiredPaths.length < 1 ||
    r.requiredPaths.length > 64 ||
    !bounded(r.maximumClockLength, 0, 1000000) ||
    !bounded(r.maxWork, 1, 20000000)
  )
    throw new RangeError('Invalid bounded oracle clock request');
  const ids = new Set<string>();
  for (const p of r.ports) {
    if (
      typeof p.id !== 'string' ||
      !p.id.trim() ||
      p.id.length > 128 ||
      ids.has(p.id) ||
      !bounded(p.maximumPassages, 0, 1000000)
    )
      throw new RangeError('Invalid oracle port');
    ids.add(p.id);
  }
  if (
    r.requiredPaths.some(
      (path) =>
        path.length !== r.ports.length ||
        path.some((q, j) => !bounded(q, 0, r.ports[j]!.maximumPassages)),
    )
  )
    throw new RangeError('Required oracle passage exceeds declared cap');
  let work = 0;
  const scope =
    'minimum-declared-integer-oracle-clock-not-analytic-truncation-certificate' as const;
  for (let K = 0; K <= r.maximumClockLength; K++) {
    const delays = r.ports.map((p) => Math.floor(K / (p.maximumPassages + 1)) + 1);
    let feasible = true;
    const advances: number[] = [];
    for (const req of r.requiredPaths) {
      let total = 0;
      for (const [j, m] of req.entries()) {
        if (++work > r.maxWork) return { status: 'budget-exhausted' as const, work, scope };
        total += m * delays[j]!;
      }
      if (total > K) {
        feasible = false;
        break;
      }
      advances.push(total);
    }
    if (!feasible) continue;
    const caps = delays.map((d) => Math.floor(K / d));
    if (caps.some((c, j) => c > r.ports[j]!.maximumPassages) || advances.some((x) => x > K))
      throw new Error('Oracle clock replay failed');
    return {
      status: 'minimum-clock-length-for-declared-paths' as const,
      work,
      scope,
      clockLength: K,
      clockQubits: K === 0 ? 0 : K.toString(2).length,
      ports: r.ports.map((p, j) => ({
        id: p.id,
        delay: delays[j]!,
        actualMaximumPassages: caps[j]!,
      })),
      requiredPathAdvances: advances,
    };
  }
  return { status: 'clock-cap-infeasible-in-declared-model' as const, work, scope };
}

export interface MultiPortPassiveMidpointRequest {
  readonly dimension: number;
  readonly initial: readonly number[];
  readonly initialDenominator: number;
  readonly steps: ReadonlyArray<{
    readonly stepSize: Ratio;
    readonly skewTransport: ReadonlyArray<readonly number[]>;
    readonly transportDenominator: number;
    readonly ports: ReadonlyArray<{
      readonly id: string;
      readonly portScale: number;
      readonly shiftedLoss: ReadonlyArray<readonly number[]>;
      readonly lossDenominator: number;
    }>;
  }>;
}
/** Simultaneous noncommuting shifted-loss ports share one implicit
 * midpoint. Sum of exact per-port scattering energies and slacks must
 * match the single state-energy drop, not a product of separated steps. */
export function certifyMultiPortPassiveMidpoint(r: MultiPortPassiveMidpointRequest) {
  const n = r.dimension;
  if (
    !bounded(n, 1, 6) ||
    r.initial.length !== n ||
    r.initial.some((v) => !bounded(v, -1000000, 1000000)) ||
    !bounded(r.initialDenominator, 1, 1000000) ||
    r.steps.length < 1 ||
    r.steps.length > 32
  )
    throw new RangeError('Invalid multiport trajectory');
  const validMatrix = (m: ReadonlyArray<readonly number[]>) =>
    m.length === n &&
    m.every((row) => row.length === n && row.every((v) => bounded(v, -1000, 1000)));
  let x = r.initial.map((v) => frac(BigInt(v), BigInt(r.initialDenominator)));
  const initialEnergy = dot(x, x),
    ledger = [];
  let totalLoss = z(),
    totalSlack = z();
  for (const [step, s] of r.steps.entries()) {
    if (
      !bounded(s.stepSize.numerator, 1, 1000) ||
      !bounded(s.stepSize.denominator, 1, 1000) ||
      !bounded(s.transportDenominator, 1, 1000) ||
      !validMatrix(s.skewTransport) ||
      s.ports.length < 1 ||
      s.ports.length > 4
    )
      throw new RangeError('Invalid multiport step');
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++)
        if (s.skewTransport[i]![j] !== -s.skewTransport[j]![i]!)
          throw new RangeError('Transport matrix must be exactly skew symmetric');
    const ids = new Set<string>();
    const ports = s.ports.map((p) => {
      if (
        typeof p.id !== 'string' ||
        !p.id.trim() ||
        p.id.length > 128 ||
        ids.has(p.id) ||
        !bounded(p.portScale, 1, 1000) ||
        !bounded(p.lossDenominator, 1, 1000) ||
        !validMatrix(p.shiftedLoss)
      )
        throw new RangeError('Invalid passive port');
      ids.add(p.id);
      for (let i = 0; i < n; i++)
        for (let j = 0; j < n; j++)
          if (p.shiftedLoss[i]![j] !== p.shiftedLoss[j]![i])
            throw new RangeError('Shifted loss must be exactly symmetric');
      for (const sign of [1, -1])
        for (let mask = 1; mask < 1 << n; mask++) {
          const idx = Array.from({ length: n }, (_, i) => i).filter((i) => ((mask >> i) & 1) !== 0),
            m = idx.map((i) =>
              idx.map((j) =>
                BigInt((i === j ? p.lossDenominator : 0) + sign * p.shiftedLoss[i]![j]!),
              ),
            );
          if (determinant(m) < 0n)
            throw new RangeError('Shifted loss is not a symmetric contraction');
        }
      return {
        id: p.id,
        portScale: p.portScale,
        B: p.shiftedLoss.map((row) => row.map((v) => frac(BigInt(v), BigInt(p.lossDenominator)))),
      };
    });
    const M = s.skewTransport.map((row, i) =>
      row.map((v, j) =>
        ports.reduce(
          (m, p) =>
            add(
              m,
              mul(integer(p.portScale * p.portScale), sub(integer(i === j ? 1 : 0), p.B[i]![j]!)),
            ),
          frac(BigInt(v), BigInt(s.transportDenominator)),
        ),
      ),
    );
    const h = frac(BigInt(s.stepSize.numerator), BigInt(s.stepSize.denominator)),
      half = mul(h, frac(1n, 2n));
    const L = M.map((row, i) => row.map((v, j) => add(integer(i === j ? 1 : 0), mul(half, v)))),
      R = M.map((row, i) => row.map((v, j) => sub(integer(i === j ? 1 : 0), mul(half, v))));
    const rhs = apply(R, x),
      next = solve(L, rhs),
      mid = x.map((v, i) => mul(add(v, next[i]!), frac(1n, 2n)));
    if (apply(L, next).some((v, i) => !equal(v, rhs[i]!)))
      throw new Error('Multiport midpoint linear replay failed');
    let loss = z(),
      slack = z();
    const portLedger = ports.map((p) => {
      const v = mid.map((a) => mul(integer(p.portScale), a)),
        u = apply(p.B, v),
        d = v.map((a, i) => sub(u[i]!, a));
      const a = mul(h, sub(dot(v, v), dot(u, u))),
        b = mul(h, dot(d, d));
      if (a.n < 0n || b.n < 0n) throw new Error('Port contraction replay failed');
      loss = add(loss, a);
      slack = add(slack, b);
      return { id: p.id, portLoss: out(a), unusedSlack: out(b) };
    });
    const before = dot(x, x),
      after = dot(next, next);
    if (!equal(sub(before, after), add(loss, slack)))
      throw new Error('Multiport energy identity failed');
    totalLoss = add(totalLoss, loss);
    totalSlack = add(totalSlack, slack);
    x = next;
    ledger.push({ step, before: out(before), after: out(after), portLedger });
  }
  const finalEnergy = dot(x, x);
  if (!equal(sub(initialEnergy, finalEnergy), add(totalLoss, totalSlack)))
    throw new Error('Multiport cumulative energy identity failed');
  return {
    scope: 'exact-discrete-simultaneous-passive-ports-not-quantum-query-construction' as const,
    initialEnergy: out(initialEnergy),
    finalEnergy: out(finalEnergy),
    finalState: x.map(out),
    cumulativePortLoss: out(totalLoss),
    cumulativeUnusedSlack: out(totalSlack),
    steps: ledger,
  };
}

export interface ScalarDecayCouplingRequest {
  readonly omega: Ratio;
  readonly decayRoot: number;
  readonly duration: Ratio;
  readonly midpointSteps: number;
  readonly absoluteError: number;
}
/** Exact scalar decaying-sector example with gamma=s² and V=omega*s.
 * The zero-frequency self-energy and weighted scale are invariant in s
 * while the coherent coupling norm grows. Uses the exact discrete
 * complex midpoint reference; no uniform-in-gamma error guarantee. */
export function evaluateScalarDecayCoupling(r: ScalarDecayCouplingRequest) {
  if (
    !bounded(r.omega.numerator, 1, 100) ||
    !bounded(r.omega.denominator, 1, 100) ||
    !bounded(r.decayRoot, 1, 100) ||
    !bounded(r.duration.numerator, 1, 100) ||
    !bounded(r.duration.denominator, 1, 100) ||
    !bounded(r.midpointSteps, 1, 32) ||
    !Number.isFinite(r.absoluteError) ||
    r.absoluteError < 1e-15 ||
    r.absoluteError > Math.exp(-2)
  )
    throw new RangeError('Invalid scalar decay scenario');
  const w = frac(BigInt(r.omega.numerator), BigInt(r.omega.denominator)),
    T = frac(BigInt(r.duration.numerator), BigInt(r.duration.denominator)),
    g = integer(r.decayRoot * r.decayRoot),
    V = mul(w, integer(r.decayRoot));
  const weighted = div(mul(V, V), g),
    mu = mul(weighted, T),
    s = mul(V, T);
  if (V.n > 1000n || V.d > 1000n)
    throw new RangeError('Coupling exceeds exact midpoint matrix ledger');
  const h = div(T, integer(r.midpointSteps));
  if (h.n > 1000n || h.d > 1000n) throw new RangeError('Step exceeds exact midpoint ledger');
  const step = {
    stepSize: { numerator: Number(h.n), denominator: Number(h.d) },
    portScale: r.decayRoot,
    hamiltonian: {
      real: [
        [0, Number(V.n)],
        [Number(V.n), 0],
      ],
      imaginary: [
        [0, 0],
        [0, 0],
      ],
    },
    hamiltonianDenominator: Number(V.d),
    shiftedLoss: {
      real: [
        [1, 0],
        [0, 0],
      ],
      imaginary: [
        [0, 0],
        [0, 0],
      ],
    },
    lossDenominator: 1,
  };
  const trajectory = certifyComplexPassiveMidpointTrajectory({
    dimension: 2,
    initialReal: [1, 0],
    initialImaginary: [0, 0],
    initialDenominator: 1,
    steps: Array.from({ length: r.midpointSteps }, () => step),
  });
  const numeric = (x: Rat) => Number(x.n) / Number(x.d);
  const proxies = evaluatePassiveQueryScales({
    duration: numeric(T),
    coherentRateBound: 0,
    shiftedLossRateBound: 0,
    couplingOmegaSquaredBound: numeric(weighted),
    absoluteError: r.absoluteError,
    prescribedDecay: { couplingNormBound: numeric(V), decayRate: numeric(g) },
  });
  return {
    scope:
      'scalar-decaying-sector-exact-discrete-example-not-uniform-diffusion-limit-proof' as const,
    decayRate: out(g),
    couplingNorm: out(V),
    zeroFrequencySelfEnergyImaginary: out(neg(weighted)),
    weightedCouplingScale: out(mu),
    coherentCouplingScale: out(s),
    effectiveSlowAmplitudeLimit: Math.exp(-numeric(mu)),
    trajectory,
    degreeProxies: proxies,
  };
}

export interface PassiveTransferClockRequest {
  readonly knownOpenMap: ReadonlyArray<readonly number[]>;
  readonly openMapDenominator: number;
  /** One scalar contractive feedback factor per port. */
  readonly feedback: ReadonlyArray<{
    readonly numerator: number;
    readonly denominator: number;
    readonly delay: number;
  }>;
  readonly clockLimit: number;
}
/** Exact finite delayed-feedback generating polynomial for a known real
 * scalar-endpoint contraction, arXiv:2612.47144v1 Eq. (2.4).
 * A strict infinity-norm loop contraction additionally gives an explicit
 * absolute tail bound; invertibility alone is not called convergence. */
export function certifyPassiveTransferClock(r: PassiveTransferClockRequest) {
  const p = r.feedback.length,
    n = p + 1,
    D = r.openMapDenominator;
  if (
    !bounded(p, 1, 4) ||
    !bounded(D, 1, 1000) ||
    !bounded(r.clockLimit, 0, 128) ||
    r.knownOpenMap.length !== n ||
    r.knownOpenMap.some((row) => row.length !== n || row.some((v) => !bounded(v, -1000, 1000)))
  )
    throw new RangeError('Invalid bounded passive transfer map');
  for (const f of r.feedback)
    if (
      !bounded(f.denominator, 1, 1000) ||
      !bounded(f.numerator, -f.denominator, f.denominator) ||
      !bounded(f.delay, 1, 128)
    )
      throw new RangeError('Invalid scalar passive feedback');
  // Certify I-K^T K PSD before using any contraction statement.
  const K = r.knownOpenMap.map((row) => row.map((v) => frac(BigInt(v), BigInt(D))));
  const gram = Array.from({ length: n }, (_, i) =>
    Array.from(
      { length: n },
      (_, j) =>
        BigInt(i === j ? D * D : 0) -
        r.knownOpenMap.reduce((s, row) => s + BigInt(row[i]!) * BigInt(row[j]!), 0n),
    ),
  );
  for (let mask = 1; mask < 1 << n; mask++) {
    const idx = Array.from({ length: n }, (_, i) => i).filter((i) => ((mask >> i) & 1) !== 0);
    if (determinant(idx.map((i) => idx.map((j) => gram[i]![j]!))) < 0n)
      throw new RangeError('Known open map is not a contraction');
  }
  const F = r.feedback.map((f) => frac(BigInt(f.numerator), BigInt(f.denominator)));
  const coefficients: Rat[] = [],
    vHistory: Rat[][] = [];
  for (let k = 0; k <= r.clockLimit; k++) {
    const u = F.map((f, j) =>
      k < r.feedback[j]!.delay ? z() : mul(f, vHistory[k - r.feedback[j]!.delay]![j]!),
    );
    const v = Array.from({ length: p }, (_, i) =>
      add(k === 0 ? K[i + 1]![0]! : z(), dot(K[i + 1]!.slice(1), u)),
    );
    coefficients.push(add(k === 0 ? K[0]![0]! : z(), dot(K[0]!.slice(1), u)));
    vHistory.push(v);
  }
  const polynomial = coefficients.reduce((s, v) => add(s, v), z()),
    loop = K.slice(1).map((row) => row.slice(1).map((v, j) => mul(v, F[j]!)));
  const system = loop.map((row, i) => row.map((v, j) => sub(integer(i === j ? 1 : 0), v)));
  const b = K.slice(1).map((row) => row[0]!);
  const abs = (v: Rat) => (v.n < 0n ? neg(v) : v);
  const compare = (a: Rat, b: Rat) => a.n * b.d - b.n * a.d;
  let norm = z();
  for (const row of loop) {
    const s = row.reduce((v, x) => add(v, abs(x)), z());
    if (compare(s, norm) > 0n) norm = s;
  }
  let tail: Rat | null = null;
  if (compare(norm, integer(1)) < 0n) {
    const a = K[0]!.slice(1).reduce((v, x, j) => add(v, abs(mul(x, F[j]!))), z());
    const bMax = b.map(abs).reduce((x, y) => (compare(x, y) >= 0n ? x : y));
    const exponent = BigInt(Math.floor(r.clockLimit / Math.max(...r.feedback.map((f) => f.delay))));
    const factor = frac(norm.n ** exponent, norm.d ** exponent);
    tail = div(mul(mul(a, bMax), factor), sub(integer(1), norm));
  }
  const scope = 'exact-finite-passive-feedback-clock-polynomial-not-full-quantum-dilation' as const;
  // Solve with explicit singularity check; no false closed value.
  let common = 1n;
  for (const row of system) for (const v of row) common = (common * v.d) / gcd(common, v.d);
  const singular = determinant(system.map((row) => row.map((v) => v.n * (common / v.d)))) === 0n;
  if (singular)
    return {
      status: 'finite-polynomial-only-closed-feedback-singular' as const,
      scope,
      coefficients: coefficients.map(out),
      finiteAtOne: out(polynomial),
      loopInfinityNorm: out(norm),
    };
  const v = solve(system, b),
    u = v.map((x, j) => mul(x, F[j]!)),
    closed = add(K[0]![0]!, dot(K[0]!.slice(1), u)),
    remainder = abs(sub(closed, polynomial));
  if (
    apply(system, v).some((a, j) => !equal(a, b[j]!)) ||
    compare(abs(closed), integer(1)) > 0n ||
    (tail !== null && compare(remainder, tail) > 0n)
  )
    throw new Error('Passive closed transfer replay failed');
  return {
    status: 'closed-feedback-replayed' as const,
    scope,
    coefficients: coefficients.map(out),
    finiteAtOne: out(polynomial),
    closedAtOne: out(closed),
    exactClosedMinusFiniteAbsolute: out(remainder),
    loopInfinityNorm: out(norm),
    provenAbsoluteSeriesTailUpper: tail === null ? null : out(tail),
  };
}
