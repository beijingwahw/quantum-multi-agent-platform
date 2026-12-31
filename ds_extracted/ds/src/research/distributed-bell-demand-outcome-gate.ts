import {
  scheduleDistributedBellDemand,
  type DistributedBellDemandScheduleRequest,
} from './distributed-bell-demand-schedule.js';
import { verifyDistributedBellDemandSchedule } from './distributed-bell-demand-schedule-replay.js';
import {
  auditStagedBellBufferOutcomes,
  type StagedBellBufferOutcomeRequest,
} from './staged-bell-buffer-outcome-audit.js';
import {
  exactProbability,
  parseExactProbabilityFraction,
  serializeExactProbability,
  addExactProbability,
  type ExactProbability,
} from './exact-probability.js';
import type { BellDiagonalProbability } from './bell-diagonal-dejmps.js';
import { verifyStagedBellBufferOutcomes } from './staged-bell-buffer-outcome-audit-replay.js';
export interface DistributedBellDemandOutcomeGateRequest {
  readonly timing: DistributedBellDemandScheduleRequest;
  readonly channelTraces: ReadonlyArray<{
    readonly communicationQubit: string;
    readonly trace: StagedBellBufferOutcomeRequest;
  }>;
  readonly minimumConsumedPairFidelity: BellDiagonalProbability;
  readonly maximumIntegerBits: number;
  readonly maximumIndependentOutcomeWorkPerChannel?: number;
}
/** Bind dependency-driven remote timing to observed declared staged
 * buffer consume events and ideal conditional Bell-state fidelity.
 * This checks matched consumed pairs, not that every declared supply
 * window is the unique complete stochastic availability history. */
export function certifyDistributedBellDemandOutcomeGate(
  input: DistributedBellDemandOutcomeGateRequest,
) {
  const r = structuredClone(input),
    bits = r.maximumIntegerBits,
    scope = 'matched-distributed-demand-and-declared-Bell-outcome-audit' as const;
  const threshold = parseExactProbabilityFraction(
      r.minimumConsumedPairFidelity.numerator,
      r.minimumConsumedPairFidelity.denominator,
      bits,
    ),
    independentWork = r.maximumIndependentOutcomeWorkPerChannel ?? 20000000,
    timing = scheduleDistributedBellDemand(r.timing),
    v = verifyDistributedBellDemandSchedule(r.timing, timing);
  if (!Number.isSafeInteger(independentWork) || independentWork < 1 || independentWork > 20000000)
    throw new RangeError('Invalid independent channel outcome work cap');
  if (!timing.certificate || !v.certificate)
    return {
      status: 'distributed-Bell-outcome-timing-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const remotes = r.timing.gates.flatMap((g, i) =>
      g.communicationQubit === null
        ? []
        : [{ channel: g.communicationQubit, timing: timing.certificate.timings[i]! }],
    ),
    channels = new Set(remotes.map((x) => x.channel)),
    seen = new Set<string>(),
    rows = [],
    channelAuditProofs = [];
  if (r.channelTraces.length !== channels.size)
    throw new RangeError('Channel traces must exactly cover used communication qubits');
  const cmp = (a: ExactProbability, b: ExactProbability) => a.p * b.q - b.p * a.q;
  let worst: ExactProbability | null = null;
  for (const entry of r.channelTraces) {
    if (!channels.has(entry.communicationQubit) || seen.has(entry.communicationQubit))
      throw new RangeError('Unknown or duplicate channel trace');
    seen.add(entry.communicationQubit);
    const audit = auditStagedBellBufferOutcomes(entry.trace);
    if (audit.status !== 'evaluated')
      return {
        status: 'distributed-Bell-channel-outcome-withheld' as const,
        scope,
        certificate: null,
      };
    const independent = verifyStagedBellBufferOutcomes(entry.trace, audit, independentWork);
    if (!independent.certificate)
      return {
        status: 'distributed-Bell-independent-channel-outcome-withheld' as const,
        scope,
        certificate: null,
      };
    channelAuditProofs.push({ communicationQubit: entry.communicationQubit, audit, independent });
    const events = entry.trace.replay.events.filter((e) => e.kind === 'consume'),
      remote = remotes
        .filter((x) => x.channel === entry.communicationQubit)
        .sort((a, b) => a.timing.startAt - b.timing.startAt),
      consumed = audit.consumed;
    if (
      events.length !== remote.length ||
      consumed.length !== remote.length ||
      audit.replay.counters.unserved !== 0
    )
      return {
        status: 'distributed-Bell-consumption-census-mismatch' as const,
        scope,
        certificate: null,
      };
    for (const [i, x] of remote.entries()) {
      const t = x.timing,
        e = events[i]!,
        observed = consumed[i]!;
      if (
        e.requestId !== t.gateId ||
        e.tick !== t.startAt ||
        observed.tick !== t.startAt ||
        observed.id !== t.pairId
      )
        return {
          status: 'distributed-Bell-consumption-identity-mismatch' as const,
          scope,
          certificate: null,
        };
      const fidelity = parseExactProbabilityFraction(
        observed.targetFidelity.numerator,
        observed.targetFidelity.denominator,
        bits,
      );
      if (worst === null || cmp(fidelity, worst) < 0n) worst = fidelity;
      rows.push({
        gateId: t.gateId,
        channel: x.channel,
        tick: t.startAt,
        pairId: observed.id,
        modelTargetFidelity: serializeExactProbability(fidelity),
        meetsThreshold: cmp(fidelity, threshold) >= 0n,
      });
    }
  }
  // Compute mean in a probability domain without ever summing more than one.
  const count = rows.length;
  let mean = exactProbability(0n, 1n, bits);
  for (const row of rows) {
    const x = parseExactProbabilityFraction(
      row.modelTargetFidelity.numerator,
      row.modelTargetFidelity.denominator,
      bits,
    );
    mean = addExactProbability(mean, exactProbability(x.p, x.q * BigInt(count), bits), bits);
  }
  rows.sort((a, b) => a.tick - b.tick || (a.gateId < b.gateId ? -1 : a.gateId > b.gateId ? 1 : 0));
  return {
    status: 'certified-distributed-Bell-demand-outcome-gate' as const,
    scope,
    certificate: {
      timingProof: timing,
      independentTimingReplay: v,
      channelAuditProofs,
      consumedPairs: rows,
      minimumModelFidelity: worst ? serializeExactProbability(worst) : null,
      meanModelFidelity: count === 0 ? null : serializeExactProbability(mean),
      allConsumedPairsMeetThreshold: rows.every((x) => x.meetsThreshold),
      minimumFidelityRequirement: serializeExactProbability(threshold),
      fullNetworkSupplyHistoryEstablished: false as const,
      physicalFidelityMeasured: false as const,
      hardwareExecuted: false as const,
    },
  };
}
