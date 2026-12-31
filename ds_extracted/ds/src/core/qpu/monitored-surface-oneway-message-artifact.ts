import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from '../../research/bounded-complex-rational.js';
import {
  certifyMonitoredSurfaceLinearVersusOneway,
  type MonitoredSurfaceLinearVersusOnewayRequest,
} from '../../research/monitored-surface-linear-versus-oneway.js';
import { verifyMonitoredSurfaceLinearVersusOneway } from '../../research/monitored-surface-linear-versus-oneway-replay.js';
export interface MonitoredSurfaceOnewayMessageArtifactRequest {
  readonly comparison: MonitoredSurfaceLinearVersusOnewayRequest;
  readonly maximumDecoderRows: number;
}
/** Compile the strongest declared finite arbitrary one-way encoder and
 * Bayes posterior decoder lookup, with matched exact linear baseline. */
export function compileMonitoredSurfaceOnewayMessageArtifact(
  input: MonitoredSurfaceOnewayMessageArtifactRequest,
) {
  const r = structuredClone(input),
    model = r.comparison.arbitrary.model,
    scope = 'verified-finite-monitored-deterministic-one-way-encoder-decoder' as const;
  if (
    !Number.isSafeInteger(r.maximumDecoderRows) ||
    r.maximumDecoderRows < 1 ||
    r.maximumDecoderRows > 1000000
  )
    throw new RangeError('Invalid one-way decoder table cap');
  const proof = certifyMonitoredSurfaceLinearVersusOneway(r.comparison),
    replay = verifyMonitoredSurfaceLinearVersusOneway(r.comparison, proof);
  if (!proof.certificate || !replay.certificate)
    return {
      status: 'monitored-oneway-core-comparison-withheld' as const,
      scope,
      certificate: null,
    };
  const c = proof.certificate.arbitraryProof.certificate,
    full = c.fullRecordProof.certificate,
    mapping = c.selectedAliceWordToMessage,
    A = boundedComplexRational(model.maxRationalBits),
    zero = A.f(0n),
    parse = (x: { numerator: string; denominator: string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    cmp = (x: SignedRational, y: SignedRational) => x.n * y.d - y.n * x.d,
    cells = new Map<string, [SignedRational, SignedRational]>();
  try {
    for (const row of full.rows) {
      const [b, a] = row.key.split(':').map(Number),
        k = b + ':' + mapping[a!]!,
        old = cells.get(k) ?? [zero, zero];
      if (!cells.has(k) && cells.size === r.maximumDecoderRows)
        return {
          status: 'monitored-oneway-core-table-cap-withheld' as const,
          scope,
          certificate: null,
        };
      for (const t of [0, 1]) old[t] = A.add(old[t]!, parse(row.massByTarget[t]!));
      cells.set(k, old);
    }
    const decoderRows = [...cells.entries()]
        .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
        .map(([key, mass]) => ({
          observationKey: key,
          optimalTargetBit: cmp(mass[0], mass[1]) >= 0n ? 0 : 1,
          massByTarget: mass.map(serializeSignedRational),
        })),
      plan = {
        aliceObservedEdgeIndices: model.edges.flatMap((e, i) =>
          e.observer === 'alice' ? [i] : [],
        ),
        bobObservedEdgeIndices: model.edges.flatMap((e, i) => (e.observer === 'bob' ? [i] : [])),
        aliceWordToMessage: mapping,
        messageCount: c.selectedMessageCount,
        decoderRows,
      },
      digest = createHash('sha256')
        .update(JSON.stringify([r, replay.certificate, plan]))
        .digest('hex');
    return {
      status: 'compiled-verified-monitored-oneway-message-artifact' as const,
      scope,
      certificate: {
        artifactDigest: digest,
        comparisonProof: proof,
        independentComparisonReplay: replay,
        plan,
        maximumPhaseSuccess: c.maximumPhaseSuccess,
        phaseSuccessGap: replay.certificate.phaseSuccessGap,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'monitored-oneway-core-integer-budget-withheld' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
