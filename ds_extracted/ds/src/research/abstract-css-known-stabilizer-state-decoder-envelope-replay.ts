import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import { verifyAbstractCssRepeatedFaultDecoderEnvelope } from './abstract-css-repeated-fault-decoder-envelope-replay.js';
import type {
  AbstractCssKnownStabilizerStateDecoderEnvelopeRequest,
  certifyAbstractCssKnownStabilizerStateDecoderEnvelope,
} from './abstract-css-known-stabilizer-state-decoder-envelope.js';
export type AbstractCssKnownStabilizerStateDecoderEnvelopeReport = ReturnType<
  typeof certifyAbstractCssKnownStabilizerStateDecoderEnvelope
>;
/** Independent full stabilizer span and commuting binary Pauli check;
 * compare original cosets by explicit minimum representative. */
export function verifyAbstractCssKnownStabilizerStateDecoderEnvelope(
  input: AbstractCssKnownStabilizerStateDecoderEnvelopeRequest,
  claimed: AbstractCssKnownStabilizerStateDecoderEnvelopeReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (!c) return { status: 'producer-withheld' as const, certificate: null };
  try {
    const safe = (x: number, min: number, max: number) =>
      Number.isSafeInteger(x) && x >= min && x <= max;
    if (
      !safe(r.maximumIndependentDecoderWork, 1, 100000000) ||
      !safe(r.maximumStateWork, 1, 100000000)
    )
      return mismatch('Original known-state work cap invalid');
    const replay = verifyAbstractCssRepeatedFaultDecoderEnvelope(
      r.decoder,
      c.decoder,
      r.maximumIndependentDecoderWork,
    );
    if (
      !replay.certificate ||
      Object.is(c.decoder.certificate, null) ||
      JSON.stringify(replay) !== JSON.stringify(c.decoderReplay)
    )
      return mismatch('Original unknown-state decoder table proof differs');
    const m = r.decoder.census.rounds[0]!,
      data = m.dataIds,
      n = data.length,
      d = c.decoder.certificate;
    if (
      !safe(n, 1, 16) ||
      r.knownLogicalStateGenerators.length > n ||
      r.knownLogicalStateGenerators.some(
        (g) => g.x.length !== n || g.z.length !== n || !/^[01]+$/.test(g.x) || !/^[01]+$/.test(g.z),
      )
    )
      return mismatch('Original known pure stabilizer state vectors invalid');
    const entries = d.rows.reduce((s, row) => s + row.cosets.length, 0),
      work =
        BigInt(entries) * BigInt(entries + 2 * n + (1 << n) + 20) +
        BigInt((m.checks.length * 2 + r.knownLogicalStateGenerators.length) * (1 << n));
    if (work > BigInt(r.maximumStateWork))
      return mismatch('Original full stabilizer span work cap exceeded');
    type Vector = { x: number[]; z: number[] };
    const rows0: Vector[] = m.checks.map((ch) => ({
        x: data.map((id) => (ch.basis === 'X' && ch.dataIds.includes(id) ? 1 : 0)),
        z: data.map((id) => (ch.basis === 'Z' && ch.dataIds.includes(id) ? 1 : 0)),
      })),
      added: Vector[] = r.knownLogicalStateGenerators.map((g) => ({
        x: [...g.x].map(Number),
        z: [...g.z].map(Number),
      })),
      all = [...rows0, ...added],
      commute = (x: Vector, y: Vector) =>
        x.x.reduce((s, v, i) => s + v * y.z[i]! + x.z[i]! * y.x[i]!, 0) % 2 === 0;
    if (!all.every((x) => all.every((y) => commute(x, y))))
      return mismatch('Original declared stabilizer extension does not commute');
    const encode = (x: Vector) =>
        [...x.x, ...x.z].reduce((s, v, i) => s | (BigInt(v) << BigInt(i)), 0n),
      span = (rows: Vector[]) => {
        let s = new Set([0n]);
        for (const row of rows) {
          const b = encode(row);
          s = new Set([...s, ...[...s].map((x) => x ^ b)]);
          if (s.size > 2 ** n)
            throw new Error('Original declared state group larger than maximum commuting rank');
        }
        return [...s];
      },
      originalSpan = span(rows0),
      extendedSpan = span(all);
    if (extendedSpan.length !== 2 ** n || originalSpan.length * 2 ** added.length !== 2 ** n)
      return mismatch('Original known state complete independent stabilizer rank differs');
    const canonical = (coset: string) => {
      const [x, z] = coset.split(':') as [string, string],
        v = encode({ x: [...x].map(Number), z: [...z].map(Number) }),
        least = extendedSpan.reduce((min, b) => {
          const q = v ^ b;
          return q < min ? q : min;
        }, v);
      return (
        Array.from({ length: n }, (_, i) => ((least & (1n << BigInt(i))) !== 0n ? '1' : '0')).join(
          '',
        ) +
        ':' +
        Array.from({ length: n }, (_, i) =>
          (least & (1n << BigInt(n + i))) !== 0n ? '1' : '0',
        ).join('')
      );
    };
    const a = boundedComplexRational(r.decoder.maxRationalBits),
      zero = a.f(0n),
      one = a.f(1n),
      f = (x: { numerator: string; denominator: string }) =>
        a.pc({
          realNumerator: x.numerator,
          imaginaryNumerator: 0,
          denominator: x.denominator,
        }).re,
      cmp = (x: SignedRational, y: SignedRational) => x.n * y.d - y.n * x.d;
    let knownCorrect = zero;
    const rows = d.rows.map((row) => {
      const mapped = row.cosets.map((x) => ({
          original: x.coset,
          state: canonical(x.coset),
          mass: f(x.mass),
        })),
        keys = [...new Set(mapped.map((x) => x.state))].sort(),
        groups = keys.map((stateCoset) => {
          const group = mapped.filter((x) => x.state === stateCoset);
          return {
            stateCoset,
            mass: group.reduce((s, v) => a.add(s, v.mass), zero),
            representativeLogicalCoset: group.map((x) => x.original).sort()[0]!,
          };
        }),
        best = groups.reduce((x, y) => (cmp(x.mass, y.mass) >= 0n ? x : y));
      knownCorrect = a.add(knownCorrect, best.mass);
      return {
        detector: row.detector,
        stateCosets: groups.map((x) => ({
          ...x,
          mass: serializeSignedRational(x.mass),
          representativeLogicalCoset: x.representativeLogicalCoset,
        })),
        selectedStateCoset: best.stateCoset,
        selectedRepresentativeLogicalCoset: best.representativeLogicalCoset,
        selectedMass: serializeSignedRational(best.mass),
      };
    });
    const known = f(d.enumeratedMass),
      ordinary = f(d.truncatedMapCorrectMass),
      tail = f(d.unexaminedTailMass);
    if (
      cmp(knownCorrect, ordinary) < 0n ||
      cmp(knownCorrect, known) > 0n ||
      cmp(a.add(known, tail), one) !== 0n
    )
      return mismatch('Original known-state probability grouping contradicted');
    const expected = {
        decoder: c.decoder,
        decoderReplay: replay,
        rows,
        logicalQubits: n - Math.log2(originalSpan.length),
        knownStateStabilizerRank: n,
        requiredStateWork: String(work),
        knownStateFailureLower: serializeSignedRational(a.sub(known, knownCorrect)),
        knownStateFailureUpper: serializeSignedRational(a.sub(one, knownCorrect)),
        unknownLogicalFailureLower: d.optimalLogicalFailureLower,
        unknownLogicalFailureUpper: d.optimalLogicalFailureUpper,
        knownMassAdvantage: serializeSignedRational(a.sub(knownCorrect, ordinary)),
        unexaminedTailMass: serializeSignedRational(tail),
        knownPureStabilizerStateOnly: true as const,
        generalLogicalStatePreservationEstablished: false as const,
        hardwareExecuted: false as const,
      },
      digest = createHash('sha256')
        .update(JSON.stringify([r, expected]))
        .digest('hex');
    if (
      !Object.is(p.status, 'certified-declared-CSS-known-stabilizer-state-decoder-envelope') ||
      !Object.is(
        p.scope,
        'finite-declared-CSS-known-pure-stabilizer-state-decoder-envelope-not-general-logical-preservation',
      ) ||
      JSON.stringify(c) !== JSON.stringify({ ...expected, artifactDigest: digest })
    )
      return mismatch('Original known-state coset probability or scope differs');
    return {
      status: 'verified-declared-CSS-known-stabilizer-state-decoder-envelope' as const,
      certificate: {
        artifactDigest: digest,
        knownStateFailureLower: expected.knownStateFailureLower,
        knownStateFailureUpper: expected.knownStateFailureUpper,
        unknownLogicalFailureLower: expected.unknownLogicalFailureLower,
        unknownLogicalFailureUpper: expected.unknownLogicalFailureUpper,
        knownPureStabilizerStateOnly: true as const,
        generalLogicalStatePreservationEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
