import { createHash } from 'node:crypto';
import {
  certifyAbstractCssSyndromeOrderEquivalence,
  type AbstractCssSyndromeOrderEquivalenceRequest,
} from './abstract-css-syndrome-order-equivalence.js';
import { verifyAbstractCssSyndromeOrderEquivalence } from './abstract-css-syndrome-order-equivalence-replay.js';
export interface AbstractCssComponentHadamardDeformationRequest {
  readonly syndrome: AbstractCssSyndromeOrderEquivalenceRequest;
  readonly flippedDataIds: readonly string[];
  readonly maximumIndependentOrderWork: number;
  readonly maximumIndependentSymplecticWork: number;
}
/** A component-complete H transformation preserves CSS check homogeneity.
 * H on both CNOT endpoints reverses the directed CNOT. Mixed support
 * transformations require a non-CSS model and are explicitly withheld. */
export function certifyAbstractCssComponentHadamardDeformation(
  input: AbstractCssComponentHadamardDeformationRequest,
) {
  const r = structuredClone(input),
    scope = 'finite-abstract-CSS-component-complete-Hadamard-Clifford-deformation' as const,
    safe = (x: number, min: number, max: number) => Number.isSafeInteger(x) && x >= min && x <= max;
  if (
    !safe(r.maximumIndependentOrderWork, 1, 10000000) ||
    !safe(r.maximumIndependentSymplecticWork, 1, 100000000)
  )
    throw new RangeError('Invalid original Hadamard deformation work cap');
  const source = certifyAbstractCssSyndromeOrderEquivalence(r.syndrome),
    sourceReplay = verifyAbstractCssSyndromeOrderEquivalence(
      r.syndrome,
      source,
      r.maximumIndependentOrderWork,
    );
  if (!source.certificate || !sourceReplay.certificate?.idealAbstractCnotPermutationEquivalent)
    return {
      status: 'component-Hadamard-original-CSS-order-withheld' as const,
      scope,
      certificate: null,
    };
  const m = r.syndrome,
    all = [...m.dataIds, ...m.checks.map((x) => x.id)],
    n = all.length,
    flips = new Set(r.flippedDataIds);
  if (flips.size !== r.flippedDataIds.length || [...flips].some((id) => !m.dataIds.includes(id)))
    throw new RangeError('Original flipped data identity invalid');
  const work = 2 * n * (m.gateOrder.length * 2 + n * 4 + 10);
  if (work > r.maximumIndependentSymplecticWork)
    return {
      status: 'component-Hadamard-symplectic-work-withheld' as const,
      scope,
      certificate: null,
    };
  const parent = new Map(all.map((id) => [id, id])),
    find = (a: string): string => {
      const p = parent.get(a)!;
      if (p === a) return a;
      const root = find(p);
      parent.set(a, root);
      return root;
    };
  for (const h of m.checks) for (const d of h.dataIds) parent.set(find(d), find(h.id));
  const groups = new Map<string, string[]>();
  for (const id of all) {
    const root = find(id),
      group = groups.get(root) ?? [];
    group.push(id);
    groups.set(root, group);
  }
  const dataSet = new Set(m.dataIds),
    components = [...groups.values()].map((ids) => ({
      dataIds: ids.filter((x) => dataSet.has(x)),
      checkIds: ids.filter((x) => !dataSet.has(x)),
    }));
  if (
    components.some(
      (c) => c.dataIds.some((id) => flips.has(id)) && !c.dataIds.every((id) => flips.has(id)),
    )
  )
    return {
      status: 'component-Hadamard-mixed-CSS-support-withheld' as const,
      scope,
      certificate: null,
    };
  const flippedCheckIds = m.checks
      .filter((ch) => ch.dataIds.every((id) => flips.has(id)))
      .map((ch) => ch.id),
    flipChecks = new Set(flippedCheckIds),
    transformed: AbstractCssSyndromeOrderEquivalenceRequest = {
      ...m,
      checks: m.checks.map((ch) => ({
        ...ch,
        basis: flipChecks.has(ch.id)
          ? ch.basis === 'X'
            ? ('Z' as const)
            : ('X' as const)
          : ch.basis,
      })),
    };
  const target = certifyAbstractCssSyndromeOrderEquivalence(transformed),
    targetReplay = verifyAbstractCssSyndromeOrderEquivalence(
      transformed,
      target,
      r.maximumIndependentOrderWork,
    );
  if (
    !target.certificate ||
    !targetReplay.certificate ||
    !targetReplay.certificate.idealAbstractCnotPermutationEquivalent ||
    target.certificate.logicalQubitsIfCss !== source.certificate.logicalQubitsIfCss
  )
    return {
      status: 'component-Hadamard-transformed-CSS-order-withheld' as const,
      scope,
      certificate: null,
    };
  const directions = new Map(m.checks.map((ch) => [ch.id, ch.basis])),
    gateConjugation = m.gateOrder.map((g) => {
      const x = directions.get(g.checkId) === 'X',
        control = x ? g.checkId : g.dataId,
        target = x ? g.dataId : g.checkId,
        reversed = flips.has(g.dataId);
      if (reversed !== flipChecks.has(g.checkId))
        throw new Error('Component H endpoints inconsistent');
      return {
        gateId: g.id,
        sourceControl: control,
        sourceTarget: target,
        transformedControl: reversed ? target : control,
        transformedTarget: reversed ? control : target,
        conjugatedByBothEndpointHadamards: reversed,
      };
    });
  const certificate = {
    source,
    sourceReplay,
    components,
    flippedCheckIds,
    transformed,
    target,
    targetReplay,
    gateConjugation,
    requiredIndependentSymplecticWork: work,
    logicalQubits: source.certificate.logicalQubitsIfCss,
    idealAbstractCliffordConjugationEstablished: true as const,
    physicalHadamardPulseCostEstablished: false as const,
    hardwareExecuted: false as const,
  };
  return {
    status: 'certified-component-Hadamard-abstract-CSS-deformation' as const,
    scope,
    certificate: {
      ...certificate,
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([r, certificate]))
        .digest('hex'),
    },
  };
}
