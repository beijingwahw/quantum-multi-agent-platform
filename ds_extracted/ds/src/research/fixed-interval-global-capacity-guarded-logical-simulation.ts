import { QuantumStateVector } from '../core/quantum-optimizer.js';
import { certifyFixedIntervalGlobalCapacityGuardedSweep } from './fixed-interval-global-capacity-guarded-sweep.js';
import { applyGlobalIntervalGuardedXRotation } from './fixed-interval-global-capacity-guarded-simulation.js';
import {
  compileFixedIntervalGlobalCapacityGuardedLogicalSweep,
  type FixedIntervalGlobalCapacityGuardedLogicalCompileRequest,
  type GlobalGuardedLogicalGate,
} from './fixed-interval-global-capacity-guarded-logical-compile.js';
import { verifyFixedIntervalGlobalCapacityGuardedLogicalSweep } from './fixed-interval-global-capacity-guarded-logical-replay.js';
export interface FixedIntervalGlobalCapacityGuardedLogicalSimulationRequest extends FixedIntervalGlobalCapacityGuardedLogicalCompileRequest {
  readonly maxGateReplayWork: number;
  readonly maxMatrixWork: number;
}
function apply(state: QuantumStateVector, g: GlobalGuardedLogicalGate) {
  const { re, im, dim } = state,
    bit = 1 << g.target;
  if (g.kind === 'rz') {
    const theta = (Math.PI * Number(g.anglePiNumerator)) / (2 * Number(g.anglePiDenominator)),
      c = Math.cos(theta),
      s = Math.sin(theta);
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
/** Complete numerical complex operator columns of the signed logical circuit
 * versus the direct higher-order guard, including saturated invalid inputs. */
export function simulateFixedIntervalGlobalCapacityGuardedLogicalSweep(
  input: FixedIntervalGlobalCapacityGuardedLogicalSimulationRequest,
) {
  const r = structuredClone(input),
    scope = 'complete-bounded-global-guard-Walsh-logical-versus-direct-unitary-columns' as const;
  if (!Number.isSafeInteger(r.maxMatrixWork) || r.maxMatrixWork < 1 || r.maxMatrixWork > 20_000_000)
    throw new RangeError('Invalid global guard logical matrix budget');
  const p = compileFixedIntervalGlobalCapacityGuardedLogicalSweep(r);
  if (p.certificate === null)
    return { status: 'compilation-withheld' as const, scope, certificate: null };
  if (
    verifyFixedIntervalGlobalCapacityGuardedLogicalSweep(r, p, r.maxGateReplayWork).status !==
    'verified-exact-logical'
  )
    return { status: 'logical-replay-withheld' as const, scope, certificate: null };
  const c = p.certificate,
    n = c.variables;
  if (n > 10) return { status: 'matrix-budget-exhausted' as const, scope, certificate: null };
  const ref = certifyFixedIntervalGlobalCapacityGuardedSweep(r);
  if (ref.certificate?.modelDigest !== c.modelDigest)
    throw new Error('Global guarded logical reference identity mismatch');
  const g = ref.certificate,
    dim = 2 ** n,
    work = dim * dim * (c.resources.total + n + n * n * g.globalSlabMasks.length + 1);
  if (work > r.maxMatrixWork)
    return { status: 'matrix-budget-exhausted' as const, scope, certificate: null };
  let maxAmplitudeError = 0,
    maxNormError = 0;
  if (n > 0)
    for (let basis = 0; basis < dim; basis++) {
      const direct = new QuantumStateVector(n, basis),
        logical = new QuantumStateVector(n, basis);
      for (const segment of c.segments) {
        const i = segment.vertex;
        applyGlobalIntervalGuardedXRotation(
          direct,
          i,
          g.neighborMasks[i]!,
          g.globalSlabMasks.filter((m) => (m & (1 << i)) !== 0),
          Math.min(g.maxConcurrent, n),
          Math.PI / 4,
        );
        for (const gate of segment.gates) apply(logical, gate);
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
    throw new Error('Higher-order guarded Walsh logical unitary mismatch');
  return {
    status: 'verified-numerical-unitary' as const,
    scope,
    certificate: {
      modelDigest: c.modelDigest,
      variables: n,
      columns: dim,
      work,
      maxAmplitudeError,
      maxNormError,
      resources: c.resources,
      quantumAdvantageClaimAllowed: false as const,
    },
  };
}
