import {
  simulateSubspaceBasisSeededOrder,
  type SubspaceBasisSeededOrderSimulationRequest,
} from './subspace-basis-seeded-order-simulation.js';
export interface SubspaceBasisSeededAngleGridRequest extends Omit<
  SubspaceBasisSeededOrderSimulationRequest,
  'layers'
> {
  readonly layerGroups: ReadonlyArray<readonly number[]>;
  readonly candidates: ReadonlyArray<{
    readonly id: string;
    readonly gamma: readonly number[];
    readonly beta: ReadonlyArray<readonly number[]>;
  }>;
  readonly maxEvaluations: number;
}
/** Exhaust a declared finite numerical angle menu on one fixed structural
 * basis-seeded canonical circuit. It does not certify continuous QAOA
 * parameter optimality or use the objective ceiling as actual expectation. */
export function selectSubspaceBasisSeededAngleGrid(input: SubspaceBasisSeededAngleGridRequest) {
  const r = structuredClone(input);
  if (
    r.layerGroups.length > 512 ||
    r.layerGroups.reduce((s, x) => s + x.length, 0) > 4096 ||
    r.candidates.length < 1 ||
    r.candidates.length > 256 ||
    !Number.isSafeInteger(r.maxEvaluations) ||
    r.maxEvaluations < 1 ||
    r.maxEvaluations > 256 ||
    r.candidates.length *
      (r.layerGroups.reduce((s, x) => s + x.length, 0) + r.layerGroups.length + 1) >
      100000
  )
    throw new RangeError('Invalid bounded basis-seeded finite angle grid');
  const scope =
    'complete-declared-finite-angle-menu-numerical-basis-seeded-fiber-expectation-selection-not-continuous-optimum' as const;
  if (r.candidates.length > r.maxEvaluations)
    return { status: 'evaluation-budget-exhausted' as const, scope, certificate: null };
  const ids = new Set<string>();
  type Sim = NonNullable<ReturnType<typeof simulateSubspaceBasisSeededOrder>['evidence']>;
  type Candidate = {
    id: string;
    layers: SubspaceBasisSeededOrderSimulationRequest['layers'];
    simulation: Sim;
  };
  let selected: Candidate | undefined,
    modelDigest: string | undefined,
    supportDigest: string | undefined;
  const reports = [];
  for (const c of r.candidates) {
    if (
      typeof c.id !== 'string' ||
      !c.id.trim() ||
      c.id.length > 256 ||
      ids.has(c.id) ||
      c.gamma.length !== r.layerGroups.length ||
      c.beta.length !== r.layerGroups.length ||
      c.beta.some((row, i) => row.length !== r.layerGroups[i]!.length)
    )
      throw new RangeError('Invalid or duplicate basis-seeded angle candidate');
    ids.add(c.id);
    const layers = r.layerGroups.map((row, i) => ({
      gamma: c.gamma[i]!,
      mixers: row.map((group, j) => ({ group, beta: c.beta[i]![j]! })),
    }));
    const sim = simulateSubspaceBasisSeededOrder({ ...r, layers });
    if (sim.evidence === null)
      return { status: 'angle-simulation-withheld' as const, scope, certificate: null };
    const e = sim.evidence;
    if (modelDigest === undefined) {
      modelDigest = e.modelDigest;
      supportDigest = e.structuralBound.diagnosticDigest;
    } else if (
      e.modelDigest !== modelDigest ||
      e.structuralBound.diagnosticDigest !== supportDigest
    )
      throw new Error('Angle grid changed fixed structural circuit');
    reports.push({
      id: c.id,
      normalizedEnergyExpectation: e.normalizedEnergyExpectation,
      globalOptimalMass: e.globalOptimalMass,
    });
    if (
      !selected ||
      e.normalizedEnergyExpectation < selected.simulation.normalizedEnergyExpectation ||
      (e.normalizedEnergyExpectation === selected.simulation.normalizedEnergyExpectation &&
        e.globalOptimalMass > selected.simulation.globalOptimalMass)
    )
      selected = { id: c.id, layers, simulation: e };
  }
  if (!selected) throw new Error('Complete angle grid empty');
  return {
    status: 'selected-complete-finite-angle-grid' as const,
    scope,
    certificate: {
      evaluations: r.candidates.length,
      reports,
      selected,
      numericalSimulationOnly: true as const,
      quantumAdvantageClaimAllowed: false as const,
    },
  };
}
