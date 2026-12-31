import { createHash } from 'node:crypto';
import {
  planCzzdCertifiedInstanceResources,
  type CzzdCertifiedInstanceResourcePlanRequest,
} from '../../research/czzd-certified-instance-resource-plan.js';
import type {
  CzzdRationalSpherePoint,
  CzzdRationalTemplateRequest,
} from '../../research/czzd-rational-template.js';
import type {
  compileCertifiedCzzdNativeArtifact,
  CzzdNativeLocalGate,
} from './czzd-native-artifact.js';
export type CzzdNativeArtifactReport = ReturnType<typeof compileCertifiedCzzdNativeArtifact>;
/** Independently reconstruct the exact compiler template from the physical
 * native artifact's slots, including the shifted-Z inverse quarter pulse.
 * Re-run target/resource admission and reject altered resource or gate data. */
export function verifyCertifiedCzzdNativeArtifact(
  input: CzzdCertifiedInstanceResourcePlanRequest,
  claimed: CzzdNativeArtifactReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    scope = 'independent-native-slot-reconstruction-and-CZZD-resource-admission-replay' as const;
  if (p.certificate === null)
    return { status: 'producer-withheld' as const, scope, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      scope,
      reason,
      certificate: null,
    }),
    a = planCzzdCertifiedInstanceResources(r);
  if (a.certificate === null || a.status !== 'declared-instance-resource-admitted')
    return { status: 'resource-replay-withheld' as const, scope, certificate: null };
  if (c.slots.length !== 17) return mismatch('wrong native slot population');
  const one = (s: readonly CzzdNativeLocalGate[], kind: 'SU2' | 'XY' | 'RY' | 'RZ') => {
      const x = s[0];
      return s.length === 1 && x?.kind === kind ? x.point : null;
    },
    fixed = (s: readonly CzzdNativeLocalGate[], kind: 'identity' | 'fixed-G-circle') =>
      s.length === 1 && s[0]?.kind === kind;
  const q2XY: CzzdRationalSpherePoint[] = [],
    q3XY: CzzdRationalSpherePoint[] = [],
    q3Y: CzzdRationalSpherePoint[] = [],
    couplings: Array<Array<CzzdRationalSpherePoint | null>> = [];
  let q1Initial: CzzdRationalSpherePoint | null = null,
    q1FinalZ: CzzdRationalSpherePoint | null = null,
    q1FinalY: CzzdRationalSpherePoint | null = null,
    q2Final: CzzdRationalSpherePoint | null = null,
    q3K5: CzzdRationalSpherePoint | null = null,
    q3Final: CzzdRationalSpherePoint | null = null;
  const pairs = [
    [0, 1],
    [0, 2],
    [1, 2],
  ];
  for (let k = 0; k < 9; k++) {
    const slot = c.slots[2 * k];
    if (
      slot?.kind !== 'local-layer' ||
      slot.id !== `K${k}` ||
      slot.durationTicks !== r.layers[2 * k]?.durationTicks ||
      slot.wires.length !== 3 ||
      slot.wires.some((w, i) => w.qubit !== i)
    )
      return mismatch('local slot identity, wire order or duration');
    const [w1, w2, w3] = slot.wires.map((w) => w.sequence);
    if (k === 0) {
      q1Initial = one(w1!, 'SU2');
      if (q1Initial === null) return mismatch('initial q1 gate');
    } else if (k === 3 || k === 5) {
      if (!fixed(w1!, 'fixed-G-circle')) return mismatch('fixed q1 G gate');
    } else if (k === 8) {
      if (
        w1!.length !== 3 ||
        w1![0]?.kind !== 'RZ' ||
        w1![1]?.kind !== 'fixed-Z-quarter' ||
        ![-1].includes(w1![1].sign) ||
        w1![2]?.kind !== 'RY'
      )
        return mismatch('final shifted Z compensation');
      q1FinalZ = w1![0].point;
      q1FinalY = w1![2].point;
    } else if (!fixed(w1!, 'identity')) return mismatch('fixed q1 idle gate');
    const y = one(w2!, k === 8 ? 'SU2' : 'XY');
    if (y === null) return mismatch('q2 gate restriction');
    if (k === 8) q2Final = y;
    else q2XY.push(y);
    const z = one(w3!, k < 5 ? 'XY' : k === 5 || k === 8 ? 'SU2' : 'RY');
    if (z === null) return mismatch('q3 gate restriction');
    if (k < 5) q3XY.push(z);
    else if (k === 5) q3K5 = z;
    else if (k < 8) q3Y.push(z);
    else q3Final = z;
    if (k === 8) break;
    const A = c.slots[2 * k + 1];
    if (
      A?.kind !== 'independent-parallel-ZZ-native-layer' ||
      A.id !== `A${k + 1}` ||
      A.durationTicks !== r.layers[2 * k + 1]?.durationTicks ||
      A.pairs.length !== 3 ||
      JSON.stringify(A.sharedQubitsRequireNativePrimitive) !== 'true'
    )
      return mismatch('parallel ZZ native layer identity or duration');
    const row: Array<CzzdRationalSpherePoint | null> = [];
    for (const [j, g] of A.pairs.entries()) {
      if (JSON.stringify(g.pair) !== JSON.stringify(pairs[j]))
        return mismatch('parallel pair order');
      const off = (k === 2 && j === 1) || (k === 6 && j === 0),
        quarter = k === 5 && j === 0;
      if (off || quarter) {
        if (g.rotation.kind !== (off ? 'fixed-zero' : 'fixed-positive-quarter'))
          return mismatch('fixed native coupling override');
        row.push(null);
      } else {
        if (g.rotation.kind !== 'rational-circle-point')
          return mismatch('missing adjustable pair point');
        row.push(g.rotation.point);
      }
    }
    couplings.push(row);
  }
  if (
    q1Initial === null ||
    q1FinalZ === null ||
    q1FinalY === null ||
    q2Final === null ||
    q3K5 === null ||
    q3Final === null
  )
    return mismatch('incomplete reconstructed parameter template');
  const template: CzzdRationalTemplateRequest = {
    q1Initial,
    q1FinalZ,
    q1FinalY,
    q2XY,
    q2Final,
    q3XY,
    q3K5,
    q3Y,
    q3Final,
    couplings,
    maxRationalBits: r.target.circuit.template.maxRationalBits,
  };
  if (JSON.stringify(template) !== JSON.stringify(r.target.circuit.template))
    return mismatch('reconstructed template differs from exact target proof');
  const cost = a.certificate,
    digest = createHash('sha256')
      .update(
        JSON.stringify([cost.modelDigest, cost.targetDigest, cost.circuitMatrixDigest, c.slots]),
      )
      .digest('hex');
  if (
    c.artifactDigest !== digest ||
    c.targetDigest !== cost.targetDigest ||
    c.circuitMatrixDigest !== cost.circuitMatrixDigest ||
    c.resourceModelDigest !== cost.modelDigest ||
    c.hardwareProfileId !== cost.hardwareProfileId ||
    c.logicalWires !== 3 ||
    c.ancillaWires !== 0 ||
    c.parallelLayers !== 8 ||
    c.localLayers !== 9 ||
    c.totalDurationTicks !== cost.totalDurationTicks ||
    JSON.stringify(c.totalHalfDiamondUpper) !== JSON.stringify(cost.totalHalfDiamondUpper) ||
    JSON.stringify(c.admission) !== JSON.stringify(a) ||
    JSON.stringify([
      c.requiresIndependentParallelZzPrimitive,
      c.hardwareCapabilityIndependentlyEstablished,
      c.executionSubmitted,
    ]) !== JSON.stringify([true, false, false])
  )
    return mismatch('artifact resource or scope metadata differs');
  return {
    status: 'verified-certified-native-CZZD-artifact' as const,
    scope,
    certificate: {
      artifactDigest: digest,
      targetDigest: cost.targetDigest,
      circuitMatrixDigest: cost.circuitMatrixDigest,
      resourceModelDigest: cost.modelDigest,
      allSlotsReconstructed: true as const,
      executionSubmitted: false as const,
    },
  };
}
