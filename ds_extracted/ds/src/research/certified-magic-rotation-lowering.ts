import {
  certifyExactCliffordTComposite,
  type ExactCliffordTCompositeRequest,
} from './exact-clifford-t-composite.js';
import { certifyExactLogicalGateRestriction } from './exact-logical-gate-restriction.js';
import { selectEquivalentCliffordTCircuit } from './clifford-t-equivalent-selection.js';
import {
  scheduleMagicRotationBatches,
  verifyMagicRotationBatches,
  type MagicBatchScheduleRequest,
} from './magic-batch-schedule.js';
import { boundedComplexRational, type GaussianRationalInput } from './bounded-complex-rational.js';
type Op = ExactCliffordTCompositeRequest['operations'][number];
export interface CertifiedMagicRotationLoweringRequest {
  readonly logicalQubits: number;
  readonly operations: ExactCliffordTCompositeRequest['operations'];
  readonly supply: Omit<MagicBatchScheduleRequest, 'qubits' | 'rotations'>;
  readonly maxRationalBits: number;
  readonly maxWorkPerCheck: number;
  readonly maxTotalWork: number;
  readonly cancelInverseCommutingRotations?: boolean;
}
/** Push Clifford prefixes to the end, derive each signed Pauli T rotation
 * using an independent exact Clifford conjugation proof, schedule only
 * commuting rotations, reconstruct parity gadgets in scheduled order and
 * verify the COMPLETE original projective algebraic composite. */
