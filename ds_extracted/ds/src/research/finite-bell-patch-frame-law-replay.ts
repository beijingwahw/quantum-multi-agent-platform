import { createHash } from 'node:crypto';
import { parseExactProbabilityFraction } from './exact-probability.js';
import type {
  compileFiniteBellPatchFrameLaw,
  FiniteBellPatchFrameLawRequest,
} from './finite-bell-patch-frame-law.js';
export type FiniteBellPatchFrameLawReport = ReturnType<typeof compileFiniteBellPatchFrameLaw>;
/** Independent finite patch law replay via the exact Walsh character product
 * of independent binary edge faults, followed by inverse butterflies and
 * explicit Bell-share projection. No physical fault-pattern enumeration. */
export function verifyFiniteBellPatchFrameLaw(
  input: FiniteBellPatchFrameLawRequest,
  claimed: FiniteBellPatchFrameLawReport,
  maxWalshWork: number,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    scope = 'independent-Walsh-exact-binary-patch-frame-law-and-seam-observation-replay' as const,
    w = r.width,
    h = r.height,
    safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b;
  if (
    !safe(w, 2, 5) ||
    !safe(h, 1, 5) ||
    h % 2 !== 1 ||
    !['bell-shared', 'alternating'].includes(r.ownership) ||
    !safe(r.maxFaultShareEvaluations, 1, 2_000_000) ||
    !safe(r.maxIntegerBits, 1, 65536) ||
    !safe(maxWalshWork, 1, 20_000_000)
  )
    throw new RangeError('Invalid patch Walsh replay');
  if (p.certificate === null)
    return { status: 'producer-withheld' as const, scope, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      scope,
      reason,
      certificate: null,
    }),
    prob = parseExactProbabilityFraction(
      r.bitFlip.numerator,
      r.bitFlip.denominator,
      r.maxIntegerBits,
    ),
    seam = w - 1,
    mid = (h - 1) / 2,
    checks = h * seam,
    edges = w * h + (w - 1) * (h - 1),
    shares = r.ownership === 'bell-shared' ? 2 ** seam : 1,
    senderBits = mid * seam + (r.ownership === 'bell-shared' ? seam : Math.ceil(seam / 2)),
    receiverBits = mid * seam + (r.ownership === 'bell-shared' ? seam : Math.floor(seam / 2));
  if (
    edges > 18 ||
    senderBits > 6 ||
    receiverBits > 6 ||
    2 ** edges * shares > r.maxFaultShareEvaluations
  )
    return mismatch('producer patch budget not valid');
  const size = 2 ** (checks + 1),
    work = size * edges + ((checks + 1) * size) / 2 + size * shares;
  if (work > maxWalshWork)
    return { status: 'walsh-replay-budget-exhausted' as const, scope, certificate: null };
  const signatures = Array<number>(edges).fill(0),
    leftEdges = Array.from({ length: h }, (_, row) => row * w);
  for (let row = 0; row < h; row++)
    for (let col = 0; col < seam; col++) {
      const bit = 1 << (row * seam + col);
      signatures[row * w + col]! |= bit;
      signatures[row * w + col + 1]! |= bit;
      if (row > 0) signatures[w * h + (row - 1) * seam + col]! |= bit;
      if (row < h - 1) signatures[w * h + row * seam + col]! |= bit;
    }
  const masks = [...signatures];
  for (const i of leftEdges) signatures[i]! |= 1 << checks;
  const parity = (x: number) => {
      let s = 0;
      while (x) {
        s ^= 1;
        x &= x - 1;
      }
      return s;
    },
    F = Array.from({ length: size }, (_, u) =>
      signatures.reduce((z, s) => z * (parity(u & s) ? prob.q - 2n * prob.p : prob.q), 1n),
    );
  for (let stride = 1; stride < size; stride *= 2)
    for (let j = 0; j < size; j += 2 * stride)
      for (let k = 0; k < stride; k++) {
        const a = F[j + k]!,
          b = F[j + k + stride]!;
        F[j + k] = a + b;
        F[j + k + stride] = a - b;
      }
  const masses = new Map<string, bigint>(),
    bitString = (x: number, n: number) =>
      Array.from({ length: n }, (_, i) => (x & (1 << i) ? '1' : '0')).join(''),
    A = Array.from({ length: 2 ** senderBits }, (_, i) => bitString(i, senderBits)),
    B = Array.from({ length: 2 ** receiverBits }, (_, i) => bitString(i, receiverBits)),
    D = prob.q ** BigInt(edges) * BigInt(shares),
    localMask = (1 << (mid * seam)) - 1,
    centerMask = (1 << seam) - 1;
  for (let v = 0; v < size; v++) {
    if (F[v]! < 0n || F[v]! % BigInt(size) !== 0n)
      throw new Error('Walsh inverse mass is not a nonnegative integer');
    const mass = F[v]! / BigInt(size);
    if (mass === 0n) continue;
    const top = v & localMask,
      center = (v >> (mid * seam)) & centerMask,
      bottom = (v >> ((mid + 1) * seam)) & localMask,
      hidden = (v >> checks) & 1;
    for (let s = 0; s < shares; s++) {
      let a = top,
        b = bottom;
      if (r.ownership === 'bell-shared') {
        a |= s << (mid * seam);
        b |= (s ^ center) << (mid * seam);
      } else {
        for (let k = 0; k < seam; k++) {
          const bit = (center >> k) & 1;
          if (k % 2 === 0) a |= bit << (mid * seam + k / 2);
          else b |= bit << (mid * seam + (k - 1) / 2);
        }
      }
      const key = `${a},${b},${hidden}`;
      masses.set(key, (masses.get(key) ?? 0n) + mass);
    }
  }
  if ([...masses.values()].reduce((z, x) => z + x, 0n) !== D)
    throw new Error('Walsh projection normalization failed');
  const atoms = [...masses]
      .map(([key, n]) => {
        const [a, b, c] = key.split(',').map(Number);
        return {
          a: a!,
          b: b!,
          c: c!,
          sender: A[a!]!,
          receiver: B[b!]!,
          hiddenBit: c === 0 ? 0 : 1,
          numerator: n.toString(),
        };
      })
      .sort((x, y) => x.a - y.a || x.b - y.b || x.c - y.c)
      .map(({ a: _, b: __, c: ___, ...x }) => x),
    law = {
      senderRecords: A,
      receiverRecords: B,
      denominator: D.toString(),
      atoms,
      maxIntegerBits: r.maxIntegerBits,
    },
    digest = createHash('sha256')
      .update(JSON.stringify([w, h, r.ownership, r.bitFlip, masks, leftEdges, law]))
      .digest('hex');
  const expected = {
    modelDigest: digest,
    law,
    edges,
    interiorChecks: checks,
    seamChecks: seam,
    faultPatterns: 2 ** edges,
    shareChoices: shares,
    faultShareEvaluations: 2 ** edges * shares,
    senderBits,
    receiverBits,
    checkSupportMasks: masks,
    leftRoughEdgeIndices: leftEdges,
    asymptoticAreaLawEstablished: false,
    hardwareNoiseMeasured: false,
  };
  if (JSON.stringify(c) !== JSON.stringify(expected))
    return mismatch('complete Walsh-reconstructed patch law or geometry differs');
  return {
    status: 'verified-exact-finite-patch-frame-law' as const,
    scope,
    certificate: {
      modelDigest: digest,
      walshWork: work,
      characterStates: size,
      lawAtoms: atoms.length,
      asymptoticAreaLawEstablished: false as const,
    },
  };
}
