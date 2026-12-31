import { createHash } from 'node:crypto';
import {
  boundedCatalystCyclotomic,
  type CatalystCyclotomicInput,
} from './bounded-catalyst-cyclotomic.js';
import { boundedComplexRational } from './bounded-complex-rational.js';
import { verifyFiniteThetaCacheResourceMenu } from './finite-theta-cache-resource-menu-replay.js';
import type {
  FiniteThetaCacheOriginalRotationArtifactRequest,
  compileFiniteThetaCacheOriginalRotationArtifact,
} from './finite-theta-cache-original-rotation-artifact.js';
export type FiniteThetaCacheOriginalRotationArtifactReport = ReturnType<
  typeof compileFiniteThetaCacheOriginalRotationArtifact
>;
/** Independent original ordered operation scan and exact cross-product
 * equality, not producer's canonical projective ratio hash map. */
export function verifyFiniteThetaCacheOriginalRotationArtifact(
  input: FiniteThetaCacheOriginalRotationArtifactRequest,
  claimed: FiniteThetaCacheOriginalRotationArtifactReport,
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
    const safe = (x: number, min: number, max: number) =>
        Number.isSafeInteger(x) && x >= min && x <= max,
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
      return mismatch('Original ordered Pauli rotation population invalid');
    const requiredMatchingWork =
      r.rotations.length * (r.angleOptions.length + 1) + r.angleOptions.length ** 2;
    if (requiredMatchingWork > r.maximumMatchingWork)
      return mismatch('Original theta cache matching work exceeded');
    const a = boundedCatalystCyclotomic(r.limits.maxRationalBits),
      rational = boundedComplexRational(r.limits.maxRationalBits),
      phases = (x: { phaseZero: CatalystCyclotomicInput; phaseOne: CatalystCyclotomicInput }) => {
        const v = a.parse(x.phaseZero),
          w = a.parse(x.phaseOne);
        if (!a.eq(a.mul(a.conj(v), v), a.one) || !a.eq(a.mul(a.conj(w), w), a.one))
          throw new RangeError('Original rotation phases not unit modulus');
        return { v, w };
      },
      same = (x: ReturnType<typeof phases>, y: ReturnType<typeof phases>) =>
        a.eq(a.mul(x.w, y.v), a.mul(y.w, x.v)),
      original = r.angleOptions.map((x) => ({ id: x.id, phase: phases(x) }));
    for (const [i, o] of r.angleOptions.entries()) {
      const phase = original[i]!.phase;
      if (original.slice(0, i).some((x) => same(x.phase, phase)))
        return mismatch('Original duplicate projective angle declaration');
      if (o.cache) {
        const e = o.cache.declaredPerUseTargetApproximationUpper,
          f = rational.pc({
            realNumerator: e.numerator,
            imaginaryNumerator: 0,
            denominator: e.denominator,
          }).re;
        if (f.n !== 0n || !same(phase, phases(o.cache.exactReturn)))
          return mismatch(
            'Original exact target cache angle or declared zero approximation differs',
          );
      }
    }
    const counts = Array<number>(original.length).fill(0),
      rotationGroups = [];
    for (const op of r.rotations) {
      const phase = phases(op),
        i = original.findIndex((x) => same(x.phase, phase));
      if (i < 0) return mismatch('Original ordered Pauli rotation missing exact angle');
      counts[i] = counts[i]! + 1;
      rotationGroups.push({ rotationId: op.id, pauli: op.pauli, angleId: original[i]!.id });
    }
    if (counts.some((x) => x === 0)) return mismatch('Original unused angle declaration');
    const resourceRequest = {
      ...r.limits,
      groups: r.angleOptions.map(
        ({ phaseZero: _phaseZero, phaseOne: _phaseOne, ...option }, i) => ({
          ...option,
          uses: counts[i]!,
        }),
      ),
    };
    if (JSON.stringify(resourceRequest) !== JSON.stringify(c.resourceRequest))
      return mismatch('Original derived rotation counts or resources differ');
    const menuReplay = verifyFiniteThetaCacheResourceMenu(resourceRequest, c.menu);
    if (!menuReplay.certificate || JSON.stringify(menuReplay) !== JSON.stringify(c.menuReplay))
      return mismatch('Original theta cache resource menu proof differs');
    const expected = {
        requiredMatchingWork,
        rotationGroups,
        resourceRequest,
        menu: c.menu,
        menuReplay,
        selected: menuReplay.certificate.selected,
        originalRotationOrderPreserved: true as const,
        cliffordBasisAndParityCostIncluded: false as const,
        arbitraryAngleSynthesisEstablished: false as const,
        offlinePreparationCostDeclaredOnly: true as const,
        hardwareExecuted: false as const,
      },
      digest = createHash('sha256')
        .update(JSON.stringify([r, expected]))
        .digest('hex');
    if (
      !Object.is(p.status, 'compiled-declared-original-Pauli-rotation-theta-cache-artifact') ||
      !Object.is(
        p.scope,
        'finite-original-ordered-Pauli-rotation-exact-projective-theta-cache-resource-artifact',
      ) ||
      JSON.stringify(c) !== JSON.stringify({ ...expected, artifactDigest: digest })
    )
      return mismatch('Original ordered rotation resource report differs');
    return {
      status: 'verified-declared-original-Pauli-rotation-theta-cache-artifact' as const,
      certificate: {
        artifactDigest: digest,
        selected: expected.selected,
        originalRotationOrderPreserved: true as const,
        cliffordBasisAndParityCostIncluded: false as const,
        arbitraryAngleSynthesisEstablished: false as const,
        offlinePreparationCostDeclaredOnly: true as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
