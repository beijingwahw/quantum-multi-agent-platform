import {
  compileFixedIntervalConflictQubo,
  type FixedIntervalConflictQuboRequest,
} from './fixed-interval-conflict-qubo.js';
import { verifyFixedIntervalConflictQubo } from './fixed-interval-conflict-qubo-replay.js';
export interface FixedIntervalGuardedLogicalCompileRequest extends FixedIntervalConflictQuboRequest {
  readonly order: readonly number[];
  readonly maxReplayWork: number;
  readonly maxLogicalGates: number;
}
export type IntervalGuardedLogicalGate =
  | { readonly kind: 'h'; readonly target: number }
  | { readonly kind: 'cx'; readonly control: number; readonly target: number }
  | { readonly kind: 'rz'; readonly target: number; readonly anglePiDenominator: string };
/** For d zero-controls, P=2^-d prod-expanded sum of Z strings.
 * All X_target Z_subset strings commute. Conjugate X by H, traverse all
 * subsets in a cyclic reflected Gray code, apply Rz(pi/2^(d+1)) at each
 * parity, and restore the parity to empty. This is exactly guarded X at
 * beta=pi/4 in an ideal all-to-all H/CX/Rz logical gate family, no ancillas. */
export function compileFixedIntervalGuardedLogicalSweep(
  input: FixedIntervalGuardedLogicalCompileRequest,
) {
  const r = structuredClone(input),
    scope =
      'exact-ideal-all-to-all-guarded-X-gray-parity-logical-H-CX-Rz-not-native-hardware' as const;
  const common = { scope, quantumAdvantageClaimAllowed: false as const };
  if (
    !Number.isSafeInteger(r.maxLogicalGates) ||
    r.maxLogicalGates < 1 ||
    r.maxLogicalGates > 2_000_000
  )
    throw new RangeError('Invalid guarded logical gate cap');
  const q = compileFixedIntervalConflictQubo(r);
  if (q.certificate === null)
    return { ...common, status: 'qubo-compilation-withheld' as const, certificate: null };
  const n = q.certificate.variables.length;
  if (
    r.order.length !== n ||
    new Set(r.order).size !== n ||
    r.order.some((i) => !Number.isSafeInteger(i) || i < 0 || i >= n)
  )
    throw new RangeError('Invalid guarded logical sweep order');
  if (verifyFixedIntervalConflictQubo(r, q, r.maxReplayWork).status !== 'verified-exact')
    return { ...common, status: 'qubo-replay-withheld' as const, certificate: null };
  const neighbors = Array.from({ length: n }, () => [] as number[]);
  for (const e of q.certificate.conflicts) {
    neighbors[e.i]!.push(e.j);
    neighbors[e.j]!.push(e.i);
  }
  let h = 0n,
    cx = 0n,
    rz = 0n,
    uncancelledCx = 0n,
    maxControls = 0;
  for (const list of neighbors) {
    const d = list.length,
      subsets = 1n << BigInt(d);
    h += 2n;
    rz += subsets;
    cx += d ? subsets : 0n;
    uncancelledCx += BigInt(d) * subsets;
    maxControls = Math.max(maxControls, d);
  }
  const total = h + cx + rz;
  if (total > BigInt(r.maxLogicalGates))
    return {
      ...common,
      status: 'logical-gate-budget-exhausted' as const,
      certificate: null,
      requiredLogicalGates: total.toString(),
    };
  const segments = r.order.map((vertex) => {
    const controls = [...neighbors[vertex]!].sort((a, b) => a - b),
      d = controls.length,
      count = 2 ** d,
      anglePiDenominator = (1n << BigInt(d + 1)).toString();
    const gates: IntervalGuardedLogicalGate[] = [{ kind: 'h', target: vertex }];
    let previous = 0;
    for (let i = 0; i < count; i++) {
      const current = i ^ (i >> 1),
        change = previous ^ current;
      if (change !== 0)
        gates.push({ kind: 'cx', control: controls[31 - Math.clz32(change)]!, target: vertex });
      gates.push({ kind: 'rz', target: vertex, anglePiDenominator });
      previous = current;
    }
    if (previous !== 0)
      gates.push({ kind: 'cx', control: controls[31 - Math.clz32(previous)]!, target: vertex });
    gates.push({ kind: 'h', target: vertex });
    return { vertex, controls, gates };
  });
  if (segments.reduce((s, x) => s + x.gates.length, 0) !== Number(total))
    throw new Error('Guarded Gray logical gate count mismatch');
  return {
    ...common,
    status: 'compiled-exact' as const,
    certificate: {
      modelDigest: q.modelDigest,
      order: r.order,
      variables: n,
      segments,
      resources: {
        h: h.toString(),
        cx: cx.toString(),
        rz: rz.toString(),
        total: total.toString(),
        uncancelledParityCx: uncancelledCx.toString(),
        maxControls,
        ancillas: 0,
      },
    },
  };
}
