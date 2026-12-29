import { createHash } from 'node:crypto';
import {
  exactProbability,
  addExactProbability,
  conditionalExactProbability,
  serializeExactProbability,
  type ExactProbability,
} from './exact-probability.js';
import { roundExactBinary64Units } from '../utils/exact-binary64.js';
export interface OpticalLinkProbability {
  readonly numerator: number;
  readonly denominator: number;
}
export interface OpticalNodeCycle {
  /** Shared optical memory is released after this local sequence. */
  readonly opticalSequencePicoseconds: number;
  /** Communication atom remains reserved through return, herald, reset and reuse. */
  readonly communicationHoldPicoseconds: number;
  readonly communicationAtoms: number;
}
interface Base {
  readonly contextId: string;
  readonly nodeA: OpticalNodeCycle;
  readonly nodeB: OpticalNodeCycle;
  readonly minimumSourceIntervalPicoseconds: number;
  /** Unconditionally per attempt, disjoint from accepted qubit-subspace heralds. */
  readonly falseHeraldProbability: OpticalLinkProbability;
  readonly acceptedBellFidelity: OpticalLinkProbability;
  readonly falseHeraldBellFidelityInterval: readonly [
    OpticalLinkProbability,
    OpticalLinkProbability,
  ];
  readonly maxRationalBits: number;
}
export type OpticalBellLinkBudgetRequest = Base &
  (
    | {
        readonly protocol: 'single-shared-photon';
        readonly sourceProbability: OpticalLinkProbability;
        readonly inputTransmission: OpticalLinkProbability;
        readonly outputTransmission: OpticalLinkProbability;
        readonly conversionEfficiency: OpticalLinkProbability;
        readonly detectorEfficiency: OpticalLinkProbability;
        /** P_B in Eq. 38: accepted return and collection per shared photon, not a click alone. */
        readonly acceptedPerSharedPhoton: OpticalLinkProbability;
      }
    | {
        readonly protocol: 'two-independent-photons';
        readonly localA: {
          readonly atomPhotonProbability: OpticalLinkProbability;
          readonly conversionEfficiency: OpticalLinkProbability;
          readonly detectorEfficiency: OpticalLinkProbability;
        };
        readonly localB: {
          readonly atomPhotonProbability: OpticalLinkProbability;
          readonly conversionEfficiency: OpticalLinkProbability;
          readonly detectorEfficiency: OpticalLinkProbability;
        };
        readonly bellMeasurementProbability: OpticalLinkProbability;
        readonly linkTransmission: OpticalLinkProbability;
      }
  );
function gcd(a: bigint, b: bigint) {
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}
const cmp = (a: ExactProbability, b: ExactProbability) => a.p * b.q - b.p * a.q;
function positiveInteger(v: number, max = Number.MAX_SAFE_INTEGER) {
  if (!Number.isSafeInteger(v) || v < 1 || v > max)
    throw new RangeError('Invalid optical cycle integer');
  return BigInt(v);
}
const ser = serializeExactProbability;
/** Resource-limited periodic attempt ledger for the declared optical-link
 * model. Inspired by arXiv:2612.41082v1 Eq.38–39. No queueing, independence
 * beyond the explicitly declared two-photon model, or physical calibration
 * is inferred. False clicks and accepted qubit-subspace heralds are distinct. */
