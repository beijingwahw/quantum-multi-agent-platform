import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
  type GaussianRational,
  type GaussianRationalInput,
  type SignedRational,
} from './bounded-complex-rational.js';
import { certifyComplexDephasingSdp } from './complex-dephasing-sdp-certificate.js';
import { verifyComplexDephasingSdp } from './complex-dephasing-sdp-certificate-replay.js';
export interface ComplexDephasingPhaseConsistentRecoveryRequest {
  readonly weightedCorrelation: ReadonlyArray<readonly GaussianRationalInput[]>;
  readonly maxIntegerBits: number;
}
/** Automatically certify phase-consistent cells (Theorem 3,
 * arXiv:2612.45816) over rational complex edges of rational magnitude.
 * Propagate exact unit phases through components, check all chords,
 * construct rank-one primal and row-modulus-sum dual. Frustration or
 * nonrational magnitude withholds the equality certificate. */
export function certifyComplexDephasingPhaseConsistentRecovery(
  input: ComplexDephasingPhaseConsistentRecoveryRequest,
) {
  const r = structuredClone(input),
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
    throw new RangeError('Invalid phase-consistent recovery input');
  const scope = 'exact-rational-complex-dephasing-phase-consistency-SDP-recovery' as const,
    A = boundedComplexRational(b),
    eq = (x: GaussianRational, y: GaussianRational) =>
      x.re.n === y.re.n && x.re.d === y.re.d && x.im.n === y.im.n && x.im.d === y.im.d,
    root = (x: bigint) => {
      if (x < 0n) throw new RangeError('Negative squared norm');
      let lo = 0n,
        hi = 1n;
      while (hi * hi < x) hi *= 2n;
      while (lo < hi) {
        const mid = (lo + hi) >> 1n;
        if (mid * mid >= x) hi = mid;
        else lo = mid + 1n;
      }
      return lo;
    };
  try {
    const B = r.weightedCorrelation.map((row) => row.map(A.pc)),
      q = B[0]![0]!;
    if (
      q.im.n !== 0n ||
      q.re.n < 0n ||
      q.re.n > q.re.d ||
      B.some((row, i) => !eq(row[i]!, q) || row.some((x, j) => !eq(x, A.conj(B[j]![i]!))))
    )
      return {
        status: 'phase-consistent-weighted-correlation-invalid' as const,
        scope,
        certificate: null,
      };
    const weights: SignedRational[][] = [],
      phases: Array<Array<GaussianRational | null>> = [];
    for (const row of B) {
      const w: SignedRational[] = [],
        z: Array<GaussianRational | null> = [];
      for (const x of row) {
        const norm = A.norm(x),
          a = root(norm.n),
          d = root(norm.d);
        if (a * a !== norm.n || d * d !== norm.d)
          return {
            status: 'phase-consistent-nonrational-magnitude-withheld' as const,
            scope,
            certificate: null,
          };
        w.push(A.f(a, d));
        z.push(a === 0n ? null : A.cscale(x, d, a));
      }
      weights.push(w);
      phases.push(z);
    }
    const gauge: Array<GaussianRational | null> = Array<GaussianRational | null>(B.length).fill(
      null,
    );
    for (let rootIndex = 0; rootIndex < d; rootIndex++) {
      if (gauge[rootIndex] !== null) continue;
      gauge[rootIndex] = A.one;
      const queue = [rootIndex];
      for (const i of queue) {
        for (let j = 0; j < d; j++) {
          if (i === j || phases[i]![j] === null) continue;
          const predicted = A.cmul(gauge[i]!, A.conj(phases[i]![j]!));
          if (gauge[j] === null) {
            gauge[j] = predicted;
            queue.push(j);
          } else if (!eq(gauge[j]!, predicted))
            return {
              status: 'complex-dephasing-phase-frustration-detected' as const,
              scope,
              certificate: null,
              obstruction: {
                edge: [i, j],
                existingGauge: A.serialize(gauge[j]!),
                transportedGauge: A.serialize(predicted),
              },
            };
        }
      }
    }
    const X = gauge.map((x) => gauge.map((y) => A.serialize(A.cmul(x!, A.conj(y!))))),
      dual = weights.map((row) =>
        serializeSignedRational(row.reduce((s, x) => A.add(s, x), A.f(0n))),
      ),
      req = {
        weightedCorrelation: r.weightedCorrelation,
        primalCorrelation: X,
        dualDiagonal: dual,
        maxIntegerBits: b,
      },
      proof = certifyComplexDephasingSdp(req),
      replay = verifyComplexDephasingSdp(req, proof);
    if (!replay.certificate)
      return { status: 'phase-consistent-SDP-replay-withheld' as const, scope, certificate: null };
    if (replay.certificate.exactOptimum === null)
      throw new Error('Phase consistency should attain modulus sum');
    return {
      status: 'certified-complex-dephasing-phase-consistent-optimum' as const,
      scope,
      certificate: {
        modelDigest: createHash('sha256')
          .update(
            JSON.stringify([r, gauge.map((x) => A.serialize(x!)), replay.certificate.modelDigest]),
          )
          .digest('hex'),
        gauge: gauge.map((x) => A.serialize(x!)),
        sdpRequest: req,
        sdpProof: proof,
        independentSdpReplay: replay,
        exactOptimum: replay.certificate.exactOptimum,
        rankOneRecoveryCertified: true as const,
        hardwareRecoveryExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'phase-consistent-integer-budget-exhausted' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
