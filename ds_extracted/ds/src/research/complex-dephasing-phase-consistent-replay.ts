import { createHash } from 'node:crypto';
import { boundedComplexRational, serializeSignedRational } from './bounded-complex-rational.js';
import { verifyComplexDephasingSdp } from './complex-dephasing-sdp-certificate-replay.js';
import type {
  certifyComplexDephasingPhaseConsistentRecovery,
  ComplexDephasingPhaseConsistentRecoveryRequest,
} from './complex-dephasing-phase-consistent-recovery.js';
export type ComplexDephasingPhaseConsistentRecoveryReport = ReturnType<
  typeof certifyComplexDephasingPhaseConsistentRecovery
>;
/** Independently verify the proposed exact unit-gauge alignment through
 * every edge, reconstruct primal and dual without tree traversal or
 * square root, and replay exact SDP attainment. */
export function verifyComplexDephasingPhaseConsistentRecovery(
  input: ComplexDephasingPhaseConsistentRecoveryRequest,
  claimed: ComplexDephasingPhaseConsistentRecoveryReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    d = r.weightedCorrelation.length,
    b = r.maxIntegerBits;
  if (
    !Number.isSafeInteger(d) ||
    d < 2 ||
    d > 16 ||
    (d & (d - 1)) !== 0 ||
    !Number.isSafeInteger(b) ||
    b < 1 ||
    b > 4096 ||
    r.weightedCorrelation.some((row) => row.length !== d)
  )
    throw new RangeError('Invalid phase recovery replay request');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    A = boundedComplexRational(b),
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  try {
    if (c.gauge.length !== d) return mismatch('gauge dimension mismatch');
    const g = c.gauge.map(A.pc),
      B = r.weightedCorrelation.map((row) => row.map(A.pc));
    if (
      g.some((x) => {
        const q = A.norm(x);
        return q.n !== q.d;
      })
    )
      return mismatch('gauge is not unit');
    const primal = g.map((x) => g.map((y) => A.cmul(x, A.conj(y)))),
      dual = [];
    for (const [i, row] of B.entries()) {
      let sum = A.f(0n);
      for (const [j, v] of row.entries()) {
        const w = A.cmul(v, A.conj(primal[i]![j]!));
        if (w.im.n !== 0n || w.re.n < 0n) return mismatch('edge phase not aligned');
        sum = A.add(sum, w.re);
      }
      dual.push(serializeSignedRational(sum));
    }
    const req = {
        weightedCorrelation: r.weightedCorrelation,
        primalCorrelation: primal.map((row) => row.map(A.serialize)),
        dualDiagonal: dual,
        maxIntegerBits: b,
      },
      replay = verifyComplexDephasingSdp(req, c.sdpProof);
    if (!replay.certificate?.exactOptimum)
      return { status: 'phase-consistent-optimum-replay-withheld' as const, certificate: null };
    const digest = createHash('sha256')
      .update(JSON.stringify([r, g.map(A.serialize), replay.certificate.modelDigest]))
      .digest('hex');
    if (
      JSON.stringify([
        c.modelDigest,
        c.sdpRequest,
        c.independentSdpReplay,
        c.exactOptimum,
        c.rankOneRecoveryCertified,
        c.hardwareRecoveryExecuted,
      ]) !== JSON.stringify([digest, req, replay, replay.certificate.exactOptimum, true, false])
    )
      return mismatch('phase recovery identity or SDP witness mismatch');
    return {
      status: 'verified-complex-dephasing-phase-consistent-optimum' as const,
      certificate: {
        modelDigest: digest,
        exactOptimum: replay.certificate.exactOptimum,
        rankOneRecoveryCertified: true as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'phase-consistent-replay-integer-budget-exhausted' as const,
        certificate: null,
      };
    throw e;
  }
}
