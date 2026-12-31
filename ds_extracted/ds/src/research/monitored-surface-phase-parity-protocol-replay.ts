import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import type {
  MonitoredSurfacePhaseParityProtocolRequest,
  certifyMonitoredSurfacePhaseParityProtocol,
} from './monitored-surface-phase-parity-protocol.js';
export type MonitoredSurfacePhaseParityProtocolReport = ReturnType<
  typeof certifyMonitoredSurfacePhaseParityProtocol
>;
/** Recursively enumerate actual observed bits conditional on each hidden
 * spin assignment, rather than combining ideal bit masks with an error census. */
export function verifyMonitoredSurfacePhaseParityProtocol(
  input: MonitoredSurfacePhaseParityProtocolRequest,
  claimed: MonitoredSurfacePhaseParityProtocolReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    n = r.vertices,
    m = r.edges.length,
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
    throw new RangeError('Invalid monitored parity replay');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    A = boundedComplexRational(r.maxRationalBits),
    zero = A.f(0n),
    one = A.f(1n),
    f = (x: { numerator: string; denominator: string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    cmp = (x: SignedRational, y: SignedRational) => x.n * y.d - y.n * x.d,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    spin = f(r.declaredSpinSuccess),
    q = r.edges.map((x) => f(x.flipProbability));
  if (spin.n * 2n < spin.d || spin.n > spin.d || q.some((x) => x.n < 0n || x.n > x.d))
    throw new RangeError('Invalid monitored bond or spin replay probability');
  const population = 2 ** (n - 1 + q.filter((x) => x.n !== 0n && x.n !== x.d).length);
  if (population > r.maximumPopulation)
    return mismatch('complete observation population exceeds cap');
  try {
    const cells = new Map<string, [SignedRational, SignedRational]>(),
      spins = Array<number>(n).fill(0),
      observed = Array<number>(m).fill(0),
      prior = A.f(1n, 1n << BigInt(n - 1));
    let count = 0;
    function observations(i: number, mass: SignedRational) {
      if (i === m) {
        count++;
        let bob = 0,
          position = 1,
          alice = 0;
        for (const [j, e] of r.edges.entries())
          if (e.observer === 'bob') {
            bob += observed[j]! * position;
            position *= 2;
          }
        for (const [j, mask] of r.aliceParityMasks.entries())
          alice += (mask.reduce((s, k) => s + observed[k]!, 0) % 2) * 2 ** j;
        const key = bob + ':' + alice,
          row = cells.get(key) ?? [zero, zero],
          target = spins[r.targetBoundary]!;
        row[target] = A.add(row[target]!, mass);
        cells.set(key, row);
        return;
      }
      const e = r.edges[i]!,
        ideal = (spins[e.from]! + spins[e.to]!) % 2;
      for (const bit of [0, 1]) {
        const weight = bit === ideal ? A.sub(one, q[i]!) : q[i]!;
        if (weight.n === 0n) continue;
        observed[i] = bit;
        observations(i + 1, A.mul(mass, weight));
      }
    }
    function hidden(i: number) {
      if (i === n) {
        observations(0, prior);
        return;
      }
      if (i === r.pinnedBoundary) {
        hidden(i + 1);
        return;
      }
      for (const bit of [0, 1]) {
        spins[i] = bit;
        hidden(i + 1);
      }
    }
    hidden(0);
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
    if (
      count !== population ||
      cmp(total, one) !== 0n ||
      JSON.stringify([
        p.status,
        p.scope,
        c.population,
        c.rows,
        c.communicationBits,
        c.phaseSuccess,
        c.declaredSpinSuccess,
        c.conditionalModelBellFidelity,
        c.optimalDecoderForDeclaredTranscriptEstablished,
        c.arbitraryCommunicationOptimalityEstablished,
        c.hardwareExecuted,
      ]) !==
        JSON.stringify([
          'certified-monitored-phase-parity-protocol',
          'exact-finite-monitored-bond-phase-one-way-parity-protocol',
          population,
          rows,
          r.aliceParityMasks.length,
          serializeSignedRational(success),
          serializeSignedRational(spin),
          serializeSignedRational(A.mul(spin, success)),
          true,
          false,
          false,
        ])
    )
      return mismatch('exact phase transcript or fidelity census differs');
    return {
      status: 'verified-monitored-phase-parity-protocol' as const,
      certificate: {
        phaseSuccess: serializeSignedRational(success),
        conditionalModelBellFidelity: serializeSignedRational(A.mul(spin, success)),
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'monitored-phase-replay-integer-budget-withheld' as const,
        certificate: null,
      };
    throw e;
  }
}
