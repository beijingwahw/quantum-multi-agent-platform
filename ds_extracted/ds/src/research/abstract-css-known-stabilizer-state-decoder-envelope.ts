import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import { oddParity, binaryMaskToRow, gf2Rank } from './binary-linear.js';
import {
  certifyAbstractCssRepeatedFaultDecoderEnvelope,
  type AbstractCssRepeatedFaultDecoderEnvelopeRequest,
} from './abstract-css-repeated-fault-decoder-envelope.js';
import { verifyAbstractCssRepeatedFaultDecoderEnvelope } from './abstract-css-repeated-fault-decoder-envelope-replay.js';
export interface AbstractCssKnownStabilizerStateDecoderEnvelopeRequest {
  readonly decoder: AbstractCssRepeatedFaultDecoderEnvelopeRequest;
  readonly maximumIndependentDecoderWork: number;
  /** Independent commuting logical stabilizers of a declared *known*
   * pure stabilizer state. This metric is not unknown-state protection. */
  readonly knownLogicalStateGenerators: ReadonlyArray<{
    readonly x: string;
    readonly z: string;
  }>;
  readonly maximumStateWork: number;
}
/** Group original verified Pauli-error cosets by the expanded stabilizer
 * of a declared known pure state. Unknown-logical MAP remains separate. */
