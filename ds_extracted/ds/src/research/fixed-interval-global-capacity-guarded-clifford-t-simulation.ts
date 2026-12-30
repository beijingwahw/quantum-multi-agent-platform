import { QuantumStateVector } from '../core/quantum-optimizer.js';
import { applyGuardedCliffordTGate } from './fixed-interval-guarded-clifford-t-simulation.js';
import { certifyFixedIntervalGlobalCapacityGuardedSweep } from './fixed-interval-global-capacity-guarded-sweep.js';
import { applyGlobalIntervalGuardedXRotation } from './fixed-interval-global-capacity-guarded-simulation.js';
import {
  compileFixedIntervalGlobalCapacityGuardedCliffordT,
  type FixedIntervalGlobalCapacityGuardedCliffordTCompileRequest,
} from './fixed-interval-global-capacity-guarded-clifford-t-compile.js';
export interface FixedIntervalGlobalCapacityGuardedCliffordTSimulationRequest extends FixedIntervalGlobalCapacityGuardedCliffordTCompileRequest {
  readonly maxMatrixWork: number;
}
/** Complete data-basis columns with clean ancillary inputs. Compare actual
 * exact Clifford+T phase gates, including the tracked aggregate global
 * phase and numerical leakage into nonzero auxiliary sectors. */
export function simulateFixedIntervalGlobalCapacityGuardedCliffordT(
  input: FixedIntervalGlobalCapacityGuardedCliffordTSimulationRequest,
) {
  const r = structuredClone(input),
    scope = 'complete-bounded-global-guard-Clifford-T-clean-input-unitary-check' as const;
  if (!Number.isSafeInteger(r.maxMatrixWork) || r.maxMatrixWork < 1 || r.maxMatrixWork > 20_000_000)
    throw new RangeError('Invalid global guarded Clifford T matrix work');
  const p = compileFixedIntervalGlobalCapacityGuardedCliffordT(r);
  if (p.certificate === null)
    return { status: 'compilation-withheld' as const, scope, certificate: null };
  const c = p.certificate,
    n = c.dataQubits,
    total = n + c.cleanAncillas;
  if (n > 10 || total > 14)
    return { status: 'matrix-budget-exhausted' as const, scope, certificate: null };
  const ref = certifyFixedIntervalGlobalCapacityGuardedSweep(r);
  if (ref.certificate?.modelDigest !== c.modelDigest)
    throw new Error('Global guard compiled and ideal source identity mismatch');
  const g = ref.certificate,
    dim = 2 ** n,
    full = 2 ** total,
    work = dim * full * (c.gates.length + n + n * n * g.globalSlabMasks.length + 1);
  if (work > r.maxMatrixWork)
    return { status: 'matrix-budget-exhausted' as const, scope, certificate: null };
  const phase = (Math.PI * c.globalPhasePiOver8Units) / 8,
    cos = Math.cos(phase),
    sin = Math.sin(phase);
  let maxAmplitudeError = 0,
    maxNormError = 0,
    maxAncillaLeakage = 0;
  if (n > 0)
    for (let basis = 0; basis < dim; basis++) {
      const direct = new QuantumStateVector(n, basis),
        logical = new QuantumStateVector(total, basis);
      for (const i of g.order)
        applyGlobalIntervalGuardedXRotation(
          direct,
          i,
          g.neighborMasks[i]!,
          g.globalSlabMasks.filter((m) => (m & (1 << i)) !== 0),
          Math.min(g.maxConcurrent, n),
          Math.PI / 4,
        );
      for (const gate of c.gates) applyGuardedCliffordTGate(logical, gate);
      maxNormError = Math.max(
        maxNormError,
        Math.abs(direct.norm() - 1),
        Math.abs(logical.norm() - 1),
      );
      let leak = 0;
      for (let k = 0; k < full; k++) {
        const re = logical.re[k]!,
          im = logical.im[k]!;
        if (k < dim)
          maxAmplitudeError = Math.max(
            maxAmplitudeError,
            Math.hypot(
              direct.re[k]! - (cos * re - sin * im),
              direct.im[k]! - (sin * re + cos * im),
            ),
          );
        else leak += re * re + im * im;
      }
      maxAncillaLeakage = Math.max(maxAncillaLeakage, leak);
    }
  if (
    !Number.isFinite(maxAmplitudeError) ||
    !Number.isFinite(maxNormError) ||
    !Number.isFinite(maxAncillaLeakage) ||
    maxAmplitudeError > 1e-10 ||
    maxNormError > 1e-10 ||
    maxAncillaLeakage > 1e-20
  )
    throw new Error('Global guarded Clifford T complete unitary or clean ancilla mismatch');
  return {
    status: 'verified-numerical-unitary' as const,
    scope,
    certificate: {
      modelDigest: c.modelDigest,
      columns: dim,
      dataQubits: n,
      cleanAncillas: c.cleanAncillas,
      work,
      maxAmplitudeError,
      maxNormError,
      maxAncillaLeakage,
      globalPhasePiOver8Units: c.globalPhasePiOver8Units,
      resources: c.resources,
      quantumAdvantageClaimAllowed: false as const,
    },
  };
}
