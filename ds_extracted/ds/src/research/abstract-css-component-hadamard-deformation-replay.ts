import { createHash } from 'node:crypto';
import { verifyAbstractCssSyndromeOrderEquivalence } from './abstract-css-syndrome-order-equivalence-replay.js';
import type {
  AbstractCssComponentHadamardDeformationRequest,
  certifyAbstractCssComponentHadamardDeformation,
} from './abstract-css-component-hadamard-deformation.js';
export type AbstractCssComponentHadamardDeformationReport = ReturnType<
  typeof certifyAbstractCssComponentHadamardDeformation
>;
/** Independent support-graph connectivity plus direct Pauli basis-column
 * propagation through H-CNOT-H and the transformed original gate order. */
export function verifyAbstractCssComponentHadamardDeformation(
  input: AbstractCssComponentHadamardDeformationRequest,
  claimed: AbstractCssComponentHadamardDeformationReport,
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
      Number.isSafeInteger(x) && x >= min && x <= max;
    if (
      !safe(r.maximumIndependentOrderWork, 1, 10000000) ||
      !safe(r.maximumIndependentSymplecticWork, 1, 100000000)
    )
      return mismatch('Original component H work cap invalid');
    const sourceReplay = verifyAbstractCssSyndromeOrderEquivalence(
      r.syndrome,
      c.source,
      r.maximumIndependentOrderWork,
    );
    if (
      !sourceReplay.certificate ||
      !sourceReplay.certificate.idealAbstractCnotPermutationEquivalent ||
      Object.is(c.source.certificate, null) ||
      JSON.stringify(sourceReplay) !== JSON.stringify(c.sourceReplay)
    )
      return mismatch('Original canonical CSS source proof differs');
    const m = r.syndrome,
      all = [...m.dataIds, ...m.checks.map((x) => x.id)],
      n = all.length,
      data = new Set(m.dataIds),
      flips = new Set(r.flippedDataIds),
      work = 2 * n * (m.gateOrder.length * 2 + n * 4 + 10);
    if (
      flips.size !== r.flippedDataIds.length ||
      [...flips].some((id) => !data.has(id)) ||
      work > r.maximumIndependentSymplecticWork
    )
      return mismatch('Original flipped data or independent symplectic work differs');
    const adjacency = new Map(all.map((id) => [id, new Set<string>()]));
    for (const ch of m.checks)
      for (const id of ch.dataIds) {
        adjacency.get(ch.id)!.add(id);
        adjacency.get(id)!.add(ch.id);
      }
    const seen = new Set<string>(),
      components: Array<{ dataIds: string[]; checkIds: string[] }> = [];
    for (const initial of all) {
      if (seen.has(initial)) continue;
      const group = new Set<string>([initial]),
        queue = [initial];
      seen.add(initial);
      for (const current of queue)
        for (const v of adjacency.get(current)!)
          if (!seen.has(v)) {
            seen.add(v);
            group.add(v);
            queue.push(v);
          }
      const ids = all.filter((x) => group.has(x));
      components.push({
        dataIds: ids.filter((x) => data.has(x)),
        checkIds: ids.filter((x) => !data.has(x)),
      });
    }
    if (
      components.some(
        (x) => x.dataIds.some((id) => flips.has(id)) && !x.dataIds.every((id) => flips.has(id)),
      )
    )
      return mismatch('Original mixed CSS support cannot be component H transformed');
    const flipChecks = new Set(
        m.checks.filter((ch) => ch.dataIds.every((id) => flips.has(id))).map((ch) => ch.id),
      ),
      flippedCheckIds = [...flipChecks],
      transformed = {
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
    if (JSON.stringify(c.transformed) !== JSON.stringify(transformed))
      return mismatch('Original transformed CSS basis/check manifest differs');
    const targetReplay = verifyAbstractCssSyndromeOrderEquivalence(
      transformed,
      c.target,
      r.maximumIndependentOrderWork,
    );
    if (
      !targetReplay.certificate ||
      !targetReplay.certificate.idealAbstractCnotPermutationEquivalent ||
      Object.is(c.target.certificate, null) ||
      JSON.stringify(targetReplay) !== JSON.stringify(c.targetReplay) ||
      c.target.certificate.logicalQubitsIfCss !== c.source.certificate.logicalQubitsIfCss
    )
      return mismatch('Original canonical transformed CSS proof differs');
    const originalGates = m.gateOrder.map((g) => {
        const ch = m.checks.find((x) => x.id === g.checkId)!;
        return ch.basis === 'X'
          ? { control: g.checkId, target: g.dataId }
          : { control: g.dataId, target: g.checkId };
      }),
      targetGates = transformed.gateOrder.map((g) => {
        const ch = transformed.checks.find((x) => x.id === g.checkId)!;
        return ch.basis === 'X'
          ? { control: g.checkId, target: g.dataId }
          : { control: g.dataId, target: g.checkId };
      }),
      allFlips = new Set([...flips, ...flipChecks]),
      gateConjugation = m.gateOrder.map((g, i) => {
        const source = originalGates[i]!,
          target = targetGates[i]!,
          h = allFlips.has(source.control);
        if (
          h !== allFlips.has(source.target) ||
          (h
            ? source.control !== target.target || source.target !== target.control
            : source.control !== target.control || source.target !== target.target)
        )
          throw new Error('Original local H-CNOT-H identity differs');
        return {
          gateId: g.id,
          sourceControl: source.control,
          sourceTarget: source.target,
          transformedControl: target.control,
          transformedTarget: target.target,
          conjugatedByBothEndpointHadamards: h,
        };
      });
    const index = new Map(all.map((id, i) => [id, i]));
    const propagate = (basis: number, withHadamard: boolean, gates: typeof originalGates) => {
      const x = Array<number>(n).fill(0),
        z = Array<number>(n).fill(0);
      if (basis < n) x[basis] = 1;
      else z[basis - n] = 1;
      const h = () => {
        for (const [i, id] of all.entries()) if (allFlips.has(id)) [x[i], z[i]] = [z[i]!, x[i]!];
      };
      if (withHadamard) h();
      for (const gate of gates) {
        const i = index.get(gate.control)!,
          j = index.get(gate.target)!;
        x[j] = x[j]! ^ x[i]!;
        z[i] = z[i]! ^ z[j]!;
      }
      if (withHadamard) h();
      return [x, z];
    };
    for (let basis = 0; basis < 2 * n; basis++)
      if (
        JSON.stringify(propagate(basis, true, originalGates)) !==
        JSON.stringify(propagate(basis, false, targetGates))
      )
        return mismatch('Original independent symplectic H-CNOT-H basis column differs');
    const expected = {
        source: c.source,
        sourceReplay,
        components,
        flippedCheckIds,
        transformed,
        target: c.target,
        targetReplay,
        gateConjugation,
        requiredIndependentSymplecticWork: work,
        logicalQubits: c.source.certificate.logicalQubitsIfCss,
        idealAbstractCliffordConjugationEstablished: true as const,
        physicalHadamardPulseCostEstablished: false as const,
        hardwareExecuted: false as const,
      },
      digest = createHash('sha256')
        .update(JSON.stringify([r, expected]))
        .digest('hex');
    if (
      !Object.is(p.status, 'certified-component-Hadamard-abstract-CSS-deformation') ||
      !Object.is(p.scope, 'finite-abstract-CSS-component-complete-Hadamard-Clifford-deformation') ||
      JSON.stringify(c) !== JSON.stringify({ ...expected, artifactDigest: digest })
    )
      return mismatch('Original exact component H conjugation or physical scope differs');
    return {
      status: 'verified-component-Hadamard-abstract-CSS-deformation' as const,
      certificate: {
        artifactDigest: digest,
        components,
        transformed,
        logicalQubits: expected.logicalQubits,
        idealAbstractCliffordConjugationEstablished: true as const,
        physicalHadamardPulseCostEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
