/** Bounded finite IQP+single-qubit orthogonal ensemble reference,
 * arXiv:2612.40139v1 Eq. 2–3, 7–10. For a fixed unitary basis the optimal
 * unconstrained classical probabilities are exactly the Boltzmann
 * weights of the basis-state energy expectations. This reference does not
 * implement large-scale autoregressive training or claim sampling hardness.
 */
export interface IqpOrthogonalGibbsRequest {
  readonly qubits: number;
  readonly beta: number;
  readonly before: ReadonlyArray<{ readonly rx: number; readonly ry: number; readonly rz: number }>;
  readonly after: ReadonlyArray<{ readonly rx: number; readonly ry: number; readonly rz: number }>;
  readonly iqp: ReadonlyArray<{
    readonly left: number;
    readonly right: number;
    readonly angle: number;
  }>;
  readonly zz: ReadonlyArray<{
    readonly left: number;
    readonly right: number;
    readonly coefficient: number;
  }>;
  readonly xCoefficients: readonly number[];
  readonly candidateProbabilities?: readonly number[];
}
const isArray = (v: unknown): boolean => Array.isArray(v);
const angle = (x: number) => Number.isFinite(x) && Math.abs(x) <= 1e6;
export function optimizeIqpOrthogonalGibbs(r: IqpOrthogonalGibbsRequest) {
  const { qubits: n, beta, before, after, iqp, zz, xCoefficients, candidateProbabilities } = r;
  if (
    !Number.isSafeInteger(n) ||
    n < 1 ||
    n > 8 ||
    !Number.isFinite(beta) ||
    beta <= 0 ||
    !isArray(before) ||
    before.length !== n ||
    !isArray(after) ||
    after.length !== n ||
    !isArray(iqp) ||
    iqp.length > (n * (n - 1)) / 2 ||
    !isArray(zz) ||
    zz.length > (n * (n - 1)) / 2 ||
    !isArray(xCoefficients) ||
    xCoefficients.length !== n ||
    !Array.from(xCoefficients).every(Number.isFinite)
  )
    throw new RangeError('Invalid bounded IQP Gibbs model');
  for (const c of [...before, ...after])
    if (![c.rx, c.ry, c.rz].every(angle))
      throw new RangeError('Invalid single-qubit rotation angle');
  const validateEdges = (edges: ReadonlyArray<{ left: number; right: number }>): void => {
    const viewed = new Set<string>();
    for (const e of edges) {
      if (
        !Number.isSafeInteger(e.left) ||
        !Number.isSafeInteger(e.right) ||
        e.left < 0 ||
        e.right < 0 ||
        e.left >= n ||
        e.right >= n ||
        e.left === e.right
      )
        throw new RangeError('Invalid IQP or Hamiltonian support');
      const key = [e.left, e.right].sort((a, b) => a - b).join(':');
      if (viewed.has(key)) throw new RangeError('Duplicate link support');
      viewed.add(key);
    }
  };
  validateEdges(iqp);
  validateEdges(zz);
  if (iqp.some((e) => !angle(e.angle)) || zz.some((e) => !Number.isFinite(e.coefficient)))
    throw new RangeError('Invalid IQP or Hamiltonian coefficient');
  const D = 1 << n,
    spin = (w: number, q: number) => ((w & (1 << q)) === 0 ? 1 : -1);
  const diag = Array.from({ length: D }, (_, w) =>
    zz.reduce((s, e) => s + e.coefficient * spin(w, e.left) * spin(w, e.right), 0),
  );
  const phases = Array.from(
    { length: D },
    (_, w) => -0.5 * iqp.reduce((s, e) => s + e.angle * spin(w, e.left) * spin(w, e.right), 0),
  );
  if ([...diag, ...phases].some((x) => !Number.isFinite(x)))
    throw new RangeError('IQP model arithmetic overflow');
  const energies: number[] = [];
  for (let z = 0; z < D; z++) {
    const re = new Float64Array(D),
      im = new Float64Array(D);
    re[z] = 1;
    function rotate(q: number, c: { rx: number; ry: number; rz: number }) {
      const step = 1 << q,
        cx = Math.cos(c.rx / 2),
        sx = Math.sin(c.rx / 2),
        cy = Math.cos(c.ry / 2),
        sy = Math.sin(c.ry / 2),
        cz = Math.cos(c.rz / 2),
        sz = Math.sin(c.rz / 2);
      for (let i = 0; i < D; i++)
        if ((i & step) === 0) {
          const j = i | step,
            a = re[i]!,
            b = im[i]!,
            d = re[j]!,
            e = im[j]!;
          const x1 = cx * a + sx * e,
            y1 = cx * b - sx * d,
            x2 = cx * d + sx * b,
            y2 = cx * e - sx * a;
          const a2 = cy * x1 - sy * x2,
            b2 = cy * y1 - sy * y2,
            d2 = sy * x1 + cy * x2,
            e2 = sy * y1 + cy * y2;
          re[i] = cz * a2 + sz * b2;
          im[i] = cz * b2 - sz * a2;
          re[j] = cz * d2 - sz * e2;
          im[j] = cz * e2 + sz * d2;
        }
    }
    before.forEach((c, q) => {
      rotate(q, c);
    });
    for (let i = 0; i < D; i++) {
      const c = Math.cos(phases[i]!),
        s = Math.sin(phases[i]!),
        a = re[i]!,
        b = im[i]!;
      re[i] = c * a - s * b;
      im[i] = s * a + c * b;
    }
    after.forEach((c, q) => {
      rotate(q, c);
    });
    let E = 0,
      norm = 0;
    for (let w = 0; w < D; w++) {
      const p = re[w]! ** 2 + im[w]! ** 2;
      norm += p;
      E += p * diag[w]!;
    }
    for (let q = 0; q < n; q++)
      for (let w = 0; w < D; w++)
        if ((w & (1 << q)) === 0) {
          const y = w | (1 << q);
          E += 2 * xCoefficients[q]! * (re[w]! * re[y]! + im[w]! * im[y]!);
        }
    if (!Number.isFinite(E) || Math.abs(norm - 1) > 1e-10)
      throw new RangeError('IQP state or energy arithmetic invalid');
    energies.push(E);
  }
  const groundExpectation = Math.min(...energies),
    logWeights = energies.map((E) => -beta * (E - groundExpectation));
  if (logWeights.some((v) => !Number.isFinite(v)))
    throw new RangeError('IQP Boltzmann exponent overflow');
  const weights = logWeights.map(Math.exp),
    Z = weights.reduce((s, w) => s + w, 0),
    probabilities = weights.map((w) => w / Z),
    lnZ = Math.log(Z);
  function evaluate(p: readonly number[]) {
    const energy = p.reduce((s, v, i) => s + v * energies[i]!, 0),
      entropy = p.reduce((s, v) => (v === 0 ? s : s - v * Math.log(v)), 0),
      freeEnergy = energy - entropy / beta;
    if (!Number.isFinite(freeEnergy))
      throw new RangeError('IQP Gibbs free energy outside finite domain');
    return { energy, entropy, freeEnergy };
  }
  const optimum = groundExpectation - lnZ / beta,
    optimal = evaluate(probabilities);
  if (!Number.isFinite(optimum)) throw new RangeError('IQP optimum outside finite domain');
  let candidate: null | { energy: number; entropy: number; freeEnergy: number; klExcess: number } =
    null;
  if (candidateProbabilities !== undefined) {
    if (
      !isArray(candidateProbabilities) ||
      candidateProbabilities.length !== D ||
      Array.from(candidateProbabilities).some((x) => !Number.isFinite(x) || x < 0) ||
      Math.abs(candidateProbabilities.reduce((s, v) => s + v, 0) - 1) > 1e-12
    )
      throw new RangeError('Invalid candidate probability distribution');
    const ev = evaluate(candidateProbabilities),
      kl = candidateProbabilities.reduce(
        (s, v, i) => (v === 0 ? s : s + v * (Math.log(v) - logWeights[i]! + lnZ)),
        0,
      );
    candidate = { ...ev, klExcess: Math.max(0, kl / beta) };
  }
  return {
    basisEnergies: energies,
    probabilities,
    optimalFreeEnergy: optimum,
    optimalEnergy: optimal.energy,
    optimalEntropy: optimal.entropy,
    underflowedStates: weights.filter((w) => w === 0).length,
    candidate,
    evidenceScope: 'finite-fixed-orthogonal-IQP-basis' as const,
  };
}

