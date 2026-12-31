import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import {
  certifyMonitoredSurfacePhaseParityProtocol,
  type MonitoredSurfacePhaseParityProtocolRequest,
} from './monitored-surface-phase-parity-protocol.js';
import { verifyMonitoredSurfacePhaseParityProtocol } from './monitored-surface-phase-parity-protocol-replay.js';
export interface MonitoredSurfaceOnewayMessageOptimizationRequest {
  readonly model: Omit<MonitoredSurfacePhaseParityProtocolRequest, 'aliceParityMasks'>;
  readonly maximumBits: number;
  readonly maximumPartitions: number;
  readonly maximumPartitionWork: number;
}
/** Exact complete deterministic one-way fixed-length transcript optimization
 * for a small Alice alphabet. Arbitrary functions are represented by unlabeled
 * partitions of the entire observed Alice word, not restricted to parity. */
export function optimizeMonitoredSurfaceOnewayMessages(
  input: MonitoredSurfaceOnewayMessageOptimizationRequest,
) {
  const r = structuredClone(input),
    model = r.model,
    alice = model.edges.flatMap((e, i) => (e.observer === 'alice' ? [i] : [])),
    n = alice.length,
    scope = 'complete-finite-deterministic-one-way-monitored-phase-message-optimization' as const,
    safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b;
  if (
    n > 3 ||
    !safe(r.maximumBits, 0, n) ||
    !safe(r.maximumPartitions, 1, 10000) ||
    !safe(r.maximumPartitionWork, 1, 10000000)
  )
    throw new RangeError('Invalid complete finite message optimization caps');
  const fullRequest = { ...model, aliceParityMasks: alice.map((i) => [i]) },
    full = certifyMonitoredSurfacePhaseParityProtocol(fullRequest),
    replay = verifyMonitoredSurfacePhaseParityProtocol(fullRequest, full);
  if (!full.certificate || !replay.certificate)
    return {
      status: 'monitored-oneway-full-record-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const A = boundedComplexRational(model.maxRationalBits),
    zero = A.f(0n),
    f = (x: { numerator: string; denominator: string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    cmp = (x: SignedRational, y: SignedRational) => x.n * y.d - y.n * x.d,
    alphabet = 2 ** n,
    groups = 2 ** r.maximumBits,
    observations = full.certificate.rows.map((x) => {
      const [b, a] = x.key.split(':').map(Number);
      return { bob: b!, alice: a!, mass: x.massByTarget.map(f) };
    });
  function* enumerate(partition: number[], count: number): Generator<number[]> {
    if (partition.length === alphabet) {
      yield partition;
      return;
    }
    for (let label = 0; label < Math.min(count + 1, groups); label++)
      yield* enumerate([...partition, label], Math.max(count, label + 1));
  }
  const rows = [];
  let best: { mapping: number[]; success: SignedRational; groups: number } | null = null;
  try {
    for (const mapping of enumerate([0], 1)) {
      if (
        rows.length === r.maximumPartitions ||
        BigInt(rows.length + 1) * BigInt(observations.length) > BigInt(r.maximumPartitionWork)
      )
        return {
          status: 'monitored-oneway-partition-work-withheld' as const,
          scope,
          certificate: null,
        };
      const cells = new Map<string, [SignedRational, SignedRational]>();
      for (const x of observations) {
        const key = x.bob + ':' + mapping[x.alice],
          mass = cells.get(key) ?? [zero, zero];
        mass[0] = A.add(mass[0], x.mass[0]!);
        mass[1] = A.add(mass[1], x.mass[1]!);
        cells.set(key, mass);
      }
      const success = [...cells.values()].reduce(
          (sum, m) => A.add(sum, cmp(m[0], m[1]) >= 0n ? m[0] : m[1]),
          zero,
        ),
        count = Math.max(...mapping) + 1;
      rows.push({ mapping, groups: count, phaseSuccess: serializeSignedRational(success) });
      if (
        !best ||
        cmp(success, best.success) > 0n ||
        (cmp(success, best.success) === 0n && count < best.groups)
      )
        best = { mapping, success, groups: count };
    }
    if (!best) throw new Error('Complete restricted growth partition invariant');
    return {
      status: 'certified-optimal-monitored-finite-oneway-message-protocol' as const,
      scope,
      certificate: {
        fullRecordProof: full,
        independentFullRecordReplay: replay,
        rows,
        selectedAliceWordToMessage: best.mapping,
        selectedMessageCount: best.groups,
        maximumPhaseSuccess: serializeSignedRational(best.success),
        conditionalModelBellFidelity: serializeSignedRational(
          A.mul(best.success, f(model.declaredSpinSuccess)),
        ),
        completeDeterministicOneWayOptimalityEstablished: true as const,
        interactiveProtocolOptimalityEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'monitored-oneway-integer-budget-withheld' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
