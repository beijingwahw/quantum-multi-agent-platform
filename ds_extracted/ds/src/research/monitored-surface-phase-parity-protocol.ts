import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
export interface MonitoredSurfacePhaseParityProtocolRequest {
  readonly vertices: number;
  readonly pinnedBoundary: number;
  readonly targetBoundary: number;
  readonly edges: ReadonlyArray<{
    readonly from: number;
    readonly to: number;
    readonly observer: 'alice' | 'bob';
    readonly flipProbability: { readonly numerator: string; readonly denominator: string };
  }>;
  /** Each sent bit is XOR of explicitly indexed Alice observations. */
  readonly aliceParityMasks: ReadonlyArray<readonly number[]>;
  readonly declaredSpinSuccess: { readonly numerator: string; readonly denominator: string };
  readonly assumptions: 'uniform-pinned-spins-independent-bond-flips-independent-spin-phase';
  readonly maximumPopulation: number;
  readonly maxRationalBits: number;
}
/** Finite exact Bayesian phase-sign recovery for declared public graph and
 * one-way parity messages, inspired by Eq. (5),(7) of arXiv:2612.45418.
 * No arbitrary interactive protocol optimum or physical surface-code claim. */
export function certifyMonitoredSurfacePhaseParityProtocol(
  input: MonitoredSurfacePhaseParityProtocolRequest,
) {
  const r = structuredClone(input),
    n = r.vertices,
    m = r.edges.length,
    scope = 'exact-finite-monitored-bond-phase-one-way-parity-protocol' as const,
    safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b;
  if (
    !safe(n, 2, 16) ||
    !safe(r.pinnedBoundary, 0, n - 1) ||
    !safe(r.targetBoundary, 0, n - 1) ||
    r.pinnedBoundary === r.targetBoundary ||
    !safe(m, 1, 20) ||
    !safe(r.maximumPopulation, 1, 1000000) ||
    !Object.is(
      r.assumptions,
      'uniform-pinned-spins-independent-bond-flips-independent-spin-phase',
    ) ||
    r.aliceParityMasks.length > 16 ||
    r.edges.some(
      (e) =>
        !safe(e.from, 0, n - 1) ||
        !safe(e.to, 0, n - 1) ||
        e.from === e.to ||
        !['alice', 'bob'].includes(e.observer),
    ) ||
    r.aliceParityMasks.some(
      (mask) =>
        mask.length === 0 ||
        new Set(mask).size !== mask.length ||
        mask.some((i) => !safe(i, 0, m - 1) || r.edges[i]!.observer !== 'alice'),
    )
  )
    throw new RangeError('Invalid monitored phase parity protocol');
  const A = boundedComplexRational(r.maxRationalBits),
    zero = A.f(0n),
    one = A.f(1n),
    f = (x: { numerator: string; denominator: string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    cmp = (x: SignedRational, y: SignedRational) => x.n * y.d - y.n * x.d,
    spin = f(r.declaredSpinSuccess),
    flips = r.edges.map((e) => f(e.flipProbability));
  if (spin.n * 2n < spin.d || spin.n > spin.d || flips.some((x) => x.n < 0n || x.n > x.d))
    throw new RangeError('Invalid monitored bond or spin probability');
  const variableEdges = flips.flatMap((x, i) => (x.n > 0n && x.n < x.d ? [i] : [])),
    population = 2 ** (n - 1 + variableEdges.length);
  if (population > r.maximumPopulation)
    return { status: 'monitored-phase-population-withheld' as const, scope, certificate: null };
  try {
    const free = Array.from({ length: n }, (_, i) => i).filter((i) => i !== r.pinnedBoundary),
      prior = A.f(1n, 1n << BigInt(n - 1)),
      forced = flips.reduce((mask, x, i) => (x.n === x.d ? mask | (1 << i) : mask), 0),
      errors: Array<{ mask: number; mass: SignedRational }> = [];
    for (let k = 0; k < 2 ** variableEdges.length; k++) {
      let mask = forced,
        mass = one;
      for (const [j, i] of variableEdges.entries()) {
        const bit = ((k >> j) & 1) !== 0;
        if (bit) mask |= 1 << i;
        mass = A.mul(mass, bit ? flips[i]! : A.sub(one, flips[i]!));
      }
      errors.push({ mask, mass });
    }
    const cells = new Map<string, [SignedRational, SignedRational]>(),
      bob = r.edges.flatMap((e, i) => (e.observer === 'bob' ? [i] : []));
    for (let k = 0; k < 2 ** free.length; k++) {
      const spins = free.reduce((mask, i, j) => (((k >> j) & 1) !== 0 ? mask | (1 << i) : mask), 0),
        target = (spins >> r.targetBoundary) & 1,
        ideal = r.edges.reduce(
          (mask, e, i) =>
            (((spins >> e.from) ^ (spins >> e.to)) & 1) !== 0 ? mask | (1 << i) : mask,
          0,
        );
      for (const error of errors) {
        const observed = ideal ^ error.mask,
          bobReport = bob.reduce((mask, i, j) => mask | (((observed >> i) & 1) << j), 0),
          aliceReport = r.aliceParityMasks.reduce(
            (mask, edges, j) =>
              mask | (edges.reduce((bit, i) => bit ^ ((observed >> i) & 1), 0) << j),
            0,
          ),
          key = bobReport + ':' + aliceReport,
          mass = A.mul(prior, error.mass),
          row = cells.get(key) ?? [zero, zero];
        row[target] = A.add(row[target]!, mass);
        cells.set(key, row);
      }
    }
    let success = zero,
      total = zero;
    const rows = [...cells.entries()]
      .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
      .map(([key, mass]) => {
        const decision = cmp(mass[0], mass[1]) >= 0n ? 0 : 1;
        success = A.add(success, mass[decision]);
        total = A.add(total, A.add(mass[0], mass[1]));
        return { key, massByTarget: mass.map(serializeSignedRational), optimalTargetBit: decision };
      });
    if (cmp(total, one) !== 0n)
      throw new Error('Complete finite Bayesian observation population invariant');
    return {
      status: 'certified-monitored-phase-parity-protocol' as const,
      scope,
      certificate: {
        population,
        rows,
        communicationBits: r.aliceParityMasks.length,
        phaseSuccess: serializeSignedRational(success),
        declaredSpinSuccess: serializeSignedRational(spin),
        conditionalModelBellFidelity: serializeSignedRational(A.mul(spin, success)),
        optimalDecoderForDeclaredTranscriptEstablished: true as const,
        arbitraryCommunicationOptimalityEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'monitored-phase-integer-budget-withheld' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
