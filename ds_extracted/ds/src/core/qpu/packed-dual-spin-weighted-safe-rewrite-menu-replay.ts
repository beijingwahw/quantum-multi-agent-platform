import { createHash } from 'node:crypto';
import { verifyPackedDualSpinWeightedFaultRefinementArtifact } from './packed-dual-spin-weighted-fault-refinement-artifact-replay.js';
import type {
  PackedDualSpinWeightedSafeRewriteMenuRequest,
  selectPackedDualSpinWeightedSafeRewriteMenu,
} from './packed-dual-spin-weighted-safe-rewrite-menu.js';
export type PackedDualSpinWeightedSafeRewriteMenuReport = ReturnType<
  typeof selectPackedDualSpinWeightedSafeRewriteMenu
>;
export function verifyPackedDualSpinWeightedSafeRewriteMenu(
  input: PackedDualSpinWeightedSafeRewriteMenuRequest,
  claimed: PackedDualSpinWeightedSafeRewriteMenuReport,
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
    const safe = (x: number, min: number) => Number.isSafeInteger(x) && x >= min;
    if (
      !safe(r.maximumDeclaredPackedDots, 1) ||
      !safe(r.maximumDeclaredRepeatedCycleTicks, 1) ||
      r.candidates.length > 8 ||
      new Set(r.candidates.map((x) => x.id)).size !== r.candidates.length ||
      r.candidates.some(
        (x) => typeof x.id !== 'string' || !x.id.trim() || x.id === 'specification',
      ) ||
      c.rows.length !== r.candidates.length + 1
    )
      return mismatch('Original weighted safe rewrite menu population invalid');
    const models = [{ id: 'specification', model: r.specification }, ...r.candidates],
      rows = [];
    let best: null | { id: string; ticks: number; dots: number } = null;
    for (const [i, opt] of models.entries()) {
      const row = c.rows[i]!,
        request = {
          candidate: opt.model,
          specification: r.specification,
          exclusiveWeightThreshold: r.exclusiveWeightThreshold,
        };
      if (row.id !== opt.id || JSON.stringify(row.request) !== JSON.stringify(request))
        return mismatch('Original weighted safe rewrite row input differs');
      const replay = verifyPackedDualSpinWeightedFaultRefinementArtifact(request, row.proof);
      if (
        !replay.certificate ||
        Object.is(row.proof.certificate, null) ||
        Object.is(row.proof.certificate, undefined) ||
        JSON.stringify(replay) !== JSON.stringify(row.replay)
      )
        return mismatch('Original independently replayed weighted candidate proof differs');
      const resources =
          row.proof.certificate.candidate.certificate.repeated.certificate.repeatedResources,
        timing = {
          packedDotCount: resources.packedDotCount,
          totalRepeatedCycleTicks: resources.totalRepeatedCycleTicks,
        },
        safeRefinement = replay.certificate.candidateFaultBoundedBySpecification.holds,
        resourceCapsMet =
          timing.packedDotCount <= r.maximumDeclaredPackedDots &&
          timing.totalRepeatedCycleTicks <= r.maximumDeclaredRepeatedCycleTicks,
        eligible = safeRefinement && resourceCapsMet;
      rows.push({
        id: opt.id,
        request,
        proof: row.proof,
        replay,
        timing,
        safeRefinement,
        resourceCapsMet,
        eligible,
      });
      if (
        eligible &&
        (!best ||
          timing.totalRepeatedCycleTicks < best.ticks ||
          (timing.totalRepeatedCycleTicks === best.ticks &&
            (timing.packedDotCount < best.dots ||
              (timing.packedDotCount === best.dots && opt.id < best.id))))
      )
        best = { id: opt.id, ticks: timing.totalRepeatedCycleTicks, dots: timing.packedDotCount };
    }
    const expected = {
        rows,
        selectedId: best?.id ?? null,
        completeDeclaredMenuClassificationEstablished: true as const,
        globalCircuitRewriteOptimumEstablished: false as const,
        fullZXEquivalenceEstablished: false as const,
        physicalNoiseProbabilityEstablished: false as const,
        hardwareExecuted: false as const,
      },
      digest = createHash('sha256')
        .update(JSON.stringify([r, expected]))
        .digest('hex');
    if (
      !Object.is(p.status, 'certified-declared-dual-spin-weighted-safe-rewrite-menu') ||
      !Object.is(
        p.scope,
        'finite-original-timed-dual-spin-weighted-refinement-qualified-rewrite-resource-menu',
      ) ||
      JSON.stringify(c) !== JSON.stringify({ ...expected, artifactDigest: digest })
    )
      return mismatch(
        'Original weighted safe rewrite menu classification or selected resource differs',
      );
    return {
      status: 'verified-declared-dual-spin-weighted-safe-rewrite-menu' as const,
      certificate: {
        artifactDigest: digest,
        selectedId: expected.selectedId,
        completeDeclaredMenuClassificationEstablished: true as const,
        globalCircuitRewriteOptimumEstablished: false as const,
        fullZXEquivalenceEstablished: false as const,
        physicalNoiseProbabilityEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
