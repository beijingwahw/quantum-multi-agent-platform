/** Exact address-tag phase erasure diagnostic from arXiv:2612.45976v1
 * Sec. Quantum counting with classical feedback / Fig.1(b). This does
 * not implement teleportation, hardware communication or security. */
export interface FeedbackPhaseErasureRequest {
  readonly tagBits: number;
  readonly addresses: ReadonlyArray<{
    readonly id: string;
    readonly tag: number;
    readonly weight: number;
  }>;
  readonly trueXOutcome: number;
  readonly reportedXOutcome: number;
}
function gcd(a: bigint, b: bigint) {
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}
const fraction = (n: bigint, d: bigint) => {
  const g = gcd(n, d);
  return { numerator: (n / g).toString(), denominator: (d / g).toString() };
};
function parity(x: number) {
  let p = 0;
  while (x) {
    x &= x - 1;
    p ^= 1;
  }
  return p;
}
export function evaluateFeedbackPhaseErasure(r: FeedbackPhaseErasureRequest) {
  if (
    !Number.isSafeInteger(r.tagBits) ||
    r.tagBits < 1 ||
    r.tagBits > 20 ||
    r.addresses.length < 1 ||
    r.addresses.length > 4096 ||
    !Number.isSafeInteger(r.trueXOutcome) ||
    !Number.isSafeInteger(r.reportedXOutcome) ||
    r.trueXOutcome < 0 ||
    r.reportedXOutcome < 0 ||
    r.trueXOutcome >= 2 ** r.tagBits ||
    r.reportedXOutcome >= 2 ** r.tagBits
  )
    throw new RangeError('Invalid bounded phase erasure tags/outcomes');
  const ids = new Set<string>(),
    groups = new Map<number, bigint>();
  let total = 0n,
    overlap = 0n;
  const mismatch = r.trueXOutcome ^ r.reportedXOutcome;
  for (const a of r.addresses) {
    if (
      typeof a.id !== 'string' ||
      !a.id.trim() ||
      a.id.length > 128 ||
      ids.has(a.id) ||
      !Number.isSafeInteger(a.tag) ||
      a.tag < 0 ||
      a.tag >= 2 ** r.tagBits ||
      !Number.isSafeInteger(a.weight) ||
      a.weight < 0 ||
      a.weight > 1_000_000
    )
      throw new RangeError('Invalid address/tag mass');
    ids.add(a.id);
    const w = BigInt(a.weight);
    total += w;
    groups.set(a.tag, (groups.get(a.tag) ?? 0n) + w);
    overlap += parity(a.tag & mismatch) ? -w : w;
  }
  if (total === 0n) throw new RangeError('Zero address state mass');
  const squared = total * total;
  // Average over independent uniform incorrect/fake replies:
  // E_y (-1)^((tag xor tag') dot y) = 0 for unequal tags, 1 otherwise.
  const dephased = [...groups.values()].reduce((s, w) => s + w * w, 0n);
  return {
    trueOutcomeProbability: fraction(1n, 1n << BigInt(r.tagBits)),
    chosenCorrectionFidelity: fraction(overlap * overlap, squared),
    actualReplyCorrectionFidelity: fraction(1n, 1n),
    independentUniformReplyAverageFidelity: fraction(dephased, squared),
    nonzeroDistinctTags: [...groups.values()].filter((x) => x > 0n).length,
    scope: 'exact-address-phase-coherence-not-full-distributed-protocol' as const,
  };
}
