import { createHash } from 'node:crypto';

export interface CzPhaseObservation {
  readonly artifactId: string;
  readonly depth: number;
  readonly acquiredAtMs: number;
  /** Fixed-point UNWRAPPED angles of Z_a,Z_b,Z_a Z_b in radians. */
  readonly angleUnits: readonly [number, number, number];
}
export interface CzTemporalCalibration {
  readonly deviceId: string;
  readonly calibrationId: string;
  readonly layoutDigest: string;
  readonly pair: readonly [string, string];
  readonly angleDenominator: number;
  readonly frozenAtMs: number;
  readonly origin: 'synthetic' | 'fitted-diagonal-model';
  readonly model: 'unwrapped-commuting-diagonal-zero-gap-repeated-pair';
  readonly observations: readonly CzPhaseObservation[];
}
export interface CzTemporalModel {
  readonly modelDigest: string;
  readonly phaseUnitDenominator: string;
  readonly spamOnceUnits: readonly string[];
  readonly isolatedUnits: readonly string[];
  readonly firstPlusLastUnits: readonly string[];
  readonly interiorUnits: readonly string[];
  readonly endpointIdentifiability: 'sum-only-equal-split-gauge';
}
const id = (s: unknown): s is string =>
  typeof s === 'string' && s.trim().length > 0 && s.length <= 256;
const integer = (n: number, min: number, max: number) =>
  Number.isSafeInteger(n) && n >= min && n <= max;
const hash = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
type Vec = readonly [bigint, bigint, bigint];
const asVec = (v: readonly [number, number, number]): Vec => [
  BigInt(v[0]),
  BigInt(v[1]),
  BigInt(v[2]),
];
const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: Vec, b: Vec): Vec => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a: Vec, n: bigint): Vec => [a[0] * n, a[1] * n, a[2] * n];
const serialized = (a: Vec) => a.map((x) => x.toString());
const hasObject = (v: unknown): boolean => typeof v === 'object' && v !== null;
const hasLength = (v: unknown, len: number): boolean => Array.isArray(v) && v.length === len;
const sameTemporalModel = (v: unknown): boolean =>
  v === 'unwrapped-commuting-diagonal-zero-gap-repeated-pair';
const isArray = (v: unknown): boolean => Array.isArray(v);
function validObservation(o: CzPhaseObservation): boolean {
  return (
    hasObject(o) &&
    id(o.artifactId) &&
    integer(o.depth, 0, 4096) &&
    integer(o.acquiredAtMs, 0, Number.MAX_SAFE_INTEGER) &&
    hasLength(o.angleUnits, 3) &&
    Array.from(o.angleUnits).every((x) => Number.isSafeInteger(x))
  );
}
/** arXiv:2612.40853v1 Sec. II.3, Appendix C. Reduced pure-diagonal model for
 * one repeated pair, no interleaved noncommuting operations or gap. The first
 * and last amplitudes are not separately identifiable from repeated-depth
 * observations; only their sum is estimated. SPAM phase is counted once. */
function fit(c: CzTemporalCalibration) {
  if (
    !id(c.deviceId) ||
    !id(c.calibrationId) ||
    typeof c.layoutDigest !== 'string' ||
    !/^[a-f0-9]{64}$/.test(c.layoutDigest) ||
    !hasLength(c.pair, 2) ||
    !id(c.pair[0]) ||
    !id(c.pair[1]) ||
    c.pair[0] === c.pair[1] ||
    !integer(c.angleDenominator, 1, 1_000_000_000_000) ||
    !integer(c.frozenAtMs, 0, Number.MAX_SAFE_INTEGER) ||
    !['synthetic', 'fitted-diagonal-model'].includes(c.origin) ||
    !sameTemporalModel(c.model) ||
    !isArray(c.observations) ||
    c.observations.length !== 4
  )
    throw new RangeError('Invalid repeated-pair diagonal calibration');
  const depths = new Map<number, CzPhaseObservation>(),
    ids = new Set<string>();
  for (const o of c.observations) {
    if (
      !validObservation(o) ||
      o.depth > 3 ||
      o.acquiredAtMs > c.frozenAtMs ||
      depths.has(o.depth) ||
      ids.has(o.artifactId)
    )
      throw new RangeError('Invalid, duplicate or post-freeze calibration observation');
    depths.set(o.depth, o);
    ids.add(o.artifactId);
  }
  const a = asVec(depths.get(0)!.angleUnits),
    iso = sub(asVec(depths.get(1)!.angleUnits), a),
    ends = sub(asVec(depths.get(2)!.angleUnits), a),
    middle = sub(asVec(depths.get(3)!.angleUnits), asVec(depths.get(2)!.angleUnits));
  const modelDigest = hash({
    deviceId: c.deviceId,
    calibrationId: c.calibrationId,
    layoutDigest: c.layoutDigest,
    pair: [...c.pair],
    angleDenominator: c.angleDenominator,
    frozenAtMs: c.frozenAtMs,
    origin: c.origin,
    model: c.model,
    observations: [...depths.values()]
      .sort((x, y) => x.depth - y.depth)
      .map((o) => ({
        artifactId: o.artifactId,
        depth: o.depth,
        acquiredAtMs: o.acquiredAtMs,
        angleUnits: [...o.angleUnits],
      })),
  });
  return { a, iso, ends, middle, ids, modelDigest };
}
export function fitCzTemporalModel(c: CzTemporalCalibration): CzTemporalModel {
  const f = fit(c);
  return {
    modelDigest: f.modelDigest,
    phaseUnitDenominator: String(c.angleDenominator),
    spamOnceUnits: serialized(f.a),
    isolatedUnits: serialized(f.iso),
    firstPlusLastUnits: serialized(f.ends),
    interiorUnits: serialized(f.middle),
    endpointIdentifiability: 'sum-only-equal-split-gauge',
  };
}
function accumulated(f: ReturnType<typeof fit>, depth: number): Vec {
  return depth === 0
    ? [0n, 0n, 0n]
    : depth === 1
      ? f.iso
      : add(f.ends, mul(f.middle, BigInt(depth - 2)));
}
export interface CzTemporalCorrectionPlan {
  readonly modelDigest: string;
  readonly depth: number;
  readonly phaseUnitsDenominator: string;
  readonly corrections: ReadonlyArray<{
    readonly occurrence: number;
    readonly context: 'isolated' | 'first' | 'interior' | 'last';
    readonly localZNumerators: readonly [string, string];
  }>;
  readonly uncorrectedGatePhaseNumerators: readonly string[];
  readonly correctedGatePhaseNumerators: readonly string[];
  readonly predictedSpamPlusResidualNumerators: readonly string[];
  readonly scope: 'declared-diagonal-model-not-hardware-correction-evidence';
}
/** Equal split is a gauge choice, valid only for the whole commuting run;
 * corrections cancel local Z angles in the declared model and leave ZZ
 * unchanged. Half-unit numerators are exact even for odd fitted endpoint sums. */
