import { createHash } from 'node:crypto';
import { validateDeclaredDecoderMenuNoise } from './declared-decoder-menu-noise.js';
import {
  boundedComplexRational,
  type SignedRational,
} from '../../research/bounded-complex-rational.js';
import { verifyAbstractCssComponentHadamardDeformation } from '../../research/abstract-css-component-hadamard-deformation-replay.js';
import { verifyPackedDualSpinRepeatedFaultArtifact } from './packed-dual-spin-repeated-fault-artifact-replay.js';
import { verifyPackedDualSpinDecoderEnvelopeArtifact } from './packed-dual-spin-decoder-envelope-artifact-replay.js';
import type {
  PackedDualSpinComponentHadamardBiasMenuRequest,
  selectPackedDualSpinComponentHadamardBiasMenu,
} from './packed-dual-spin-component-hadamard-bias-menu.js';
export type PackedDualSpinComponentHadamardBiasMenuReport = ReturnType<
  typeof selectPackedDualSpinComponentHadamardBiasMenu
>;
export function verifyPackedDualSpinComponentHadamardBiasMenu(
  input: PackedDualSpinComponentHadamardBiasMenuRequest,
  claimed: PackedDualSpinComponentHadamardBiasMenuReport,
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
        Number.isSafeInteger(x) && x >= min && x <= max,
      n = r.candidates.length;
    if (
      !safe(n, 1, 16) ||
      c.proofs.length !== n ||
      new Set(r.candidates.map((x) => x.id)).size !== n ||
      r.candidates.some((x) => typeof x.id !== 'string' || !x.id.trim()) ||
      'perLocationOverrides' in r.noise ||
      'perLocationConditionalPauliProbabilities' in r.noise ||
      !safe(r.maximumIndependentDecoderWork, 1, 100000000) ||
      !safe(r.maximumIndependentOrderWork, 1, 10000000) ||
      !safe(r.maximumIndependentSymplecticWork, 1, 100000000) ||
      !safe(r.noise.maximumDecoderWork, 1, 100000000) ||
      !safe(r.maximumAggregateDeclaredWork, 1, 10000000000)
    )
      return mismatch('Original component H bias menu work or noise model invalid');
    validateDeclaredDecoderMenuNoise(r.noise, r.maximumDeclaredOptimalLogicalFailure);
    const b = r.original,
      t = b.syndrome.timing,
      budgets = [
        b.maximumFaultWork,
        b.maximumIndependentFaultWork,
        b.maximumAggregateOrderWork,
        b.syndrome.maximumIndependentTimingWork,
        b.syndrome.maximumAbstractObservableWork,
        b.syndrome.maximumIndependentAbstractWork,
        t.maximumSearchWork,
        t.maximumIndependentReadoutWork,
        ...t.readouts.flatMap((x) => [
          x.maximumMatchingWork,
          x.maximumIndependentPlacementWork,
          x.placement.maximumWork,
        ]),
      ];
    if (budgets.some((x) => !safe(x, 1, 100000000)))
      return mismatch('Original dual rail work cap invalid');
    const aggregate =
      (n + 1) * budgets.reduce((s, v) => s + v, 0) +
      n *
        (r.noise.maximumDecoderWork +
          r.maximumIndependentDecoderWork +
          2 * r.maximumIndependentOrderWork +
          r.maximumIndependentSymplecticWork);
    if (aggregate > r.maximumAggregateDeclaredWork)
      return mismatch('Original component H bias aggregate declared work exceeded');
    const originalReplay = verifyPackedDualSpinRepeatedFaultArtifact(r.original, c.original),
      source = c.original.certificate.syndrome.certificate;
    if (
      Object.is(source, null) ||
      Object.is(source, undefined) ||
      !originalReplay.certificate ||
      JSON.stringify(originalReplay) !== JSON.stringify(c.originalReplay)
    )
      return mismatch('Original timed repeated CSS proof differs');
    type Certificate = NonNullable<PackedDualSpinComponentHadamardBiasMenuReport['certificate']>;
    const m = source.syndromeModel,
      proofs: Certificate['proofs'] = [],
      rows: Certificate['rows'] = [];
    for (const [i, x] of r.candidates.entries()) {
      const q: Certificate['proofs'][number] = c.proofs[i]!,
        deformationReplay = verifyAbstractCssComponentHadamardDeformation(
          {
            syndrome: m,
            flippedDataIds: x.flippedDataIds,
            maximumIndependentOrderWork: r.maximumIndependentOrderWork,
            maximumIndependentSymplecticWork: r.maximumIndependentSymplecticWork,
          },
          q.deformation,
        );
      if (
        q.id !== x.id ||
        JSON.stringify(deformationReplay) !== JSON.stringify(q.deformationReplay)
      )
        return mismatch('Original component H candidate deformation proof differs');
      if (!deformationReplay.certificate) {
        if (q.decoder !== null || q.decoderReplay !== null)
          return mismatch('Withheld component H candidate supplies unexpected decoder proof');
        proofs.push({
          id: x.id,
          deformation: q.deformation,
          deformationReplay,
          decoder: null,
          decoderReplay: null,
        });
        rows.push({
          id: x.id,
          classification: 'component-Hadamard-abstract-deformation-withheld',
          risk: null,
          resources: null,
        });
        continue;
      }
      if (!q.decoder)
        return mismatch('Original successful component H candidate missing timed decoder proof');
      const transformedModel = deformationReplay.certificate.transformed,
        checks = new Map(transformedModel.checks.map((ch) => [ch.id, ch.basis])),
        flips = new Set(x.flippedDataIds),
        timing = r.original.syndrome.timing,
        transformed = {
          ...r.original,
          syndrome: {
            ...r.original.syndrome,
            timing: {
              ...timing,
              checkOrders: timing.checkOrders.map((ch) => ({
                ...ch,
                basis: checks.get(ch.checkId)!,
              })),
              dataOrders: timing.dataOrders.map((d) => ({
                ...d,
                initialBasis: flips.has(d.dataId)
                  ? d.initialBasis === 'X'
                    ? ('Z' as const)
                    : ('X' as const)
                  : d.initialBasis,
              })),
            },
          },
        };
      const decoderReplay = verifyPackedDualSpinDecoderEnvelopeArtifact(
        {
          repeated: transformed,
          noise: r.noise,
          maximumDeclaredOptimalLogicalFailure: r.maximumDeclaredOptimalLogicalFailure,
          maximumIndependentDecoderWork: r.maximumIndependentDecoderWork,
        },
        q.decoder,
      );
      if (JSON.stringify(decoderReplay) !== JSON.stringify(q.decoderReplay))
        return mismatch('Original transformed timing-bound declared risk replay differs');
      proofs.push({
        id: x.id,
        deformation: q.deformation,
        deformationReplay,
        decoder: q.decoder,
        decoderReplay,
      });
      const actual = q.decoder.certificate?.repeated.certificate.syndrome.certificate.syndromeModel;
      if (
        !decoderReplay.certificate ||
        !actual ||
        JSON.stringify(actual) !== JSON.stringify(transformedModel)
      ) {
        rows.push({
          id: x.id,
          classification: 'transformed-timing-or-decoder-model-withheld',
          risk: null,
          resources: null,
        });
        continue;
      }
      rows.push({
        id: x.id,
        classification: decoderReplay.certificate.risk.classification,
        risk: decoderReplay.certificate.risk,
        resources: decoderReplay.certificate.repeatedResources,
      });
    }
    const a = boundedComplexRational(r.noise.maxRationalBits),
      f = (x: { numerator: string; denominator: string }) =>
        a.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
      cmp = (x: SignedRational, y: SignedRational) => x.n * y.d - y.n * x.d;
    const eligible = rows.filter(
        (x) => x.classification === 'declared-model-risk-cap-certified' && x.risk && x.resources,
      ),
      sorted = [...eligible].sort((x, y) => {
        const d = cmp(f(x.risk!.upper), f(y.risk!.upper));
        return d < 0n ? -1 : d > 0n ? 1 : x.resources!.packedDotCount - y.resources!.packedDotCount;
      }),
      best = sorted[0],
      selectedId = best?.id ?? null,
      allDominated = best?.risk
        ? rows.every(
            (x) =>
              x.id === best.id ||
              (x.risk !== null && cmp(f(best.risk!.upper), f(x.risk.lower)) <= 0n),
          )
        : false;
    const expected = {
        original: c.original,
        originalReplay,
        proofs,
        rows,
        selectedId,
        minimumCertifiedUpperEnvelopeAmongVerifiedCandidatesEstablished: selectedId !== null,
        declaredModelRiskMinimumAmongAllCandidatesEstablished: allDominated,
        aggregateDeclaredWork: aggregate,
        physicalBasisChangeOverheadEstablished: false as const,
        actualPhysicalLogicalFailureRateEstablished: false as const,
        hardwareExecuted: false as const,
      },
      digest = createHash('sha256')
        .update(JSON.stringify([r, expected]))
        .digest('hex');
    if (
      !Object.is(p.status, 'verified-declared-dual-spin-component-Hadamard-bias-menu') ||
      !Object.is(
        p.scope,
        'finite-original-timed-dual-spin-CSS-component-Hadamard-declared-bias-risk-menu',
      ) ||
      JSON.stringify(c) !== JSON.stringify({ ...expected, artifactDigest: digest })
    )
      return mismatch('Original finite bias menu risk minimum, resource identity or scope differs');
    return {
      status: 'independently-verified-declared-dual-spin-component-Hadamard-bias-menu' as const,
      certificate: {
        artifactDigest: digest,
        rows,
        selectedId,
        declaredModelRiskMinimumAmongAllCandidatesEstablished: allDominated,
        physicalBasisChangeOverheadEstablished: false as const,
        actualPhysicalLogicalFailureRateEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