/** Budgeted alternating reference: optimize one single-use Pauli rotation
 * angle with the current classical distribution frozen, then update the
 * full optimal orthogonal-ensemble distribution. The three-point sinusoid
 * is exact in form; actual recomputation gates every accepted improvement.
 * Flat warm starts may remain stationary, and no global convergence is promised.
 */
export interface IqpGibbsCoordinate {
  readonly side: 'before' | 'after';
  readonly qubit: number;
  readonly axis: 'rx' | 'ry' | 'rz';
}
export function optimizeIqpGibbsCoordinates(r: {
  readonly initial: IqpOrthogonalGibbsRequest;
  readonly coordinates: readonly IqpGibbsCoordinate[];
  readonly maxSweeps: number;
  readonly maxEvaluations: number;
}) {
  const { initial, coordinates, maxSweeps, maxEvaluations } = r;
  if (
    !Number.isSafeInteger(maxSweeps) ||
    maxSweeps < 1 ||
    maxSweeps > 8 ||
    !Number.isSafeInteger(maxEvaluations) ||
    maxEvaluations < 1 ||
    maxEvaluations > 64 ||
    !isArray(coordinates) ||
    coordinates.length < 1 ||
    coordinates.length > 6 * initial.qubits ||
    !Number.isSafeInteger(initial.qubits) ||
    initial.qubits < 1 ||
    initial.qubits > 8 ||
    (2 ** initial.qubits) ** 2 * initial.qubits * maxEvaluations > 50_000_000
  )
    throw new RangeError('Invalid bounded IQP coordinate budget');
  const used = new Set<string>();
  for (const c of coordinates) {
    if (
      !['before', 'after'].includes(c.side) ||
      !['rx', 'ry', 'rz'].includes(c.axis) ||
      !Number.isSafeInteger(c.qubit) ||
      c.qubit < 0 ||
      c.qubit >= initial.qubits
    )
      throw new RangeError('Invalid IQP coordinate');
    const key = c.side + ':' + c.qubit + ':' + c.axis;
    if (used.has(key)) throw new RangeError('Duplicate IQP coordinate');
    used.add(key);
  }
  const { candidateProbabilities: _candidateProbabilities, ...basis } = initial;
  let config: IqpOrthogonalGibbsRequest = {
    ...basis,
    before: initial.before.map((q) => ({ ...q })),
    after: initial.after.map((q) => ({ ...q })),
  };
  const initialResult = optimizeIqpOrthogonalGibbs(config);
  let best = initialResult,
    evaluations = 1,
    accepted = 0;
  const history = [best.optimalFreeEnergy];
  const trace: Array<{
    sweep: number;
    coordinate: IqpGibbsCoordinate;
    accepted: boolean;
    freeEnergy: number;
  }> = [];
  let budgetExhausted = false;
  function replace(c: IqpGibbsCoordinate, value: number): IqpOrthogonalGibbsRequest {
    return {
      ...config,
      [c.side]: config[c.side].map((q, i) => (i === c.qubit ? { ...q, [c.axis]: value } : q)),
    };
  }
  for (let sweep = 0; sweep < maxSweeps; sweep++) {
    let changed = false;
    for (const coordinate of coordinates) {
      if (evaluations + 4 > maxEvaluations) {
        budgetExhausted = true;
        break;
      }
      const p = best.probabilities;
      const frozen = (a: number) => {
        evaluations++;
        return optimizeIqpOrthogonalGibbs({ ...replace(coordinate, a), candidateProbabilities: p })
          .candidate!.freeEnergy;
      };
      const f0 = frozen(0),
        f90 = frozen(Math.PI / 2),
        f180 = frozen(Math.PI);
      const c = 0.5 * f0 + 0.5 * f180,
        a = 0.5 * f0 - 0.5 * f180,
        b = f90 - c;
      if (!Number.isFinite(a) || !Number.isFinite(b))
        throw new RangeError('IQP coordinate fit outside finite domain');
      const theta = Math.atan2(b, a) + Math.PI,
        candidate = replace(coordinate, theta);
      const next = optimizeIqpOrthogonalGibbs({ ...candidate, candidateProbabilities: p });
      evaluations++;
      const tolerance = 1e-12 * Math.max(1, Math.abs(best.optimalFreeEnergy));
      const accept =
        next.optimalFreeEnergy < best.optimalFreeEnergy - tolerance &&
        next.candidate!.freeEnergy <= best.optimalFreeEnergy + tolerance;
      if (accept) {
        config = candidate;
        best = next;
        accepted++;
        changed = true;
        history.push(best.optimalFreeEnergy);
      }
      trace.push({ sweep, coordinate, accepted: accept, freeEnergy: best.optimalFreeEnergy });
    }
    if (budgetExhausted || !changed) break;
  }
  return {
    config,
    initialFreeEnergy: initialResult.optimalFreeEnergy,
    finalFreeEnergy: best.optimalFreeEnergy,
    probabilities: best.probabilities,
    history,
    evaluations,
    accepted,
    budgetExhausted,
    trace,
    evidenceScope: 'bounded-alternating-IQP-basis-and-distribution' as const,
  };
}