export function evaluateOpticalBellLinkBudget(r: OpticalBellLinkBudgetRequest) {
  const protocol: unknown = r.protocol,
    bits = r.maxRationalBits;
  if (
    (protocol !== 'single-shared-photon' && protocol !== 'two-independent-photons') ||
    typeof r.contextId !== 'string' ||
    r.contextId.trim().length === 0 ||
    r.contextId.length > 256 ||
    !Number.isSafeInteger(bits) ||
    bits < 1 ||
    bits > 4096
  )
    throw new RangeError('Invalid optical link budget context');
  const parse = (p: OpticalLinkProbability) => {
    if (!Number.isSafeInteger(p.numerator) || !Number.isSafeInteger(p.denominator))
      throw new RangeError('Invalid optical link probability');
    return exactProbability(BigInt(p.numerator), BigInt(p.denominator), bits);
  };
  const mul = (a: ExactProbability, b: ExactProbability) =>
    exactProbability(a.p * b.p, a.q * b.q, bits);
  const node = (n: OpticalNodeCycle) => {
    const optical = positiveInteger(n.opticalSequencePicoseconds),
      hold = positiveInteger(n.communicationHoldPicoseconds),
      atoms = positiveInteger(n.communicationAtoms, 1_000_000);
    if (hold < optical)
      throw new RangeError('Communication atom hold shorter than optical sequence');
    return { optical, hold, atoms, periodForAtoms: (hold + atoms - 1n) / atoms };
  };
  const a = node(r.nodeA),
    b = node(r.nodeB),
    source = positiveInteger(r.minimumSourceIntervalPicoseconds);
  const constraints = [
    ['node-a-optical', a.optical],
    ['node-b-optical', b.optical],
    ['node-a-communication', a.periodForAtoms],
    ['node-b-communication', b.periodForAtoms],
    ['source', source],
  ] as const;
  const period = constraints.reduce((m, [, x]) => (x > m ? x : m), 1n),
    intrinsicPeriod = a.optical > b.optical ? a.optical : b.optical;
  const factorTable: Record<string, ExactProbability> = {};
  let accepted: ExactProbability,
    intrinsic: ExactProbability | null = null;
  if (r.protocol === 'single-shared-photon') {
    factorTable.source = parse(r.sourceProbability);
    factorTable.input = parse(r.inputTransmission);
    factorTable.output = parse(r.outputTransmission);
    factorTable.conversion = parse(r.conversionEfficiency);
    factorTable.detector = parse(r.detectorEfficiency);
    factorTable.sharedPhotonAcceptance = parse(r.acceptedPerSharedPhoton);
    intrinsic = factorTable.sharedPhotonAcceptance;
    accepted = Object.values(factorTable).reduce(mul, { p: 1n, q: 1n });
  } else {
    factorTable.localAProbability = parse(r.localA.atomPhotonProbability);
    factorTable.localAConversion = parse(r.localA.conversionEfficiency);
    factorTable.localADetector = parse(r.localA.detectorEfficiency);
    factorTable.localBProbability = parse(r.localB.atomPhotonProbability);
    factorTable.localBConversion = parse(r.localB.conversionEfficiency);
    factorTable.localBDetector = parse(r.localB.detectorEfficiency);
    factorTable.bsm = parse(r.bellMeasurementProbability);
    factorTable.transmission = parse(r.linkTransmission);
    accepted = Object.values(factorTable).reduce(mul, { p: 1n, q: 1n });
  }
  const falseHerald = parse(r.falseHeraldProbability),
    click = addExactProbability(accepted, falseHerald, bits),
    goodFidelity = parse(r.acceptedBellFidelity);
  const declaredIntervalLength: unknown = r.falseHeraldBellFidelityInterval.length;
  if (declaredIntervalLength !== 2) throw new RangeError('Invalid false-herald fidelity interval');
  const falseLow = parse(r.falseHeraldBellFidelityInterval[0]),
    falseHigh = parse(r.falseHeraldBellFidelityInterval[1]);
  if (cmp(falseLow, falseHigh) > 0n)
    throw new RangeError('Reversed false-herald fidelity interval');
  const f = (v: ExactProbability) =>
    conditionalExactProbability(
      addExactProbability(mul(accepted, goodFidelity), mul(falseHerald, v), bits),
      click,
      bits,
    );
  const trueFraction = conditionalExactProbability(accepted, click, bits),
    lo = f(falseLow),
    hi = f(falseHigh);
  const rate = (p: ExactProbability, t: bigint) => {
    let n = p.p * 1_000_000_000_000n,
      d = p.q * t;
    const g = gcd(n, d);
    n /= g;
    d /= g;
    return {
      numerator: n.toString(),
      denominator: d.toString(),
      hz: roundExactBinary64Units(n * (1n << 1074n), d),
    };
  };
  const factors = Object.fromEntries(Object.entries(factorTable).map(([k, v]) => [k, ser(v)]));
  const canonical = {
    contextId: r.contextId,
    protocol: r.protocol,
    nodeA: { optical: a.optical.toString(), hold: a.hold.toString(), atoms: a.atoms.toString() },
    nodeB: { optical: b.optical.toString(), hold: b.hold.toString(), atoms: b.atoms.toString() },
    source: source.toString(),
    factors,
    falseHerald: ser(falseHerald),
    goodFidelity: ser(goodFidelity),
    falseFidelity: [ser(falseLow), ser(falseHigh)],
  };
  return {
    modelDigest: createHash('sha256').update(JSON.stringify(canonical)).digest('hex'),
    protocol: r.protocol,
    attemptPeriodPicoseconds: period.toString(),
    bindingResources: constraints.filter(([, x]) => x === period).map(([id]) => id),
    factors,
    acceptedHeraldProbability: ser(accepted),
    clickProbability: ser(click),
    acceptedFractionAmongClicks: trueFraction === null ? null : ser(trueFraction),
    clickConditionalBellFidelity:
      lo === null || hi === null ? null : { lower: ser(lo), upper: ser(hi) },
    intrinsicSinglePhotonSequenceRate: intrinsic === null ? null : rate(intrinsic, intrinsicPeriod),
    attemptRate: rate({ p: 1n, q: 1n }, period),
    acceptedHeraldRate: rate(accepted, period),
    clickRate: rate(click, period),
    minimumCommunicationAtomsAtPeriod: {
      a: ((a.hold + period - 1n) / period).toString(),
      b: ((b.hold + period - 1n) / period).toString(),
    },
    resourceModel: 'deterministic-periodic-attempts' as const,
    evidenceOrigin: 'declared-model' as const,
    hardwareAdvantageClaimAllowed: false as const,
  };
}

