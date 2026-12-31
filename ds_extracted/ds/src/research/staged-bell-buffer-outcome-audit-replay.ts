import { verifyStagedBellBufferPolicy } from './staged-bell-buffer-policy-replay.js';
import { evaluateBellDiagonalDejmpsIndependently } from './bell-diagonal-dejmps-replay.js';
import type { BellDiagonalDejmpsRequest, BellDiagonalProbability } from './bell-diagonal-dejmps.js';
import {
  exactProbability,
  parseExactProbabilityFraction,
  addExactProbability,
  serializeExactProbability,
  type ExactProbability,
} from './exact-probability.js';
import type {
  StagedBellBufferOutcomeRequest,
  auditStagedBellBufferOutcomes,
} from './staged-bell-buffer-outcome-audit.js';
export type StagedBellBufferOutcomeReport = ReturnType<typeof auditStagedBellBufferOutcomes>;
type Dist = Extract<
  BellDiagonalDejmpsRequest['inputs'],
  { independence: 'independent' }
>['control'];
/** Independent event admission, retention and explicit Bell posterior
 * replay. Compute age visibility via a cumulative power table and
 * preserve exact conditional likelihood of the original outcomes. */
export function verifyStagedBellBufferOutcomes(
  r: StagedBellBufferOutcomeRequest,
  e: StagedBellBufferOutcomeReport,
  maxIndependentWork: number,
) {
  const mismatch = (reason: string) => ({
    status: 'proof-mismatch' as const,
    reason,
    certificate: null,
  });
  if (e.status !== 'evaluated') return { status: 'producer-withheld' as const, certificate: null };
  const budget = 'Independent staged outcome work exhausted';
  try {
    const bits = r.maxIntegerBits;
    if (
      !Object.is(r.independence, 'independent-raw-bell-pairs-and-memory-channels') ||
      !Number.isSafeInteger(r.maxStorageAgeTicks) ||
      r.maxStorageAgeTicks < 0 ||
      r.maxStorageAgeTicks > 4096 ||
      !Number.isSafeInteger(bits) ||
      bits < 1 ||
      bits > 65536 ||
      r.rawPairStates.length > 20000 ||
      !Number.isSafeInteger(maxIndependentWork) ||
      maxIndependentWork < 1 ||
      maxIndependentWork > 20000000
    )
      return mismatch('Invalid original staged Bell outcome bounds');
    const policy = verifyStagedBellBufferPolicy(r.replay, e.replay);
    if (!policy.certificate) return mismatch('Independent original staged Bell admission withheld');
    let work = 0;
    const charge = (n = 1) => {
      if (work + n > maxIndependentWork) throw new Error(budget);
      work += n;
    };
    const zero = exactProbability(0n, 1n, bits),
      one = exactProbability(1n, 1n, bits),
      quarter = exactProbability(1n, 4n, bits),
      parse = (x: BellDiagonalProbability) =>
        parseExactProbabilityFraction(x.numerator, x.denominator, bits),
      add = (a: ExactProbability, b: ExactProbability) => addExactProbability(a, b, bits),
      mul = (a: ExactProbability, b: ExactProbability) =>
        exactProbability(a.p * b.p, a.q * b.q, bits),
      complement = (x: ExactProbability) => exactProbability(x.q - x.p, x.q, bits);
    const norm = (state: readonly BellDiagonalProbability[]): Dist => {
      if (state.length !== 4) throw new Error('Original Bell state dimension differs');
      const values = Array.from(state, parse),
        sum = values.reduce(add, zero);
      if (sum.p !== sum.q) throw new Error('Original Bell state is not normalized');
      return [
        serializeExactProbability(values[0]!),
        serializeExactProbability(values[1]!),
        serializeExactProbability(values[2]!),
        serializeExactProbability(values[3]!),
      ];
    };
    const retention = parse(r.retentionPerTick),
      powers = [one],
      raw = new Map<string, Dist>();
    for (const x of r.rawPairStates) {
      charge(4);
      if (!x.id || raw.has(x.id)) return mismatch('Duplicate or invalid original raw pair');
      raw.set(x.id, norm(x.state));
    }
    const arrivals = new Map(
      r.replay.events.flatMap((x) =>
        x.kind === 'arrival' ? [[x.pair.id, x.pair.expiresAt] as const] : [],
      ),
    );
    if (arrivals.size !== raw.size || [...arrivals.keys()].some((x) => !raw.has(x)))
      return mismatch('Original raw Bell arrival population differs');
    const live = new Map<string, { state: Dist; created: number; expiresAt: number }>();
    const aged = (id: string, tick: number) => {
      const entry = live.get(id);
      if (
        !entry ||
        tick < entry.created ||
        tick >= entry.expiresAt ||
        tick - entry.created > r.maxStorageAgeTicks
      )
        throw new Error('Original Bell state missing, expired, or over age');
      const age = tick - entry.created;
      while (powers.length <= age) {
        charge();
        powers.push(mul(powers[powers.length - 1]!, retention));
      }
      charge(4);
      const v = powers[age]!,
        padding = mul(quarter, complement(v));
      return norm(
        entry.state.map((x) => serializeExactProbability(add(mul(parse(x), v), padding))),
      );
    };
    const completion = r.replay.events.filter((x) => x.kind === 'complete'),
      outcomes: typeof e.outcomes = [],
      consumed: typeof e.consumed = [];
    let cursor = 0,
      likelihood = one;
    for (const rec of e.replay.trace) {
      charge();
      if (rec.kind === 'arrival') {
        const id = rec.pairIds[0]!,
          state = raw.get(id),
          expiresAt = arrivals.get(id);
        if (!state || expiresAt === undefined) return mismatch('Original raw arrival missing');
        live.set(id, { state, created: rec.tick, expiresAt });
      } else if (rec.kind === 'consume') {
        const id = rec.pairIds[0]!,
          state = aged(id, rec.tick);
        consumed.push({ tick: rec.tick, id, state, targetFidelity: state[0] });
        live.delete(id);
      } else if (
        ['background-success', 'background-failure', 'final-success', 'final-failure'].includes(
          rec.kind,
        )
      ) {
        const event = completion[cursor++],
          stage = rec.kind.startsWith('background') ? 'background' : 'final',
          actualSuccess = rec.kind.endsWith('-success');
        if (
          event?.tick !== rec.tick ||
          event.lane !== rec.lane ||
          event.success !== actualSuccess ||
          rec.pairIds.length !== 2
        )
          return mismatch('Original purification completion trace differs');
        const [a, b] = rec.pairIds;
        charge(16);
        const result = evaluateBellDiagonalDejmpsIndependently({
          inputs: {
            independence: 'independent',
            control: aged(a!, rec.tick),
            target: aged(b!, rec.tick),
          },
          maxIntegerBits: bits,
        });
        const success = parse(result.successProbability),
          observed = actualSuccess ? success : complement(success);
        if (observed.p === 0n)
          return mismatch('Original evaluated trace claims impossible outcome');
        likelihood = mul(likelihood, observed);
        live.delete(a!);
        live.delete(b!);
        if (event.output) {
          if (!result.conditionalOutput)
            return mismatch('Successful original outcome missing posterior');
          live.set(event.output.id, {
            state: norm(result.conditionalOutput),
            created: rec.tick,
            expiresAt: event.output.expiresAt,
          });
        }
        outcomes.push({
          tick: rec.tick,
          lane: event.lane,
          stage,
          inputs: rec.pairIds,
          actualSuccess,
          conditionalSuccess: result.successProbability,
          outputId: event.output?.id ?? null,
        });
      }
    }
    if (
      cursor !== completion.length ||
      JSON.stringify(e.outcomes) !== JSON.stringify(outcomes) ||
      JSON.stringify(e.consumed) !== JSON.stringify(consumed) ||
      JSON.stringify(e.conditionalOutcomeLikelihood) !==
        JSON.stringify(serializeExactProbability(likelihood)) ||
      !Object.is(
        e.scope,
        'ideal-declared-bell-state-model-conditioned-on-arrivals-and-start-tickets',
      )
    )
      return mismatch(
        'Independent exact conditional likelihood, consumed states or scope mismatch',
      );
    return {
      status: 'verified-staged-bell-buffer-outcomes' as const,
      certificate: {
        conditionalOutcomeLikelihood: e.conditionalOutcomeLikelihood,
        consumed,
        independentWork: work,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    if (reason === budget)
      return { status: 'independent-staged-outcome-work-withheld' as const, certificate: null };
    return mismatch(reason);
  }
}