export function certifyAbstractCssKnownStabilizerStateDecoderEnvelope(
  input: AbstractCssKnownStabilizerStateDecoderEnvelopeRequest,
) {
  const r = structuredClone(input),
    scope =
      'finite-declared-CSS-known-pure-stabilizer-state-decoder-envelope-not-general-logical-preservation' as const,
    safe = (x: number, min: number, max: number) => Number.isSafeInteger(x) && x >= min && x <= max;
  if (
    !safe(r.maximumIndependentDecoderWork, 1, 100000000) ||
    !safe(r.maximumStateWork, 1, 100000000)
  )
    throw new RangeError('Invalid known-state decoder work cap');
  const decoder = certifyAbstractCssRepeatedFaultDecoderEnvelope(r.decoder),
    decoderReplay = verifyAbstractCssRepeatedFaultDecoderEnvelope(
      r.decoder,
      decoder,
      r.maximumIndependentDecoderWork,
    );
  if (!decoder.certificate || !decoderReplay.certificate)
    return {
      status: 'known-state-original-unknown-logical-decoder-withheld' as const,
      scope,
      certificate: null,
    };
  const m = r.decoder.census.rounds[0]!,
    data = m.dataIds,
    n = data.length;
  if (
    !safe(n, 1, 16) ||
    r.knownLogicalStateGenerators.length > n ||
    r.knownLogicalStateGenerators.some(
      (g) => g.x.length !== n || g.z.length !== n || !/^[01]+$/.test(g.x) || !/^[01]+$/.test(g.z),
    )
  )
    throw new RangeError('Invalid original bounded known pure stabilizer state vector');
  const mask = (v: string) =>
      [...v].reduce((s, b, i) => (b === '1' ? s | (1n << BigInt(i)) : s), 0n),
    pack = (x: string, z: string) => mask(x) | (mask(z) << BigInt(n)),
    half = (1n << BigInt(n)) - 1n,
    rows0 = m.checks.map((ch) => {
      const v = ch.dataIds.reduce((s, id) => s | (1n << BigInt(data.indexOf(id))), 0n);
      return ch.basis === 'X' ? v : v << BigInt(n);
    }),
    added = r.knownLogicalStateGenerators.map((g) => pack(g.x, g.z)),
    all = [...rows0, ...added],
    commute = (x: bigint, y: bigint) =>
      !oddParity((x & half & (y >> BigInt(n))) ^ ((x >> BigInt(n)) & (y & half)));
  if (
    !all.every((x) => all.every((y) => commute(x, y))) ||
    gf2Rank(all) !== n ||
    gf2Rank(rows0) + added.length !== n ||
    added.some((x) => x === 0n)
  )
    throw new RangeError(
      'Original declared state is not an independent complete commuting stabilizer extension',
    );
  const d = decoder.certificate,
    entries = d.rows.reduce((s, row) => s + row.cosets.length, 0),
    work =
      BigInt(entries) * BigInt(entries + 2 * n + (1 << n) + 20) +
      BigInt((m.checks.length * 2 + added.length) * (1 << n));
  if (work > BigInt(r.maximumStateWork))
    return {
      status: 'known-state-independent-coset-work-withheld' as const,
      scope,
      certificate: null,
    };
  const pivots = new Map<number, bigint>();
  for (let row of all) {
    while (row) {
      const i = row.toString(2).length - 1,
        old = pivots.get(i);
      if (old === undefined) {
        pivots.set(i, row);
        break;
      }
      row ^= old;
    }
  }
  const basis = [...pivots.entries()].sort((a, b) => b[0] - a[0]),
    canonical = (x: bigint) => {
      for (const [i, b] of basis) if (x & (1n << BigInt(i))) x ^= b;
      return binaryMaskToRow(x & half, n) + ':' + binaryMaskToRow(x >> BigInt(n), n);
    },
    a = boundedComplexRational(r.decoder.maxRationalBits),
    zero = a.f(0n),
    one = a.f(1n),
    f = (v: { numerator: string; denominator: string }) =>
      a.pc({
        realNumerator: v.numerator,
        imaginaryNumerator: 0,
        denominator: v.denominator,
      }).re,
    cmp = (x: SignedRational, y: SignedRational) => a.sub(x, y).n;
  let knownCorrect = zero;
  const rows = d.rows.map((row) => {
    const groups = new Map<string, { mass: SignedRational; representative: string }>();
    for (const x of row.cosets) {
      const [p, q] = x.coset.split(':') as [string, string],
        key = canonical(pack(p, q)),
        g = groups.get(key),
        mass = f(x.mass);
      groups.set(key, {
        mass: a.add(g?.mass ?? zero, mass),
        representative: g && g.representative < x.coset ? g.representative : x.coset,
      });
    }
    const grouped = [...groups.entries()].sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0)),
      best = grouped.reduce((x, y) => (cmp(x[1].mass, y[1].mass) >= 0n ? x : y));
    knownCorrect = a.add(knownCorrect, best[1].mass);
    return {
      detector: row.detector,
      stateCosets: grouped.map(([stateCoset, v]) => ({
        stateCoset,
        mass: serializeSignedRational(v.mass),
        representativeLogicalCoset: v.representative,
      })),
      selectedStateCoset: best[0],
      selectedRepresentativeLogicalCoset: best[1].representative,
      selectedMass: serializeSignedRational(best[1].mass),
    };
  });
  const enumerated = f(d.enumeratedMass),
    ordinary = f(d.truncatedMapCorrectMass),
    tail = f(d.unexaminedTailMass);
  if (
    cmp(knownCorrect, ordinary) < 0n ||
    cmp(knownCorrect, enumerated) > 0n ||
    cmp(a.add(enumerated, tail), one) !== 0n
  )
    throw new Error('Original known-state coset aggregation contradicts unknown-state MAP bound');
  const certificate = {
    decoder,
    decoderReplay,
    rows,
    logicalQubits: n - gf2Rank(rows0),
    knownStateStabilizerRank: n,
    requiredStateWork: String(work),
    knownStateFailureLower: serializeSignedRational(a.sub(enumerated, knownCorrect)),
    knownStateFailureUpper: serializeSignedRational(a.sub(one, knownCorrect)),
    unknownLogicalFailureLower: d.optimalLogicalFailureLower,
    unknownLogicalFailureUpper: d.optimalLogicalFailureUpper,
    knownMassAdvantage: serializeSignedRational(a.sub(knownCorrect, ordinary)),
    unexaminedTailMass: serializeSignedRational(tail),
    knownPureStabilizerStateOnly: true as const,
    generalLogicalStatePreservationEstablished: false as const,
    hardwareExecuted: false as const,
  };
  return {
    status: 'certified-declared-CSS-known-stabilizer-state-decoder-envelope' as const,
    scope,
    certificate: {
      ...certificate,
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([r, certificate]))
        .digest('hex'),
    },
  };
}
