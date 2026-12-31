import { compileFixedIntervalConflictQubo } from './fixed-interval-conflict-qubo.js';
import { verifyFixedIntervalConflictQubo } from './fixed-interval-conflict-qubo-replay.js';
import type {
  compileFixedIntervalGuardedLogicalSweep,
  FixedIntervalGuardedLogicalCompileRequest,
} from './fixed-interval-guarded-logical-compile.js';
export type FixedIntervalGuardedLogicalReport = ReturnType<
  typeof compileFixedIntervalGuardedLogicalSweep
>;
/** Symbolically replay CNOT parity updates, require every control subset
 * exactly once at the exact angle, and restore parity to zero. Orthogonality
 * of the complete Boolean character population proves the intended guard. */
export function verifyFixedIntervalGuardedLogicalSweep(
  input: FixedIntervalGuardedLogicalCompileRequest,
  claimed: FixedIntervalGuardedLogicalReport,
  maxGateReplayWork: number,
) {
  const r = structuredClone(input),
    x = structuredClone(claimed),
    scope = 'independent-symbolic-complete-guarded-parity-character-replay' as const;
  if (
    !Number.isSafeInteger(maxGateReplayWork) ||
    maxGateReplayWork < 1 ||
    maxGateReplayWork > 2_000_000
  )
    throw new RangeError('Invalid guarded logical gate replay work');
  if (x.status !== 'compiled-exact')
    return { status: 'claimed-compilation-withheld' as const, scope, certificate: null };
  const q = compileFixedIntervalConflictQubo(r);
  if (
    q.certificate === null ||
    verifyFixedIntervalConflictQubo(r, q, r.maxReplayWork).status !== 'verified-exact'
  )
    return { status: 'original-graph-withheld' as const, scope, certificate: null };
  const c = x.certificate,
    n = q.certificate.variables.length;
  const mismatch = (reason: string) => ({
    status: 'proof-mismatch' as const,
    scope,
    reason,
    certificate: null,
  });
  if (
    r.order.length !== n ||
    new Set(r.order).size !== n ||
    r.order.some((i) => !Number.isSafeInteger(i) || i < 0 || i >= n)
  )
    throw new RangeError('Invalid original guarded logical order');
  if (
    c.modelDigest !== q.modelDigest ||
    c.variables !== n ||
    c.order.length !== n ||
    c.order.some((v, i) => v !== r.order[i]) ||
    c.segments.length !== n
  )
    return mismatch('original model or segment population');
  const neighbors = Array.from({ length: n }, () => new Set<number>());
  for (const e of q.certificate.conflicts) {
    neighbors[e.i]!.add(e.j);
    neighbors[e.j]!.add(e.i);
  }
  let work = 0,
    h = 0,
    cx = 0,
    rz = 0,
    maxControls = 0,
    uncancelled = 0n;
  for (const [i, s] of c.segments.entries()) {
    const v = r.order[i]!,
      expected = neighbors[v]!,
      d = expected.size;
    if (
      s.vertex !== v ||
      s.controls.length !== d ||
      new Set(s.controls).size !== d ||
      s.controls.some((a) => !expected.has(a))
    )
      return mismatch('original guard neighbor identity');
    if (d > 20) return mismatch('guard parity population exceeds declared logical range');
    const subsets = 2 ** d,
      angle = (1n << BigInt(d + 1)).toString(),
      indices = new Map(s.controls.map((a, j) => [a, j]));
    if (s.gates.length !== 2 + subsets + (d ? subsets : 0))
      return mismatch('guard logical segment cardinality');
    const seen = new Set<number>();
    let parity = 0;
    for (const [j, g] of s.gates.entries()) {
      if (work === maxGateReplayWork)
        return { status: 'gate-replay-work-exhausted' as const, scope, certificate: null };
      work++;
      if (g.target !== v) return mismatch('wrong Pauli rotation target');
      if (j === 0 || j === s.gates.length - 1) {
        if (g.kind !== 'h') return mismatch('missing boundary basis change');
        h++;
        continue;
      }
      if (g.kind === 'cx') {
        const bit = indices.get(g.control);
        if (bit === undefined) return mismatch('non-neighbor parity control');
        parity ^= 1 << bit;
        cx++;
      } else if (g.kind === 'rz') {
        if (g.anglePiDenominator !== angle || seen.has(parity))
          return mismatch('wrong exact angle or repeated parity character');
        seen.add(parity);
        rz++;
      } else return mismatch('unexpected interior basis change');
    }
    if (parity !== 0 || seen.size !== subsets)
      return mismatch('incomplete characters or residual parity');
    maxControls = Math.max(maxControls, d);
    uncancelled += BigInt(d) * BigInt(subsets);
  }
  const z = c.resources;
  if (
    work > r.maxLogicalGates ||
    z.h !== String(h) ||
    z.cx !== String(cx) ||
    z.rz !== String(rz) ||
    z.total !== String(work) ||
    z.maxControls !== maxControls ||
    z.uncancelledParityCx !== uncancelled.toString() ||
    z.ancillas !== 0
  )
    return mismatch('forged logical resource summary');
  return {
    status: 'verified-exact-logical' as const,
    scope,
    certificate: {
      modelDigest: c.modelDigest,
      variables: n,
      gateReplayWork: work,
      guardedSegments: n,
      quantumAdvantageClaimAllowed: false as const,
    },
  };
}
