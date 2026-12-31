import {
  decodeCssFiniteShadow,
  type CssFiniteShadowDecoderRequest,
} from './css-finite-shadow-decoder.js';
import { verifyCssFiniteShadowDecoder } from './css-finite-shadow-decoder-replay.js';
import {
  finiteBitMask,
  finiteBitString,
  finiteBitWeight,
} from './finite-connected-region-closeness.js';
import {
  evaluateCssFiniteStochasticSingleShotMemory,
  type CssFiniteStochasticSingleShotMemoryRequest,
} from './css-finite-stochastic-single-shot-memory.js';
import { verifyCssFiniteStochasticSingleShotMemory } from './css-finite-stochastic-single-shot-memory-replay.js';
export interface CssFiniteShadowMatchedMemoryRequest {
  readonly shadow: Omit<CssFiniteShadowDecoderRequest, 'measuredSyndromes'>;
  readonly memory: Omit<
    CssFiniteStochasticSingleShotMemoryRequest,
    'qubits' | 'checkRows' | 'decoder'
  >;
  readonly maxShadowReplayWork: number;
  readonly maxReferenceWork: number;
  readonly maxMemoryReplayTransitions: number;
}
/** Strong finite classical reference: minimize Hamming adjustment to a
 * realizable syndrome then minimum physical error weight, with deterministic
 * ties. Compare against the finite closeness shadow decoder under identical
 * finite phenomenological noise, terminal recovery and round counts. */
export function compareCssFiniteShadowMatchedMemory(input: CssFiniteShadowMatchedMemoryRequest) {
  const r = structuredClone(input),
    scope =
      'same-finite-CSS-memory-noise-shadow-versus-Hamming-reference-exact-comparison' as const;
  const n = r.shadow.qubits,
    m = r.shadow.checkRows.length;
  if (
    !Number.isSafeInteger(n) ||
    n < 1 ||
    n > 12 ||
    m < 1 ||
    m > 12 ||
    !Number.isSafeInteger(r.maxReferenceWork) ||
    r.maxReferenceWork < 1 ||
    r.maxReferenceWork > 20_000_000
  )
    throw new RangeError('Invalid matched finite memory reference work');
  const measured = Array.from({ length: 2 ** m }, (_, i) => finiteBitString(i, m)),
    request = { ...r.shadow, measuredSyndromes: measured },
    shadow = decodeCssFiniteShadow(request);
  if (
    shadow.certificate === null ||
    verifyCssFiniteShadowDecoder(request, shadow, r.maxShadowReplayWork).certificate === null
  )
    return { status: 'shadow-reference-withheld' as const, scope, certificate: null };
  const H = r.shadow.checkRows.map(finiteBitMask),
    candidate = new Map<number, { mask: number; weight: number }>();
  const baseWork = 2 ** n * (n * m + 1);
  if (baseWork > r.maxReferenceWork)
    return { status: 'hamming-reference-work-exhausted' as const, scope, certificate: null };
  for (let e = 0; e < 2 ** n; e++) {
    const s = H.reduce((z, h, i) => z | (finiteBitWeight(e & h) % 2 !== 0 ? 1 << i : 0), 0),
      w = finiteBitWeight(e),
      old = candidate.get(s);
    if (!old || w < old.weight) candidate.set(s, { mask: e, weight: w });
  }
  const work = baseWork + candidate.size * measured.length * m;
  if (work > r.maxReferenceWork)
    return { status: 'hamming-reference-work-exhausted' as const, scope, certificate: null };
  const reference = measured.map((s) => {
    const y = finiteBitMask(s);
    let best: { syndrome: number; distance: number; error: number } | null = null;
    for (const [syndrome, e] of candidate) {
      const distance = finiteBitWeight(y ^ syndrome);
      if (
        !best ||
        distance < best.distance ||
        (distance === best.distance && syndrome < best.syndrome)
      )
        best = { syndrome, distance, error: e.mask };
    }
    if (best === null) throw new Error('Missing Hamming candidate');
    return { syndrome: s, correction: finiteBitString(best.error, n) };
  });
  const shadowDecoder = shadow.certificate.rows.map((x) => ({
    syndrome: x.measured,
    correction: x.dataCorrection,
  }));
  const arms = [
    { name: 'minimum-Hamming-reference', decoder: reference },
    { name: 'finite-closeness-shadow', decoder: shadowDecoder },
  ].map((a) => {
    const req = { ...r.memory, qubits: n, checkRows: r.shadow.checkRows, decoder: a.decoder },
      memory = evaluateCssFiniteStochasticSingleShotMemory(req),
      replay = verifyCssFiniteStochasticSingleShotMemory(req, memory, r.maxMemoryReplayTransitions);
    return { name: a.name, memory, replay };
  });
  if (arms.some((a) => a.memory.certificate === null || a.replay.certificate === null))
    return { status: 'matched-memory-withheld' as const, scope, certificate: null };
  const a = arms[0]!.memory.certificate!,
    b = arms[1]!.memory.certificate!;
  if (a.rounds.length !== b.rounds.length)
    throw new Error('Matched finite memory round population mismatch');
  const rounds = a.rounds.map((x, i) => {
    const y = b.rounds[i]!,
      u = x.logicalFailure,
      v = y.logicalFailure,
      den = BigInt(u.denominator) * BigInt(v.denominator),
      num =
        BigInt(v.numerator) * BigInt(u.denominator) - BigInt(u.numerator) * BigInt(v.denominator);
    return {
      round: x.round,
      reference: u,
      shadow: v,
      shadowMinusReference: { numerator: num.toString(), denominator: den.toString() },
      interpretation:
        num < 0n
          ? ('shadow-lower' as const)
          : num > 0n
            ? ('shadow-higher' as const)
            : ('equal' as const),
    };
  });
  return {
    status: 'compared-exact-finite' as const,
    scope,
    certificate: {
      shadowModelDigest: shadow.certificate.modelDigest,
      referenceWork: work,
      arms,
      rounds,
      familyThresholdClaimAllowed: false as const,
    },
  };
}
