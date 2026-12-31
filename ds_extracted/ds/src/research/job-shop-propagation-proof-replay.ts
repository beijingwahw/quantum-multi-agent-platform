import {
  propagateJobShopWindows,
  type JobShopOperation,
  type JobShopWindows,
} from '../core/job-shop-windows.js';
import type { JobShopResourcePropagation } from '../core/job-shop-resource-propagation.js';
export interface JobShopPropagationReplayRequest {
  readonly operations: readonly JobShopOperation[];
  readonly horizon: number;
  readonly claimed: JobShopResourcePropagation;
  readonly maxReplayWork: number;
}
const overlap = (start: number, duration: number, a: number, b: number) =>
  Math.max(0, Math.min(start + duration, b) - Math.max(start, a));
/** Independent replay of forced unary orders and the final energetic /
 * precedence proof. Sequential recomputation may prove infeasibility from
 * an earlier sound prefix; it never authenticates unexamined suffix edges. */
export function verifyJobShopPropagationProof(input: JobShopPropagationReplayRequest) {
  const r = structuredClone(input);
  if (
    r.operations.length > 64 ||
    !Number.isSafeInteger(r.horizon) ||
    r.horizon < 0 ||
    !Number.isSafeInteger(r.maxReplayWork) ||
    r.maxReplayWork < 1 ||
    r.maxReplayWork > 2000000 ||
    r.claimed.forcedOrders.length > 4096 ||
    r.claimed.operations.length !== r.operations.length
  )
    throw new RangeError('Invalid bounded job-shop propagation replay');
  const declaredStatus: unknown = r.claimed.status;
  if (
    declaredStatus !== 'infeasible' &&
    declaredStatus !== 'not-ruled-out' &&
    declaredStatus !== 'budget-exhausted'
  )
    throw new RangeError('Invalid reported propagation status');
  const ops = r.operations.map((o) => ({ ...o, after: [...new Set(o.after)] })),
    byId = new Map(ops.map((o) => [o.id, o]));
  const scope =
    'independent-sound-job-shop-forced-order-and-energetic-infeasibility-proof-replay' as const;
  let work = 0,
    replayed = 0;
  class Exhausted extends Error {}
  function windows(): JobShopWindows | 'cycle' {
    const charge = 1 + ops.length + ops.reduce((n, o) => n + o.after.length, 0);
    if (work + charge > r.maxReplayWork) throw new Exhausted();
    work += charge;
    try {
      return propagateJobShopWindows(ops, r.horizon);
    } catch (e) {
      if (e instanceof RangeError && e.message === 'Cyclic operation precedence') return 'cycle';
      throw e;
    }
  }
  const mismatch = (reason: string) => ({
    status: 'proof-mismatch' as const,
    scope,
    reason,
    certificate: null,
  });
  const prefix = () => ({
    status: 'verified-infeasible-by-sound-prefix' as const,
    scope,
    certificate: {
      replayedForcedOrders: replayed,
      work,
      remainingSuffixAuthenticated: false as const,
    },
  });
  try {
    for (const edge of r.claimed.forcedOrders) {
      const before = byId.get(edge.before),
        after = byId.get(edge.after);
      if (
        !before ||
        !after ||
        before === after ||
        before.resource !== after.resource ||
        after.after.includes(before.id) ||
        !Number.isSafeInteger(edge.forbiddenReverseEarliestFinish) ||
        !Number.isSafeInteger(edge.forbiddenReverseLatestStart) ||
        edge.forbiddenReverseEarliestFinish <= edge.forbiddenReverseLatestStart
      )
        return mismatch('invalid forced order evidence');
      const w = windows();
      if (w === 'cycle' || w.status === 'infeasible')
        return r.claimed.status === 'infeasible'
          ? prefix()
          : mismatch('sound prefix already infeasible');
      const first = w.windows.get(after.id)!.earliest + after.duration,
        last = w.windows.get(before.id)!.latest;
      if (
        first < edge.forbiddenReverseEarliestFinish ||
        last > edge.forbiddenReverseLatestStart ||
        first <= last
      )
        return mismatch('forbidden reverse is not implied by replayed windows');
      after.after.push(before.id);
      replayed++;
    }
    const normalized = (rows: readonly JobShopOperation[]) =>
      JSON.stringify(rows.map((o) => [o.id, o.resource, o.duration, [...new Set(o.after)].sort()]));
    if (normalized(ops) !== normalized(r.claimed.operations))
      return mismatch('claimed altered operations differ from replayed edges');
    const final = windows(),
      proof = r.claimed.proof;
    if (r.claimed.status === 'infeasible') {
      if (proof === null) return mismatch('missing infeasibility proof');
      if (final === 'cycle') {
        if (proof.kind !== 'forced-cycle') return prefix();
      } else if (final.status === 'infeasible') {
        if (
          proof.kind !== 'precedence-or-load' ||
          proof.lowerBound > final.lowerBound ||
          proof.lowerBound <= r.horizon
        )
          return prefix();
      } else if (proof.kind === 'overlapping-required-order') {
        if (proof.pair.length !== 2) return mismatch('invalid overlapping order pair');
        const a = byId.get(proof.pair[0]!),
          b = byId.get(proof.pair[1]!);
        if (!a || !b || a === b || a.resource !== b.resource)
          return mismatch('invalid overlapping order resource');
        const wa = final.windows.get(a.id)!,
          wb = final.windows.get(b.id)!;
        if (wa.earliest + a.duration <= wb.latest || wb.earliest + b.duration <= wa.latest)
          return mismatch('both unary orders not excluded');
      } else if (proof.kind === 'energetic-overload') {
        const [a, b] = proof.interval;
        if (
          !Number.isSafeInteger(a) ||
          !Number.isSafeInteger(b) ||
          a < 0 ||
          a >= b ||
          b > r.horizon
        )
          return mismatch('invalid energetic window');
        if (
          proof.contributions.length > ops.length ||
          !Number.isSafeInteger(proof.minimumRequiredWork)
        )
          return mismatch('invalid energetic contribution population');
        const contributions = new Map<string, number>();
        for (const c of proof.contributions) {
          const op = byId.get(c.id);
          if (
            op?.resource !== proof.resource ||
            contributions.has(c.id) ||
            !Number.isSafeInteger(c.work) ||
            c.work <= 0
          )
            return mismatch('invalid energetic contribution');
          const w = final.windows.get(op.id)!,
            actual = Math.min(
              overlap(w.earliest, op.duration, a, b),
              overlap(w.latest, op.duration, a, b),
            );
          if (c.work > actual)
            return mismatch('claimed energetic contribution exceeds forced minimum');
          contributions.set(c.id, c.work);
        }
        const sum = [...contributions.values()].reduce((n, x) => n + BigInt(x), 0n);
        if (sum !== BigInt(proof.minimumRequiredWork) || sum <= BigInt(b - a))
          return mismatch('energetic overload not certified');
      } else return mismatch('claimed infeasibility not implied');
      return {
        status: 'verified-infeasible-proof' as const,
        scope,
        certificate: {
          replayedForcedOrders: replayed,
          work,
          remainingSuffixAuthenticated: true as const,
        },
      };
    }

    if (proof !== null || final === 'cycle' || final.status === 'infeasible')
      return mismatch('non-infeasible claim contradicts replayed model');
    if (r.claimed.windows !== null) {
      if (r.claimed.windows.size !== ops.length) return mismatch('incomplete claimed windows');
      for (const [id, w] of r.claimed.windows) {
        const actual = final.windows.get(id);
        if (
          !actual ||
          !Number.isSafeInteger(w.earliest) ||
          !Number.isSafeInteger(w.latest) ||
          w.earliest > actual.earliest ||
          w.latest < actual.latest
        )
          return mismatch('claimed window excludes a replay-admissible start');
      }
    }
    return {
      status: 'verified-sound-preprocessing-only' as const,
      scope,
      certificate: { replayedForcedOrders: replayed, work, feasibilityCertified: false as const },
    };
  } catch (e) {
    if (e instanceof Exhausted)
      return { status: 'replay-work-exhausted' as const, scope, certificate: null };
    throw e;
  }
}
