import { createHash } from 'node:crypto';
import { verifyPackedDualSpinRepeatedFaultArtifact } from './packed-dual-spin-repeated-fault-artifact-replay.js';
import { verifyFiniteWeightedUndetectedFaultProfile } from '../../research/finite-weighted-undetected-fault-profile-replay.js';
import type {
  PackedDualSpinWeightedFaultProfileArtifactRequest,
  compilePackedDualSpinWeightedFaultProfileArtifact,
} from './packed-dual-spin-weighted-fault-profile-artifact.js';
export type PackedDualSpinWeightedFaultProfileArtifactReport = ReturnType<
  typeof compilePackedDualSpinWeightedFaultProfileArtifact
>;
/** Independent original circuit replay uses bit arrays for every fault
 * response and explicit stabilizer spans for coset reduction. */
export function verifyPackedDualSpinWeightedFaultProfileArtifact(
  input: PackedDualSpinWeightedFaultProfileArtifactRequest,
  claimed: PackedDualSpinWeightedFaultProfileArtifactReport,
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
    if (
      !Number.isSafeInteger(r.maximumColumnWork) ||
      r.maximumColumnWork < 1 ||
      r.maximumColumnWork > 100000000 ||
      'groups' in r.profileLimits ||
      'detectorBitCount' in r.profileLimits ||
      'effectBitCount' in r.profileLimits
    )
      return mismatch('Original weighted dual-spin column cap or override invalid');
    const repeatedReplay = verifyPackedDualSpinRepeatedFaultArtifact(r.repeated, c.repeated),
      source = c.repeated.certificate;
    if (
      !repeatedReplay.certificate ||
      Object.is(source, null) ||
      Object.is(source, undefined) ||
      JSON.stringify(repeatedReplay) !== JSON.stringify(c.repeatedReplay)
    )
      return mismatch('Original timed repeated circuit proof differs');
    const m = source.faultModel,
      model = m.rounds[0]!,
      data = model.dataIds,
      checks = model.checks,
      n = data.length,
      k = checks.length,
      R = m.rounds.length,
      locations = source.fault.certificate.locations,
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
      return mismatch('Original independent column work exceeded');
    const all = [...data, ...checks.map((x) => x.id)],
      index = new Map(all.map((x, i) => [x, i])),
      dataIndex = (id: string) => index.get(id)!,
      checkMap = new Map(checks.map((x) => [x.id, x])),
      span = (kind: 'X' | 'Z') => {
        let result = new Set<number>([0]);
        for (const ch of checks.filter((x) => x.basis === kind)) {
          const v = ch.dataIds.reduce((s, id) => s | (1 << dataIndex(id)), 0);
          result = new Set([...result, ...[...result].map((x) => x ^ v)]);
        }
        return [...result];
      },
      xs = span('X'),
      zs = span('Z'),
      canonical = (v: number[], s: number[]) => {
        let mask = v.slice(0, n).reduce((m, b, i) => m | (b << i), 0);
        mask = s.reduce((min, k) => Math.min(min, mask ^ k), mask);
        return Array.from({ length: n }, (_, i) => (mask & (1 << i) ? '1' : '0')).join('');
      };
    const groups = locations.map((loc) => ({
      id: loc.id,
      events: Array.from({ length: loc.alternatives }, (_, j) => {
        const code = j + 1,
          x = Array<number>(all.length).fill(0),
          z = Array<number>(all.length).fill(0),
          records: number[][] = [],
          inject = () => {
            for (const [i, id] of loc.qubits.entries()) {
              const at = dataIndex(id);
              x[at] = x[at]! ^ ((code >> (2 * i)) & 1);
              z[at] = z[at]! ^ ((code >> (2 * i + 1)) & 1);
            }
          };
        for (const [ri, round] of m.rounds.entries()) {
          x.fill(0, n);
          z.fill(0, n);
          if (loc.roundIndex === ri && loc.kind === 'prep') inject();
          for (let gi = 0; gi <= round.gateOrder.length; gi++) {
            if (loc.roundIndex === ri && loc.kind === 'idle' && loc.index === gi) inject();
            const g = round.gateOrder[gi];
            if (!g) break;
            const ancilla = dataIndex(g.checkId),
              d = dataIndex(g.dataId),
              basis = checkMap.get(g.checkId)!.basis,
              ctrl = basis === 'X' ? ancilla : d,
              target = basis === 'X' ? d : ancilla;
            x[target] = x[target]! ^ x[ctrl]!;
            z[ctrl] = z[ctrl]! ^ z[target]!;
            if (loc.roundIndex === ri && loc.kind === 'gate' && loc.index === gi) inject();
          }
          records.push(
            checks.map(
              (ch, i) =>
                (ch.basis === 'X' ? z : x)[dataIndex(ch.id)]! ^
                (loc.roundIndex === ri && loc.kind === 'measurement' && loc.index === i ? 1 : 0),
            ),
          );
        }
        const detector = records.flatMap((row, ri) =>
          row.map((v, i) => v ^ (records[ri - 1]?.[i] ?? 0)),
        );
        for (const [i, ch] of checks.entries()) {
          const terminal = ch.dataIds.reduce(
            (s, id) => s ^ (ch.basis === 'X' ? z : x)[dataIndex(id)]!,
            0,
          );
          detector.push(terminal ^ records[R - 1]![i]!);
        }
        return {
          id: String(code),
          detector: detector.join(''),
          effect: canonical(x, xs) + canonical(z, zs),
          weight: r.weightByKind[loc.kind],
        };
      }),
    }));
    const profileRequest = { ...r.profileLimits, detectorBitCount, effectBitCount, groups };
    if (JSON.stringify(profileRequest) !== JSON.stringify(c.profileRequest))
      return mismatch('Original independent weighted Pauli detector/effect columns differ');
    const profileReplay = verifyFiniteWeightedUndetectedFaultProfile(profileRequest, c.profile);
    if (
      !profileReplay.certificate ||
      JSON.stringify(profileReplay) !== JSON.stringify(c.profileReplay)
    )
      return mismatch('Original independently replayed weighted logical effect profile differs');
    const idealSupportDigest = createHash('sha256')
        .update(JSON.stringify([data, checks, R]))
        .digest('hex'),
      orderedEffectIds = [
        ...data.map((x) => JSON.stringify(['X', x])),
        ...data.map((x) => JSON.stringify(['Z', x])),
      ],
      expected = {
        repeated: c.repeated,
        repeatedReplay,
        profileRequest,
        profile: c.profile,
        profileReplay,
        requiredColumnWork: work,
        abstractIdealSupportIdentityDigest: idealSupportDigest,
        orderedEffectIds,
        fullPhysicalCircuitDistanceEstablished: false as const,
        fullZXEquivalenceEstablished: false as const,
        physicalNoiseProbabilityEstablished: false as const,
        hardwareExecuted: false as const,
      },
      digest = createHash('sha256')
        .update(JSON.stringify([r, expected]))
        .digest('hex');
    if (
      !Object.is(p.status, 'compiled-declared-dual-spin-weighted-fault-profile-artifact') ||
      !Object.is(
        p.scope,
        'finite-original-timed-dual-spin-CSS-weighted-detector-logical-effect-profile',
      ) ||
      JSON.stringify(c) !== JSON.stringify({ ...expected, artifactDigest: digest })
    )
      return mismatch('Original weighted dual-spin profile or scope differs');
    return {
      status: 'verified-declared-dual-spin-weighted-fault-profile-artifact' as const,
      certificate: {
        artifactDigest: digest,
        abstractIdealSupportIdentityDigest: idealSupportDigest,
        orderedEffectIds,
        rows: profileReplay.certificate.rows,
        fullPhysicalCircuitDistanceEstablished: false as const,
        fullZXEquivalenceEstablished: false as const,
        physicalNoiseProbabilityEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
