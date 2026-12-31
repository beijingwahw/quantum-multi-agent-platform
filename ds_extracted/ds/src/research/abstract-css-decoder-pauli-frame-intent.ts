import { createHash } from 'node:crypto';
import {
  verifyAbstractCssDecoderLookupControllerArtifact,
  resolveVerifiedCssDecoderLookupControllerRecord,
  type AbstractCssDecoderLookupControllerArtifactReport,
} from './abstract-css-decoder-lookup-controller-artifact-replay.js';
import type { AbstractCssDecoderLookupControllerArtifactRequest } from './abstract-css-decoder-lookup-controller-artifact.js';
export interface AbstractCssDecoderPauliFrameIntentRequest {
  readonly controller: AbstractCssDecoderLookupControllerArtifactRequest;
  readonly record: string;
}
/** Convert an authenticated declared MAP coset action into explicitly
 * ordered data Pauli-frame intent. The action is a representative of the
 * chosen class, not proof that the actual unknown error belongs to it. */
export function materializeAbstractCssDecoderPauliFrameIntent(
  input: AbstractCssDecoderPauliFrameIntentRequest,
  controller: AbstractCssDecoderLookupControllerArtifactReport,
) {
  const r = structuredClone(input),
    p = structuredClone(controller),
    scope = 'read-only-declared-CSS-MAP-canonical-coset-Pauli-frame-intent' as const;
  const replay = verifyAbstractCssDecoderLookupControllerArtifact(r.controller, p);
  if (!replay.certificate?.timing.declaredDeadlineMet || !p.certificate)
    return {
      status: 'CSS-Pauli-frame-intent-controller-withheld' as const,
      scope,
      certificate: null,
    };
  const resolved = resolveVerifiedCssDecoderLookupControllerRecord(r.controller, p, r.record);
  if (resolved.action === null)
    return { status: 'CSS-Pauli-frame-intent-record-withheld' as const, scope, certificate: null };
  const dataIds = r.controller.decoder.census.rounds[0]!.dataIds,
    parts = resolved.action.split(':');
  if (parts.length !== 2 || parts.some((x) => x.length !== dataIds.length || !/^[01]+$/.test(x)))
    throw new Error('Original verified canonical coset does not match data frame population');
  const [x, z] = parts as [string, string],
    updates = dataIds.flatMap((dataId, i) => {
      const flipX = x[i] === '1',
        flipZ = z[i] === '1';
      return flipX || flipZ
        ? [
            {
              dataId,
              x: flipX ? (1 as const) : (0 as const),
              z: flipZ ? (1 as const) : (0 as const),
              pauli: flipX ? (flipZ ? ('Y' as const) : ('X' as const)) : ('Z' as const),
            },
          ]
        : [];
    });
  const certificate = {
    controller: p,
    controllerReplay: replay,
    record: r.record,
    selectedCoset: resolved.action,
    dataIds,
    updates,
    lookupBitTests: resolved.bitTests,
    selectedCanonicalCosetRepresentativeOnly: true as const,
    actualUnknownErrorCorrectedEstablished: false as const,
    physicalCorrectionOrFrameExecuted: false as const,
    hardwareExecuted: false as const,
  };
  return {
    status: 'materialized-declared-CSS-Pauli-frame-intent' as const,
    scope,
    certificate: {
      ...certificate,
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([r, certificate]))
        .digest('hex'),
    },
  };
}
