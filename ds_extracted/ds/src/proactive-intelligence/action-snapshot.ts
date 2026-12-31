/** Plain-data snapshot for admitted and observed actions. Functions and
 * explicitly opaque host objects are capabilities, not clonable data.
 * No mutable array or plain-record alias is used for policy or dispatch. */
import { ConfigurationError } from '../utils/errors.js';
import type { Action, ActionExecution } from './types.js';
export function copyActionData(value: unknown): unknown {
  const seen = new WeakMap<object, object>();
  let nodes = 0;
  function copy(v: unknown, depth: number): unknown {
    if (v === null || typeof v !== 'object') return v;
    const existing = seen.get(v);
    if (existing !== undefined) return existing;
    if (depth > 64 || ++nodes > 100000)
      throw new ConfigurationError('Action snapshot exceeds bounded plain-data depth or size');
    if (v instanceof Date) return new Date(v.getTime());
    if (v instanceof RegExp) return new RegExp(v.source, v.flags);
    if (Array.isArray(v)) {
      if (v.length > 100000 - nodes)
        throw new ConfigurationError('Action snapshot array exceeds size budget');
      nodes += v.length;
      const result: unknown[] = new Array(v.length);
      seen.set(v, result);
      for (let i = 0; i < v.length; i++) if (Object.hasOwn(v, i)) result[i] = copy(v[i], depth + 1);
      return result;
    }
    const proto: unknown = Object.getPrototypeOf(v);
    if (proto !== Object.prototype && proto !== null) return v;
    const result = Object.create(proto === null ? null : Object.prototype) as Record<
      string,
      unknown
    >;
    seen.set(v, result);
    const entries = Object.entries(v);
    if (entries.length > 100000 - nodes)
      throw new ConfigurationError('Action snapshot record exceeds size budget');
    nodes += entries.length;
    for (const [key, item] of entries)
      Object.defineProperty(result, key, {
        value: copy(item, depth + 1),
        enumerable: true,
        writable: true,
        configurable: true,
      });
    return result;
  }
  return copy(value, 0);
}
export function snapshotAction(a: Action): Action {
  const proto: unknown = Object.getPrototypeOf(a.parameters);
  const data =
    proto === null || proto === Object.prototype
      ? a.parameters
      : Object.fromEntries(Object.entries(a.parameters));
  return {
    ...a,
    parameters: copyActionData(data) as Record<string, unknown>,
    ...(a.retryPolicy === undefined ? {} : { retryPolicy: { ...a.retryPolicy } }),
  };
}
function snapshotError(e: Error) {
  return Object.create(
    Object.getPrototypeOf(e) as object | null,
    Object.getOwnPropertyDescriptors(e),
  ) as Error;
}
export function snapshotResult(value: unknown): unknown {
  try {
    return copyActionData(value);
  } catch {
    return { snapshotUnavailable: true };
  }
}
export function snapshotExecution(e: ActionExecution): ActionExecution {
  const result = snapshotResult(e.result);
  return {
    ...e,
    action: snapshotAction(e.action),
    startTime: new Date(e.startTime.getTime()),
    ...(e.endTime === undefined ? {} : { endTime: new Date(e.endTime.getTime()) }),
    ...(e.error === undefined ? {} : { error: snapshotError(e.error) }),
    ...(Object.hasOwn(e, 'result') ? { result } : {}),
  };
}
