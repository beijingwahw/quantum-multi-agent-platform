/** Independent causal and retiring-check verification of a one-round revocable decoder trace. */
import { createHash } from 'node:crypto';
export interface DecoderHardDecision {
  readonly variableId: string;
  readonly bit: 0 | 1;
}
export interface RevocableDecoderCheck {
  readonly id: string;
  /** Syndrome arrival round; retirement can be later if other variables remain free. */
  readonly round: number;
  readonly variableIds: readonly string[];
  readonly parity: 0 | 1;
}
interface TraceHeader {
  readonly tick: number;
  readonly modelDigest: string;
}
export type RevocableDecoderEvent = TraceHeader &
  (
    | {
        readonly kind: 'proposal';
        readonly fromRound: number;
        readonly toRound: number;
        readonly attempt: 'initial' | 'retry';
        readonly accepted: boolean;
        readonly decisions: readonly DecoderHardDecision[];
      }
    | {
        readonly kind: 'consume';
        readonly round: number;
        readonly consumerId: string;
        readonly decisionDigest: string;
      }
    | { readonly kind: 'seal' | 'abort' }
  );
export interface RevocableDecoderTraceRequest {
  readonly contextId: string;
  readonly modelDigest: string;
  /** Round numbers are 1-based. */
  readonly roundReadyTicks: readonly number[];
  readonly variables: readonly string[];
  readonly checks: readonly RevocableDecoderCheck[];
  readonly maxCoreRounds: number;
  readonly maxFeedbackLatencyTicks: number;
  readonly maxParityTerms: number;
  readonly events: readonly RevocableDecoderEvent[];
}
export interface RevocableDecoderTraceReport {
  readonly status: 'valid-complete' | 'valid-unsolved' | 'invalid';
  readonly reason: string;
  readonly committedThrough: number;
  readonly irrevocableThrough: number;
  readonly successfulRevisions: number;
  readonly parityTermsChecked: number;
  readonly maxConsumedLatencyTicks: number | null;
  readonly roundDigests: ReadonlyArray<{ readonly round: number; readonly digest: string }>;
}
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
function identifier(id: string, label: string): void {
  if (typeof id !== 'string' || !id.trim()) throw new RangeError('Invalid ' + label);
}
function unique(values: readonly string[], label: string): Set<string> {
  const result = new Set<string>();
  for (const v of values) {
    identifier(v, label);
    if (result.has(v)) throw new RangeError('Duplicate ' + label);
    result.add(v);
  }
  return result;
}
function safeTick(v: number): boolean {
  return Number.isSafeInteger(v) && v >= 0;
}
function goodBit(v: unknown): v is 0 | 1 {
  return v === 0 || v === 1;
}
/** Canonical identity of one declared round's hard decisions, not authentication. */
export function digestRevocableDecoderRound(
  contextId: string,
  modelDigest: string,
  round: number,
  decisions: readonly DecoderHardDecision[],
): string {
  identifier(contextId, 'context');
  identifier(modelDigest, 'model digest');
  if (!Number.isSafeInteger(round) || round < 1) throw new RangeError('Invalid round');
  unique(
    decisions.map((d) => d.variableId),
    'variable',
  );
  if (decisions.some((d) => !goodBit(d.bit))) throw new RangeError('Invalid decision bit');
  return createHash('sha256')
    .update(
      JSON.stringify({
        contextId,
        modelDigest,
        round,
        decisions: [...decisions]
          .sort((a, b) => cmp(a.variableId, b.variableId))
          .map((d) => ({ variableId: d.variableId, bit: d.bit })),
      }),
    )
    .digest('hex');
}
/** TimeLeap-inspired one-round revocation. A check only retires when all
 * its variables are frozen; its exact parity is independently recomputed.
 * An invalid initial proposal can reopen only the immediately preceding
 * committed round and retry once, never a causally consumed round. Only
 * irrevocable decisions may feed external adaptive operations. This is a
 * trace contract, not BP execution or a proof of correct physical decoding. */
