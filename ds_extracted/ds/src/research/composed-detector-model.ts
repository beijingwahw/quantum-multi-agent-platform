/** Bounded exact parity composition for declared independent Bernoulli detector faults. */
import { createHash } from 'node:crypto';
export interface DetectorFaultProbability {
  readonly id: string;
  readonly numerator: number;
  readonly denominator: number;
}
export interface DetectorFaultFragment {
  /** The same global fault can appear in multiple component instances. */
  readonly faultId: string;
  readonly detectorIds: readonly string[];
  readonly logicalIds: readonly string[];
}
export interface DetectorComponentIdentity {
  readonly id: string;
  readonly digest: string;
}
export interface DetectorComponent extends DetectorComponentIdentity {
  readonly contextId: string;
  readonly fragments: readonly DetectorFaultFragment[];
}
export interface ComposedDetectorModelRequest {
  readonly contextId: string;
  readonly independenceModel: 'declared-independent-bernoulli-faults';
  readonly expectedComponents: readonly DetectorComponentIdentity[];
  readonly components: readonly DetectorComponent[];
  readonly declaredDetectors: readonly string[];
  readonly declaredLogicalObservables: readonly string[];
  readonly faults: readonly DetectorFaultProbability[];
  readonly maxFragments: number;
  readonly maxRationalBits: number;
}
export interface ExactDetectorMechanism {
  readonly detectorIds: readonly string[];
  readonly logicalIds: readonly string[];
  readonly independentFaultIds: readonly string[];
  readonly probability: { readonly numerator: string; readonly denominator: string };
}
export interface ComposedDetectorModel {
  readonly contextId: string;
  readonly independenceModel: 'declared-independent-bernoulli-faults';
  readonly components: readonly DetectorComponentIdentity[];
  readonly declaredDetectors: readonly string[];
  readonly declaredLogicalObservables: readonly string[];
  /** SHA-256 of the canonical composed model body, not a signature of a physical experiment. */
  readonly modelDigest: string;
  readonly declaredFaultCount: number;
  readonly fragmentCount: number;
  readonly zeroEffectFaultIds: readonly string[];
  readonly mechanisms: readonly ExactDetectorMechanism[];
}
interface Rational {
  readonly p: bigint;
  readonly q: bigint;
}
function text(value: unknown, label: string): void {
  if (typeof value !== 'string' || !value.trim())
    throw new RangeError(`Invalid detector model ${label}`);
}
function setOf(values: readonly string[], label: string): Set<string> {
  const result = new Set<string>();
  for (const value of values) {
    text(value, label);
    if (result.has(value)) throw new RangeError(`Duplicate detector model ${label}`);
    result.add(value);
  }
  return result;
}
function gcd(a: bigint, b: bigint): bigint {
  while (b !== 0n) {
    const r = a % b;
    a = b;
    b = r;
  }
  return a;
}
function rational(p: bigint, q: bigint, bits: number): Rational {
  if (q <= 0n || p < 0n || p > q) throw new RangeError('Invalid detector fault probability');
  const divisor = gcd(p, q);
  const result = { p: p / divisor, q: q / divisor };
  if (result.q.toString(2).length > bits)
    throw new RangeError('Detector model rational probability bit budget exceeded');
  return result;
}
function parityProbability(a: Rational, b: Rational, bits: number): Rational {
  return rational(a.p * b.q + b.p * a.q - 2n * a.p * b.p, a.q * b.q, bits);
}
function toggle(
  target: Set<string>,
  values: readonly string[],
  declared: Set<string>,
  label: string,
): void {
  const local = setOf(values, label);
  for (const value of local) {
    if (!declared.has(value)) throw new RangeError(`Unknown detector model ${label}`);
    if (target.has(value)) target.delete(value);
    else target.add(value);
  }
}

/** Components describe fragments of the same global fault event; XOR their
 * detector and logical parity effects before grouping. Distinct fault IDs are
 * declared independent Bernoulli events, so identical net signatures combine
 * by odd-parity probability p+q-2pq, not by adding probabilities. This does
 * not verify device independence, compile a physical circuit/decoder, or model
 * mutually exclusive or correlated distinct fault events. */
