/** Exact sum-product semantics on a declared acyclic binary factor graph. */
import { createHash } from 'node:crypto';
import {
  evaluateLossExclusivityFactor,
  type LossEnvelopeClass,
} from './loss-exclusivity-factor.js';
export type TreeBinaryVariable = { readonly id: string } & (
  | { readonly priorOne: number; readonly logPriorZero?: never; readonly logPriorOne?: never }
  | {
      readonly logPriorZero: number | null;
      readonly logPriorOne: number | null;
      readonly priorOne?: never;
    }
);
export type TreeBinaryFactor =
  | {
      readonly id: string;
      readonly kind: 'xor';
      readonly variables: readonly string[];
      readonly parity: 0 | 1;
    }
  | {
      readonly id: string;
      readonly kind: 'loss';
      readonly variables: readonly string[];
      readonly classes: readonly LossEnvelopeClass[];
    };
export interface TreeLossBeliefRequest {
  readonly contextId: string;
  readonly variables: readonly TreeBinaryVariable[];
  readonly factors: readonly TreeBinaryFactor[];
  readonly maxWork: number;
}
export interface TreeLossBeliefReport {
  readonly status:
    'conditioned' | 'cyclic-unsupported' | 'inconsistent-evidence' | 'budget-exceeded';
  readonly contextId: string;
  readonly modelDigest: string;
  readonly work: number;
  readonly marginals: ReadonlyArray<{
    readonly variableId: string;
    readonly probabilityOne: number;
    readonly logZero: number | null;
    readonly logOne: number | null;
  }> | null;
}
type Pair = readonly [number, number];
const NEG = -Infinity;
const neutral: Pair = [-Math.LN2, -Math.LN2],
  identity: Pair = [0, NEG];
function add(a: number, b: number): number {
  if (a === NEG) return b;
  if (b === NEG) return a;
  const m = Math.max(a, b);
  return m + Math.log1p(Math.exp(Math.min(a, b) - m));
}
function normalized(pair: Pair): Pair {
  const z = add(...pair);
  return z === NEG
    ? [NEG, NEG]
    : [
        pair[0] === NEG ? NEG : Math.min(0, pair[0] - z),
        pair[1] === NEG ? NEG : Math.min(0, pair[1] - z),
      ];
}
function product(a: Pair, b: Pair): Pair {
  return normalized([a[0] + b[0], a[1] + b[1]]);
}
function xor(a: Pair, b: Pair): Pair {
  return normalized([add(a[0] + b[0], a[1] + b[1]), add(a[0] + b[1], a[1] + b[0])]);
}
function impossible(a: Pair): boolean {
  return a[0] === NEG && a[1] === NEG;
}
function nullable(x: number): number | null {
  return x === NEG ? null : x;
}
class Stop extends Error {
  readonly status: 'inconsistent-evidence' | 'budget-exceeded';
  constructor(status: 'inconsistent-evidence' | 'budget-exceeded') {
    super(status);
    this.status = status;
  }
}
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
function validatedIds(values: readonly string[], label: string): string[] {
  const out = new Set<string>();
  for (const v of values) {
    if (typeof v !== 'string' || !v.trim() || out.has(v))
      throw new RangeError('Invalid or duplicate ' + label);
    out.add(v);
  }
  return [...out].sort(cmp);
}
/** BP is exact on a forest for the declared factors (numerical log-domain
 * evaluation). Upward and downward messages use separate extrinsic inputs;
 * forbidden support remains exact zero. Cycles are explicitly unsupported,
 * and these are per-variable marginals, never a joint logical posterior. */
