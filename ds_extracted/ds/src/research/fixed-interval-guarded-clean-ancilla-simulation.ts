import { QuantumStateVector } from '../core/quantum-optimizer.js';
import { applyIntervalGuardedXRotation } from './fixed-interval-guarded-sweep-simulation.js';
import {
  compileFixedIntervalGuardedCleanAncillaSweep,
  type IntervalGuardedAncillaGate,
  type FixedIntervalGuardedCleanAncillaCompileRequest,
} from './fixed-interval-guarded-clean-ancilla-compile.js';
import { verifyFixedIntervalGuardedCleanAncillaSweep } from './fixed-interval-guarded-clean-ancilla-replay.js';
export interface FixedIntervalGuardedCleanAncillaSimulationRequest extends FixedIntervalGuardedCleanAncillaCompileRequest {
  readonly maxGateReplayWork: number;
  readonly maxMatrixWork: number;
}
function apply(state: QuantumStateVector, g: IntervalGuardedAncillaGate) {
  const { re, im, dim } = state,
    bit = 1 << g.target;
  if (g.kind === 'rz') {
    const half = (Math.PI * g.anglePiNumerator) / (2 * g.anglePiDenominator),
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
  const guard =
    g.kind === 'ccx' ? (1 << g.first) | (1 << g.second) : g.kind === 'cx' ? 1 << g.control : 0;
  for (let lo = 0; lo < dim; lo++) {
    if ((lo & bit) !== 0 || (lo & guard) !== guard) continue;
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
    } else {
      re[lo] = r1;
      im[lo] = i1;
      re[hi] = r0;
      im[hi] = i0;
    }
  }
}
/** Compare every data-basis input with all ancillas initialized to zero.
 * Require the complete complex data column match the direct guard and
 * exactly zero probability outside the clean-ancilla output sector. */
export function simulateFixedIntervalGuardedCleanAncillaSweep(
  input: FixedIntervalGuardedCleanAncillaSimulationRequest,
) {
  const r = structuredClone(input),
    scope =
      'complete-bounded-clean-input-column-numerical-unitary-and-ancilla-restoration' as const;
  if (!Number.isSafeInteger(r.maxMatrixWork) || r.maxMatrixWork < 1 || r.maxMatrixWork > 20_000_000)
    throw new RangeError('Invalid guarded ancilla matrix work');
  const p = compileFixedIntervalGuardedCleanAncillaSweep(r);
  if (p.certificate === null)
    return { status: 'compilation-withheld' as const, scope, certificate: null };
  if (
    verifyFixedIntervalGuardedCleanAncillaSweep(r, p, r.maxGateReplayWork).status !==
    'verified-exact-logical'
  )
    return { status: 'logical-replay-withheld' as const, scope, certificate: null };
  const c = p.certificate,
    n = c.dataQubits,
    totalQubits = n + c.cleanAncillas;
  if (n > 10 || totalQubits > 14)
    return { status: 'matrix-budget-exhausted' as const, scope, certificate: null };
  const dim = 2 ** n,
    full = 2 ** totalQubits,
    work = dim * full * (c.resources.total + n + 1);
  if (work > r.maxMatrixWork)
    return { status: 'matrix-budget-exhausted' as const, scope, certificate: null };
  let maxAmplitudeError = 0,
    maxNormError = 0,
    maxAncillaLeakage = 0;
  if (n > 0)
    for (let basis = 0; basis < dim; basis++) {
      const direct = new QuantumStateVector(n, basis),
        logical = new QuantumStateVector(totalQubits, basis);
      for (const segment of c.segments) {
        applyIntervalGuardedXRotation(
          direct,
          segment.vertex,
          segment.controls.reduce((m, i) => m | (1 << i), 0),
          Math.PI / 4,
        );
        for (const gate of segment.gates) apply(logical, gate);
      }
      maxNormError = Math.max(
        maxNormError,
        Math.abs(direct.norm() - 1),
        Math.abs(logical.norm() - 1),
      );
      let leakage = 0;
      for (let k = 0; k < full; k++)
        if (k < dim)
          maxAmplitudeError = Math.max(
            maxAmplitudeError,
            Math.hypot(direct.re[k]! - logical.re[k]!, direct.im[k]! - logical.im[k]!),
          );
        else leakage += logical.re[k]! ** 2 + logical.im[k]! ** 2;
      maxAncillaLeakage = Math.max(maxAncillaLeakage, leakage);
    }
  if (
    !Number.isFinite(maxAmplitudeError) ||
    !Number.isFinite(maxNormError) ||
    maxAmplitudeError > 1e-10 ||
    maxNormError > 1e-10 ||
    maxAncillaLeakage !== 0
  )
    throw new Error('Clean ancilla logical unitary or restoration mismatch');
  return {
    status: 'verified-numerical-unitary' as const,
    scope,
    certificate: {
      modelDigest: c.modelDigest,
      order: c.order,
      dataQubits: n,
      cleanAncillas: c.cleanAncillas,
      columns: dim,
      work,
      maxAmplitudeError,
      maxNormError,
      maxAncillaLeakage,
      resources: c.resources,
      quantumAdvantageClaimAllowed: false as const,
    },
  };
}
