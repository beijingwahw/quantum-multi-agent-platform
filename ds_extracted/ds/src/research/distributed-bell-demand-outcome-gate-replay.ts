import { verifyDistributedBellDemandSchedule } from './distributed-bell-demand-schedule-replay.js';
import { verifyStagedBellBufferOutcomes } from './staged-bell-buffer-outcome-audit-replay.js';
import {
  parseExactProbabilityFraction,
  serializeExactProbability,
  exactProbability,
  type ExactProbability,
} from './exact-probability.js';
import type {
  DistributedBellDemandOutcomeGateRequest,
  certifyDistributedBellDemandOutcomeGate,
} from './distributed-bell-demand-outcome-gate.js';
export type DistributedBellDemandOutcomeGateReport = ReturnType<
  typeof certifyDistributedBellDemandOutcomeGate
>;
/** Independently match consumed request IDs against the certified timing
 * table and recalculate exact threshold statistics by a common
 * denominator sum. The staged event/outcome audit remains the
 * explicit underlying conditional Bell-state model. */
export function verifyDistributedBellDemandOutcomeGate(
  input: DistributedBellDemandOutcomeGateRequest,
  claimed: DistributedBellDemandOutcomeGateReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    bits = r.maximumIntegerBits,
    threshold = parseExactProbabilityFraction(
      r.minimumConsumedPairFidelity.numerator,
      r.minimumConsumedPairFidelity.denominator,
      bits,
    );
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const independentWork = r.maximumIndependentOutcomeWorkPerChannel ?? 20000000;
  if (!Number.isSafeInteger(independentWork) || independentWork < 1 || independentWork > 20000000)
    throw new RangeError('Invalid independent channel outcome replay cap');
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    v = verifyDistributedBellDemandSchedule(r.timing, c.timingProof),
    timing = c.timingProof.certificate;
  if (!v.certificate || Object.is(timing, null))
    return mismatch('dependency timing proof withheld');
  const expected = new Map(
      r.timing.gates.flatMap((g, i) =>
        g.communicationQubit === null
          ? []
          : [[g.id, { channel: g.communicationQubit, timing: timing.timings[i]! }] as const],
      ),
    ),
    channels = new Set([...expected.values()].map((x) => x.channel)),
    seenChannels = new Set<string>(),
    seenGates = new Set<string>(),
    rows = [];
  let numerator = 0n,
    denominator = 1n,
    worst: ExactProbability | null = null;
  if (c.channelAuditProofs.length !== r.channelTraces.length)
    return mismatch('Original channel evidence population differs');
  for (const [channelIndex, entry] of r.channelTraces.entries()) {
    if (!channels.has(entry.communicationQubit) || seenChannels.has(entry.communicationQubit))
      return mismatch('duplicate or extraneous channel');
    seenChannels.add(entry.communicationQubit);
    const original = c.channelAuditProofs[channelIndex]!;
    if (original.communicationQubit !== entry.communicationQubit)
      return mismatch('Original channel audit identity differs');
    const audit = original.audit,
      independent = verifyStagedBellBufferOutcomes(entry.trace, audit, independentWork);
    if (
      !independent.certificate ||
      JSON.stringify(independent) !== JSON.stringify(original.independent) ||
      audit.replay.counters.unserved !== 0
    )
      return mismatch('Independent original channel outcome unavailable or unserved');
    const requests = entry.trace.replay.events.filter((e) => e.kind === 'consume');
    if (audit.consumed.length !== requests.length)
      return mismatch('consume event identity census differs');
    for (const [i, e] of requests.entries()) {
      const observed = audit.consumed[i]!,
        x = expected.get(e.requestId);
      if (
        !x ||
        seenGates.has(e.requestId) ||
        x.channel !== entry.communicationQubit ||
        x.timing.startAt !== e.tick ||
        observed.tick !== e.tick ||
        x.timing.pairId !== observed.id
      )
        return mismatch('consumption not bound to unique causal remote gate');
      const f = parseExactProbabilityFraction(
        observed.targetFidelity.numerator,
        observed.targetFidelity.denominator,
        bits,
      );
      numerator = numerator * f.q + f.p * denominator;
      denominator *= f.q;
      // Reduce the sum independently (not necessarily a probability).
      let a = numerator,
        b = denominator;
      while (b !== 0n) {
        [a, b] = [b, a % b];
      }
      numerator /= a;
      denominator /= a;
      if (numerator.toString(2).length > bits + 16 || denominator.toString(2).length > bits + 16)
        return mismatch('mean rational bound exceeded');
      if (worst === null || f.p * worst.q < worst.p * f.q) worst = f;
      rows.push({
        gateId: e.requestId,
        channel: x.channel,
        tick: e.tick,
        pairId: observed.id,
        modelTargetFidelity: serializeExactProbability(f),
        meetsThreshold: f.p * threshold.q >= threshold.p * f.q,
      });
      seenGates.add(e.requestId);
    }
  }
  if (seenChannels.size !== channels.size || seenGates.size !== expected.size)
    return mismatch('incomplete remote or channel coverage');
  rows.sort((a, b) => a.tick - b.tick || (a.gateId < b.gateId ? -1 : a.gateId > b.gateId ? 1 : 0));
  const min = worst ? serializeExactProbability(worst) : null,
    mean = rows.length
      ? serializeExactProbability(
          exactProbability(numerator, denominator * BigInt(rows.length), bits),
        )
      : null,
    pass = rows.every((x) => x.meetsThreshold);
  if (
    !Object.is(p.status, 'certified-distributed-Bell-demand-outcome-gate') ||
    !Object.is(p.scope, 'matched-distributed-demand-and-declared-Bell-outcome-audit') ||
    JSON.stringify([
      c.independentTimingReplay,
      c.consumedPairs,
      c.minimumModelFidelity,
      c.meanModelFidelity,
      c.allConsumedPairsMeetThreshold,
      c.minimumFidelityRequirement,
      c.fullNetworkSupplyHistoryEstablished,
      c.physicalFidelityMeasured,
      c.hardwareExecuted,
    ]) !==
      JSON.stringify([
        v,
        rows,
        min,
        mean,
        pass,
        serializeExactProbability(threshold),
        false,
        false,
        false,
      ])
  )
    return mismatch('consumed-pair threshold evidence differs');
  return {
    status: 'verified-distributed-Bell-demand-outcome-gate' as const,
    certificate: {
      consumedPairs: rows,
      minimumModelFidelity: min,
      meanModelFidelity: mean,
      allConsumedPairsMeetThreshold: pass,
      hardwareExecuted: false as const,
    },
  };
}
