import {
  replayStagedBellBuffer,
  type StagedBellBufferRequest,
} from './staged-bell-buffer-policy.js';
import {
  evaluateBellDiagonalDejmps,
  type BellDiagonalDejmpsRequest,
  type BellDiagonalProbability,
} from './bell-diagonal-dejmps.js';
import {
  exactProbability,
  parseExactProbabilityFraction,
  addExactProbability,
  serializeExactProbability,
  type ExactProbability,
} from './exact-probability.js';
type Dist = Extract<
  BellDiagonalDejmpsRequest['inputs'],
  { independence: 'independent' }
>['control'];
export interface StagedBellBufferOutcomeRequest {
  readonly replay: StagedBellBufferRequest;
  readonly independence: 'independent-raw-bell-pairs-and-memory-channels';
  readonly rawPairStates: ReadonlyArray<{ readonly id: string; readonly state: Dist }>;
  readonly retentionPerTick: BellDiagonalProbability;
  readonly maxStorageAgeTicks: number;
  readonly maxIntegerBits: number;
}
/** Compose event admission replay with ideal independent Bell-diagonal
 * outcome conditioning. Declared retention applies all the way to the
 * operation's completion tick. Each new output is the conditional state
 * given that recorded outcome. No physical fidelity measurement inferred.
 */
