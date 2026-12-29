import { createHash } from 'node:crypto';
import { roundExactBinary64Units } from '../../utils/exact-binary64.js';
import { QuantumEngineError } from '../../utils/errors.js';
import {
  computeExactPrimitiveCenteredEnergies,
  exactPrimitiveSimulatorCircuitDigest,
  type AssignmentProblem,
  type QuantumSolution,
} from '../quantum-optimizer.js';
import { certifyExactAssignmentCompiler } from '../../research/exact-assignment-compiler.js';
import { auditRelativePhaseArrays } from './relative-phase-audit.js';
/** Normalize the exact symbolic Ising coefficients BEFORE binary64 rounding,
 * preserving ratios when raw hardware h/J would underflow or overflow. The
 * exact primitive simulator circuit must match the declared source and angle
 * provenance, and its actual relative phase discrepancy is audited. This is
 * an ideal logical gate plan, not certification of device implementation. */
export function prepareExactPrimitiveQaoaPhasePlan(
  problem: AssignmentProblem,
  solution: Pick<
    QuantumSolution,
    'engine' | 'objectiveModel' | 'layers' | 'angles' | 'exactPrimitiveObjectiveEvidence'
  >,
  maxWork = 10_000_000,
) {
  const e = solution.exactPrimitiveObjectiveEvidence,
    angles = solution.angles,
    n = problem.taskIds.length * problem.agentIds.length;
  if (
    solution.engine !== 'qaoa' ||
    solution.objectiveModel !== 'hardware-qubo' ||
    e?.model !== 'exact-primitive-centered' ||
    e.phaseScale !== 1 ||
    angles === null ||
    (e.simulatorAngleMode !== 'layer' && e.simulatorAngleMode !== 'multi') ||
    !Number.isSafeInteger(solution.layers) ||
    solution.layers < 1 ||
    angles.length !== solution.layers * (e.simulatorAngleMode === 'layer' ? 2 : n + 1) ||
    Array.from(angles).some((x) => !Number.isFinite(x) || !Number.isFinite(2 * x))
  )
    throw new QuantumEngineError('Invalid exact primitive QAOA phase-plan provenance');
  const info = computeExactPrimitiveCenteredEnergies(problem, 'hardware-qubo', maxWork),
    spectrum = info.exactPrimitiveCentered!;
  if (
    e.spectrumDigest !== spectrum.digest ||
    e.sourceProblemDigest !== spectrum.sourceProblemDigest ||
    e.minimumEnergyUnits !== spectrum.minimum.toString() ||
    e.maximumEnergyUnits !== spectrum.maximum.toString() ||
    e.simulatorCircuitDigest !==
      exactPrimitiveSimulatorCircuitDigest(spectrum.digest, {
        engine: 'qaoa',
        angleMode: e.simulatorAngleMode,
        layers: solution.layers,
        angles,
      })
  )
    throw new QuantumEngineError(
      'Exact primitive phase-plan source or circuit provenance mismatch',
    );
  const compiler = certifyExactAssignmentCompiler(problem, { maxSpectrumStates: 0 }),
    span = spectrum.maximum - spectrum.minimum;
  let coefficientUnderflowCount = 0;
  const normalize = (units: string) => {
    const u = BigInt(units);
    if (span === 0n) {
      if (u !== 0n)
        throw new QuantumEngineError('Flat primitive objective has nonconstant exact Ising term');
      return 0;
    }
    const value = roundExactBinary64Units(u * (1n << 1074n), 4n * span);
    if (value === null) throw new QuantumEngineError('Normalized exact Ising coefficient overflow');
    if (u !== 0n && value === 0) coefficientUnderflowCount++;
    return value;
  };
  const h = compiler.exactIsing.linearUnits.map(normalize),
    j = compiler.exactIsing.quadratic.map((c) => ({ q1: c.q1, q2: c.q2, v: normalize(c.units) }));
  const gammas = angles.slice(0, solution.layers),
    audit = auditRelativePhaseArrays(spectrum.normalized, h, j, gammas, maxWork);
  if (!audit.withinTolerance)
    throw new QuantumEngineError(
      'Exact primitive normalized phase plan exceeds relative phase tolerance',
    );
  const linear = h.map((v, q) => [q, v] as const).filter(([, v]) => v !== 0),
    quadratic = j.filter((x) => x.v !== 0).map((c) => [c.q1, c.q2, c.v] as const);
  const bits = new DataView(new ArrayBuffer(8));
  const hex = (v: number) => {
    bits.setFloat64(0, v);
    return bits.getBigUint64(0).toString(16);
  };
  return {
    planDigest: createHash('sha256')
      .update(
        JSON.stringify({
          sourceCircuitDigest: e.simulatorCircuitDigest,
          compilerDigest: compiler.compilerDigest,
          linear: linear.map(([q, v]) => [q, hex(v)]),
          quadratic: quadratic.map(([a, b, v]) => [a, b, hex(v)]),
        }),
      )
      .digest('hex'),
    sourceProblemDigest: e.sourceProblemDigest,
    sourceCircuitDigest: e.simulatorCircuitDigest,
    compilerDigest: compiler.compilerDigest,
    primitiveNormalizationSpanUnits: span.toString(),
    primitiveExponent2: -1074 as const,
    angleMode: e.simulatorAngleMode,
    layers: solution.layers,
    nqubits: n,
    linear,
    quadratic,
    coefficientUnderflowCount,
    audit,
    idealLogicalPhasePlanCertified: true as const,
    hardwareExecutionCertified: false as const,
  };
}