export function composeDetectorModel(request: ComposedDetectorModelRequest): ComposedDetectorModel {
  text(request.contextId, 'context');
  const assumption: unknown = request.independenceModel;
  if (assumption !== 'declared-independent-bernoulli-faults')
    throw new RangeError('Unsupported detector fault independence model');
  if (
    !Number.isSafeInteger(request.maxFragments) ||
    request.maxFragments < 1 ||
    request.maxFragments > 100_000 ||
    !Number.isSafeInteger(request.maxRationalBits) ||
    request.maxRationalBits < 1 ||
    request.maxRationalBits > 16_384 ||
    request.faults.length > 4096 ||
    request.components.length > 4096 ||
    request.expectedComponents.length > 4096 ||
    request.declaredDetectors.length > 100_000 ||
    request.declaredLogicalObservables.length > 100_000
  )
    throw new RangeError('Invalid bounded detector model dimensions or work budget');
  const declaredDetectors = setOf(request.declaredDetectors, 'detector id'),
    declaredLogical = setOf(request.declaredLogicalObservables, 'logical id');
  const expected = new Map<string, string>();
  for (const component of request.expectedComponents) {
    text(component.id, 'component id');
    text(component.digest, 'component digest');
    if (expected.has(component.id)) throw new RangeError('Duplicate expected detector component');
    expected.set(component.id, component.digest);
  }
  const faults = new Map<
    string,
    { probability: Rational; detectors: Set<string>; logical: Set<string>; seen: boolean }
  >();
  for (const fault of request.faults) {
    text(fault.id, 'fault id');
    if (faults.has(fault.id)) throw new RangeError('Duplicate declared detector fault');
    if (!Number.isSafeInteger(fault.numerator) || !Number.isSafeInteger(fault.denominator))
      throw new RangeError('Detector fault probability requires safe integer fraction');
    faults.set(fault.id, {
      probability: rational(
        BigInt(fault.numerator),
        BigInt(fault.denominator),
        request.maxRationalBits,
      ),
      detectors: new Set(),
      logical: new Set(),
      seen: false,
    });
  }
  const actual = new Map<string, string>();
  let fragmentCount = 0;
  for (const component of request.components) {
    text(component.id, 'component id');
    text(component.digest, 'component digest');
    if (
      component.contextId !== request.contextId ||
      expected.get(component.id) !== component.digest ||
      actual.has(component.id)
    )
      throw new RangeError('Detector component identity or context mismatch');
    actual.set(component.id, component.digest);
    const local = new Set<string>();
    fragmentCount += component.fragments.length;
    if (fragmentCount > request.maxFragments)
      throw new RangeError('Detector model fragment budget exceeded');
    for (const fragment of component.fragments) {
      if (local.has(fragment.faultId))
        throw new RangeError('Duplicate fault fragment within one detector component');
      local.add(fragment.faultId);
      const fault = faults.get(fragment.faultId);
      if (!fault) throw new RangeError('Unknown detector fault fragment identity');
      toggle(fault.detectors, fragment.detectorIds, declaredDetectors, 'detector id');
      toggle(fault.logical, fragment.logicalIds, declaredLogical, 'logical id');
      fault.seen = true;
    }
  }
  if (actual.size !== expected.size) throw new RangeError('Missing required detector component');
  const grouped = new Map<
    string,
    {
      detectorIds: string[];
      logicalIds: string[];
      independentFaultIds: string[];
      probability: Rational;
    }
  >();
  const zeroEffectFaultIds: string[] = [];
  for (const [id, fault] of [...faults].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    if (!fault.seen) throw new RangeError('Missing declared detector fault fragments');
    const detectorIds = [...fault.detectors].sort(),
      logicalIds = [...fault.logical].sort();
    if (detectorIds.length + logicalIds.length === 0) {
      zeroEffectFaultIds.push(id);
      continue;
    }
    const key = JSON.stringify([detectorIds, logicalIds]);
    const prior = grouped.get(key);
    if (prior) {
      prior.probability = parityProbability(
        prior.probability,
        fault.probability,
        request.maxRationalBits,
      );
      prior.independentFaultIds.push(id);
    } else
      grouped.set(key, {
        detectorIds,
        logicalIds,
        independentFaultIds: [id],
        probability: fault.probability,
      });
  }
  const mechanisms = [...grouped.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([, entry]) => ({
      detectorIds: entry.detectorIds,
      logicalIds: entry.logicalIds,
      independentFaultIds: entry.independentFaultIds.sort(),
      probability: {
        numerator: entry.probability.p.toString(),
        denominator: entry.probability.q.toString(),
      },
    }));
  const body = {
    contextId: request.contextId,
    independenceModel: request.independenceModel,
    declaredDetectors: [...declaredDetectors].sort(),
    declaredLogicalObservables: [...declaredLogical].sort(),
    components: [...actual]
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([id, digest]) => ({ id, digest })),
    declaredFaultCount: faults.size,
    fragmentCount,
    zeroEffectFaultIds: zeroEffectFaultIds.sort(),
    mechanisms,
  };
  return {
    ...body,
    modelDigest: `sha256:${createHash('sha256').update(JSON.stringify(body)).digest('hex')}`,
  };
}
