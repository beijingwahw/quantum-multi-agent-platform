import { createHash } from 'node:crypto';
import { verifyAbstractCssDecoderLookupControllerArtifact } from './abstract-css-decoder-lookup-controller-artifact-replay.js';
import { resolveVerifiedBinaryPolicyBytecode } from './finite-binary-policy-bytecode-replay.js';
import type {
  AbstractCssDecoderPauliFrameIntentRequest,
  materializeAbstractCssDecoderPauliFrameIntent,
} from './abstract-css-decoder-pauli-frame-intent.js';
export type AbstractCssDecoderPauliFrameIntentReport = ReturnType<
  typeof materializeAbstractCssDecoderPauliFrameIntent
>;
/** Independently read chosen original detector table row, verify exact
 * bytecode action and map binary Pauli vector to original ordered data. */
export function verifyAbstractCssDecoderPauliFrameIntent(
  input: AbstractCssDecoderPauliFrameIntentRequest,
  claimed: AbstractCssDecoderPauliFrameIntentReport,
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
    const replay = verifyAbstractCssDecoderLookupControllerArtifact(r.controller, c.controller),
      q = c.controller.certificate;
    if (
      !replay.certificate?.timing.declaredDeadlineMet ||
      Object.is(q.decoder.certificate, null) ||
      Object.is(q.decoder.certificate, undefined) ||
      JSON.stringify(replay) !== JSON.stringify(c.controllerReplay)
    )
      return mismatch('Original lookup controller deadline or policy proof differs');
    const row = q.decoder.certificate.rows.find((x) => x.detector === r.record);
    if (!row) return mismatch('Original selected detector record absent from known policy');
    const resolved = resolveVerifiedBinaryPolicyBytecode(q.bytecodeRequest, q.bytecode, r.record);
    if (resolved.action !== row.selectedCoset)
      return mismatch('Original bytecode action not equal selected detector table coset');
    const dataIds = r.controller.decoder.census.rounds[0]!.dataIds,
      [x, z, ...rest] = row.selectedCoset.split(':');
    if (
      x === undefined ||
      z === undefined ||
      rest.length ||
      x.length !== dataIds.length ||
      z.length !== dataIds.length ||
      !/^[01]+$/.test(x) ||
      !/^[01]+$/.test(z)
    )
      return mismatch('Original canonical Pauli coset format differs');
    const updates = [];
    for (const [i, dataId] of dataIds.entries()) {
      const bits = Number(x[i]) + 2 * Number(z[i]);
      if (bits === 0) continue;
      updates.push({
        dataId,
        x: (bits % 2) as 0 | 1,
        z: ((bits >> 1) & 1) as 0 | 1,
        pauli: bits === 1 ? ('X' as const) : bits === 2 ? ('Z' as const) : ('Y' as const),
      });
    }
    const expected = {
        controller: c.controller,
        controllerReplay: replay,
        record: r.record,
        selectedCoset: row.selectedCoset,
        dataIds,
        updates,
        lookupBitTests: resolved.bitTests,
        selectedCanonicalCosetRepresentativeOnly: true as const,
        actualUnknownErrorCorrectedEstablished: false as const,
        physicalCorrectionOrFrameExecuted: false as const,
        hardwareExecuted: false as const,
      },
      digest = createHash('sha256')
        .update(JSON.stringify([r, expected]))
        .digest('hex');
    if (
      !Object.is(p.status, 'materialized-declared-CSS-Pauli-frame-intent') ||
      !Object.is(p.scope, 'read-only-declared-CSS-MAP-canonical-coset-Pauli-frame-intent') ||
      JSON.stringify(c) !== JSON.stringify({ ...expected, artifactDigest: digest })
    )
      return mismatch('Original selected canonical data Pauli frame intent differs');
    return {
      status: 'verified-declared-CSS-Pauli-frame-intent' as const,
      certificate: {
        artifactDigest: digest,
        record: r.record,
        selectedCoset: row.selectedCoset,
        updates,
        actualUnknownErrorCorrectedEstablished: false as const,
        physicalCorrectionOrFrameExecuted: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
