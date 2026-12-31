import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import {
  certifyAbstractCssRepeatedFaultDecoderEnvelope,
  type AbstractCssRepeatedFaultDecoderEnvelopeRequest,
} from './abstract-css-repeated-fault-decoder-envelope.js';
import { verifyAbstractCssRepeatedFaultDecoderEnvelope } from './abstract-css-repeated-fault-decoder-envelope-replay.js';
export interface AbstractCssSectorDecoderComparisonRequest {
  readonly decoder: AbstractCssRepeatedFaultDecoderEnvelopeRequest;
  readonly maximumIndependentDecoderWork: number;
  readonly maximumComparisonWork: number;
}
/** Compare a specified CSS separated detector-sector marginal policy, full
 * detector-record marginal policy, and true joint stabilizer-coset MAP on
 * the identical declared truncated fault model. Not a claim of optimality
 * among all factorized policies or physical decoder speed. */
export function certifyAbstractCssSectorDecoderComparison(
  input: AbstractCssSectorDecoderComparisonRequest,
) {
  const r = structuredClone(input),
    scope = 'finite-declared-repeated-CSS-sector-marginal-vs-joint-MAP-comparison' as const;
  if (
    !Number.isSafeInteger(r.maximumIndependentDecoderWork) ||
    r.maximumIndependentDecoderWork < 1 ||
    r.maximumIndependentDecoderWork > 100000000 ||
    !Number.isSafeInteger(r.maximumComparisonWork) ||
    r.maximumComparisonWork < 1 ||
    r.maximumComparisonWork > 100000000
  )
    throw new RangeError('Invalid independent decoder work cap');
  const decoder = certifyAbstractCssRepeatedFaultDecoderEnvelope(r.decoder),
    decoderReplay = verifyAbstractCssRepeatedFaultDecoderEnvelope(
      r.decoder,
      decoder,
      r.maximumIndependentDecoderWork,
    );
  if (!decoder.certificate || !decoderReplay.certificate)
    return {
      status: 'sector-comparison-original-decoder-withheld' as const,
      scope,
      certificate: null,
    };
  const d = decoder.certificate,
    model = r.decoder.census,
    checks = model.rounds[0]!.checks,
    k = checks.length,
    R = model.rounds.length,
    a = boundedComplexRational(r.decoder.maxRationalBits),
    zero = a.f(0n),
    one = a.f(1n),
    f = (x: { numerator: string; denominator: string }) =>
      a.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    cmp = (x: SignedRational, y: SignedRational) => a.sub(x, y).n;
  const entries = d.rows.reduce((s, row) => s + row.cosets.length, 0),
    requiredComparisonWork =
      BigInt(entries) * BigInt(entries * 12 + (R + 1) * k + d.heraldedLocationIds.length + 20);
  if (requiredComparisonWork > BigInt(r.maximumComparisonWork))
    return {
      status: 'sector-comparison-independent-work-withheld' as const,
      scope,
      certificate: null,
    };
  const project = (detector: string, basis: 'X' | 'Z') =>
    Array.from({ length: R + 1 }, (_, ri) =>
      checks.flatMap((ch, i) => (ch.basis === basis ? [detector[ri * k + i]!] : [])).join(''),
    ).join('') +
    (d.heraldedLocationIds.length ? ':' + detector.slice(d.syndromeDetectorBitCount) : '');
  const xGroups = new Map<string, Map<string, SignedRational>>(),
    zGroups = new Map<string, Map<string, SignedRational>>(),
    add = (
      table: Map<string, Map<string, SignedRational>>,
      record: string,
      coset: string,
      mass: SignedRational,
    ) => {
      const g = table.get(record) ?? new Map<string, SignedRational>();
      g.set(coset, a.add(g.get(coset) ?? zero, mass));
      table.set(record, g);
    },
    best = (map: Map<string, SignedRational>) =>
      [...map.entries()]
        .sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0))
        .reduce((m, x) => (cmp(x[1], m[1]) > 0n ? x : m))[0];
  for (const row of d.rows)
    for (const event of row.cosets) {
      const [x, z] = event.coset.split(':') as [string, string],
        mass = f(event.mass);
      add(xGroups, project(row.detector, 'Z'), x, mass);
      add(zGroups, project(row.detector, 'X'), z, mass);
    }
  let separatedCorrect = zero,
    fullMarginalCorrect = zero,
    jointCorrect = zero;
  const rows = d.rows.map((row) => {
    const xRecord = project(row.detector, 'Z'),
      zRecord = project(row.detector, 'X'),
      separated = best(xGroups.get(xRecord)!) + ':' + best(zGroups.get(zRecord)!),
      fullX = new Map<string, Map<string, SignedRational>>(),
      fullZ = new Map<string, Map<string, SignedRational>>();
    for (const event of row.cosets) {
      const [x, z] = event.coset.split(':') as [string, string],
        mass = f(event.mass);
      add(fullX, '', x, mass);
      add(fullZ, '', z, mass);
    }
    const marginal = best(fullX.get('')!) + ':' + best(fullZ.get('')!),
      massFor = (coset: string) => {
        const v = row.cosets.find((x) => x.coset === coset);
        return v ? f(v.mass) : zero;
      },
      s = massFor(separated),
      m = massFor(marginal),
      j = f(row.selectedMass);
    if (cmp(s, j) > 0n || cmp(m, j) > 0n)
      throw new Error('Original MAP domination invariant violated');
    separatedCorrect = a.add(separatedCorrect, s);
    fullMarginalCorrect = a.add(fullMarginalCorrect, m);
    jointCorrect = a.add(jointCorrect, j);
    return {
      detector: row.detector,
      xDetectorSector: xRecord,
      zDetectorSector: zRecord,
      separatedCoset: separated,
      fullRecordMarginalCoset: marginal,
      jointMapCoset: row.selectedCoset,
      separatedCorrectMass: serializeSignedRational(s),
      fullRecordMarginalCorrectMass: serializeSignedRational(m),
      jointMapCorrectMass: serializeSignedRational(j),
    };
  });
  const known = f(d.enumeratedMass),
    tail = f(d.unexaminedTailMass);
  if (cmp(a.add(known, tail), one) !== 0n || cmp(jointCorrect, f(d.truncatedMapCorrectMass)) !== 0n)
    throw new Error('Original decoder table normalization differs');
  const envelope = (v: SignedRational) => ({
    knownCorrect: serializeSignedRational(v),
    failureLower: serializeSignedRational(a.sub(known, v)),
    failureUpper: serializeSignedRational(a.sub(one, v)),
  });
  const certificate = {
    decoder,
    decoderReplay,
    rows,
    requiredComparisonWork: String(requiredComparisonWork),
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
  };
  return {
    status: 'certified-declared-CSS-sector-marginal-vs-joint-MAP-comparison' as const,
    scope,
    certificate: {
      ...certificate,
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([r, certificate]))
        .digest('hex'),
    },
  };
}