export function auditStagedBellBufferOutcomes(r: StagedBellBufferOutcomeRequest) {
  const tag: unknown = r.independence,
    bits = r.maxIntegerBits;
  if (
    tag !== 'independent-raw-bell-pairs-and-memory-channels' ||
    !Number.isSafeInteger(r.maxStorageAgeTicks) ||
    r.maxStorageAgeTicks < 0 ||
    r.maxStorageAgeTicks > 4096 ||
    !Number.isSafeInteger(bits) ||
    bits < 1 ||
    bits > 65536 ||
    r.rawPairStates.length > 20000
  )
    throw new RangeError('Invalid staged Bell outcome audit model');
  const replay = replayStagedBellBuffer(r.replay);
  if (replay.status !== 'replayed')
    return { status: 'incomplete-admission-replay' as const, replay, outcomes: null };
  const zero = exactProbability(0n, 1n, bits),
    one = exactProbability(1n, 1n, bits),
    quarter = exactProbability(1n, 4n, bits);
  const parse = (p: BellDiagonalProbability) =>
    parseExactProbabilityFraction(p.numerator, p.denominator, bits);
  const add = (a: ExactProbability, b: ExactProbability) => addExactProbability(a, b, bits);
  const mul = (a: ExactProbability, b: ExactProbability) =>
    exactProbability(a.p * b.p, a.q * b.q, bits);
  const complement = (x: ExactProbability) => exactProbability(x.q - x.p, x.q, bits);
  const retention = parse(r.retentionPerTick);
  function distribution(values: readonly BellDiagonalProbability[]): Dist {
    if (values.length !== 4) throw new RangeError('Invalid Bell-distribution shape');
    const xs = Array.from(values, parse),
      sum = xs.reduce(add, zero);
    if (sum.p !== sum.q) throw new RangeError('Unnormalized Bell state');
    return [
      serializeExactProbability(xs[0]!),
      serializeExactProbability(xs[1]!),
      serializeExactProbability(xs[2]!),
      serializeExactProbability(xs[3]!),
    ];
  }
  function power(n: number) {
    let out = one,
      base = retention;
    for (; n > 0; n = Math.floor(n / 2)) {
      if (n % 2 === 1) out = mul(out, base);
      if (n > 1) base = mul(base, base);
    }
    return out;
  }
  const raw = new Map<string, Dist>();
  for (const p of r.rawPairStates) {
    if (!p.id || raw.has(p.id))
      throw new RangeError('Invalid or duplicate raw Bell-state identity');
    raw.set(p.id, distribution(p.state));
  }
  const arrivals = new Map(
    r.replay.events.flatMap((e) =>
      e.kind === 'arrival' ? [[e.pair.id, e.pair.expiresAt] as const] : [],
    ),
  );
  if (arrivals.size !== raw.size || [...arrivals.keys()].some((id) => !raw.has(id)))
    throw new RangeError('Raw Bell states do not exactly match arrival population');
  const live = new Map<string, { state: Dist; created: number; expiresAt: number }>();
  function aged(id: string, tick: number) {
    const p = live.get(id);
    if (
      p === undefined ||
      !Number.isSafeInteger(tick - p.created) ||
      tick < p.created ||
      tick - p.created > r.maxStorageAgeTicks
    )
      throw new RangeError('Missing or over-age Bell state');
    const v = power(tick - p.created),
      padding = mul(quarter, complement(v));
    return distribution(
      p.state.map((x) => serializeExactProbability(add(mul(parse(x), v), padding))),
    );
  }
  const completionEvents = r.replay.events.filter((e) => e.kind === 'complete');
  let cursor = 0,
    likelihood = one;
  const outcomes: Array<{
      tick: number;
      lane: number;
      stage: 'background' | 'final';
      inputs: readonly string[];
      actualSuccess: boolean;
      conditionalSuccess: ReturnType<typeof serializeExactProbability>;
      outputId: string | null;
    }> = [],
    consumed: Array<{
      tick: number;
      id: string;
      state: Dist;
      targetFidelity: BellDiagonalProbability;
    }> = [];
  for (const record of replay.trace) {
    if (record.kind === 'arrival') {
      const id = record.pairIds[0]!;
      live.set(id, { state: raw.get(id)!, created: record.tick, expiresAt: arrivals.get(id)! });
    } else if (record.kind === 'consume') {
      const id = record.pairIds[0]!,
        state = aged(id, record.tick);
      consumed.push({ tick: record.tick, id, state, targetFidelity: state[0] });
      live.delete(id);
    } else if (
      ['background-success', 'background-failure', 'final-success', 'final-failure'].includes(
        record.kind,
      )
    ) {
      const e = completionEvents[cursor++],
        stage = record.kind.startsWith('background') ? 'background' : 'final',
        actualSuccess = record.kind.endsWith('-success');
      if (
        e?.tick !== record.tick ||
        e.lane !== record.lane ||
        e.success !== actualSuccess ||
        record.pairIds.length !== 2
      )
        throw new Error('Purification completion identity replay mismatch');
      const [a, b] = record.pairIds;
      const pa = live.get(a!),
        pb = live.get(b!);
      if (pa === undefined || pb === undefined)
        throw new Error('Missing active purification state');
      if (record.tick >= pa.expiresAt || record.tick >= pb.expiresAt)
        return {
          status: 'expiration-outcome-not-a-dejmps-sample' as const,
          replay,
          outcomes: null,
        };
      const result = evaluateBellDiagonalDejmps({
        inputs: {
          independence: 'independent',
          control: aged(a!, record.tick),
          target: aged(b!, record.tick),
        },
        maxIntegerBits: bits,
      });
      const success = parse(result.successProbability),
        observed = actualSuccess ? success : complement(success);
      if (observed.p === 0n)
        return {
          status: 'impossible-declared-purification-outcome' as const,
          replay,
          outcomes: null,
          impossible: {
            tick: record.tick,
            lane: e.lane,
            stage,
            inputs: record.pairIds,
            actualSuccess,
            conditionalSuccess: result.successProbability,
          },
        };
      likelihood = mul(likelihood, observed);
      live.delete(a!);
      live.delete(b!);
      const output = e.output;
      if (output !== undefined) {
        if (result.conditionalOutput === null)
          throw new Error('Successful purification missing output state');
        live.set(output.id, {
          state: distribution(result.conditionalOutput),
          created: record.tick,
          expiresAt: output.expiresAt,
        });
      }
      outcomes.push({
        tick: record.tick,
        lane: e.lane,
        stage,
        inputs: record.pairIds,
        actualSuccess,
        conditionalSuccess: result.successProbability,
        outputId: output?.id ?? null,
      });
    }
  }
  if (cursor !== completionEvents.length) throw new Error('Incomplete purification outcome replay');
  return {
    status: 'evaluated' as const,
    replay,
    outcomes,
    consumed,
    conditionalOutcomeLikelihood: serializeExactProbability(likelihood),
    scope: 'ideal-declared-bell-state-model-conditioned-on-arrivals-and-start-tickets' as const,
  };
}
