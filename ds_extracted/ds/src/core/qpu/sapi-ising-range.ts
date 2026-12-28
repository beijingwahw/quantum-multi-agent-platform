import { createHash } from 'node:crypto';
import {
  exactBinary64Units as units,
  roundExactBinary64Units,
} from '../../utils/exact-binary64.js';
import { BackendError } from '../../utils/errors.js';
import { encodeSapiQpIsing, type SapiQpEncodingRequest } from './sapi-qp-codec.js';
type Range = readonly [number, number];
export interface SapiIsingRangeRequest {
  readonly model: SapiQpEncodingRequest;
  readonly graphId: string;
  readonly linearRange: Range;
  readonly couplingRange: Range;
  readonly couplingSum:
    | { readonly kind: 'per-qubit'; readonly range: Range }
    | {
        readonly kind: 'per-group';
        readonly range: Range;
        readonly groups: ReadonlyArray<{
          readonly qubit: number;
          readonly neighbors: readonly number[];
        }>;
      };
  readonly minNonzeroMagnitude?: number;
  readonly maxDownscaleExponent: number;
}
const dense = (a: readonly unknown[], limit: number): boolean => {
  if (!Array.isArray(a) || a.length > limit) return false;
  for (let i = 0; i < a.length; i++) if (!Object.hasOwn(a, i)) return false;
  return true;
};
const key = (a: number, b: number) => (a < b ? a + ':' + b : b + ':' + a);
function validRange(r: Range) {
  if (
    !Array.isArray(r) ||
    Array.from(r).length !== 2 ||
    !Number.isFinite(r[0]) ||
    !Number.isFinite(r[1]) ||
    r[0] >= 0 ||
    r[1] <= 0
  )
    throw new BackendError('Invalid asymmetric solver coefficient range');
  return [units(r[0]), units(r[1])] as const;
}
/** D-Wave solver h/J and per-qubit/per-group signed coupling ranges.
 * Find the smallest power-of-two downscale exponent satisfying all declared
 * limits in exact binary64 integer arithmetic. Refuse underflow or rounding:
 * a certified logical ordering and strict chain margin must not be changed
 * by silent coefficient perturbation. This is not a calibration certificate. */
export function prepareExactSapiRange(r: SapiIsingRangeRequest) {
  const original = encodeSapiQpIsing(r.model);
  if (
    !['per-qubit', 'per-group'].includes(r.couplingSum.kind) ||
    r.graphId !== r.model.topology.graphId ||
    !Number.isSafeInteger(r.maxDownscaleExponent) ||
    r.maxDownscaleExponent < 0 ||
    r.maxDownscaleExponent > 1074 ||
    (r.minNonzeroMagnitude !== undefined &&
      (!Number.isFinite(r.minNonzeroMagnitude) || r.minNonzeroMagnitude < 0))
  )
    throw new BackendError('Invalid or unmatched SAPI range context');
  const hRange = validRange(r.linearRange),
    jRange = validRange(r.couplingRange),
    sumRange = validRange(r.couplingSum.range);
  const h = r.model.linear.map(units),
    j = r.model.quadratic.map((q) => units(q.coefficient));
  const sums = new Array<bigint>(h.length).fill(0n),
    physical = r.model.logicalToPhysical;
  const liveEdges = new Map<string, bigint>(),
    incidents = new Set<string>();
  for (const [k, e] of r.model.quadratic.entries()) {
    const v = j[k]!,
      a = physical[e.left]!,
      b = physical[e.right]!;
    sums[e.left]! += v;
    sums[e.right]! += v;
    liveEdges.set(key(a, b), v);
    if (v !== 0n) {
      incidents.add(a + ':' + b);
      incidents.add(b + ':' + a);
    }
  }
  let constrained: bigint[] = sums;
  if (r.couplingSum.kind === 'per-group') {
    if (!dense(r.couplingSum.groups, 131072))
      throw new BackendError('Invalid working-graph group manifest');
    const topologyEdges = new Set(r.model.topology.orderedCouplers.map((e) => key(...e)));
    const vertices = new Set(r.model.topology.orderedQubits),
      covered = new Set<string>();
    let incidences = 0;
    for (let i = 0; i < r.couplingSum.groups.length; i++)
      if (!Object.hasOwn(r.couplingSum.groups, i))
        throw new BackendError('Sparse coupling-group manifest');
    constrained = r.couplingSum.groups.map((g) => {
      if (!vertices.has(g.qubit) || !dense(g.neighbors, 65536))
        throw new BackendError('Invalid hardware coupling group');
      incidences += g.neighbors.length;
      if (incidences > 524288)
        throw new BackendError('Coupling-group incidence work bound exceeded');
      let sum = 0n;
      for (const b of g.neighbors) {
        const directed = g.qubit + ':' + b;
        if (!topologyEdges.has(key(g.qubit, b)) || covered.has(directed))
          throw new BackendError('Duplicate or unknown hardware coupling-group incidence');
        covered.add(directed);
        sum += liveEdges.get(key(g.qubit, b)) ?? 0n;
      }
      return sum;
    });
    for (const e of incidents)
      if (!covered.has(e))
        throw new BackendError('Hardware coupling-group manifest omits an active incidence');
  }
  const fits = (s: number) => {
    const scale = 1n << BigInt(s);
    const inRange = (v: bigint, a: readonly [bigint, bigint]) =>
      v >= a[0] * scale && v <= a[1] * scale;
    return (
      h.every((x) => inRange(x, hRange)) &&
      j.every((x) => inRange(x, jRange)) &&
      constrained.every((x) => inRange(x, sumRange))
    );
  };
  if (!fits(r.maxDownscaleExponent))
    throw new BackendError('Declared hardware ranges outside scale budget');
  let lo = 0,
    hi = r.maxDownscaleExponent;
  while (lo < hi) {
    const mid = lo + Math.floor((hi - lo) / 2);
    if (fits(mid)) hi = mid;
    else lo = mid + 1;
  }
  const factor = 1n << BigInt(lo),
    minimum = units(r.minNonzeroMagnitude ?? 0);
  const exact = (x: bigint) => {
    const v = roundExactBinary64Units(x, factor);
    if (v === null || units(v) * factor !== x)
      throw new BackendError('Range rescaling would round or erase a programmed coefficient');
    const a = units(v);
    if (a !== 0n && (a < 0n ? -a : a) < minimum)
      throw new BackendError('Rescaled coefficient below declared minimum magnitude');
    return v;
  };
  const model = {
    ...r.model,
    linear: h.map(exact),
    quadratic: r.model.quadratic.map((e, i) => ({ ...e, coefficient: exact(j[i]!) })),
  };
  const encoded = encodeSapiQpIsing(model);
  return {
    rangeDigest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
    topologyDigest: original.topologyDigest,
    downscaleExponent: lo,
    model,
    encoded,
    constrainedSignedSums: constrained.map((v) => ({
      numerator: v.toString(),
      denominator: factor.toString(),
      exponent2: -1074 as const,
    })),
    requestedAutoScale: false as const,
    scope: 'declared-coefficient-and-coupling-sum-range-exact-rescaling-not-calibration' as const,
  };
}
