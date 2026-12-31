import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  type GaussianRational,
  type SignedRational,
  serializeSignedRational,
} from './bounded-complex-rational.js';
import type {
  ExactHybridTraceSpeedMetrologyRequest,
  evaluateExactHybridTraceSpeedMetrology,
} from './exact-hybrid-trace-speed-metrology.js';
type Result = ReturnType<typeof evaluateExactHybridTraceSpeedMetrology>;
/** Independent channel update on the four computational-basis density
 * entries and explicit POVM trace at operating phase zero. CFI is
 * evaluated from outcome probabilities and derivatives, not the
 * producer's block-population formula. */
export function verifyExactHybridTraceSpeedMetrology(
  input: ExactHybridTraceSpeedMetrologyRequest,
  p: Result,
) {
  const r = structuredClone(input),
    c = p.certificate,
    fail = (reason: string) => ({ status: 'proof-mismatch' as const, reason, certificate: null });
  try {
    if (
      !Object.is(p.status, 'certified-exact-hybrid-trace-speed-metrology') ||
      !Object.is(
        p.scope,
        'finite-declared-hybrid-two-qubit-phase-probe-exact-trace-speed-joint-and-separable-readout',
      )
    )
      return fail('scope');
    const a = boundedComplexRational(r.maximumRationalBits),
      parse = (x: { numerator: number | string; denominator: number | string }) =>
        a.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
      mu = parse(r.bellWeight),
      g = parse(r.amplitudeSurvival),
      D = parse(r.dephasingFactor),
      one = a.f(1n),
      zero = a.f(0n),
      half = a.f(1n, 2n),
      cmp = (x: SignedRational, y: SignedRational) => x.n * y.d - y.n * x.d;
    if (mu.n < 0n || mu.n > mu.d || g.n < -g.d || g.n > g.d || D.n < -D.d || D.n > D.d)
      return fail('channel domain');
    const eta = a.mul(g, g),
      initial = Array.from({ length: 4 }, (_, i) =>
        a.add(a.scale(a.sub(one, mu), 1n, 4n), i === 0 || i === 3 ? a.scale(mu, 1n, 2n) : zero),
      ),
      final = initial.slice(),
      loss = a.sub(one, eta);
    // Local amplitude damping transfers |1b> population to |0b>.
    for (let b = 0; b < 2; b++) {
      final[b] = a.add(initial[b]!, a.mul(loss, initial[2 + b]!));
      final[2 + b] = a.mul(eta, initial[2 + b]!);
    }
    const w = a.mul(a.mul(a.scale(mu, 1n, 2n), g), D),
      matrix = Array.from({ length: 4 }, (_, i) =>
        Array.from({ length: 4 }, (_, j) => (i === j ? { re: final[i]!, im: zero } : a.zero)),
      ),
      derivative = Array.from({ length: 4 }, () => Array<GaussianRational>(4).fill(a.zero));
    matrix[0]![3] = matrix[3]![0] = { re: w, im: zero };
    derivative[0]![3] = { re: zero, im: a.neg(w) };
    derivative[3]![0] = { re: zero, im: w };
    const traceProduct = (E: GaussianRational[][], R: GaussianRational[][]) => {
      let x = a.zero;
      for (let i = 0; i < 4; i++)
        for (let j = 0; j < 4; j++) x = a.cadd(x, a.cmul(E[i]![j]!, R[j]![i]!));
      if (x.im.n !== 0n) throw new Error('nonreal trace');
      return x.re;
    };
    const cfi = (effects: GaussianRational[][][]) => {
      let result = zero;
      for (const E of effects) {
        const q = traceProduct(E, matrix),
          v = traceProduct(E, derivative);
        if (q.n === 0n) {
          if (v.n !== 0n) throw new RangeError('invalid zero probability derivative');
          continue;
        }
        result = a.add(result, a.mul(a.mul(v, v), a.f(q.d, q.n)));
      }
      return result;
    };
    const local: GaussianRational[][][] = [];
    for (const sx of [-1, 1])
      for (const sy of [-1, 1]) {
        const X = [
          [
            { re: half, im: zero },
            { re: a.scale(half, BigInt(sx)), im: zero },
          ],
          [
            { re: a.scale(half, BigInt(sx)), im: zero },
            { re: half, im: zero },
          ],
        ];
        const Y = [
          [
            { re: half, im: zero },
            { re: zero, im: a.scale(half, BigInt(-sy)) },
          ],
          [
            { re: zero, im: a.scale(half, BigInt(sy)) },
            { re: half, im: zero },
          ],
        ];
        local.push(
          Array.from({ length: 4 }, (_, i) =>
            Array.from({ length: 4 }, (_, j) => a.cmul(X[i >> 1]![j >> 1]!, Y[i & 1]![j & 1]!)),
          ),
        );
      }
    const bell: GaussianRational[][][] = [];
    for (const v of [-1, 1]) {
      const E = Array.from({ length: 4 }, () => Array<GaussianRational>(4).fill(a.zero));
      E[0]![0] = E[3]![3] = { re: half, im: zero };
      E[0]![3] = { re: zero, im: a.scale(half, BigInt(-v)) };
      E[3]![0] = { re: zero, im: a.scale(half, BigInt(v)) };
      bell.push(E);
    }
    for (const i of [1, 2])
      bell.push(
        Array.from({ length: 4 }, (_, j) =>
          Array.from({ length: 4 }, (_, k) => (j === i && k === i ? a.one : a.zero)),
        ),
      );
    const localF = cfi(local),
      jointF = cfi(bell),
      s = a.add(final[0]!, final[3]!),
      w2 = a.mul(w, w),
      eq = (claimed: { numerator: string; denominator: string }, actual: SignedRational) =>
        JSON.stringify(claimed) === JSON.stringify(serializeSignedRational(actual));
    if (
      !eq(c.signedEvenCoherence, w) ||
      !eq(c.evenBlockPopulation, s) ||
      !eq(c.traceSpeedSquared, w2) ||
      !eq(c.qfi, jointF) ||
      !eq(c.attainableJointBellCfi, jointF) ||
      !eq(c.singleCopySeparableAndUnassistedLoccCfiCeiling, localF) ||
      c.populations.length !== 4 ||
      c.populations.some((x, i) => !eq(x, final[i]!)) ||
      c.strictJointReadoutGain !== cmp(jointF, localF) > 0n ||
      c.probePptEntangled !== cmp(w2, a.mul(final[1]!, final[2]!)) > 0n ||
      c.symmetricEncodingMetrologicalEntanglement !== cmp(jointF, half) > 0n ||
      c.strictMetrologicalJointOnlyWindow !== (cmp(jointF, half) > 0n && cmp(localF, half) <= 0n) ||
      c.phaseCorrectionRequired !== w.n < 0n ||
      !Object.is(c.requiresLocallyAlignedOperatingPhase, true) ||
      !Object.is(c.finiteStatisticalWitnessEstablished, false) ||
      !Object.is(c.hardwareMeasurementExecuted, false)
    )
      return fail('explicit density or POVM information mismatch');
    const { artifactDigest, ...payload } = c;
    if (
      createHash('sha256')
        .update(JSON.stringify([r, payload]))
        .digest('hex') !== artifactDigest
    )
      return fail('digest mismatch');
    return {
      status: 'verified-exact-hybrid-trace-speed-metrology' as const,
      certificate: { artifactDigest, independentFourOutcomeProductAndBellCfi: true as const },
    };
  } catch (e) {
    return fail(e instanceof Error ? e.message : 'invalid probe proof');
  }
}
