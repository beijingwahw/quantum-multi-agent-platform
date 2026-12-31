import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from '../../research/bounded-complex-rational.js';
import { verifyMonitoredSurfaceLinearVersusOneway } from '../../research/monitored-surface-linear-versus-oneway-replay.js';
import type {
  MonitoredSurfaceOnewayMessageArtifactRequest,
  compileMonitoredSurfaceOnewayMessageArtifact,
} from './monitored-surface-oneway-message-artifact.js';
export type MonitoredSurfaceOnewayMessageArtifactReport = ReturnType<
  typeof compileMonitoredSurfaceOnewayMessageArtifact
>;
/** Independently recover the exact selected encoder-grouped posterior rows
 * and validate the complete decoder decisions and matched success guarantee. */
export function verifyMonitoredSurfaceOnewayMessageArtifact(
  input: MonitoredSurfaceOnewayMessageArtifactRequest,
  claimed: MonitoredSurfaceOnewayMessageArtifactReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    model = r.comparison.arbitrary.model;
  if (
    !Number.isSafeInteger(r.maximumDecoderRows) ||
    r.maximumDecoderRows < 1 ||
    r.maximumDecoderRows > 1000000
  )
    throw new RangeError('Invalid one-way decoder replay cap');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    v = verifyMonitoredSurfaceLinearVersusOneway(r.comparison, c.comparisonProof),
    comparison = c.comparisonProof.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (
    !v.certificate ||
    Object.is(comparison, null) ||
    JSON.stringify(v) !== JSON.stringify(c.independentComparisonReplay)
  )
    return mismatch('complete matched one-way proof differs');
  const selected = comparison.arbitraryProof.certificate,
    full = selected.fullRecordProof.certificate,
    mapping = selected.selectedAliceWordToMessage,
    A = boundedComplexRational(model.maxRationalBits),
    zero = A.f(0n),
    f = (x: { numerator: string; denominator: string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    cmp = (x: SignedRational, y: SignedRational) => x.n * y.d - y.n * x.d;
  try {
    const grouped = new Map<string, Array<Array<{ numerator: string; denominator: string }>>>();
    for (const row of full.rows) {
      const [b, a] = row.key.split(':').map(Number),
        key = b + ':' + mapping[a!]!,
        members = grouped.get(key) ?? [];
      members.push(row.massByTarget);
      grouped.set(key, members);
    }
    if (grouped.size > r.maximumDecoderRows) return mismatch('complete decoder row bound exceeded');
    let success = zero;
    const decoderRows = [...grouped.entries()]
      .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
      .map(([key, group]) => {
        const mass = [0, 1].map((t) => group.reduce((sum, row) => A.add(sum, f(row[t]!)), zero)),
          bit = cmp(mass[0]!, mass[1]!) >= 0n ? 0 : 1;
        success = A.add(success, mass[bit]!);
        return {
          observationKey: key,
          optimalTargetBit: bit,
          massByTarget: mass.map(serializeSignedRational),
        };
      });
    const plan = {
        aliceObservedEdgeIndices: model.edges
          .map((e, i) => ({ e, i }))
          .filter((x) => x.e.observer === 'alice')
          .map((x) => x.i),
        bobObservedEdgeIndices: model.edges
          .map((e, i) => ({ e, i }))
          .filter((x) => x.e.observer === 'bob')
          .map((x) => x.i),
        aliceWordToMessage: mapping,
        messageCount: selected.selectedMessageCount,
        decoderRows,
      },
      digest = createHash('sha256')
        .update(JSON.stringify([r, v.certificate, plan]))
        .digest('hex');
    if (
      cmp(success, f(selected.maximumPhaseSuccess)) !== 0n ||
      JSON.stringify([
        p.status,
        p.scope,
        c.artifactDigest,
        c.plan,
        c.maximumPhaseSuccess,
        c.phaseSuccessGap,
        c.hardwareExecuted,
      ]) !==
        JSON.stringify([
          'compiled-verified-monitored-oneway-message-artifact',
          'verified-finite-monitored-deterministic-one-way-encoder-decoder',
          digest,
          plan,
          serializeSignedRational(success),
          v.certificate.phaseSuccessGap,
          false,
        ])
    )
      return mismatch('encoder or decoder lookup, success or digest differs');
    return {
      status: 'verified-monitored-oneway-message-artifact' as const,
      certificate: {
        artifactDigest: digest,
        decoderRows: decoderRows.length,
        maximumPhaseSuccess: serializeSignedRational(success),
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'monitored-oneway-artifact-replay-integer-budget-withheld' as const,
        certificate: null,
      };
    throw e;
  }
}
