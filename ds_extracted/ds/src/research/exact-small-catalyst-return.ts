import { createHash } from 'node:crypto';
import {
  certifyExactCliffordTComposite,
  type ExactCliffordTCompositeRequest,
} from './exact-clifford-t-composite.js';
import {
  boundedCatalystCyclotomic,
  type CatalystCyclotomicInput,
} from './bounded-catalyst-cyclotomic.js';
export interface ExactSmallCatalystReturnRequest {
  readonly circuit: ExactCliffordTCompositeRequest;
  /** Data qubit is bit zero; remaining bits index the projective vector. */
  readonly catalyst: readonly CatalystCyclotomicInput[];
  readonly phaseZero: CatalystCyclotomicInput;
  readonly phaseOne: CatalystCyclotomicInput;
  readonly maximumReturnWork: number;
}
/** Verify Eq. (1) for a finite exact declared Clifford+T circuit and
 * projective catalyst vector in Q(i,sqrt(2)). Exact factor return on both
 * data basis states implies linear return for every input, including a
 * reference. It is not arbitrary-angle synthesis or a preparation proof. */
export function certifyExactSmallCatalystReturn(input: ExactSmallCatalystReturnRequest) {
  const r = structuredClone(input),
    scope =
      'finite-exact-small-clifford-T-declared-catalyst-state-return-and-data-diagonal-action' as const,
    q = r.circuit.logicalQubits;
  if (
    !Number.isSafeInteger(q) ||
    q < 2 ||
    q > 3 ||
    r.catalyst.length !== 2 ** (q - 1) ||
    !Number.isSafeInteger(r.maximumReturnWork) ||
    r.maximumReturnWork < 1 ||
    r.maximumReturnWork > 10000000 ||
    r.circuit.operations.some((x) => x.gate === 'ccz' || typeof x.id !== 'string' || !x.id.trim())
  )
    throw new RangeError(
      'Original catalyst circuit must be bounded Clifford+T with one data qubit and no uncounted CCZ',
    );
  const dim = 2 ** q,
    work = 2 * dim * (dim + r.circuit.operations.length * 4 + 1);
  if (work > r.maximumReturnWork)
    return {
      status: 'exact-small-catalyst-return-work-withheld' as const,
      scope,
      certificate: null,
    };
  const composite = certifyExactCliffordTComposite(r.circuit);
  if (!composite.certificate)
    return {
      status: 'exact-small-catalyst-symbolic-circuit-withheld' as const,
      scope,
      certificate: null,
    };
  const a = boundedCatalystCyclotomic(r.circuit.maxRationalBits),
    v = r.catalyst.map(a.parse),
    phases = [a.parse(r.phaseZero), a.parse(r.phaseOne)],
    norm = v.reduce((s, x) => a.add(s, a.mul(x, a.conj(x))), a.zero);
  if (a.eq(norm, a.zero) || phases.some((x) => !a.eq(a.mul(x, a.conj(x)), a.one)))
    throw new RangeError('Original projective catalyst must be nonzero and phases unit modulus');
  const matrix = composite.certificate.algebraicMatrix.map((row) => row.map(a.parse)),
    basisOutputs = [];
  for (const b of [0, 1]) {
    const src = Array.from({ length: dim }, (_, i) =>
        i % 2 === b ? v[Math.floor(i / 2)]! : a.zero,
      ),
      result = matrix.map((row) => row.reduce((s, x, i) => a.add(s, a.mul(x, src[i]!)), a.zero)),
      target = src.map((x) => a.mul(phases[b]!, x));
    if (result.some((x, i) => !a.eq(x, target[i]!)))
      return {
        status: 'exact-small-catalyst-factor-return-not-established' as const,
        scope,
        certificate: null,
      };
    basisOutputs.push(result.map(a.show));
  }
  const certificate = {
    onlineTCount: composite.certificate.tCount,
    catalystQubits: q - 1,
    projectiveNormSquared: a.show(norm),
    declaredDataPhases: phases.map(a.show),
    basisOutputs,
    requiredReturnWork: work,
    exactCatalystFactorReturn: true as const,
    arbitraryAngleSynthesisEstablished: false as const,
    offlineCatalystPreparationEstablished: false as const,
    physicalNoiseOrHardwareExecuted: false as const,
  };
  return {
    status: 'certified-exact-small-catalyst-return' as const,
    scope,
    certificate: {
      ...certificate,
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([r, certificate]))
        .digest('hex'),
    },
  };
}
