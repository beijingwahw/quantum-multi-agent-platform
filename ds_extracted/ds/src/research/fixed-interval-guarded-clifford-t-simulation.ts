import { QuantumStateVector } from '../core/quantum-optimizer.js';
import { applyIntervalGuardedXRotation } from './fixed-interval-guarded-sweep-simulation.js';
import { compileFixedIntervalGuardedCleanAncillaSweep } from './fixed-interval-guarded-clean-ancilla-compile.js';
import {
  compileFixedIntervalGuardedCliffordT,
  type FixedIntervalGuardedCliffordTCompileRequest,
  type IntervalGuardedCliffordTGate,
} from './fixed-interval-guarded-clifford-t-compile.js';
export interface FixedIntervalGuardedCliffordTSimulationRequest extends FixedIntervalGuardedCliffordTCompileRequest {
  readonly maxMatrixWork: number;
}
export function applyGuardedCliffordTGate(
  state: QuantumStateVector,
  g: IntervalGuardedCliffordTGate,
) {
  const { re, im, dim } = state,
    bit = 1 << g.target;
  if (g.kind === 's' || g.kind === 'sdg' || g.kind === 't' || g.kind === 'tdg') {
    const angle =
        ((g.kind === 's' ? 2 : g.kind === 'sdg' ? -2 : g.kind === 't' ? 1 : -1) * Math.PI) / 4,
      c = Math.cos(angle),
      s = Math.sin(angle);
    for (let k = 0; k < dim; k++)
      if ((k & bit) !== 0) {
        const r = re[k]!,
          i = im[k]!;
        re[k] = c * r - s * i;
        im[k] = s * r + c * i;
      }
    return;
  }
  for (let lo = 0; lo < dim; lo++) {
    if ((lo & bit) !== 0 || (g.kind === 'cx' && (lo & (1 << g.control)) === 0)) continue;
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
/** Complete clean-subspace complex operator check after applying the tracked
 * global phase. Tiny roundoff outside the clean sector is bounded, not
 * falsely advertised as exact numerical zero for Clifford+T decomposition. */
export function simulateFixedIntervalGuardedCliffordT(
  input: FixedIntervalGuardedCliffordTSimulationRequest,
) {
  const r = structuredClone(input),
    scope =
      'complete-bounded-Clifford-T-clean-input-column-numerical-phase-and-restoration-check' as const;
  if (!Number.isSafeInteger(r.maxMatrixWork) || r.maxMatrixWork < 1 || r.maxMatrixWork > 20_000_000)
    throw new RangeError('Invalid guarded Clifford T matrix work');
  const p = compileFixedIntervalGuardedCliffordT(r);
  if (p.certificate === null)
    return { status: 'compilation-withheld' as const, scope, certificate: null };
  const c = p.certificate,
    n = c.dataQubits,
    total = n + c.cleanAncillas;
  if (n > 10 || total > 14)
    return { status: 'matrix-budget-exhausted' as const, scope, certificate: null };
  const dim = 2 ** n,
    full = 2 ** total,
    work = dim * full * (c.gates.length + n + 1);
  if (work > r.maxMatrixWork)
    return { status: 'matrix-budget-exhausted' as const, scope, certificate: null };
  const q = compileFixedIntervalGuardedCleanAncillaSweep(r);
  if (q.certificate?.modelDigest !== c.modelDigest)
    throw new Error('Original guarded graph identity mismatch');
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
      for (const segment of q.certificate.segments)
        applyIntervalGuardedXRotation(
          direct,
          segment.vertex,
          segment.controls.reduce((m, i) => m | (1 << i), 0),
          Math.PI / 4,
        );
      for (const g of c.gates) applyGuardedCliffordTGate(logical, g);
      maxNormError = Math.max(
        maxNormError,
        Math.abs(direct.norm() - 1),
        Math.abs(logical.norm() - 1),
      );
      let leakage = 0;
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
        else leakage += re * re + im * im;
      }
      maxAncillaLeakage = Math.max(maxAncillaLeakage, leakage);
    }
  if (
    !Number.isFinite(maxAmplitudeError) ||
    !Number.isFinite(maxNormError) ||
    !Number.isFinite(maxAncillaLeakage) ||
    maxAmplitudeError > 1e-10 ||
    maxNormError > 1e-10 ||
    maxAncillaLeakage > 1e-20
  )
    throw new Error('Clifford T guarded unitary or clean ancilla numerical mismatch');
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
      globalPhasePiOver8Units: c.globalPhasePiOver8Units,
      resources: c.resources,
      quantumAdvantageClaimAllowed: false as const,
    },
  };
}
