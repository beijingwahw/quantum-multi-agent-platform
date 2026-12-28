/** Exact first-loss / readout conditioning for one atom lifecycle. */
import { createHash } from 'node:crypto';
import {
  exactProbability,
  addExactProbability,
  conditionalExactProbability,
  serializeExactProbability,
  type ExactProbability,
} from './exact-probability.js';
import type { ExactProbabilityRecord } from './joint-erasure-pauli-channel.js';
export interface RationalHazard {
  readonly numerator: number;
  readonly denominator: number;
}
export interface LossTimeHazard extends RationalHazard {
  readonly locationId: string;
  readonly cycle: number;
  readonly mechanisms: readonly string[];
}
export interface DelayedLossPriorRequest {
  readonly contextId: string;
  readonly flagId: string;
  readonly locations: readonly LossTimeHazard[];
  readonly observedFlag: boolean;
  readonly sensitivity: RationalHazard;
  readonly falsePositive: RationalHazard;
  readonly maxRationalBits: number;
}
export interface DelayedLossClassPrior {
  readonly id: string;
  readonly mechanisms: readonly string[];
  readonly exactProbability: ExactProbabilityRecord;
  /** Compatible with LossEnvelopeClass; null iff exact probability is zero. */
  readonly logProbability: number | null;
}
export interface DelayedLossPriorReport {
  readonly status: 'conditioned' | 'impossible-readout';
  readonly contextId: string;
  readonly flagId: string;
  readonly firstLosses: ReadonlyArray<{
    readonly locationId: string;
    readonly cycle: number;
    readonly classId: string;
    readonly probability: ExactProbabilityRecord;
  }>;
  readonly survivalProbability: ExactProbabilityRecord;
  readonly observedReadoutProbability: ExactProbabilityRecord;
  readonly posteriorSurvival: ExactProbabilityRecord | null;
  readonly mechanisms: readonly string[];
  readonly classes: readonly DelayedLossClassPrior[] | null;
}
function logRatio(p: bigint, q: bigint): number {
  const split = (x: bigint) => {
    const shift = Math.max(0, x.toString(2).length - 53);
    return { mantissa: Number(x >> BigInt(shift)), shift };
  };
  const a = split(p),
    b = split(q);
  return Math.log(a.mantissa / b.mantissa) + (a.shift - b.shift) * Math.LN2;
}
function logFraction(v: ExactProbability): number | null {
  if (v.p === 0n) return null;
  if (v.p === v.q) return 0;
  return v.p * 2n <= v.q ? logRatio(v.p, v.q) : Math.log1p(-Math.exp(logRatio(v.q - v.p, v.q)));
}
/** First loss at k has mass hazard(k) times survival through k−1.
 * Group identical envelope mechanism sets, include the surviving atom's
 * empty envelope and condition by declared flag sensitivity / false positive
 * likelihood. Readout is assumed independent conditional on actual loss.
 * No claim of physical calibration; exact rational probabilities and their
 * finite log representations are kept separate. */
export function deriveDelayedLossPriors(request: DelayedLossPriorRequest): DelayedLossPriorReport {
  const { contextId, flagId, maxRationalBits: bits } = request;
  if (
    typeof contextId !== 'string' ||
    !contextId.trim() ||
    typeof flagId !== 'string' ||
    !flagId.trim() ||
    typeof request.observedFlag !== 'boolean' ||
    request.locations.length > 4096 ||
    !Number.isSafeInteger(bits) ||
    bits < 1 ||
    bits > 16384
  )
    throw new RangeError('Invalid bounded delayed-loss context');
  const parse = (raw: RationalHazard) => {
    if (!Number.isSafeInteger(raw.numerator) || !Number.isSafeInteger(raw.denominator))
      throw new RangeError('Invalid hazard fraction');
    return exactProbability(BigInt(raw.numerator), BigInt(raw.denominator), bits);
  };
  const multiply = (a: ExactProbability, b: ExactProbability) =>
    exactProbability(a.p * b.p, a.q * b.q, bits);
  const complement = (a: ExactProbability) => exactProbability(a.q - a.p, a.q, bits);
  const add = (a: ExactProbability, b: ExactProbability) => addExactProbability(a, b, bits);
  const zero = { p: 0n, q: 1n };
  let survival: ExactProbability = { p: 1n, q: 1n },
    readout = zero;
  const sens = parse(request.sensitivity),
    fp = parse(request.falsePositive),
    likeLost = request.observedFlag ? sens : complement(sens),
    likeSurvived = request.observedFlag ? fp : complement(fp);
  const locationIds = new Set<string>(),
    cycles = new Set<number>(),
    all = new Set<string>();
  const classMass = new Map<string, { mechanisms: string[]; mass: ExactProbability }>();
  const firstLosses: Array<{
    locationId: string;
    cycle: number;
    classId: string;
    probability: ExactProbabilityRecord;
  }> = [];
  function accumulate(mechanisms: string[], mass: ExactProbability): string {
    const id = createHash('sha256').update(JSON.stringify(mechanisms)).digest('hex');
    const prior = classMass.get(id);
    classMass.set(id, { mechanisms, mass: add(prior?.mass ?? zero, mass) });
    readout = add(readout, mass);
    return id;
  }
  for (const location of [...request.locations].sort((a, b) => a.cycle - b.cycle)) {
    if (
      typeof location.locationId !== 'string' ||
      !location.locationId.trim() ||
      locationIds.has(location.locationId) ||
      !Number.isSafeInteger(location.cycle) ||
      location.cycle < 0 ||
      cycles.has(location.cycle) ||
      location.mechanisms.length > 256 ||
      new Set(location.mechanisms).size !== location.mechanisms.length ||
      Array.from(location.mechanisms).some((v) => typeof v !== 'string' || !v.trim())
    )
      throw new RangeError('Invalid or duplicate chronological loss location');
    locationIds.add(location.locationId);
    cycles.add(location.cycle);
    const mechanisms = [...location.mechanisms].sort();
    for (const m of mechanisms) all.add(m);
    const hazard = parse(location),
      loss = multiply(survival, hazard);
    survival = multiply(survival, complement(hazard));
    const classId = accumulate(mechanisms, multiply(loss, likeLost));
    firstLosses.push({
      locationId: location.locationId,
      cycle: location.cycle,
      classId,
      probability: serializeExactProbability(loss),
    });
  }
  const survivedReadout = multiply(survival, likeSurvived);
  accumulate([], survivedReadout);
  const posteriorSurvival = conditionalExactProbability(survivedReadout, readout, bits);
  return {
    contextId,
    flagId,
    status: posteriorSurvival === null ? 'impossible-readout' : 'conditioned',
    firstLosses,
    survivalProbability: serializeExactProbability(survival),
    observedReadoutProbability: serializeExactProbability(readout),
    posteriorSurvival:
      posteriorSurvival === null ? null : serializeExactProbability(posteriorSurvival),
    mechanisms: [...all].sort(),
    classes:
      posteriorSurvival === null
        ? null
        : [...classMass.entries()]
            .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
            .map(([id, c]) => {
              const probability = conditionalExactProbability(c.mass, readout, bits)!;
              return {
                id,
                mechanisms: c.mechanisms,
                exactProbability: serializeExactProbability(probability),
                logProbability: logFraction(probability),
              };
            }),
  };
}
