import { QuantumStateVector } from '../core/quantum-optimizer.js';
import { applyIntervalGuardedXRotation } from './fixed-interval-guarded-sweep-simulation.js';
import {
  compileFixedIntervalGuardedLogicalSweep,
  type FixedIntervalGuardedLogicalCompileRequest,
  type IntervalGuardedLogicalGate,
} from './fixed-interval-guarded-logical-compile.js';
import { verifyFixedIntervalGuardedLogicalSweep } from './fixed-interval-guarded-logical-replay.js';
export interface FixedIntervalGuardedLogicalSimulationRequest extends FixedIntervalGuardedLogicalCompileRequest {
  readonly maxGateReplayWork: number;
  readonly maxMatrixWork: number;
}
function applyGate(state: QuantumStateVector, g: IntervalGuardedLogicalGate) {
  const { re, im, dim } = state,
    bit = 1 << g.target;
  if (g.kind === 'rz') {
    const half = Math.PI / (2 * Number(g.anglePiDenominator)),
      c = Math.cos(half),
      s = Math.sin(half);
    for (let k = 0; k < dim; k++) {
      const sign = (k & bit) === 0 ? -s : s,
        r = re[k]!,
        i = im[k]!;
      re[k] = c * r - sign * i;
      im[k] = sign * r + c * i;
    }
    return;
  }
  for (let lo = 0; lo < dim; lo++) {
    if ((lo & bit) !== 0) continue;
    const hi = lo | bit,
      r0 = re[lo]!,
      i0 = im[lo]!,
      r1 = re[hi]!,
      i1 = im[hi]!;
    if (g.kind === 'h') {
      re[lo] = (r0 + r1) * Math.SQRT1_2;
      im[lo] = (i0 + i1) * Math.SQRT1_2;
      re[hi] = (r0 - r1) * Math.SQRT1_2;
      im[hi] = (i0 - i1) * Math.SQRT1_2;
    } else if ((lo & (1 << g.control)) !== 0) {
      re[lo] = r1;
      im[lo] = i1;
      re[hi] = r0;
      im[hi] = i0;
    }
  }
}
/** Compare every computational-basis column of the full logical circuit
 * against the independent direct guarded X unitary, including invalid input
 * schedules and complex relative phases, not merely final histogram mass. */
export function simulateFixedIntervalGuardedLogicalSweep(
  input: FixedIntervalGuardedLogicalSimulationRequest,
) {
  const r = structuredClone(input),
    scope = 'complete-bounded-numerical-unitary-columns-logical-versus-direct-guarded-X' as const;
  if (!Number.isSafeInteger(r.maxMatrixWork) || r.maxMatrixWork < 1 || r.maxMatrixWork > 20_000_000)
    throw new RangeError('Invalid guarded logical matrix work');
  const p = compileFixedIntervalGuardedLogicalSweep(r);
  if (p.certificate === null)
    return { status: 'compilation-withheld' as const, scope, certificate: null };
  if (
    verifyFixedIntervalGuardedLogicalSweep(r, p, r.maxGateReplayWork).status !==
    'verified-exact-logical'
  )
    return { status: 'logical-replay-withheld' as const, scope, certificate: null };
  const c = p.certificate,
    n = c.variables;
  if (n > 10) return { status: 'matrix-budget-exhausted' as const, scope, certificate: null };
  const dim = 2 ** n,
    work = dim * dim * (Number(c.resources.total) + n + 1);
  if (work > r.maxMatrixWork)
    return { status: 'matrix-budget-exhausted' as const, scope, certificate: null };
  let maxAmplitudeError = 0,
    maxNormError = 0;
  if (n > 0)
    for (let basis = 0; basis < dim; basis++) {
      const direct = new QuantumStateVector(n, basis),
        logical = new QuantumStateVector(n, basis);
      for (const s of c.segments) {
        const mask = s.controls.reduce((m, i) => m | (1 << i), 0);
        applyIntervalGuardedXRotation(direct, s.vertex, mask, Math.PI / 4);
        for (const g of s.gates) applyGate(logical, g);
      }
      maxNormError = Math.max(
        maxNormError,
        Math.abs(direct.norm() - 1),
        Math.abs(logical.norm() - 1),
      );
      for (let k = 0; k < dim; k++)
        maxAmplitudeError = Math.max(
          maxAmplitudeError,
          Math.hypot(direct.re[k]! - logical.re[k]!, direct.im[k]! - logical.im[k]!),
        );
    }
  if (
    !Number.isFinite(maxAmplitudeError) ||
    !Number.isFinite(maxNormError) ||
    maxAmplitudeError > 1e-10 ||
    maxNormError > 1e-10
  )
    throw new Error('Numerical complete guarded logical unitary mismatch');
  return {
    status: 'verified-numerical-unitary' as const,
    scope,
    certificate: {
      modelDigest: c.modelDigest,
      order: c.order,
      columns: dim,
      work,
      maxAmplitudeError,
      maxNormError,
      resources: c.resources,
      quantumAdvantageClaimAllowed: false as const,
    },
  };
}
