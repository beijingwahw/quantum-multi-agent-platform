import { createHash } from 'node:crypto';
import { parseExactProbabilityFraction } from './exact-probability.js';
import type { FiniteBinaryFrameLaw } from './finite-selective-binary-frame-decoder.js';
export interface FiniteBellPatchFrameLawRequest {
  readonly width: number;
  readonly height: number;
  readonly ownership: 'bell-shared' | 'alternating';
  readonly bitFlip: { readonly numerator: string; readonly denominator: string };
  readonly maxFaultShareEvaluations: number;
  readonly maxIntegerBits: number;
}
/** Exact finite unrotated CSS rectangular graph observation model of
 * arXiv:2612.08578 Sec. II.1. Every horizontal edge has its own rough
 * terminal when needed; middle-row checks are Bell-shared or assigned
 * alternately in full. Hidden frame is parity of the left rough edges. */
export function compileFiniteBellPatchFrameLaw(input: FiniteBellPatchFrameLawRequest) {
  const r = structuredClone(input),
    scope = 'exact-finite-CSS-patch-binary-fault-and-declared-seam-observation-law' as const,
    w = r.width,
    h = r.height,
    safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b;
  if (
    !safe(w, 2, 5) ||
    !safe(h, 1, 5) ||
    h % 2 !== 1 ||
    !['bell-shared', 'alternating'].includes(r.ownership) ||
    !safe(r.maxFaultShareEvaluations, 1, 2_000_000) ||
    !safe(r.maxIntegerBits, 1, 65536)
  )
    throw new RangeError('Invalid finite Bell patch geometry');
  const p = parseExactProbabilityFraction(
      r.bitFlip.numerator,
      r.bitFlip.denominator,
      r.maxIntegerBits,
    ),
    edges = w * h + (w - 1) * (h - 1),
    seam = w - 1,
    mid = (h - 1) / 2;
  if (edges > 18)
    return {
      status: 'patch-fault-enumeration-dimension-exhausted' as const,
      scope,
      certificate: null,
    };
  const shareCount = r.ownership === 'bell-shared' ? 2 ** seam : 1,
    work = 2 ** edges * shareCount,
    senderBits = mid * seam + (r.ownership === 'bell-shared' ? seam : Math.ceil(seam / 2)),
    receiverBits = mid * seam + (r.ownership === 'bell-shared' ? seam : Math.floor(seam / 2));
  if (work > r.maxFaultShareEvaluations || senderBits > 6 || receiverBits > 6)
    return { status: 'patch-fault-share-budget-exhausted' as const, scope, certificate: null };
  const masks: number[] = [],
    leftEdges: number[] = [];
  for (let row = 0; row < h; row++)
    for (let col = 0; col < w; col++) {
      let x = 0;
      if (col > 0) x |= 1 << (row * seam + col - 1);
      if (col < seam) x |= 1 << (row * seam + col);
      if (col === 0) leftEdges.push(masks.length);
      masks.push(x);
    }
  for (let row = 0; row < h - 1; row++)
    for (let col = 0; col < seam; col++)
      masks.push((1 << (row * seam + col)) | (1 << ((row + 1) * seam + col)));
  const checkBig = (x: bigint) => {
    if (x.toString(2).length > r.maxIntegerBits)
      throw new RangeError('Finite patch integer mass budget exceeded');
    return x;
  };
  const denominator = checkBig(p.q ** BigInt(edges) * BigInt(shareCount)),
    weights = Array.from({ length: edges + 1 }, (_, k) =>
      checkBig(p.p ** BigInt(k) * (p.q - p.p) ** BigInt(edges - k)),
    ),
    bitString = (x: number, bits: number) =>
      Array.from({ length: bits }, (_, i) => (x & (1 << i) ? '1' : '0')).join(''),
    leftMask = leftEdges.reduce((m, i) => m | (1 << i), 0),
    pop = (x: number) => {
      let n = 0;
      while (x) {
        x &= x - 1;
        n++;
      }
      return n;
    };
  const A = Array.from({ length: 2 ** senderBits }, (_, i) => bitString(i, senderBits)),
    B = Array.from({ length: 2 ** receiverBits }, (_, i) => bitString(i, receiverBits)),
    mass = new Map<string, bigint>(),
    localMask = (1 << (mid * seam)) - 1,
    seamMask = (1 << seam) - 1;
  for (let fault = 0; fault < 2 ** edges; fault++) {
    const weight = weights[pop(fault)]!;
    if (weight === 0n) continue;
    let syn = 0;
    for (let k = 0; k < edges; k++) if (fault & (1 << k)) syn ^= masks[k]!;
    const bit = pop(fault & leftMask) % 2,
      top = syn & localMask,
      center = (syn >> (mid * seam)) & seamMask,
      bottom = (syn >> ((mid + 1) * seam)) & localMask;
    for (let share = 0; share < shareCount; share++) {
      let sender = top,
        receiver = bottom;
      if (r.ownership === 'bell-shared') {
        sender |= share << (mid * seam);
        receiver |= (center ^ share) << (mid * seam);
      } else {
        let ia = mid * seam,
          ib = mid * seam;
        for (let j = 0; j < seam; j++) {
          const x = (center >> j) & 1;
          if (j % 2 === 0) sender |= x << ia++;
          else receiver |= x << ib++;
        }
      }
      const key = `${sender},${receiver},${bit}`;
      mass.set(key, checkBig((mass.get(key) ?? 0n) + weight));
    }
  }
  if ([...mass.values()].reduce((z, n) => z + n, 0n) !== denominator)
    throw new Error('Finite Bell patch law normalization failed');
  const atoms = [...mass]
      .map(([key, n]) => {
        const [a, b, c] = key.split(',').map(Number);
        return {
          sender: A[a!]!,
          receiver: B[b!]!,
          hiddenBit: c === 0 ? (0 as const) : (1 as const),
          numerator: n.toString(),
          a: a!,
          b: b!,
          c: c!,
        };
      })
      .sort((x, y) => x.a - y.a || x.b - y.b || x.c - y.c)
      .map(({ a: _, b: __, c: ___, ...x }) => x),
    law: FiniteBinaryFrameLaw = {
      senderRecords: A,
      receiverRecords: B,
      denominator: denominator.toString(),
      atoms,
      maxIntegerBits: r.maxIntegerBits,
    };
  return {
    status: 'compiled-exact-finite-patch-frame-law' as const,
    scope,
    certificate: {
      modelDigest: createHash('sha256')
        .update(JSON.stringify([r.width, r.height, r.ownership, r.bitFlip, masks, leftEdges, law]))
        .digest('hex'),
      law,
      edges,
      interiorChecks: h * seam,
      seamChecks: seam,
      faultPatterns: 2 ** edges,
      shareChoices: shareCount,
      faultShareEvaluations: work,
      senderBits,
      receiverBits,
      checkSupportMasks: masks,
      leftRoughEdgeIndices: leftEdges,
      asymptoticAreaLawEstablished: false as const,
      hardwareNoiseMeasured: false as const,
    },
  };
}
