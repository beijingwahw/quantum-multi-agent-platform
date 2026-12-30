/** Sound unary-resource precedence and energetic-window preprocessing.
 * A non-ruled-out result is not a feasible schedule or an optimum. */
import {
  propagateJobShopWindows,
  type JobShopOperation,
  type JobShopStartWindow,
} from './job-shop-windows.js';
export interface JobShopForcedOrder {
  readonly before: string;
  readonly after: string;
  /** If after ran first its earliest finish would exceed before's latest start. */
  readonly forbiddenReverseEarliestFinish: number;
  readonly forbiddenReverseLatestStart: number;
}
export type JobShopResourceProof =
  | { readonly kind: 'precedence-or-load'; readonly lowerBound: number }
  | { readonly kind: 'forced-cycle' }
  | { readonly kind: 'overlapping-required-order'; readonly pair: readonly string[] }
  | {
      readonly kind: 'energetic-overload';
      readonly resource: string;
      readonly interval: readonly [number, number];
      readonly minimumRequiredWork: number;
      readonly contributions: ReadonlyArray<{ readonly id: string; readonly work: number }>;
    };
export interface JobShopResourcePropagation {
  readonly status: 'infeasible' | 'not-ruled-out' | 'budget-exhausted';
  readonly operations: readonly JobShopOperation[];
  readonly forcedOrders: readonly JobShopForcedOrder[];
  readonly windows: ReadonlyMap<string, JobShopStartWindow> | null;
  readonly proof: JobShopResourceProof | null;
  readonly work: number;
}
const overlap = (start: number, duration: number, a: number, b: number) =>
  Math.max(0, Math.min(start + duration, b) - Math.max(start, a));
export function propagateJobShopResourceOrders(
  initial: readonly JobShopOperation[],
  horizon: number,
  maxWork: number,
): JobShopResourcePropagation {
  if (initial.length > 64 || !Number.isSafeInteger(maxWork) || maxWork < 0 || maxWork > 10_000_000)
    throw new RangeError('Invalid bounded resource propagation work');
  const operations = initial.map((op) => ({ ...op, after: [...new Set(op.after)] }));
  const forcedOrders: JobShopForcedOrder[] = [];
  let work = 0,
    windows: ReadonlyMap<string, JobShopStartWindow> | null = null;
  const finish = (
    status: JobShopResourcePropagation['status'],
    proof: JobShopResourceProof | null = null,
  ): JobShopResourcePropagation => ({ status, operations, forcedOrders, windows, proof, work });
  const buckets = new Map<string, typeof operations>();
  for (const op of operations) {
    const group = buckets.get(op.resource) ?? [];
    group.push(op);
    buckets.set(op.resource, group);
  }
  for (;;) {
    let propagated;
    try {
      propagated = propagateJobShopWindows(operations, horizon);
    } catch (e) {
      if (
        forcedOrders.length > 0 &&
        e instanceof RangeError &&
        e.message === 'Cyclic operation precedence'
      )
        return finish('infeasible', { kind: 'forced-cycle' });
      throw e;
    }
    if (propagated.status === 'infeasible')
      return finish('infeasible', {
        kind: 'precedence-or-load',
        lowerBound: propagated.lowerBound,
      });
    windows = propagated.windows;
    let changed = false;
    for (const group of buckets.values()) {
      for (let i = 0; i < group.length; i++)
        for (let j = i + 1; j < group.length; j++) {
          if (work === maxWork) return finish('budget-exhausted');
          work++;
          const a = group[i]!,
            b = group[j]!,
            wa = windows.get(a.id)!,
            wb = windows.get(b.id)!;
          const noAB = wa.earliest + a.duration > wb.latest,
            noBA = wb.earliest + b.duration > wa.latest;
          if (noAB && noBA)
            return finish('infeasible', { kind: 'overlapping-required-order', pair: [a.id, b.id] });
          if (noAB && !a.after.includes(b.id)) {
            a.after.push(b.id);
            forcedOrders.push({
              before: b.id,
              after: a.id,
              forbiddenReverseEarliestFinish: wa.earliest + a.duration,
              forbiddenReverseLatestStart: wb.latest,
            });
            changed = true;
          } else if (noBA && !b.after.includes(a.id)) {
            b.after.push(a.id);
            forcedOrders.push({
              before: a.id,
              after: b.id,
              forbiddenReverseEarliestFinish: wb.earliest + b.duration,
              forbiddenReverseLatestStart: wa.latest,
            });
            changed = true;
          }
        }
    }
    if (changed) continue;
    // For an operation with start in [ES,LS], overlap with a fixed interval
    // is unimodal in start; its minimum is therefore attained at ES or LS.
    // Every resource must satisfy the total minimum <= interval length.
    for (const [resource, group] of buckets) {
      const endpoints = [
        ...new Set(
          group.flatMap((op) => {
            const w = windows!.get(op.id)!;
            return [w.earliest, w.latest, w.earliest + op.duration, w.latest + op.duration];
          }),
        ),
      ].sort((a, b) => a - b);
      for (let i = 0; i < endpoints.length; i++)
        for (let j = i + 1; j < endpoints.length; j++) {
          const a = endpoints[i]!,
            b = endpoints[j]!,
            contributions: Array<{ id: string; work: number }> = [];
          let required = 0;
          for (const op of group) {
            if (work === maxWork) return finish('budget-exhausted');
            work++;
            const w = windows.get(op.id)!;
            const m = Math.min(
              overlap(w.earliest, op.duration, a, b),
              overlap(w.latest, op.duration, a, b),
            );
            if (m > 0) {
              required += m;
              contributions.push({ id: op.id, work: m });
            }
          }
          if (required > b - a)
            return finish('infeasible', {
              kind: 'energetic-overload',
              resource,
              interval: [a, b],
              minimumRequiredWork: required,
              contributions,
            });
        }
    }
    return finish('not-ruled-out');
  }
}
