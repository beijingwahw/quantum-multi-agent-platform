import {
  boundedComplexRational,
  type GaussianRational,
  type GaussianRationalInput,
  serializeSignedRational,
} from './bounded-complex-rational.js';
import { certifyAdaptationCodeTransport } from './certified-adaptation-code-transport.js';
import {
  certifyAdaptedChannelRecovery,
  type CertifiedAdaptedChannelRecoveryRequest,
} from './certified-adapted-channel-recovery.js';
import type { CertifiedLogicalNoiseGateRequest } from './certified-logical-noise-gate.js';

export interface CertifiedAdaptationPrepostNoiseRequest extends Omit<
  CertifiedAdaptedChannelRecoveryRequest,
  'maxTotalWork'
> {
  /** Source-register noise before ideal switch; pure prepared ancilla remains explicit. */
  readonly preTransportNoise: CertifiedLogicalNoiseGateRequest['postGateNoise'];
  readonly maxCompositionWork: number;
  readonly maxAdaptedRecoveryWork: number;
  readonly maxTotalWork: number;
}

/** Verify independently declared CPTP source and target noise, transport
 * source Kraus terms through the exact switch U, and convolve with target
 * noise. The actual effective operators must remain in the selected adapted
 * error span before target recovery is certified. */
export function certifyAdaptationPrepostNoise(input: CertifiedAdaptationPrepostNoiseRequest) {
  const r = structuredClone(input),
    safe = (v: number, lo: number, hi: number) => Number.isSafeInteger(v) && v >= lo && v <= hi;
  if (
    !safe(r.maxCompositionWork, 1, 20000000) ||
    !safe(r.maxAdaptedRecoveryWork, 1, 100000000) ||
    !safe(r.maxTotalWork, 1, 200000000) ||
    !safe(r.preTransportNoise.length, 1, 16) ||
    !safe(r.postTransportNoise.length, 1, 16) ||
    r.preTransportNoise.length * r.postTransportNoise.length > 16
  )
    throw new RangeError('Invalid bounded pre/post code transport composition request');
  const reservedWork =
    r.selectedSwitch.maxTotalWork + r.maxCompositionWork + r.maxAdaptedRecoveryWork;
  const scope =
    'exact-declared-prepost-cptp-noise-conjugated-through-ideal-code-switch-not-switch-faults-or-hardware' as const;
  if (reservedWork > r.maxTotalWork)
    return {
      status: 'composition-budget-exhausted' as const,
      scope,
      reservedWork,
      selection: null,
      channel: null,
    };
  const selection = certifyAdaptationCodeTransport(r.selectedSwitch);
  if (selection.status !== 'minimum-declared-adapted-code-and-exact-transport-certified')
    return {
      status: 'adaptation-transport-not-certified' as const,
      scope,
      reservedWork,
      selection,
      channel: null,
    };
  const d = selection.transport.certificate.targetDimension,
    base = selection.transport.certificate.sourceDimension,
    f = d / base;
  const requiredCompositionWork =
    base ** 3 * r.preTransportNoise.length +
    d ** 3 *
      (r.postTransportNoise.length +
        2 * r.preTransportNoise.length +
        r.preTransportNoise.length * r.postTransportNoise.length);
  if (requiredCompositionWork > r.maxCompositionWork)
    return {
      status: 'composition-budget-exhausted' as const,
      scope,
      reservedWork,
      selection,
      channel: null,
    };
  const switchWitness = r.selectedSwitch.transports.find(
    (x) => x.candidateId === selection.selectedCandidateId,
  );
  if (switchWitness === undefined) throw new Error('Missing exact selected transport witness');
  const a = boundedComplexRational(r.selectedSwitch.adaptation.maxRationalBits);
  type Matrix = GaussianRational[][];
  const parse = (m: ReadonlyArray<readonly GaussianRationalInput[]>) =>
    m.map((row) => row.map(a.pc));
  const dagger = (M: Matrix) => M.map((row, i) => row.map((_, j) => a.conj(M[j]![i]!)));
  const mul = (x: Matrix, y: Matrix) =>
    x.map((row) =>
      row.map((_, j) => row.reduce((s, v, i) => a.cadd(s, a.cmul(v, y[i]![j]!)), a.zero)),
    );
  const eq = (x: GaussianRational, y: GaussianRational) =>
    a.sub(x.re, y.re).n === 0n && a.sub(x.im, y.im).n === 0n;
  function channel(terms: CertifiedLogicalNoiseGateRequest['postGateNoise'], dimension: number) {
    const ids = new Set<string>();
    const parsed = terms.map((e) => {
      if (
        typeof e.id !== 'string' ||
        !e.id.trim() ||
        ids.has(e.id) ||
        e.matrix.length !== dimension ||
        e.matrix.some((row) => row.length !== dimension)
      )
        throw new RangeError('Invalid declared code transport noise term');
      ids.add(e.id);
      const weight = a.pc({
        realNumerator: e.weight.numerator,
        imaginaryNumerator: 0,
        denominator: e.weight.denominator,
      }).re;
      if (weight.n <= 0n) throw new RangeError('Declared Kraus weight must be positive');
      const matrix = parse(e.matrix);
      return { matrix, weight, gram: mul(dagger(matrix), matrix) };
    });
    const tp = Array.from({ length: dimension }, (_, i) =>
      Array.from({ length: dimension }, (_, j) => {
        const sum = parsed.reduce(
          (s, e) => a.cadd(s, a.cscale(e.gram[i]![j]!, e.weight.n, e.weight.d)),
          a.zero,
        );
        return eq(sum, i === j ? a.one : a.zero);
      }),
    ).every((row) => row.every(Boolean));
    return { parsed, tp };
  }
  const pre = channel(r.preTransportNoise, base),
    post = channel(r.postTransportNoise, d);
  if (!pre.tp || !post.tp)
    return {
      status: 'pre-or-post-noise-not-trace-preserving' as const,
      scope,
      reservedWork,
      selection,
      channel: null,
    };
  const U = parse(switchWitness.physicalUnitary),
    UD = dagger(U);
  const transported = pre.parsed.map((e) => {
    const lifted = Array.from({ length: d }, (_, i) =>
      Array.from({ length: d }, (_, j) =>
        i % f === j % f ? e.matrix[Math.floor(i / f)]![Math.floor(j / f)]! : a.zero,
      ),
    );
    return { matrix: mul(mul(U, lifted), UD), weight: e.weight };
  });
  const effective = transported.flatMap((e, i) =>
    post.parsed.map((v, j) => ({
      id: 'pre:' + i + ':post:' + j,
      matrix: mul(v.matrix, e.matrix).map((row) => row.map(a.serialize)),
      weight: serializeSignedRational(a.mul(e.weight, v.weight)),
    })),
  );
  const channelProof = certifyAdaptedChannelRecovery({
    ...r,
    postTransportNoise: effective,
    maxTotalWork: r.maxAdaptedRecoveryWork,
  });
  return {
    status:
      channelProof.status === 'exact-adapted-transport-and-span-bound-channel-recovery-certified'
        ? ('exact-prepost-adapted-logical-channel-certified' as const)
        : ('effective-channel-recovery-not-certified' as const),
    scope,
    reservedWork,
    requiredCompositionWork,
    selection,
    channel: channelProof,
    effectiveKrausTerms: effective.length,
    quantumAdvantageClaimAllowed: false as const,
  };
}
