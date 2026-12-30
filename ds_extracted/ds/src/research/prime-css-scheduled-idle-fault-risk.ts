import {
  certifyPrimeCssLayerCapacitySchedule,
  type PrimeCssLayerCapacityScheduleRequest,
} from './prime-css-layer-capacity-schedule.js';
import { certifyPrimeCssTransversalFaultContainment } from './prime-css-transversal-fault-containment.js';
import {
  exactProbability,
  addExactProbability,
  parseExactProbabilityFraction,
  serializeExactProbability,
  type ExactProbability,
} from './exact-probability.js';
type Fraction = { readonly numerator: string; readonly denominator: string };
export interface PrimeCssScheduledIdleFaultRiskRequest extends PrimeCssLayerCapacityScheduleRequest {
  readonly dependence: 'independent-location-faults' | 'marginal-only';
  readonly oneQuditGateFaultRateUpper: Fraction;
  readonly twoQuditGateFaultRateUpper: Fraction;
  readonly idleQuditLayerFaultRateUpper: Fraction;
  readonly maxRationalBits: number;
  readonly maxLookupErrorsPerBlock: number;
}
/** Include inactive resident-qudit locations within the actual verified
 * capacity sublayers. One idle Weyl fault also preserves its physical site
 * index, so the same ideal endpoint correction contains all single events.
 * Gaps outside these declared sublayers and noisy correction are excluded. */
export function certifyPrimeCssScheduledIdleFaultRisk(
  input: PrimeCssScheduledIdleFaultRiskRequest,
) {
  const r = structuredClone(input),
    dependence: unknown = r.dependence,
    bits = r.maxRationalBits;
  if (
    (dependence !== 'independent-location-faults' && dependence !== 'marginal-only') ||
    !Number.isSafeInteger(bits) ||
    bits < 1 ||
    bits > 16384
  )
    throw new RangeError('Invalid bounded scheduled idle fault risk model');
  const scope =
    'declared-capacity-sublayer-gate-and-idle-weyl-risk-upper-bound-ideal-endpoint-correction' as const;
  const schedule = certifyPrimeCssLayerCapacitySchedule(r);
  if (schedule.certificate === null)
    return { status: 'capacity-proof-withheld' as const, scope, certificate: null };
  const structural = certifyPrimeCssTransversalFaultContainment({
    program: r.program,
    maxLookupErrorsPerBlock: r.maxLookupErrorsPerBlock,
  });
  if (structural.certificate === null)
    return { status: 'containment-proof-withheld' as const, scope, certificate: null };
  if (schedule.certificate.programDigest !== structural.certificate.programDigest)
    throw new Error('Scheduled risk source program identity mismatch');
  const resident = r.program.blocks.reduce((n, b) => n + b.code.physicalQudits, 0);
  let active = 0,
    n = 0,
    m = 0;
  for (const original of schedule.certificate.originals)
    for (const bin of original.bins) {
      active += bin.activeQudits;
      for (const gate of bin.gates)
        if (gate.operands.length === 1) n++;
        else if (gate.operands.length === 2) m++;
        else throw new Error('Invalid scheduled physical gate arity');
    }
  const idle = resident * schedule.certificate.scheduledSublayers - active;
  if (
    idle < 0 ||
    n !== structural.certificate.physicalOneQuditGateLocations ||
    m !== structural.certificate.physicalTwoQuditGateLocations
  )
    throw new Error('Scheduled gate/idle population invariant');
  const parse = (x: Fraction) => parseExactProbabilityFraction(x.numerator, x.denominator, bits);
  const classes = [
    { name: 'one-qudit-gate', count: n, p: parse(r.oneQuditGateFaultRateUpper) },
    { name: 'two-qudit-gate', count: m, p: parse(r.twoQuditGateFaultRateUpper) },
    { name: 'idle-qudit-sublayer', count: idle, p: parse(r.idleQuditLayerFaultRateUpper) },
  ];
  const one = exactProbability(1n, 1n, bits),
    zero = exactProbability(0n, 1n, bits);
  try {
    let upper: ExactProbability;
    if (dependence === 'independent-location-faults') {
      const mul = (a: ExactProbability, b: ExactProbability) =>
        exactProbability(a.p * b.p, a.q * b.q, bits);
      const add = (a: ExactProbability, b: ExactProbability) => addExactProbability(a, b, bits);
      function pow(a: ExactProbability, k: number) {
        let v = one;
        while (k > 0) {
          if (k % 2 === 1) v = mul(v, a);
          k = Math.floor(k / 2);
          if (k > 0) a = mul(a, a);
        }
        return v;
      }
      let p0 = one,
        p1 = zero;
      for (const c of classes) {
        const no = exactProbability(c.p.q - c.p.p, c.p.q, bits),
          q0 = pow(no, c.count);
        const oneEvent = c.count === 0 ? zero : mul(c.p, pow(no, c.count - 1));
        const q1 = exactProbability(oneEvent.p * BigInt(c.count), oneEvent.q, bits);
        p1 = add(mul(p1, q0), mul(p0, q1));
        p0 = mul(p0, q0);
      }
      const sum = add(p0, p1);
      upper = exactProbability(sum.q - sum.p, sum.q, bits);
    } else {
      const den = classes.reduce((v, c) => v * c.p.q, 1n);
      let total = 0n,
        largest = 0n;
      for (const c of classes) {
        const scaled = c.p.p * (den / c.p.q);
        total += scaled * BigInt(c.count);
        if (c.count > 0 && scaled > largest) largest = scaled;
      }
      const clamp = (a: bigint, b: bigint) => (a >= b ? one : exactProbability(a, b, bits));
      const half = clamp(total, 2n * den),
        outside = clamp(total - largest, den);
      upper = half.p * outside.q <= outside.p * half.q ? half : outside;
    }
    return {
      status: 'certified' as const,
      scope,
      certificate: {
        programDigest: schedule.certificate.programDigest,
        layerDigest: schedule.certificate.layerDigest,
        scheduledSublayers: schedule.certificate.scheduledSublayers,
        residentQudits: resident,
        activeQuditLayers: active,
        idleQuditLocations: idle,
        oneQuditGateLocations: n,
        twoQuditGateLocations: m,
        logicalFailureUpper: serializeExactProbability(upper),
        dependence: r.dependence,
        idealFinalCorrectionRequired: true as const,
        outsideSublayerIdleIncluded: false as const,
        empiricalHardwareClaimAllowed: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('rational bit budget exceeded'))
      return { status: 'rational-budget-exhausted' as const, scope, certificate: null };
    throw e;
  }
}