export function verifyRevocableDecoderTrace(
  request: RevocableDecoderTraceRequest,
): RevocableDecoderTraceReport {
  const {
    contextId,
    modelDigest,
    roundReadyTicks,
    checks,
    events,
    maxCoreRounds,
    maxFeedbackLatencyTicks,
    maxParityTerms,
  } = request;
  identifier(contextId, 'context');
  identifier(modelDigest, 'model digest');
  const n = roundReadyTicks.length;
  if (
    n < 1 ||
    n > 4096 ||
    request.variables.length > 8192 ||
    checks.length > 8192 ||
    events.length > 32768 ||
    !Number.isSafeInteger(maxCoreRounds) ||
    maxCoreRounds < 1 ||
    maxCoreRounds > n ||
    !safeTick(maxFeedbackLatencyTicks) ||
    !Number.isSafeInteger(maxParityTerms) ||
    maxParityTerms < 1 ||
    maxParityTerms > 10_000_000 ||
    Array.from(roundReadyTicks).some(
      (v, i) => !safeTick(v) || (i > 0 && v < roundReadyTicks[i - 1]!),
    )
  )
    throw new RangeError('Invalid bounded decoder trace model');
  const variables = unique(request.variables, 'variable'),
    retire = new Map<string, number>();
  unique(
    checks.map((c) => c.id),
    'check',
  );
  if (checks.reduce((total, check) => total + check.variableIds.length, 0) > 1_000_000)
    throw new RangeError('Decoder check membership bound exceeded');
  for (const check of checks) {
    if (
      !Number.isSafeInteger(check.round) ||
      check.round < 1 ||
      check.round > n ||
      !goodBit(check.parity)
    )
      throw new RangeError('Invalid decoder check round/parity');
    for (const id of unique(check.variableIds, 'check variable')) {
      if (!variables.has(id)) throw new RangeError('Unknown check variable');
      retire.set(id, Math.max(retire.get(id) ?? 0, check.round));
    }
  }
  if (retire.size !== variables.size)
    throw new RangeError('Every variable must have a declared last check');
  const byRound: string[][] = Array.from({ length: n + 1 }, () => []);
  for (const [id, r] of retire) byRound[r]!.push(id);
  const retireChecks: RevocableDecoderCheck[][] = Array.from({ length: n + 1 }, () => []);
  for (const check of checks) {
    const r = check.variableIds.reduce((m, id) => Math.max(m, retire.get(id)!), check.round);
    retireChecks[r]!.push(check);
  }
  let committed = 0,
    sealed = false,
    aborted = false,
    revisions = 0,
    terms = 0,
    lastTick = 0,
    maxLatency: number | null = null;
  let pending: { toRound: number; retried: boolean } | null = null;
  const frozen = new Map<string, 0 | 1>(),
    roundDigest = new Map<number, string>(),
    consumers = new Set<string>();
  const irrevocable = () => (sealed ? committed : Math.max(0, committed - 1));
  const report = (
    status: RevocableDecoderTraceReport['status'],
    reason: string,
  ): RevocableDecoderTraceReport => ({
    status,
    reason,
    committedThrough: committed,
    irrevocableThrough: irrevocable(),
    successfulRevisions: revisions,
    parityTermsChecked: terms,
    maxConsumedLatencyTicks: maxLatency,
    roundDigests: [...roundDigest]
      .sort(([a], [b]) => a - b)
      .map(([round, digest]) => ({ round, digest })),
  });
  const invalid = (reason: string) => report('invalid', reason);
  for (const event of events) {
    if (aborted) return invalid('event-after-abort');
    if (event.modelDigest !== modelDigest || !safeTick(event.tick) || event.tick < lastTick)
      return invalid('identity-or-time');
    lastTick = event.tick;
    const kind: unknown = event.kind;
    if (typeof kind !== 'string' || !['proposal', 'consume', 'seal', 'abort'].includes(kind))
      return invalid('unknown-event');
    if (event.kind === 'proposal') {
      if (sealed) return invalid('proposal-after-seal');
      const attempt: unknown = event.attempt;
      const retry = attempt === 'retry';
      if (!retry && attempt !== 'initial') return invalid('invalid-attempt');
      if (
        retry
          ? !pending ||
            pending.retried ||
            committed === 0 ||
            event.fromRound !== committed ||
            event.toRound !== pending.toRound
          : pending !== null ||
            event.fromRound !== committed + 1 ||
            event.toRound - event.fromRound + 1 > maxCoreRounds
      )
        return invalid('invalid-proposal-range');
      if (
        !Number.isSafeInteger(event.fromRound) ||
        !Number.isSafeInteger(event.toRound) ||
        event.fromRound < 1 ||
        event.toRound < event.fromRound ||
        event.toRound > n ||
        event.tick < roundReadyTicks[event.toRound - 1]! ||
        typeof event.accepted !== 'boolean'
      )
        return invalid('unavailable-core');
      const expected = new Set<string>();
      for (let r = event.fromRound; r <= event.toRound; r++)
        for (const id of byRound[r]!) expected.add(id);
      if (event.decisions.length !== expected.size) return invalid('invalid-proposal-coverage');
      const proposed = new Map<string, 0 | 1>();
      for (const decision of event.decisions) {
        if (
          !expected.has(decision.variableId) ||
          proposed.has(decision.variableId) ||
          !goodBit(decision.bit)
        )
          return invalid('invalid-proposal-coverage');
        proposed.set(decision.variableId, decision.bit);
      }
      if (proposed.size !== expected.size) return invalid('invalid-proposal-coverage');
      let valid = true;
      // Prior retiring checks cannot depend on a variable reopened at this boundary.
      for (let r = event.fromRound; r <= event.toRound; r++)
        for (const check of retireChecks[r]!) {
          if (terms + Math.max(1, check.variableIds.length) > maxParityTerms)
            return invalid('audit-budget-exceeded');
          terms += Math.max(1, check.variableIds.length);
          let parity = 0;
          for (const id of check.variableIds) {
            const bit = proposed.get(id) ?? frozen.get(id);
            if (bit === undefined) return invalid('unfrozen-retiring-check');
            parity ^= bit;
          }
          if (parity !== check.parity) valid = false;
        }
      if (valid !== event.accepted) return invalid('retiring-check-disagrees-with-commit');
      if (!valid) {
        pending = { toRound: event.toRound, retried: retry };
        continue;
      }
      for (const [id, bit] of proposed) frozen.set(id, bit);
      for (let r = event.fromRound; r <= event.toRound; r++)
        roundDigest.set(
          r,
          digestRevocableDecoderRound(
            contextId,
            modelDigest,
            r,
            byRound[r]!.map((variableId) => ({ variableId, bit: frozen.get(variableId)! })),
          ),
        );
      committed = event.toRound;
      pending = null;
      if (retry) revisions++;
    } else if (event.kind === 'consume') {
      if (
        pending !== null ||
        !Number.isSafeInteger(event.round) ||
        event.round < 1 ||
        event.round > irrevocable()
      )
        return invalid('feedback-before-irrevocable');
      if (
        typeof event.consumerId !== 'string' ||
        !event.consumerId.trim() ||
        event.decisionDigest !== roundDigest.get(event.round)
      )
        return invalid('stale-feedback-digest');
      const key = JSON.stringify([event.consumerId, event.round]);
      if (consumers.has(key)) return invalid('duplicate-feedback');
      const latency = event.tick - roundReadyTicks[event.round - 1]!;
      if (latency > maxFeedbackLatencyTicks) return invalid('feedback-deadline');
      consumers.add(key);
      maxLatency = maxLatency === null ? latency : Math.max(maxLatency, latency);
    } else if (event.kind === 'seal') {
      if (sealed || pending !== null || committed !== n || frozen.size !== variables.size)
        return invalid('incomplete-final-seal');
      sealed = true;
    } else {
      if (sealed || pending === null) return invalid('unjustified-abort');
      aborted = true;
    }
  }
  if (aborted) return report('valid-unsolved', 'explicit-unsolved');
  if (!sealed) return invalid('incomplete-trace');
  return report('valid-complete', 'all-retiring-checks-and-feedback-verified');
}