export interface OpticalCommunicationAllocationRequest {
  readonly nodeA: Omit<OpticalNodeCycle, 'communicationAtoms'>;
  readonly nodeB: Omit<OpticalNodeCycle, 'communicationAtoms'>;
  readonly minimumSourceIntervalPicoseconds: number;
  readonly totalCommunicationAtoms: number;
  /** Optional strict service requirement on maximum integer period. */
  readonly maximumAttemptPeriodPicoseconds?: number;
}
/** Exact integer two-node resource allocation. At period T, each side needs
 * ceil(hold/T) distinct rotating atoms. Feasibility is monotone in T, enabling
 * a logarithmic search over the entire declared period range rather than
 * enumeration of atom allocations. */
export function optimizeOpticalCommunicationAllocation(r: OpticalCommunicationAllocationRequest) {
  const a = positiveInteger(r.nodeA.opticalSequencePicoseconds),
    b = positiveInteger(r.nodeB.opticalSequencePicoseconds),
    ha = positiveInteger(r.nodeA.communicationHoldPicoseconds),
    hb = positiveInteger(r.nodeB.communicationHoldPicoseconds),
    source = positiveInteger(r.minimumSourceIntervalPicoseconds),
    atoms = positiveInteger(r.totalCommunicationAtoms, 1_000_000);
  if (ha < a || hb < b || atoms < 2n) throw new RangeError('Invalid two-node communication budget');
  const ceil = (x: bigint, y: bigint) => (x + y - 1n) / y;
  const need = (t: bigint) => ceil(ha, t) + ceil(hb, t);
  const floor = [a, b, source].reduce((x, y) => (x > y ? x : y)),
    upper = [floor, ha, hb].reduce((x, y) => (x > y ? x : y));
  let lo = floor,
    hi = upper,
    iterations = 0;
  while (lo < hi) {
    const mid = (lo + hi) / 2n;
    iterations++;
    if (need(mid) <= atoms) hi = mid;
    else lo = mid + 1n;
  }
  const period = lo,
    na = ceil(ha, period),
    nb = ceil(hb, period),
    target =
      r.maximumAttemptPeriodPicoseconds === undefined
        ? null
        : positiveInteger(r.maximumAttemptPeriodPicoseconds);
  return {
    minimumAttemptPeriodPicoseconds: period.toString(),
    minimumAtomsA: na.toString(),
    minimumAtomsB: nb.toString(),
    unusedAtoms: (atoms - na - nb).toString(),
    opticalAndSourceLowerBoundPicoseconds: floor.toString(),
    strictlyFasterRequiresAtoms: period === floor ? null : need(period - 1n).toString(),
    meetsPeriodRequirement: target === null ? null : period <= target,
    searchIterations: iterations,
    resourceModel: 'deterministic-periodic-attempts' as const,
    hardwareAdvantageClaimAllowed: false as const,
  };
}
