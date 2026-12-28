import { createHash } from 'node:crypto';

export interface CommitArbitrationPolicy {
  readonly policyId: string;
  readonly modelDigest: string;
  readonly fastDecoderId: string;
  readonly slowDecoderId: string;
  /** A frozen policy choice, not evidence that the fast path is accurate. */
  readonly allowFastFallback: boolean;
  readonly deadlineBehavior: 'fail-closed' | 'allow-late-with-miss';
  readonly timingOrigin: string;
  readonly dependentActionEndpoint: string;
  readonly tickUnit: string;
  readonly deadlineTicks: number;
}
export interface CommitSyndromeRecord {
  readonly id: string;
  readonly readyTick: number;
  readonly contentDigest: string;
}
interface DecoderEstimate {
  readonly path: 'fast' | 'slow';
  readonly revision: number;
  readonly decoderId: string;
  readonly bit: 0 | 1;
  readonly syndromeDigest: string;
  readonly policyDigest: string;
}
export type CommitArbitrationEvent =
  | ({ readonly kind: 'estimate'; readonly tick: number } & DecoderEstimate)
  | {
      readonly kind: 'dispatch';
      readonly tick: number;
      readonly selectedEstimateDigest: string;
      readonly dispatchedBit: 0 | 1;
    }
  | { readonly kind: 'abort'; readonly tick: number };
export interface CommitArbitrationRequest {
  readonly executionId: string;
  readonly decisionId: string;
  readonly originTick: number;
  readonly policy: CommitArbitrationPolicy;
  readonly requiredRecords: readonly CommitSyndromeRecord[];
  readonly events: readonly CommitArbitrationEvent[];
}
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const id = (s: string) => typeof s === 'string' && s.trim().length > 0;
const tick = (v: number) => Number.isSafeInteger(v) && v >= 0;
const bit = (v: unknown): v is 0 | 1 => v === 0 || v === 1;

export function digestCommitArbitrationPolicy(p: CommitArbitrationPolicy): string {
  if (
    ![
      p.policyId,
      p.modelDigest,
      p.fastDecoderId,
      p.slowDecoderId,
      p.timingOrigin,
      p.dependentActionEndpoint,
      p.tickUnit,
    ].every(id) ||
    p.fastDecoderId === p.slowDecoderId ||
    typeof p.allowFastFallback !== 'boolean' ||
    !['fail-closed', 'allow-late-with-miss'].includes(p.deadlineBehavior) ||
    !tick(p.deadlineTicks)
  )
    throw new RangeError('Invalid commit arbitration policy');
  return hash({
    policyId: p.policyId,
    modelDigest: p.modelDigest,
    fastDecoderId: p.fastDecoderId,
    slowDecoderId: p.slowDecoderId,
    allowFastFallback: p.allowFastFallback,
    deadlineBehavior: p.deadlineBehavior,
    timingOrigin: p.timingOrigin,
    dependentActionEndpoint: p.dependentActionEndpoint,
    tickUnit: p.tickUnit,
    deadlineTicks: p.deadlineTicks,
  });
}
export function digestCommitSyndromeRecords(records: readonly CommitSyndromeRecord[]): string {
  if (
    records.length < 1 ||
    records.length > 4096 ||
    records.some((r) => !id(r.id) || !tick(r.readyTick) || !id(r.contentDigest)) ||
    new Set(records.map((r) => r.id)).size !== records.length
  )
    throw new RangeError('Invalid bounded commit syndrome records');
  return hash(
    [...records]
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
      .map((r) => ({ id: r.id, readyTick: r.readyTick, contentDigest: r.contentDigest })),
  );
}
export function digestCommitEstimate(
  executionId: string,
  decisionId: string,
  event: Extract<CommitArbitrationEvent, { kind: 'estimate' }>,
): string {
  if (
    !id(executionId) ||
    !id(decisionId) ||
    !tick(event.tick) ||
    !Number.isSafeInteger(event.revision) ||
    event.revision < 1 ||
    !id(event.decoderId) ||
    !bit(event.bit) ||
    !id(event.syndromeDigest) ||
    !id(event.policyDigest) ||
    !['fast', 'slow'].includes(event.path)
  )
    throw new RangeError('Invalid commit estimate');
  return hash({
    executionId,
    decisionId,
    tick: event.tick,
    path: event.path,
    revision: event.revision,
    decoderId: event.decoderId,
    bit: event.bit,
    syndromeDigest: event.syndromeDigest,
    policyDigest: event.policyDigest,
  });
}
/** Eq. S9/S10 do not follow from a fast decoder's nominal latency or from the
 * slow decoder's later opinion. Replay the frozen prefer-slow-at-dispatch policy
 * from arXiv:2612.40529v1 S2 C/D. No retroactive control edits after dispatch.
 * Same-tick causality follows explicit event order. This validates declared
 * records and branch selection, not measurement truth or decoder accuracy. */
