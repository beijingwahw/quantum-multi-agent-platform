import { createHash } from 'node:crypto';
import {
  exactProbability,
  conditionalExactProbability,
  serializeExactProbability,
} from './exact-probability.js';
import {
  boundedComplexRational,
  serializeSignedRational as rs,
  type GaussianRationalInput,
  type GaussianRational as C,
} from './bounded-complex-rational.js';
export type SharedPhotonComplexAmplitude = GaussianRationalInput;
export interface SharedPhotonBellRequest {
  readonly contextId: string;
  /** Accepted local atom vector in the +/- basis when the photon took that arm. */
  readonly armA: {
    readonly plus: SharedPhotonComplexAmplitude;
    readonly minus: SharedPhotonComplexAmplitude;
  };
  readonly armB: {
    readonly plus: SharedPhotonComplexAmplitude;
    readonly minus: SharedPhotonComplexAmplitude;
  };
  /** Overlap/phase factor of the two collected wavepackets AFTER known phase correction; |z|<=1. */
  readonly residualCoherence: SharedPhotonComplexAmplitude;
  readonly maxIntegerBits: number;
}
export interface CollectedPhotonBellRequest {
  readonly contextId: string;
  /** Eq.35 local accepted amplitude: B0 for empty memory, t0/t1 for photon collection. */
  readonly nodeA: {
    readonly emptyReturnB0: SharedPhotonComplexAmplitude;
    readonly collectedT0: SharedPhotonComplexAmplitude;
    readonly collectedT1: SharedPhotonComplexAmplitude;
  };
  readonly nodeB: {
    readonly emptyReturnB0: SharedPhotonComplexAmplitude;
    readonly collectedT0: SharedPhotonComplexAmplitude;
    readonly collectedT1: SharedPhotonComplexAmplitude;
  };
  readonly residualCoherence: SharedPhotonComplexAmplitude;
  readonly maxIntegerBits: number;
}
/** Exact reduced two-path accepted-sector density calculation, in the
 * {|++>,|+->,|-+>,|-->} basis. Initial and final balanced splitters each
 * contribute 1/sqrt(2); unequal amplitudes, common plus leakage, phase, and
 * wavepacket overlap affect herald statistics and target Bell fidelity.
 * Inspired by arXiv:2612.41082v1 Eq.37 and Sec.VII.1, not a device simulation. */
function evaluate(r: SharedPhotonBellRequest | CollectedPhotonBellRequest) {
  const bits = r.maxIntegerBits;
  if (
    typeof r.contextId !== 'string' ||
    r.contextId.trim().length === 0 ||
    r.contextId.length > 256 ||
    !Number.isSafeInteger(bits) ||
    bits < 1 ||
    bits > 4096
  )
    throw new RangeError('Invalid shared photon amplitude context');
  const { add, scale, pc, norm, cmul, conj, cadd, cscale, zero, one, normV, contraction } =
    boundedComplexRational(bits);
  type V = readonly [C, C];
  const local = (n: CollectedPhotonBellRequest['nodeA']) => {
    const b0 = pc(n.emptyReturnB0),
      t0 = pc(n.collectedT0),
      t1 = pc(n.collectedT1);
    for (const c of [b0, t0, t1]) contraction(norm(c));
    const empty: V = [cscale(cadd(one, cscale(b0, -1n)), 1n, 2n), cscale(cadd(one, b0), 1n, 2n)];
    const collected: V = [cscale(cadd(t0, cscale(t1, -1n)), 1n, 2n), cscale(cadd(t0, t1), 1n, 2n)];
    return { empty, collected };
  };
  const rawLocal = 'nodeA' in r;
  const a = rawLocal
    ? local(r.nodeA)
    : { empty: [one, zero] as V, collected: [pc(r.armA.plus), pc(r.armA.minus)] as V };
  const b = rawLocal
    ? local(r.nodeB)
    : { empty: [one, zero] as V, collected: [pc(r.armB.plus), pc(r.armB.minus)] as V };
  const z = pc(r.residualCoherence),
    nz = norm(z);
  for (const v of [a.empty, a.collected, b.empty, b.collected]) contraction(normV(v));
  contraction(nz);
  const kron = (x: V, y: V): readonly C[] => x.flatMap((u) => y.map((v) => cmul(u, v)));
  const pathA = kron(a.collected, b.empty),
    pathB = kron(a.empty, b.collected);
  const total = add(normV(pathA), normV(pathB));
  const overlap = pathA.reduce((sum, x, i) => cadd(sum, cmul(x, conj(pathB[i]!))), zero);
  const cross = cmul(z, overlap).re;
  const port = (sign: bigint) => {
    const click = scale(add(total, scale(cross, sign * 2n)), 1n, 4n);
    // Multiplying the Bell overlap by sqrt(2) avoids introducing irrational coefficients.
    const u = cadd(pathA[2]!, cscale(pathA[1]!, sign)),
      v = cadd(pathB[2]!, cscale(pathB[1]!, sign));
    const correct = scale(
      add(add(norm(u), norm(v)), scale(cmul(cmul(z, u), conj(v)).re, 2n * sign)),
      1n,
      8n,
    );
    const p = exactProbability(click.n, click.d, bits),
      q = exactProbability(correct.n, correct.d, bits);
    if (q.p * p.q > p.p * q.q) throw new Error('Shared photon correct mass exceeds port mass');
    const conditional = conditionalExactProbability(q, p, bits);
    return {
      click,
      correct,
      report: {
        acceptedClick: serializeExactProbability(p),
        correctBellAndClick: serializeExactProbability(q),
        conditionalBellFidelity:
          conditional === null ? null : serializeExactProbability(conditional),
      },
    };
  };
  const plus = port(1n),
    minus = port(-1n),
    accepted = add(plus.click, minus.click),
    correctBoth = add(plus.correct, minus.correct);
  const p = exactProbability(accepted.n, accepted.d, bits),
    q = exactProbability(correctBoth.n, correctBoth.d, bits),
    conditional = conditionalExactProbability(q, p, bits);
  const sc = (x: C) => ({ re: rs(x.re), im: rs(x.im) });
  return {
    contextDigest: createHash('sha256')
      .update(
        JSON.stringify({
          id: r.contextId,
          form: rawLocal ? 'local-transfer' : 'ideal-empty-arm',
          armA: { empty: a.empty.map(sc), collected: a.collected.map(sc) },
          armB: { empty: b.empty.map(sc), collected: b.collected.map(sc) },
          z: sc(z),
        }),
      )
      .digest('hex'),
    plusPort: plus.report,
    minusPort: minus.report,
    localCollectionProbability: { a: rs(normV(a.collected)), b: rs(normV(b.collected)) },
    localEmptyReturnProbability: { a: rs(normV(a.empty)), b: rs(normV(b.empty)) },
    acceptedPerSharedPhoton: serializeExactProbability(p),
    targetBellAndAccepted: serializeExactProbability(q),
    weightedConditionalBellFidelity:
      conditional === null ? null : serializeExactProbability(conditional),
    coherenceMagnitudeSquared: rs(nz),
    evidenceOrigin: 'declared-model' as const,
    clickAloneCertifiesQubitReturn: false as const,
    hardwareAdvantageClaimAllowed: false as const,
  };
}

export function evaluateSharedPhotonBellAmplitudes(r: SharedPhotonBellRequest) {
  return evaluate(r);
}
/** Eq.35–37 including nonideal empty-memory returns and collected branch amplitudes. */
export function evaluateCollectedPhotonBellFromLocalAmplitudes(r: CollectedPhotonBellRequest) {
  return evaluate(r);
}
