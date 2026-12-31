import { createHash } from 'node:crypto';
import { oddParity, binaryMaskToRow } from '../../research/binary-linear.js';
import {
  compilePackedDualSpinRepeatedFaultArtifact,
  type PackedDualSpinRepeatedFaultArtifactRequest,
} from './packed-dual-spin-repeated-fault-artifact.js';
import { verifyPackedDualSpinRepeatedFaultArtifact } from './packed-dual-spin-repeated-fault-artifact-replay.js';
import {
  certifyFiniteWeightedUndetectedFaultProfile,
  type FiniteWeightedFaultProfileRequest,
} from '../../research/finite-weighted-undetected-fault-profile.js';
import { verifyFiniteWeightedUndetectedFaultProfile } from '../../research/finite-weighted-undetected-fault-profile-replay.js';
export interface PackedDualSpinWeightedFaultProfileArtifactRequest {
  readonly repeated: PackedDualSpinRepeatedFaultArtifactRequest;
  readonly weightByKind: Readonly<
    Record<'prep' | 'gate' | 'idle' | 'measurement', number | string>
  >;
  readonly profileLimits: Omit<
    FiniteWeightedFaultProfileRequest,
    'detectorBitCount' | 'effectBitCount' | 'groups'
  >;
  readonly maximumColumnWork: number;
}
/** Derive weighted detector/effect columns from the original verified
 * timed repeated CSS circuit, including each declared coarse idle.
 * Canonical final Pauli cosets modulo CSS stabilizers are linear under
 * XOR, so combination cost profiles preserve the declared effect. */
