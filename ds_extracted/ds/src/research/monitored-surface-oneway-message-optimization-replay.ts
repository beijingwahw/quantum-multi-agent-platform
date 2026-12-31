import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import { verifyMonitoredSurfacePhaseParityProtocol } from './monitored-surface-phase-parity-protocol-replay.js';
import type {
  MonitoredSurfaceOnewayMessageOptimizationRequest,
  optimizeMonitoredSurfaceOnewayMessages,
} from './monitored-surface-oneway-message-optimization.js';
export type MonitoredSurfaceOnewayMessageOptimizationReport = ReturnType<
  typeof optimizeMonitoredSurfaceOnewayMessages
>;
/** Enumerate unlabeled blocks by anchoring the smallest unassigned word,
 * independently aggregate the verified full-record posterior table. */
export function verifyMonitoredSurfaceOnewayMessages(
  input: MonitoredSurfaceOnewayMessageOptimizationRequest,
  claimed: MonitoredSurfaceOnewayMessageOptimizationReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    model = r.model,
    alice = model.edges.flatMap((e, i) => (e.observer === 'alice' ? [i] : [])),
    n = alice.length,
    safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b;
  if (
    n > 3 ||
    !safe(r.maximumBits, 0, n) ||
    !safe(r.maximumPartitions, 1, 10000) ||
    !safe(r.maximumPartitionWork, 1, 10000000)
  )
    throw new RangeError('Invalid finite one-way message replay caps');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    A = boundedComplexRational(model.maxRationalBits),
    zero = A.f(0n),
    f = (x: { numerator: string; denominator: string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    cmp = (x: SignedRational, y: SignedRational) => x.n * y.d - y.n * x.d,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    full = verifyMonitoredSurfacePhaseParityProtocol(
      { ...model, aliceParityMasks: alice.map((i) => [i]) },
      c.fullRecordProof,
    ),
    base = c.fullRecordProof.certificate;
  if (
    !full.certificate ||
    Object.is(base, null) ||
    JSON.stringify(full) !== JSON.stringify(c.independentFullRecordReplay)
  )
    return mismatch('complete full-record posterior proof differs');
  const map = new Map(c.rows.map((x) => [x.mapping.join(','), x])),
    alphabet = 2 ** n,
    maximumGroups = 2 ** r.maximumBits;
  if (map.size !== c.rows.length || map.size > r.maximumPartitions)
    return mismatch('canonical one-way partition population differs');
  try {
    const observations = base.rows.map((x) => {
      const [b, a] = x.key.split(':').map(Number);
      return { b: b!, a: a!, mass: x.massByTarget.map(f) };
    });
    let count = 0;
    function* partitions(unused: number, blocks: number[][]): Generator<number[][]> {
      if (unused === 0) {
        yield blocks;
        return;
      }
      if (blocks.length === maximumGroups) return;
      const anchor = unused & -unused,
        rest = unused ^ anchor;
      for (let subset = rest; ; subset = (subset - 1) & rest) {
        const block = anchor | subset,
          words = Array.from({ length: alphabet }, (_, i) => i).filter(
            (i) => (block & (1 << i)) !== 0,
          );
        yield* partitions(unused ^ block, [...blocks, words]);
        if (subset === 0) break;
      }
    }
    const lex = (x: number[], y: number[]) => {
      for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i]! - y[i]!;
      return 0;
    };
    let best: { mapping: number[]; groups: number; success: SignedRational } | null = null;
    for (const blocks of partitions((1 << alphabet) - 1, [])) {
      if (
        ++count > r.maximumPartitions ||
        BigInt(count) * BigInt(observations.length) > BigInt(r.maximumPartitionWork)
      )
        return mismatch('complete partition replay cap exceeded');
      const mapping = Array<number>(alphabet).fill(-1);
      blocks.forEach((block, label) => {
        block.forEach((word) => {
          mapping[word] = label;
        });
      });
      const row = map.get(mapping.join(','));
      if (row?.groups !== blocks.length) return mismatch('missing canonical Alice word partition');
      const posterior = new Map<string, [SignedRational, SignedRational]>();
      for (const x of observations) {
        const key = x.b + ':' + mapping[x.a],
          cell = posterior.get(key) ?? [zero, zero];
        for (const t of [0, 1]) cell[t] = A.add(cell[t]!, x.mass[t]!);
        posterior.set(key, cell);
      }
      const success = [...posterior.values()].reduce(
        (sum, m) => A.add(sum, cmp(m[0], m[1]) >= 0n ? m[0] : m[1]),
        zero,
      );
      if (JSON.stringify(row.phaseSuccess) !== JSON.stringify(serializeSignedRational(success)))
        return mismatch('posterior success of declared word partition differs');
      if (
        !best ||
        cmp(success, best.success) > 0n ||
        (cmp(success, best.success) === 0n &&
          (blocks.length < best.groups ||
            (blocks.length === best.groups && lex(mapping, best.mapping) < 0)))
      )
        best = { mapping, groups: blocks.length, success };
    }
    if (
      !best ||
      count !== map.size ||
      JSON.stringify([
        p.status,
        p.scope,
        c.selectedAliceWordToMessage,
        c.selectedMessageCount,
        c.maximumPhaseSuccess,
        c.conditionalModelBellFidelity,
        c.completeDeterministicOneWayOptimalityEstablished,
        c.interactiveProtocolOptimalityEstablished,
        c.hardwareExecuted,
      ]) !==
        JSON.stringify([
          'certified-optimal-monitored-finite-oneway-message-protocol',
          'complete-finite-deterministic-one-way-monitored-phase-message-optimization',
          best.mapping,
          best.groups,
          serializeSignedRational(best.success),
          serializeSignedRational(A.mul(best.success, f(model.declaredSpinSuccess))),
          true,
          false,
          false,
        ])
    )
      return mismatch('complete finite one-way optimum or scope differs');
    return {
      status: 'verified-optimal-monitored-finite-oneway-message-protocol' as const,
      certificate: {
        selectedAliceWordToMessage: best.mapping,
        maximumPhaseSuccess: serializeSignedRational(best.success),
        conditionalModelBellFidelity: serializeSignedRational(
          A.mul(best.success, f(model.declaredSpinSuccess)),
        ),
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'monitored-oneway-replay-integer-budget-withheld' as const,
        certificate: null,
      };
    throw e;
  }
}