export function certifyMagicRotationLowering(r: CertifiedMagicRotationLoweringRequest) {
  const q = r.logicalQubits,
    k = 2 ** q;
  if (
    !Number.isSafeInteger(q) ||
    q < 1 ||
    q > 3 ||
    r.operations.length < 1 ||
    r.operations.length > 16 ||
    r.operations.some((op) => op.gate === 'ccz') ||
    !Number.isSafeInteger(r.maxWorkPerCheck) ||
    r.maxWorkPerCheck < 1 ||
    r.maxWorkPerCheck > 10_000_000 ||
    !Number.isSafeInteger(r.maxTotalWork) ||
    r.maxTotalWork < 1 ||
    r.maxTotalWork > 100_000_000
  )
    throw new RangeError('Invalid bounded signed Pauli rotation lowering request');
  const tCount = r.operations.filter((op) => op.gate === 't' || op.gate === 'tdg').length;
  const transitions = r.supply.maxExactTransitions ?? 1_000_000;
  const reservedWork =
    (2 * tCount + 2) * r.maxWorkPerCheck + k * k + transitions + (tCount + 1) ** 3;
  const common = {
    reservedWork,
    scope:
      'exact-signed-pauli-lowering-and-declared-commuting-magic-batches-not-physical-circuit-or-hardware' as const,
  };
  if (!Number.isSafeInteger(transitions) || transitions < 0 || transitions > 1_000_000)
    throw new RangeError('Invalid magic transition allowance');
  if (reservedWork > r.maxTotalWork)
    return { ...common, status: 'work-budget-exhausted' as const, certificate: null };
  const a = boundedComplexRational(r.maxRationalBits),
    prefix: Op[] = [];
  const codeVectors = Array.from({ length: k }, (_, i) =>
    Array.from({ length: k }, (_, j) => ({
      realNumerator: i === j ? 1 : 0,
      imaginaryNumerator: 0,
      denominator: 1,
    })),
  );
  const rotations: Array<{
    id: string;
    pauli: string;
    gate: 't' | 'tdg';
    sourceGate: 't' | 'tdg';
    sign: 1 | -1;
  }> = [];
  for (const op of r.operations) {
    if (op.gate !== 't' && op.gate !== 'tdg') {
      prefix.push(op);
      continue;
    }
    let xMask = 0,
      zMask = 1 << op.qubits[0]!,
      phase: GaussianRationalInput = { realNumerator: 1, imaginaryNumerator: 0, denominator: 1 };
    if (prefix.length > 0) {
      const c = certifyExactCliffordTComposite({
        logicalQubits: q,
        operations: prefix,
        maxRationalBits: r.maxRationalBits,
        maxWork: r.maxWorkPerCheck,
      });
      if (c.status !== 'exact-unitary-composite' || c.certificate.rationalRepresentative === null)
        return { ...common, status: 'prefix-not-certified' as const, certificate: null };
      const m = c.certificate.rationalRepresentative;
      const inverse = m.map((row, i) =>
        row.map((_, j) => {
          const v = m[j]![i]!;
          return { ...v, imaginaryNumerator: (-BigInt(v.imaginaryNumerator)).toString() };
        }),
      );
      const proof = certifyExactLogicalGateRestriction({
        codeVectors,
        physicalUnitary: inverse,
        maxRationalBits: r.maxRationalBits,
        maxWork: r.maxWorkPerCheck,
      });
      if (
        proof.status !== 'exact-code-preserving-logical-gate' ||
        !proof.certificate.isLogicalClifford
      )
        return { ...common, status: 'prefix-not-certified' as const, certificate: null };
      const image = proof.certificate.generatorImages.find(
        (g) => g.qubit === op.qubits[0] && g.kind === 'Z',
      )?.image;
      if (image === undefined || image === null)
        throw new Error('Missing Clifford conjugation image');
      ({ xMask, zMask, phase } = image);
    }
    let yCount = 0;
    const pauli = Array.from({ length: q }, (_, i) => {
      const x = (xMask & (1 << i)) !== 0,
        z = (zMask & (1 << i)) !== 0;
      if (x && z) {
        yCount++;
        return 'Y';
      }
      return x ? 'X' : z ? 'Z' : 'I';
    }).join('');
    let standard = a.one;
    for (let i = 0; i < yCount; i++) standard = a.cmul(standard, { re: a.f(0n), im: a.f(1n) });
    const actual = a.pc(phase),
      same = (x: ReturnType<typeof a.pc>, y: ReturnType<typeof a.pc>) =>
        a.sub(x.re, y.re).n === 0n && a.sub(x.im, y.im).n === 0n;
    const sign = same(actual, standard) ? 1 : same(actual, a.cscale(standard, -1n)) ? -1 : null;
    if (sign === null || !/[XYZ]/.test(pauli))
      throw new Error('Invalid Hermitian signed Pauli image');
    const gate = sign === 1 ? op.gate : op.gate === 't' ? 'tdg' : 't';
    rotations.push({ id: op.id, pauli, gate, sourceGate: op.gate, sign });
  }
  const cancellationFlag: unknown = r.cancelInverseCommutingRotations;
  if (cancellationFlag !== undefined && typeof cancellationFlag !== 'boolean')
    throw new RangeError('Invalid signed rotation cancellation flag');
  const scheduledRotations = [...rotations];
  const cancellations: Array<{ leftId: string; rightId: string; commutedAcrossIds: string[] }> = [];
  const commutes = (p: string, q: string) => {
    let parity = 0;
    for (let i = 0; i < p.length; i++)
      if (p[i] !== 'I' && q[i] !== 'I' && p[i] !== q[i]) parity ^= 1;
    return parity === 0;
  };
  if (r.cancelInverseCommutingRotations === true) {
    // An inverse pair may meet only across rotations commuting with that
    // Pauli. Restart after deletion; each accepted change removes two.
    let changed = true;
    while (changed) {
      changed = false;
      for (let j = 1; j < scheduledRotations.length && !changed; j++) {
        const right = scheduledRotations[j]!;
        for (let i = j - 1; i >= 0; i--) {
          const left = scheduledRotations[i]!;
          if (!commutes(left.pauli, right.pauli)) break;
          if (left.pauli === right.pauli && left.gate !== right.gate) {
            cancellations.push({
              leftId: left.id,
              rightId: right.id,
              commutedAcrossIds: scheduledRotations.slice(i + 1, j).map((x) => x.id),
            });
            scheduledRotations.splice(j, 1);
            scheduledRotations.splice(i, 1);
            changed = true;
            break;
          }
        }
      }
    }
  }
  const supply = {
    ...r.supply,
    qubits: q,
    rotations: scheduledRotations.map((x) => ({ id: x.id, pauli: x.pauli })),
  };
  const batchPlan = scheduledRotations.length === 0 ? null : scheduleMagicRotationBatches(supply);
  if (batchPlan !== null && !verifyMagicRotationBatches(supply, batchPlan.batches))
    throw new Error('Magic schedule failed independent replay');
  const ordered = batchPlan === null ? [] : batchPlan.batches.flatMap((b) => b.rotationIds);
  const byId = new Map(scheduledRotations.map((x) => [x.id, x]));
  const reconstructed: Op[] = [];
  const add = (gate: Op['gate'], qubits: number[]) =>
    reconstructed.push({ id: 'lower:' + reconstructed.length, gate, qubits });
  for (const id of ordered) {
    const rotation = byId.get(id)!;
    const support = Array.from({ length: q }, (_, i) => i).filter((i) => rotation.pauli[i] !== 'I'),
      pivot = support[0]!;
    // B Z B† yields X for H and Y for S·H. Apply B†, parity,
    // T/T†, uncompute parity, then B.
    for (const i of support) {
      if (rotation.pauli[i] === 'Y') add('sdg', [i]);
      if (rotation.pauli[i] !== 'Z') add('h', [i]);
    }
    for (const i of support.slice(1)) add('cx', [i, pivot]);
    add(rotation.gate, [pivot]);
    for (const i of support.slice(1).reverse()) add('cx', [i, pivot]);
    for (const i of support) {
      if (rotation.pauli[i] !== 'Z') add('h', [i]);
      if (rotation.pauli[i] === 'Y') add('s', [i]);
    }
  }
  for (const op of prefix) add(op.gate, [...op.qubits]);
  if (reconstructed.length > 64)
    return { ...common, status: 'reconstruction-size-exhausted' as const, certificate: null };
  const verified = selectEquivalentCliffordTCircuit({
    logicalQubits: q,
    reference: r.operations,
    candidates: [{ id: 'lowered', operations: reconstructed }],
    weights: { t: 1, ccz: 1, clifford: 1 },
    maxRationalBits: r.maxRationalBits,
    maxWorkPerCircuit: r.maxWorkPerCheck,
    maxTotalWork: 2 * r.maxWorkPerCheck + k * k,
  });
  if (verified.candidates.at(0)?.equivalent !== true)
    return { ...common, status: 'whole-composite-not-certified' as const, certificate: null };
  return {
    ...common,
    status:
      batchPlan === null
        ? ('no-magic-demand' as const)
        : ('exact-scheduled-magic-rotation-lowering' as const),
    certificate: {
      signedRotations: rotations,
      scheduledRotations,
      cancellations,
      finalClifford: prefix,
      batchPlan,
      reconstructed,
      wholeCompositeVerified: true as const,
    },
  };
}
