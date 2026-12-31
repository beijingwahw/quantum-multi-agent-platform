import { createHash } from 'node:crypto';
import {
  boundedCatalystCyclotomic,
  type CatalystCyclotomicInput,
} from './bounded-catalyst-cyclotomic.js';
import {
  selectFiniteThetaCacheResourceMenu,
  type FiniteThetaCacheResourceMenuRequest,
} from './finite-theta-cache-resource-menu.js';
import { verifyFiniteThetaCacheResourceMenu } from './finite-theta-cache-resource-menu-replay.js';
export interface FiniteThetaCacheOriginalRotationArtifactRequest {
  readonly logicalQubits: number;
  readonly maximumMatchingWork: number;
  readonly rotations: ReadonlyArray<{
    readonly id: string;
    readonly pauli: string;
    readonly phaseZero: CatalystCyclotomicInput;
    readonly phaseOne: CatalystCyclotomicInput;
  }>;
  readonly angleOptions: ReadonlyArray<
    Omit<FiniteThetaCacheResourceMenuRequest['groups'][number], 'uses'> & {
      readonly phaseZero: CatalystCyclotomicInput;
      readonly phaseOne: CatalystCyclotomicInput;
    }
  >;
  readonly limits: Omit<FiniteThetaCacheResourceMenuRequest, 'groups'>;
}
/** Derive use counts from every original ordered Pauli rotation, with
 * exact projective eigenphase grouping rather than rounded angle keys.
 * Cached options must implement the identical projective target and
 * claim zero target approximation; Clifford basis costs not included. */
export function compileFiniteThetaCacheOriginalRotationArtifact(
  input: FiniteThetaCacheOriginalRotationArtifactRequest,
) {
  const r = structuredClone(input),
    scope =
      'finite-original-ordered-Pauli-rotation-exact-projective-theta-cache-resource-artifact' as const,
    safe = (x: number, min: number, max: number) => Number.isSafeInteger(x) && x >= min && x <= max,
    id = (x: string) => typeof x === 'string' && x.trim().length > 0;
  if (
    !safe(r.maximumMatchingWork, 1, 100000000) ||
    !safe(r.logicalQubits, 1, 256) ||
    !safe(r.rotations.length, 1, 100000) ||
    !safe(r.angleOptions.length, 1, 20) ||
    r.rotations.some(
      (x) =>
        !id(x.id) ||
        x.pauli.length !== r.logicalQubits ||
        !/^[IXYZ]+$/.test(x.pauli) ||
        !/[XYZ]/.test(x.pauli),
    ) ||
    new Set(r.rotations.map((x) => x.id)).size !== r.rotations.length ||
    r.angleOptions.some((x) => !id(x.id)) ||
    new Set(r.angleOptions.map((x) => x.id)).size !== r.angleOptions.length ||
    'groups' in r.limits
  )
    throw new RangeError('Invalid original theta cache ordered rotation population');
  const requiredMatchingWork =
    r.rotations.length * (r.angleOptions.length + 1) + r.angleOptions.length ** 2;
  if (requiredMatchingWork > r.maximumMatchingWork)
    return {
      status: 'original-Pauli-rotation-theta-matching-work-withheld' as const,
      scope,
      certificate: null,
    };
  const a = boundedCatalystCyclotomic(r.limits.maxRationalBits),
    phaseKey = (p: CatalystCyclotomicInput, q: CatalystCyclotomicInput) => {
      const v = a.parse(p),
        w = a.parse(q);
      if (!a.eq(a.mul(v, a.conj(v)), a.one) || !a.eq(a.mul(w, a.conj(w)), a.one))
        throw new RangeError('Original rotation phases must be unit modulus');
      return JSON.stringify(a.show(a.mul(w, a.conj(v))));
    },
    byAngle = new Map<string, (typeof r.angleOptions)[number]>(),
    uses = new Map<string, number>(),
    rotationGroups = [];
  for (const option of r.angleOptions) {
    const key = phaseKey(option.phaseZero, option.phaseOne);
    if (byAngle.has(key))
      throw new RangeError(
        'Original projective angle menu must have one declaration per exact angle',
      );
    if (
      option.cache &&
      (phaseKey(option.cache.exactReturn.phaseZero, option.cache.exactReturn.phaseOne) !== key ||
        !a.eq(
          a.parse({
            real: {
              rational: option.cache.declaredPerUseTargetApproximationUpper,
              sqrt2: { numerator: 0, denominator: 1 },
            },
            imaginary: {
              rational: { numerator: 0, denominator: 1 },
              sqrt2: { numerator: 0, denominator: 1 },
            },
          }),
          a.zero,
        ))
    )
      throw new RangeError(
        'Original cache must match exact projective target and zero approximation declaration',
      );
    byAngle.set(key, option);
    uses.set(option.id, 0);
  }
  for (const rotation of r.rotations) {
    const option = byAngle.get(phaseKey(rotation.phaseZero, rotation.phaseOne));
    if (!option)
      throw new RangeError('Original Pauli rotation angle missing from complete declared menu');
    uses.set(option.id, uses.get(option.id)! + 1);
    rotationGroups.push({ rotationId: rotation.id, pauli: rotation.pauli, angleId: option.id });
  }
  if ([...uses.values()].some((x) => x === 0))
    throw new RangeError('Original theta cache menu contains an unused angle');
  const resourceRequest: FiniteThetaCacheResourceMenuRequest = {
      ...r.limits,
      groups: r.angleOptions.map(({ phaseZero: _phaseZero, phaseOne: _phaseOne, ...option }) => ({
        ...option,
        uses: uses.get(option.id)!,
      })),
    },
    menu = selectFiniteThetaCacheResourceMenu(resourceRequest),
    menuReplay = verifyFiniteThetaCacheResourceMenu(resourceRequest, menu);
  if (!menuReplay.certificate)
    return {
      status: 'original-Pauli-rotation-theta-resource-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const certificate = {
    requiredMatchingWork,
    rotationGroups,
    resourceRequest,
    menu,
    menuReplay,
    selected: menuReplay.certificate.selected,
    originalRotationOrderPreserved: true as const,
    cliffordBasisAndParityCostIncluded: false as const,
    arbitraryAngleSynthesisEstablished: false as const,
    offlinePreparationCostDeclaredOnly: true as const,
    hardwareExecuted: false as const,
  };
  return {
    status: 'compiled-declared-original-Pauli-rotation-theta-cache-artifact' as const,
    scope,
    certificate: {
      ...certificate,
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([r, certificate]))
        .digest('hex'),
    },
  };
}