export function compilePackedDualSpinWeightedFaultProfileArtifact(
  input: PackedDualSpinWeightedFaultProfileArtifactRequest,
) {
  const r = structuredClone(input),
    scope = 'finite-original-timed-dual-spin-CSS-weighted-detector-logical-effect-profile' as const;
  if (
    !Number.isSafeInteger(r.maximumColumnWork) ||
    r.maximumColumnWork < 1 ||
    r.maximumColumnWork > 100000000 ||
    'groups' in r.profileLimits ||
    'detectorBitCount' in r.profileLimits ||
    'effectBitCount' in r.profileLimits
  )
    throw new RangeError('Invalid original weighted dual-spin column work or override');
  const repeated = compilePackedDualSpinRepeatedFaultArtifact(r.repeated),
    repeatedReplay = verifyPackedDualSpinRepeatedFaultArtifact(r.repeated, repeated);
  if (!repeated.certificate || !repeatedReplay.certificate)
    return {
      status: 'dual-spin-weighted-original-repeated-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const c = repeated.certificate,
    m = c.faultModel,
    model = m.rounds[0]!,
    data = model.dataIds,
    checks = model.checks,
    n = data.length,
    k = checks.length,
    R = m.rounds.length,
    locations = c.fault.certificate.locations,
    detectorBitCount = (R + 1) * k,
    effectBitCount = 2 * n,
    work =
      locations.reduce((s, x) => s + x.alternatives, 0) *
      (m.rounds.reduce((s, x) => s + x.gateOrder.length, 0) + R * k + 2 * n + 2 ** n + 30);
  if (
    detectorBitCount + effectBitCount > 20 ||
    locations.length > 128 ||
    work > r.maximumColumnWork
  )
    return {
      status: 'dual-spin-weighted-original-column-work-withheld' as const,
      scope,
      certificate: null,
    };
  const all = [...data, ...checks.map((x) => x.id)],
    bit = (id: string) => 1n << BigInt(all.indexOf(id)),
    dataMask = (1n << BigInt(n)) - 1n,
    checkMap = new Map(checks.map((x) => [x.id, x])),
    checkRows = checks.map((x) => ({
      basis: x.basis,
      mask: x.dataIds.reduce((s, d) => s | bit(d), 0n),
    })),
    directed = m.rounds.map((round) =>
      round.gateOrder.map((g) =>
        checkMap.get(g.checkId)!.basis === 'X'
          ? { control: g.checkId, target: g.dataId }
          : { control: g.dataId, target: g.checkId },
      ),
    );
  const pivots = (rows: bigint[]) => {
      const map = new Map<number, bigint>();
      for (let v of rows)
        while (v) {
          const i = v.toString(2).length - 1,
            old = map.get(i);
          if (old === undefined) {
            map.set(i, v);
            break;
          }
          v ^= old;
        }
      return [...map.entries()].sort((a, b) => b[0] - a[0]);
    },
    xBasis = pivots(checkRows.filter((x) => x.basis === 'X').map((x) => x.mask)),
    zBasis = pivots(checkRows.filter((x) => x.basis === 'Z').map((x) => x.mask)),
    canonical = (v: bigint, basis: Array<[number, bigint]>) => {
      for (const [i, w] of basis) if ((v & (1n << BigInt(i))) !== 0n) v ^= w;
      return binaryMaskToRow(v, n);
    };
  const groups = locations.map((loc) => ({
    id: loc.id,
    events: Array.from({ length: loc.alternatives }, (_, i) => {
      const code = i + 1,
        state = { x: 0n, z: 0n },
        records: boolean[][] = [],
        inject = () => {
          for (const [j, id] of loc.qubits.entries()) {
            if (code & (1 << (2 * j))) state.x ^= bit(id);
            if (code & (2 << (2 * j))) state.z ^= bit(id);
          }
        };
      for (let round = 0; round < R; round++) {
        state.x &= dataMask;
        state.z &= dataMask;
        if (loc.roundIndex === round && loc.kind === 'prep') inject();
        for (let j = 0; j <= directed[round]!.length; j++) {
          if (loc.roundIndex === round && loc.kind === 'idle' && loc.index === j) inject();
          if (j === directed[round]!.length) continue;
          const g = directed[round]![j]!,
            control = bit(g.control),
            target = bit(g.target);
          if (state.x & control) state.x ^= target;
          if (state.z & target) state.z ^= control;
          if (loc.roundIndex === round && loc.kind === 'gate' && loc.index === j) inject();
        }
        records.push(
          checks.map(
            (ch, j) =>
              (((ch.basis === 'X' ? state.z : state.x) & bit(ch.id)) !== 0n) !==
              (loc.roundIndex === round && loc.kind === 'measurement' && loc.index === j),
          ),
        );
      }
      const terminal = checkRows.map((ch) =>
          oddParity((ch.basis === 'X' ? state.z : state.x) & ch.mask),
        ),
        detectors = records.flatMap((row, ri) =>
          row.map((x, j) => x !== (ri ? records[ri - 1]![j] : false)),
        );
      detectors.push(...terminal.map((x, j) => x !== records[R - 1]![j]));
      return {
        id: String(code),
        detector: detectors.map((x) => (x ? '1' : '0')).join(''),
        effect: canonical(state.x & dataMask, xBasis) + canonical(state.z & dataMask, zBasis),
        weight: r.weightByKind[loc.kind],
      };
    }),
  }));
  const profileRequest: FiniteWeightedFaultProfileRequest = {
      ...r.profileLimits,
      detectorBitCount,
      effectBitCount,
      groups,
    },
    profile = certifyFiniteWeightedUndetectedFaultProfile(profileRequest),
    profileReplay = verifyFiniteWeightedUndetectedFaultProfile(profileRequest, profile);
  if (!profileReplay.certificate)
    return {
      status: 'dual-spin-weighted-original-effect-profile-withheld' as const,
      scope,
      certificate: null,
    };
  const idealSupportDigest = createHash('sha256')
      .update(JSON.stringify([data, checks, R]))
      .digest('hex'),
    orderedEffectIds = [
      ...data.map((x) => JSON.stringify(['X', x])),
      ...data.map((x) => JSON.stringify(['Z', x])),
    ],
    certificate = {
      repeated,
      repeatedReplay,
      profileRequest,
      profile,
      profileReplay,
      requiredColumnWork: work,
      abstractIdealSupportIdentityDigest: idealSupportDigest,
      orderedEffectIds,
      fullPhysicalCircuitDistanceEstablished: false as const,
      fullZXEquivalenceEstablished: false as const,
      physicalNoiseProbabilityEstablished: false as const,
      hardwareExecuted: false as const,
    };
  return {
    status: 'compiled-declared-dual-spin-weighted-fault-profile-artifact' as const,
    scope,
    certificate: {
      ...certificate,
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([r, certificate]))
        .digest('hex'),
    },
  };
}