export function evaluateTreeLossBeliefs(request: TreeLossBeliefRequest): TreeLossBeliefReport {
  const { contextId, maxWork } = request;
  if (
    typeof contextId !== 'string' ||
    !contextId.trim() ||
    request.variables.length > 8192 ||
    request.factors.length > 8192 ||
    !Number.isSafeInteger(maxWork) ||
    maxWork < 1 ||
    maxWork > 5_000_000
  )
    throw new RangeError('Invalid bounded tree belief model');
  const variableIds = validatedIds(
      request.variables.map((v) => v.id),
      'variable',
    ),
    factorIds = validatedIds(
      request.factors.map((f) => f.id),
      'factor',
    );
  const vars = new Map(request.variables.map((v) => [v.id, v])),
    factors = new Map(request.factors.map((f) => [f.id, f]));
  const adjacency = new Map<string, string[]>(),
    priors = new Map<string, Pair>(),
    defs = new Map<string, TreeBinaryFactor>();
  for (const id of variableIds) {
    const raw = vars.get(id)!;
    const p: unknown = raw.priorOne,
      a: unknown = raw.logPriorZero,
      b: unknown = raw.logPriorOne;
    let prior: Pair;
    if (p !== undefined) {
      if (
        a !== undefined ||
        b !== undefined ||
        typeof p !== 'number' ||
        !Number.isFinite(p) ||
        p < 0 ||
        p > 1
      )
        throw new RangeError('Invalid binary prior');
      prior = [p === 1 ? NEG : Math.log1p(-p), p === 0 ? NEG : Math.log(p)];
    } else {
      const parse = (v: unknown) => {
        if (v === null) return NEG;
        if (typeof v !== 'number' || !Number.isFinite(v) || v > 0)
          throw new RangeError('Invalid binary log prior');
        return v;
      };
      prior = normalized([parse(a), parse(b)]);
      if (impossible(prior)) throw new RangeError('Binary prior excludes both values');
    }
    adjacency.set('v:' + id, []);
    priors.set('v:' + id, prior);
  }
  let edges = 0,
    classMemberships = 0;
  for (const id of factorIds) {
    const factor = factors.get(id)!,
      members = validatedIds(factor.variables, 'factor variable');
    edges += members.length;
    if (edges > 100_000) throw new RangeError('Factor graph edge limit exceeded');
    if (members.some((v) => !vars.has(v))) throw new RangeError('Unknown factor graph variable');
    const kind: unknown = factor.kind;
    if (kind !== 'xor' && kind !== 'loss') throw new RangeError('Unknown binary factor kind');
    if (factor.kind === 'xor') {
      const parity: unknown = factor.parity;
      if (parity !== 0 && parity !== 1) throw new RangeError('Invalid XOR parity');
    } else {
      // Structural preflight only, bounded independently from inference work.
      if (
        factor.classes.length < 1 ||
        factor.classes.length > 4096 ||
        factor.classes.length * Math.max(1, members.length) > 1_000_000
      )
        throw new RangeError('Invalid bounded loss factor');
      validatedIds(
        factor.classes.map((c) => c.id),
        'loss class',
      );
      const declared = new Set(members),
        union = new Set<string>();
      let prior = NEG;
      for (const c of factor.classes) {
        const p: unknown = c.probability,
          l: unknown = c.logProbability;
        let log: number;
        if (p !== undefined) {
          if (l !== undefined || typeof p !== 'number' || !Number.isFinite(p) || p < 0 || p > 1)
            throw new RangeError('Invalid loss prior');
          log = p === 0 ? NEG : Math.log(p);
        } else {
          if (l !== null && (typeof l !== 'number' || !Number.isFinite(l) || l > 0))
            throw new RangeError('Invalid loss log prior');
          log = l ?? NEG;
        }
        prior = add(prior, log);
        classMemberships += c.mechanisms.length;
        if (classMemberships > 1_000_000) throw new RangeError('Loss membership limit exceeded');
        for (const v of validatedIds(c.mechanisms, 'loss class variable')) {
          if (!declared.has(v)) throw new RangeError('Unknown loss class variable');
          union.add(v);
        }
      }
      if (Math.abs(prior) > 1e-12 || union.size !== declared.size)
        throw new RangeError('Invalid loss prior normalization or coverage');
    }
    const key = 'f:' + id;
    adjacency.set(
      key,
      members.map((v) => 'v:' + v),
    );
    defs.set(key, { ...factor, variables: members });
    for (const v of members) adjacency.get('v:' + v)!.push(key);
  }
  const modelDigest = createHash('sha256')
    .update(
      JSON.stringify({
        contextId,
        variables: variableIds.map((id) => ({
          id,
          logPriorZero: nullable(priors.get('v:' + id)![0]),
          logPriorOne: nullable(priors.get('v:' + id)![1]),
        })),
        factors: factorIds.map((id) => {
          const f = defs.get('f:' + id)!;
          return f.kind === 'xor'
            ? { id: f.id, kind: f.kind, variables: f.variables, parity: f.parity }
            : {
                id: f.id,
                kind: f.kind,
                variables: f.variables,
                classes: [...f.classes]
                  .sort((a, b) => cmp(a.id, b.id))
                  .map((c) => ({
                    id: c.id,
                    mechanisms: [...c.mechanisms].sort(cmp),
                    prior:
                      c.probability !== undefined
                        ? { probability: c.probability }
                        : { logProbability: c.logProbability },
                  })),
              };
        }),
      }),
    )
    .digest('hex');
  let work = 0;
  const report = (
    status: TreeLossBeliefReport['status'],
    marginals: TreeLossBeliefReport['marginals'] = null,
  ): TreeLossBeliefReport => ({ status, contextId, modelDigest, work, marginals });
  const parent = new Map<string, string | null>(),
    order: string[] = [];
  for (const node of adjacency.keys()) {
    if (parent.has(node)) continue;
    parent.set(node, null);
    const stack = [node];
    while (stack.length) {
      const current = stack.pop()!;
      order.push(current);
      for (const next of adjacency.get(current)!) {
        if (next === parent.get(current)) continue;
        if (parent.has(next)) return report('cyclic-unsupported');
        parent.set(next, current);
        stack.push(next);
      }
    }
  }
  const messages = new Map<string, Map<string, Pair>>();
  function put(from: string, to: string, p: Pair): void {
    if (impossible(p)) throw new Stop('inconsistent-evidence');
    const out = messages.get(from) ?? new Map<string, Pair>();
    out.set(to, p);
    messages.set(from, out);
  }
  function reserve(amount: number): void {
    if (work + amount > maxWork) throw new Stop('budget-exceeded');
    work += amount;
  }
  function pairwise(
    input: readonly Pair[],
    base: Pair,
    combine: (a: Pair, b: Pair) => Pair,
  ): { full: Pair; extrinsic: Pair[] } {
    const prefix = [base],
      suffix = new Array<Pair>(input.length + 1);
    suffix[input.length] = combine === xor ? identity : [0, 0];
    for (const p of input) prefix.push(combine(prefix.at(-1)!, p));
    for (let i = input.length - 1; i >= 0; i--) suffix[i] = combine(input[i]!, suffix[i + 1]!);
    return {
      full: prefix.at(-1)!,
      extrinsic: input.map((_, i) => combine(prefix[i]!, suffix[i + 1]!)),
    };
  }
  const marginals = new Map<string, Pair>();
  function outputs(node: string, missing: string | null): Pair[] {
    const neighbors = adjacency.get(node)!;
    const input = neighbors.map((n) => (n === missing ? neutral : messages.get(n)!.get(node)!));
    const prior = priors.get(node);
    if (prior !== undefined) {
      reserve(Math.max(1, neighbors.length) * 4);
      const result = pairwise(input, prior, product);
      if (missing === null) {
        if (impossible(result.full)) throw new Stop('inconsistent-evidence');
        marginals.set(node, result.full);
      }
      return result.extrinsic;
    }
    const factor = defs.get(node)!;
    if (factor.kind === 'xor') {
      reserve(Math.max(1, neighbors.length) * 4);
      if (neighbors.length === 0 && factor.parity === 1) throw new Stop('inconsistent-evidence');
      return pairwise(input, identity, xor).extrinsic.map((p) =>
        factor.parity === 0 ? p : [p[1], p[0]],
      );
    }
    reserve(Math.max(1, neighbors.length) * factor.classes.length);
    const r = evaluateLossExclusivityFactor({
      contextId,
      flagId: factor.id,
      mechanisms: factor.variables,
      classes: factor.classes,
      incoming: factor.variables.map((mechanism, i) => ({
        mechanism,
        logZero: nullable(input[i]![0]),
        logOne: nullable(input[i]![1]),
      })),
    });
    if (missing === null && r.status === 'inconsistent-evidence')
      throw new Stop('inconsistent-evidence');
    return r.extrinsic.map((m) => [m.logProbabilityZero ?? NEG, m.logProbabilityOne ?? NEG]);
  }
  try {
    for (let i = order.length - 1; i >= 0; i--) {
      const node = order[i]!,
        p = parent.get(node);
      if (p === null || p === undefined) continue;
      const out = outputs(node, p);
      put(node, p, out[adjacency.get(node)!.indexOf(p)]!);
    }
    for (const node of order) {
      const out = outputs(node, null),
        neighbors = adjacency.get(node)!;
      for (let i = 0; i < neighbors.length; i++)
        if (parent.get(neighbors[i]!) === node) put(node, neighbors[i]!, out[i]!);
    }
  } catch (error) {
    if (error instanceof Stop) return report(error.status);
    throw error;
  }
  return report(
    'conditioned',
    variableIds.map((variableId) => {
      const p = marginals.get('v:' + variableId)!;
      return {
        variableId,
        probabilityOne: p[1] === NEG ? 0 : Math.exp(p[1]),
        logZero: nullable(p[0]),
        logOne: nullable(p[1]),
      };
    }),
  );
}