export function planCzTemporalCorrection(
  c: CzTemporalCalibration,
  depth: number,
): CzTemporalCorrectionPlan {
  const f = fit(c);
  if (!integer(depth, 0, 4096)) throw new RangeError('Invalid repeated-pair depth');
  const corrections: Array<CzTemporalCorrectionPlan['corrections'][number]> = [];
  for (let i = 0; i < depth; i++) {
    const context =
      depth === 1 ? 'isolated' : i === 0 ? 'first' : i === depth - 1 ? 'last' : 'interior';
    const v =
      context === 'isolated'
        ? mul(f.iso, -2n)
        : context === 'interior'
          ? mul(f.middle, -2n)
          : mul(f.ends, -1n);
    corrections.push({
      occurrence: i,
      context,
      localZNumerators: [v[0].toString(), v[1].toString()],
    });
  }
  const original = accumulated(f, depth),
    total = mul(original, 2n);
  const corrected: Vec = [
    total[0] + corrections.reduce((s, x) => s + BigInt(x.localZNumerators[0]), 0n),
    total[1] + corrections.reduce((s, x) => s + BigInt(x.localZNumerators[1]), 0n),
    total[2],
  ];
  if (corrected[0] !== 0n || corrected[1] !== 0n)
    throw new Error('Local phase cancellation invariant violated');
  return {
    modelDigest: f.modelDigest,
    depth,
    phaseUnitsDenominator: String(BigInt(c.angleDenominator) * 2n),
    corrections,
    uncorrectedGatePhaseNumerators: serialized(total),
    correctedGatePhaseNumerators: serialized(corrected),
    predictedSpamPlusResidualNumerators: serialized(add(mul(f.a, 2n), corrected)),
    scope: 'declared-diagonal-model-not-hardware-correction-evidence',
  };
}
export interface CzTemporalHeldoutObservation extends CzPhaseObservation {
  readonly deviceId: string;
  readonly calibrationId: string;
  readonly layoutDigest: string;
  readonly pair: readonly [string, string];
  readonly angleDenominator: number;
  readonly model: CzTemporalCalibration['model'];
}
/** Compare frozen out-of-sample phase predictions; this is not evidence
 * about executed corrected circuits or a physical error mitigation gain. */
export function evaluateCzTemporalHeldout(
  c: CzTemporalCalibration,
  o: CzTemporalHeldoutObservation,
) {
  const f = fit(c);
  if (
    !validObservation(o) ||
    o.depth < 4 ||
    o.acquiredAtMs <= c.frozenAtMs ||
    f.ids.has(o.artifactId) ||
    o.deviceId !== c.deviceId ||
    o.calibrationId !== c.calibrationId ||
    o.layoutDigest !== c.layoutDigest ||
    o.angleDenominator !== c.angleDenominator ||
    !sameTemporalModel(o.model) ||
    !hasLength(o.pair, 2) ||
    o.pair[0] !== c.pair[0] ||
    o.pair[1] !== c.pair[1]
  )
    throw new RangeError('Mismatched or contaminated held-out prediction observation');
  const measured = asVec(o.angleUnits),
    context = add(f.a, accumulated(f, o.depth)),
    isolated = add(f.a, mul(f.iso, BigInt(o.depth)));
  const square = (v: Vec) => v.reduce((s, x) => s + x * x, 0n);
  const contextLoss = square(sub(measured, context)),
    isolatedLoss = square(sub(measured, isolated));
  return {
    modelDigest: f.modelDigest,
    heldoutArtifactId: o.artifactId,
    depth: o.depth,
    evaluationDigest: hash({
      modelDigest: f.modelDigest,
      artifactId: o.artifactId,
      depth: o.depth,
      acquiredAtMs: o.acquiredAtMs,
      angleUnits: [...o.angleUnits],
    }),
    measuredUnits: serialized(measured),
    contextPredictionUnits: serialized(context),
    isolatedPredictionUnits: serialized(isolated),
    contextSquaredErrorNumerator: contextLoss.toString(),
    isolatedSquaredErrorNumerator: isolatedLoss.toString(),
    squaredErrorDenominator: (BigInt(c.angleDenominator) ** 2n).toString(),
    verdict:
      contextLoss < isolatedLoss
        ? ('context-lower-descriptive-loss' as const)
        : contextLoss === isolatedLoss
          ? ('tie' as const)
          : ('isolated-lower-descriptive-loss' as const),
  };
}
