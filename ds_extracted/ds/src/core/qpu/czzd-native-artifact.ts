import { createHash } from 'node:crypto';
import {
  planCzzdCertifiedInstanceResources,
  type CzzdCertifiedInstanceResourcePlanRequest,
} from '../../research/czzd-certified-instance-resource-plan.js';
import type { CzzdRationalSpherePoint } from '../../research/czzd-rational-template.js';
export type CzzdNativeLocalGate =
  | { readonly kind: 'identity' | 'fixed-G-circle' }
  | { readonly kind: 'SU2' | 'XY' | 'RY' | 'RZ'; readonly point: CzzdRationalSpherePoint }
  | { readonly kind: 'fixed-Z-quarter'; readonly sign: -1 };
export type CzzdNativePairGate = {
  readonly pair: readonly [number, number];
  readonly rotation:
    | { readonly kind: 'fixed-zero' | 'fixed-positive-quarter' }
    | { readonly kind: 'rational-circle-point'; readonly point: CzzdRationalSpherePoint };
};
export type CzzdNativeSlot =
  | {
      readonly id: string;
      readonly kind: 'local-layer';
      readonly wires: ReadonlyArray<{
        readonly qubit: number;
        readonly sequence: readonly CzzdNativeLocalGate[];
      }>;
      readonly durationTicks: number;
    }
  | {
      readonly id: string;
      readonly kind: 'independent-parallel-ZZ-native-layer';
      readonly pairs: readonly CzzdNativePairGate[];
      readonly durationTicks: number;
      readonly sharedQubitsRequireNativePrimitive: true;
    };
/** Core compiler artifact bridge. Emit the exact parameter manifest and
 * ordered native slots only after exact target and declared resource gates
 * pass. No generic two-qubit parallelism, submission or measured hardware
 * claim is inferred. The final shifted Z coordinate is physically expanded
 * with the inverse fixed quarter rotation before the final Y rotation. */
export function compileCertifiedCzzdNativeArtifact(
  input: CzzdCertifiedInstanceResourcePlanRequest,
) {
  const r = structuredClone(input),
    scope =
      'verified-CZZD-core-native-compiler-artifact-with-declared-resource-admission-not-execution' as const,
    admission = planCzzdCertifiedInstanceResources(r);
  if (admission.certificate === null || admission.status !== 'declared-instance-resource-admitted')
    return { status: 'native-artifact-admission-withheld' as const, scope, certificate: null };
  const t = r.target.circuit.template,
    slots: CzzdNativeSlot[] = [],
    identity: CzzdNativeLocalGate = { kind: 'identity' },
    G: CzzdNativeLocalGate = { kind: 'fixed-G-circle' },
    pairs = [
      [0, 1],
      [0, 2],
      [1, 2],
    ] as const;
  const gate = (
    kind: 'SU2' | 'XY' | 'RY' | 'RZ',
    point: CzzdRationalSpherePoint,
  ): CzzdNativeLocalGate => ({ kind, point });
  for (let k = 0; k < 9; k++) {
    const q1: CzzdNativeLocalGate[] =
        k === 0
          ? [gate('SU2', t.q1Initial)]
          : k === 3 || k === 5
            ? [G]
            : k === 8
              ? [
                  gate('RZ', t.q1FinalZ),
                  { kind: 'fixed-Z-quarter', sign: -1 },
                  gate('RY', t.q1FinalY),
                ]
              : [identity],
      q2 = [gate(k === 8 ? 'SU2' : 'XY', k === 8 ? t.q2Final : t.q2XY[k]!)],
      q3 = [
        k < 5
          ? gate('XY', t.q3XY[k]!)
          : k === 5
            ? gate('SU2', t.q3K5)
            : k < 8
              ? gate('RY', t.q3Y[k - 6]!)
              : gate('SU2', t.q3Final),
      ];
    slots.push({
      id: `K${k}`,
      kind: 'local-layer',
      wires: [
        { qubit: 0, sequence: q1 },
        { qubit: 1, sequence: q2 },
        { qubit: 2, sequence: q3 },
      ],
      durationTicks: r.layers[2 * k]!.durationTicks,
    });
    if (k === 8) break;
    const pairGates: CzzdNativePairGate[] = t.couplings[k]!.map((point, j) => ({
      pair: pairs[j]!,
      rotation:
        point === null
          ? { kind: k === 5 && j === 0 ? 'fixed-positive-quarter' : 'fixed-zero' }
          : { kind: 'rational-circle-point', point },
    }));
    slots.push({
      id: `A${k + 1}`,
      kind: 'independent-parallel-ZZ-native-layer',
      pairs: pairGates,
      durationTicks: r.layers[2 * k + 1]!.durationTicks,
      sharedQubitsRequireNativePrimitive: true,
    });
  }
  const cost = admission.certificate,
    total = slots.reduce((z, x) => z + BigInt(x.durationTicks), 0n);
  if (total.toString() !== cost.totalDurationTicks)
    throw new Error('Native artifact resource duration mismatch');
  return {
    status: 'compiled-certified-native-CZZD-artifact' as const,
    scope,
    certificate: {
      artifactDigest: createHash('sha256')
        .update(
          JSON.stringify([cost.modelDigest, cost.targetDigest, cost.circuitMatrixDigest, slots]),
        )
        .digest('hex'),
      targetDigest: cost.targetDigest,
      circuitMatrixDigest: cost.circuitMatrixDigest,
      resourceModelDigest: cost.modelDigest,
      hardwareProfileId: cost.hardwareProfileId,
      slots,
      logicalWires: 3,
      ancillaWires: 0,
      parallelLayers: 8,
      localLayers: 9,
      totalDurationTicks: cost.totalDurationTicks,
      totalHalfDiamondUpper: cost.totalHalfDiamondUpper,
      admission,
      requiresIndependentParallelZzPrimitive: true as const,
      hardwareCapabilityIndependentlyEstablished: false as const,
      executionSubmitted: false as const,
    },
  };
}
