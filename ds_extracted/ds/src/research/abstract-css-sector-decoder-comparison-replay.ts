import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import { verifyAbstractCssRepeatedFaultDecoderEnvelope } from './abstract-css-repeated-fault-decoder-envelope-replay.js';
import type {
  AbstractCssSectorDecoderComparisonRequest,
  certifyAbstractCssSectorDecoderComparison,
} from './abstract-css-sector-decoder-comparison.js';
export type AbstractCssSectorDecoderComparisonReport = ReturnType<
  typeof certifyAbstractCssSectorDecoderComparison
>;
/** Independent direct marginal sums over the verified detector/coset
 * population and original CSS sector positions, without producer tables. */
export function verifyAbstractCssSectorDecoderComparison(
  input: AbstractCssSectorDecoderComparisonRequest,
  claimed: AbstractCssSectorDecoderComparisonReport,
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
    if (
      !Number.isSafeInteger(r.maximumIndependentDecoderWork) ||
      r.maximumIndependentDecoderWork < 1 ||
      r.maximumIndependentDecoderWork > 100000000 ||
      !Number.isSafeInteger(r.maximumComparisonWork) ||
      r.maximumComparisonWork < 1 ||
      r.maximumComparisonWork > 100000000
    )
      return mismatch('Original independent decoder and comparison work caps invalid');
    const decoder = verifyAbstractCssRepeatedFaultDecoderEnvelope(
      r.decoder,
      c.decoder,
      r.maximumIndependentDecoderWork,
    );
    if (
      !decoder.certificate ||
      Object.is(c.decoder.certificate, null) ||
      JSON.stringify(decoder) !== JSON.stringify(c.decoderReplay)
    )
      return mismatch('Original decoder comparison proof differs');
    const d = c.decoder.certificate,
      model = r.decoder.census,
      checks = model.rounds[0]!.checks,
      R = model.rounds.length,
      k = checks.length,
      a = boundedComplexRational(r.decoder.maxRationalBits),
      zero = a.f(0n),
      one = a.f(1n),
      f = (x: { numerator: string; denominator: string }) =>
        a.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
      cmp = (x: SignedRational, y: SignedRational) => x.n * y.d - y.n * x.d;
    const count = d.rows.reduce((s, row) => s + row.cosets.length, 0),
      work = BigInt(count) * BigInt(count * 12 + (R + 1) * k + d.heraldedLocationIds.length + 20);
    if (work > BigInt(r.maximumComparisonWork))
      return mismatch('Original independent sector comparison work cap exceeded');
    const positions = (basis: 'X' | 'Z') =>
        Array.from({ length: (R + 1) * k }, (_, i) => i).filter(
          (i) => checks[i % k]!.basis === basis,
        ),
      xs = positions('Z'),
      zs = positions('X'),
      project = (record: string, pos: number[]) =>
        pos.map((i) => record[i]!).join('') +
        (d.heraldedLocationIds.length ? ':' + record.slice(d.syndromeDetectorBitCount) : '');
    const events = d.rows.flatMap((row) =>
      row.cosets.map((v) => {
        const [x, z] = v.coset.split(':') as [string, string];
        return {
          detector: row.detector,
          xSector: project(row.detector, xs),
          zSector: project(row.detector, zs),
          x,
          z,
          coset: v.coset,
          mass: f(v.mass),
        };
      }),
    );
    const choose = (population: typeof events, sector: 'x' | 'z') => {
      const candidates = [...new Set(population.map((v) => v[sector]))].sort(),
        scores = candidates.map((coset) => ({
          coset,
          mass: population
            .filter((v) => v[sector] === coset)
            .reduce((s, v) => a.add(s, v.mass), zero),
        }));
      return scores.reduce((x, y) => (cmp(x.mass, y.mass) >= 0n ? x : y)).coset;
    };
    // Each projected sector partitions the event population. Memoize the
    // independently summed marginal for each group, so all group scans
    // and direct candidate sums fit the declared quadratic work cap.
    const xMemo = new Map<string, string>(),
      zMemo = new Map<string, string>();
    const cached = (
      key: string,
      field: 'xSector' | 'zSector',
      sector: 'x' | 'z',
      memo: Map<string, string>,
    ) => {
      const previous = memo.get(key);
      if (previous !== undefined) return previous;
      const selected = choose(
        events.filter((v) => v[field] === key),
        sector,
      );
      memo.set(key, selected);
      return selected;
    };
    let separatedCorrect = zero,
      fullMarginalCorrect = zero,
      jointCorrect = zero;
    const rows = d.rows.map((row) => {
      const xDetectorSector = project(row.detector, xs),
        zDetectorSector = project(row.detector, zs),
        full = events.filter((x) => x.detector === row.detector),
        separatedCoset =
          cached(xDetectorSector, 'xSector', 'x', xMemo) +
          ':' +
          cached(zDetectorSector, 'zSector', 'z', zMemo),
        fullRecordMarginalCoset = choose(full, 'x') + ':' + choose(full, 'z'),
        jointMapCoset = row.selectedCoset,
        mass = (coset: string) => full.find((x) => x.coset === coset)?.mass ?? zero,
        s = mass(separatedCoset),
        m = mass(fullRecordMarginalCoset),
        j = mass(jointMapCoset);
      if (cmp(s, j) > 0n || cmp(m, j) > 0n)
        throw new Error('Original joint MAP dominance invariant differs');
      separatedCorrect = a.add(separatedCorrect, s);
      fullMarginalCorrect = a.add(fullMarginalCorrect, m);
      jointCorrect = a.add(jointCorrect, j);
      return {
        detector: row.detector,
        xDetectorSector,
        zDetectorSector,
        separatedCoset,
        fullRecordMarginalCoset,
        jointMapCoset,
        separatedCorrectMass: serializeSignedRational(s),
        fullRecordMarginalCorrectMass: serializeSignedRational(m),
        jointMapCorrectMass: serializeSignedRational(j),
      };
    });
    const known = f(d.enumeratedMass),
      tail = f(d.unexaminedTailMass);
    if (
      cmp(a.add(known, tail), one) !== 0n ||
      cmp(jointCorrect, f(d.truncatedMapCorrectMass)) !== 0n
    )
      return mismatch('Original sector comparison known probability mass differs');
    const envelope = (v: SignedRational) => ({
        knownCorrect: serializeSignedRational(v),
        failureLower: serializeSignedRational(a.sub(known, v)),
        failureUpper: serializeSignedRational(a.sub(one, v)),
      }),
      expected = {
        decoder: c.decoder,
        decoderReplay: decoder,
        rows,
        requiredComparisonWork: String(work),
        separatedDetectorSectorMarginal: envelope(separatedCorrect),
        fullDetectorRecordMarginal: envelope(fullMarginalCorrect),
        jointMap: envelope(jointCorrect),
        knownMassJointAdvantageOverSeparated: serializeSignedRational(
          a.sub(jointCorrect, separatedCorrect),
        ),
        knownMassJointAdvantageOverFullMarginal: serializeSignedRational(
          a.sub(jointCorrect, fullMarginalCorrect),
        ),
        unexaminedTailMass: serializeSignedRational(tail),
        factorizedPolicyGlobalOptimumEstablished: false as const,
        actualPhysicalLogicalFailureRateEstablished: false as const,
        hardwareExecuted: false as const,
      },
      digest = createHash('sha256')
        .update(JSON.stringify([r, expected]))
        .digest('hex');
    if (
      !Object.is(p.status, 'certified-declared-CSS-sector-marginal-vs-joint-MAP-comparison') ||
      !Object.is(p.scope, 'finite-declared-repeated-CSS-sector-marginal-vs-joint-MAP-comparison') ||
      JSON.stringify(c) !== JSON.stringify({ ...expected, artifactDigest: digest })
    )
      return mismatch('Original exact sector marginal policy comparison or model scope differs');
    return {
      status: 'verified-declared-CSS-sector-marginal-vs-joint-MAP-comparison' as const,
      certificate: {
        artifactDigest: digest,
        separatedDetectorSectorMarginal: expected.separatedDetectorSectorMarginal,
        fullDetectorRecordMarginal: expected.fullDetectorRecordMarginal,
        jointMap: expected.jointMap,
        knownMassJointAdvantageOverSeparated: expected.knownMassJointAdvantageOverSeparated,
        actualPhysicalLogicalFailureRateEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
