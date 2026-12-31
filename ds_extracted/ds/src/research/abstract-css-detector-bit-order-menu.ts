import { createHash } from 'node:crypto';
import type { AbstractCssRepeatedFaultDecoderEnvelopeRequest } from './abstract-css-repeated-fault-decoder-envelope.js';
import {
  verifyAbstractCssRepeatedFaultDecoderEnvelope,
  type AbstractCssRepeatedFaultDecoderEnvelopeReport,
} from './abstract-css-repeated-fault-decoder-envelope-replay.js';
export interface AbstractCssDetectorBitOrderMenuRequest {
  readonly decoder: AbstractCssRepeatedFaultDecoderEnvelopeRequest;
  readonly maximumIndependentDecoderWork: number;
}
type Label =
  | {
      index: number;
      kind: 'syndrome';
      roundIndex: number;
      checkId: string;
      basis: 'X' | 'Z';
      terminal: boolean;
    }
  | {
      index: number;
      kind: 'herald';
      roundIndex: number;
      locationId: string;
      locationKind: 'prep' | 'gate' | 'idle' | 'measurement';
    };
/** Finite structure-aware detector bit orders from the authenticated
 * original repeated CSS syndrome/terminal/ideal-herald record convention.
 * Candidate permutations are not claimed globally optimal. */
export function deriveAbstractCssDetectorBitOrderMenu(
  input: AbstractCssDetectorBitOrderMenuRequest,
  claimed: AbstractCssRepeatedFaultDecoderEnvelopeReport,
) {
  const r = structuredClone(input),
    decoder = structuredClone(claimed),
    scope = 'finite-declared-CSS-original-detector-record-structure-bit-order-menu' as const;
  if (
    !Number.isSafeInteger(r.maximumIndependentDecoderWork) ||
    r.maximumIndependentDecoderWork < 1 ||
    r.maximumIndependentDecoderWork > 100000000
  )
    throw new RangeError('Invalid original detector-order replay cap');
  const decoderReplay = verifyAbstractCssRepeatedFaultDecoderEnvelope(
    r.decoder,
    decoder,
    r.maximumIndependentDecoderWork,
  );
  if (!decoderReplay.certificate || !decoder.certificate?.census.certificate)
    return {
      status: 'CSS-detector-bit-order-original-decoder-withheld' as const,
      scope,
      certificate: null,
    };
  const d = decoder.certificate,
    checks = r.decoder.census.rounds[0]!.checks,
    R = r.decoder.census.rounds.length,
    k = checks.length,
    locations = new Map(d.census.certificate.locations.map((x) => [x.id, x])),
    labels: Label[] = [];
  for (let ri = 0; ri <= R; ri++)
    for (const [j, ch] of checks.entries())
      labels.push({
        index: ri * k + j,
        kind: 'syndrome',
        roundIndex: ri,
        checkId: ch.id,
        basis: ch.basis,
        terminal: ri === R,
      });
  for (const [i, id] of d.heraldedLocationIds.entries()) {
    const loc = locations.get(id)!;
    labels.push({
      index: d.syndromeDetectorBitCount + i,
      kind: 'herald',
      roundIndex: loc.roundIndex,
      locationId: id,
      locationKind: loc.kind,
    });
  }
  const syn = labels.filter(
      (x): x is Extract<Label, { kind: 'syndrome' }> => x.kind === 'syndrome',
    ),
    heralds = labels.filter((x) => x.kind === 'herald'),
    index = (x: Label) => x.index,
    h = heralds.map(index),
    candidates: Array<{ id: string; bitOrder: number[] }> = [],
    seen = new Set<string>(),
    add = (id: string, order: number[]) => {
      if (order.length !== labels.length || new Set(order).size !== labels.length)
        throw new Error('Original detector bit-order permutation invalid');
      const key = order.join(',');
      if (!seen.has(key)) {
        seen.add(key);
        candidates.push({ id, bitOrder: order });
      }
    };
  add('record-time-major', labels.map(index));
  add('check-major', [
    ...checks.flatMap((ch) => syn.filter((x) => x.checkId === ch.id).map(index)),
    ...h,
  ]);
  add('X-then-Z-sector-major', [
    ...(['X', 'Z'] as const).flatMap((b) => syn.filter((x) => x.basis === b).map(index)),
    ...h,
  ]);
  add('terminal-first', [
    ...syn.filter((x) => x.terminal).map(index),
    ...syn.filter((x) => !x.terminal).map(index),
    ...h,
  ]);
  add('herald-first', [...h, ...syn.map(index)]);
  add(
    'round-interleaved-herald-first',
    Array.from({ length: R + 1 }, (_, i) => [
      ...labels.filter((x) => x.roundIndex === i && x.kind === 'herald').map(index),
      ...syn.filter((x) => x.roundIndex === i).map(index),
    ]).flat(),
  );
  const certificate = {
    decoder,
    decoderReplay,
    labels,
    candidates,
    originalBitCount: labels.length,
    globalVariableOrderOptimumEstablished: false as const,
    hardwareExecuted: false as const,
  };
  return {
    status: 'derived-declared-CSS-detector-bit-order-menu' as const,
    scope,
    certificate: {
      ...certificate,
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([r, certificate]))
        .digest('hex'),
    },
  };
}
