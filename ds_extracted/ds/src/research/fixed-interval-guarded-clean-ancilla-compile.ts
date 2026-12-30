import {
  compileFixedIntervalConflictQubo,
  type FixedIntervalConflictQuboRequest,
} from './fixed-interval-conflict-qubo.js';
import { verifyFixedIntervalConflictQubo } from './fixed-interval-conflict-qubo-replay.js';
export interface FixedIntervalGuardedCleanAncillaCompileRequest extends FixedIntervalConflictQuboRequest {
  readonly order: readonly number[];
  readonly maxReplayWork: number;
  readonly maxLogicalGates: number;
  readonly maxCleanAncillas: number;
}
export type IntervalGuardedAncillaGate =
  | { readonly kind: 'h' | 'x'; readonly target: number }
  | { readonly kind: 'cx'; readonly control: number; readonly target: number }
  | {
      readonly kind: 'ccx';
      readonly first: number;
      readonly second: number;
      readonly target: number;
    }
  | {
      readonly kind: 'rz';
      readonly target: number;
      readonly anglePiNumerator: 1 | -1;
      readonly anglePiDenominator: 2 | 4;
    };
/** Compute the all-zero neighbor condition into a clean conjunction chain,
 * apply an exact controlled Rx(pi/2), and reverse the entire conjunction.
 * The controlled rotation uses two CX and opposite Rz(pi/4) phases between
 * H basis changes. Clean ancillas are reused across sequential segments. */
export function compileFixedIntervalGuardedCleanAncillaSweep(
  input: FixedIntervalGuardedCleanAncillaCompileRequest,
) {
  const r = structuredClone(input),
    scope =
      'exact-ideal-clean-ancilla-guarded-X-Toffoli-chain-logical-circuit-not-hardware' as const;
  const common = { scope, quantumAdvantageClaimAllowed: false as const };
  if (
    !Number.isSafeInteger(r.maxLogicalGates) ||
    r.maxLogicalGates < 1 ||
    r.maxLogicalGates > 2_000_000 ||
    !Number.isSafeInteger(r.maxCleanAncillas) ||
    r.maxCleanAncillas < 0 ||
    r.maxCleanAncillas > 2048
  )
    throw new RangeError('Invalid guarded clean ancilla budget');
  const q = compileFixedIntervalConflictQubo(r);
  if (q.certificate === null)
    return { ...common, status: 'qubo-compilation-withheld' as const, certificate: null };
  const n = q.certificate.variables.length;
  if (
    r.order.length !== n ||
    new Set(r.order).size !== n ||
    r.order.some((i) => !Number.isSafeInteger(i) || i < 0 || i >= n)
  )
    throw new RangeError('Invalid guarded ancilla sweep order');
  if (verifyFixedIntervalConflictQubo(r, q, r.maxReplayWork).status !== 'verified-exact')
    return { ...common, status: 'qubo-replay-withheld' as const, certificate: null };
  const neighbors = Array.from({ length: n }, () => [] as number[]);
  for (const e of q.certificate.conflicts) {
    neighbors[e.i]!.push(e.j);
    neighbors[e.j]!.push(e.i);
  }
  let ancillas = 0,
    h = 0,
    x = 0,
    cx = 0,
    ccx = 0,
    quarterRz = 0,
    halfRz = 0;
  for (const list of neighbors) {
    const d = list.length;
    h += 2;
    if (d === 0) {
      halfRz++;
      continue;
    }
    x += 2 * d;
    cx += 2;
    quarterRz += 2;
    ccx += 2 * Math.max(0, d - 1);
    ancillas = Math.max(ancillas, d - 1);
  }
  const total = h + x + cx + ccx + quarterRz + halfRz;
  if (ancillas > r.maxCleanAncillas)
    return {
      ...common,
      status: 'clean-ancilla-budget-exhausted' as const,
      certificate: null,
      requiredCleanAncillas: ancillas,
    };
  if (total > r.maxLogicalGates)
    return {
      ...common,
      status: 'logical-gate-budget-exhausted' as const,
      certificate: null,
      requiredLogicalGates: total,
    };
  const segments = r.order.map((vertex) => {
    const controls = [...neighbors[vertex]!].sort((a, b) => a - b),
      d = controls.length,
      gates: IntervalGuardedAncillaGate[] = [];
    if (d === 0)
      gates.push(
        { kind: 'h', target: vertex },
        { kind: 'rz', target: vertex, anglePiNumerator: 1, anglePiDenominator: 2 },
        { kind: 'h', target: vertex },
      );
    else {
      for (const c of controls) gates.push({ kind: 'x', target: c });
      const compute: IntervalGuardedAncillaGate[] = [];
      if (d >= 2) {
        compute.push({ kind: 'ccx', first: controls[0]!, second: controls[1]!, target: n });
        for (let j = 2; j < d; j++)
          compute.push({ kind: 'ccx', first: n + j - 2, second: controls[j]!, target: n + j - 1 });
      }
      gates.push(...compute);
      const control = d === 1 ? controls[0]! : n + d - 2;
      gates.push(
        { kind: 'h', target: vertex },
        { kind: 'rz', target: vertex, anglePiNumerator: 1, anglePiDenominator: 4 },
        { kind: 'cx', control, target: vertex },
        { kind: 'rz', target: vertex, anglePiNumerator: -1, anglePiDenominator: 4 },
        { kind: 'cx', control, target: vertex },
        { kind: 'h', target: vertex },
      );
      gates.push(...compute.reverse());
      for (const c of [...controls].reverse()) gates.push({ kind: 'x', target: c });
    }
    return { vertex, controls, gates };
  });
  if (segments.reduce((s, z) => s + z.gates.length, 0) !== total)
    throw new Error('Guarded clean ancilla logical count mismatch');
  return {
    ...common,
    status: 'compiled-exact' as const,
    certificate: {
      modelDigest: q.modelDigest,
      order: r.order,
      dataQubits: n,
      cleanAncillas: ancillas,
      segments,
      resources: { h, x, cx, ccx, quarterRz, halfRz, total },
    },
  };
}