export function verifyCommitArbitrationTrace(r: CommitArbitrationRequest) {
  const policyDigest = digestCommitArbitrationPolicy(r.policy);
  const syndromeDigest = digestCommitSyndromeRecords(r.requiredRecords);
  if (
    !id(r.executionId) ||
    !id(r.decisionId) ||
    !tick(r.originTick) ||
    !Number.isSafeInteger(r.originTick + r.policy.deadlineTicks) ||
    r.events.length > 16384
  )
    throw new RangeError('Invalid bounded commit arbitration trace');
  const deadlineTick = r.originTick + r.policy.deadlineTicks;
  const ready = Math.max(r.originTick, ...r.requiredRecords.map((v) => v.readyTick));
  type Estimate = { event: Extract<CommitArbitrationEvent, { kind: 'estimate' }>; digest: string };
  const latest = new Map<'fast' | 'slow', Estimate>();
  let lastTick = r.originTick;
  let terminal:
    { kind: 'dispatch'; tick: number; chosen: Estimate } | { kind: 'abort'; tick: number } | null =
    null;
  let estimateCount = 0,
    revisions = 0,
    postCommitEstimates = 0,
    postCommitDisagreements = 0;
  for (const e of r.events) {
    if (!tick(e.tick) || e.tick < lastTick) throw new RangeError('Noncausal commit event time');
    lastTick = e.tick;
    if (e.kind === 'estimate') {
      const actualDigest = digestCommitEstimate(r.executionId, r.decisionId, e);
      const expectedDecoder = e.path === 'fast' ? r.policy.fastDecoderId : r.policy.slowDecoderId;
      const prior = latest.get(e.path);
      if (
        e.decoderId !== expectedDecoder ||
        e.syndromeDigest !== syndromeDigest ||
        e.policyDigest !== policyDigest ||
        e.tick < ready ||
        e.revision !== (prior?.event.revision ?? 0) + 1
      )
        throw new RangeError('Estimate identity, syndrome causality or revision mismatch');
      if (prior) revisions++;
      latest.set(e.path, { event: e, digest: actualDigest });
      estimateCount++;
      if (terminal?.kind === 'dispatch') {
        postCommitEstimates++;
        if (e.bit !== terminal.chosen.event.bit) postCommitDisagreements++;
      }
      continue;
    }
    if (terminal) throw new RangeError('Commit point already terminal; no second physical action');
    if (e.kind === 'abort') {
      terminal = { kind: 'abort', tick: e.tick };
      continue;
    }
    const kind: unknown = e.kind;
    if (kind !== 'dispatch') throw new RangeError('Unknown commit event');
    const chosen =
      latest.get('slow') ?? (r.policy.allowFastFallback ? latest.get('fast') : undefined);
    if (
      !chosen ||
      e.tick < ready ||
      e.selectedEstimateDigest !== chosen.digest ||
      e.dispatchedBit !== chosen.event.bit
    )
      throw new RangeError(
        'Dispatch does not match the causally available frozen selection policy',
      );
    if (r.policy.deadlineBehavior === 'fail-closed' && e.tick > deadlineTick)
      throw new RangeError('Late physical action forbidden by fail-closed deadline');
    terminal = { kind: 'dispatch', tick: e.tick, chosen };
  }
  const selected = terminal?.kind === 'dispatch' ? terminal.chosen : null;
  const actionTick = terminal?.kind === 'dispatch' ? terminal.tick : null;
  const deadlineMiss = actionTick === null || actionTick > deadlineTick;
  const status =
    terminal?.kind === 'abort'
      ? ('aborted' as const)
      : actionTick === null
        ? ('unresolved' as const)
        : deadlineMiss
          ? ('committed-late' as const)
          : ('committed-on-time' as const);
  return {
    executionId: r.executionId,
    decisionId: r.decisionId,
    policyDigest,
    syndromeDigest,
    traceDigest: hash({
      executionId: r.executionId,
      decisionId: r.decisionId,
      originTick: r.originTick,
      policyDigest,
      syndromeDigest,
      events: r.events,
    }),
    status,
    deadlineTick,
    deadlineMiss,
    timing: { startTick: r.originTick, actionTick },
    selectedPath: selected?.event.path ?? null,
    selectedBit: selected?.event.bit ?? null,
    selectedEstimateDigest: selected?.digest ?? null,
    latencyTicks: actionTick === null ? null : actionTick - r.originTick,
    estimateCount,
    revisions,
    postCommitEstimates,
    postCommitDisagreements,
    scope: 'causal-frozen-arbitration-trace-not-decoder-accuracy' as const,
  };
}
