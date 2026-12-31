import { createHash } from 'node:crypto';
import { verifyAbstractCssRepeatedFaultDecoderEnvelope } from './abstract-css-repeated-fault-decoder-envelope-replay.js';
import type {
  AbstractCssDetectorBitOrderMenuRequest,
  deriveAbstractCssDetectorBitOrderMenu,
} from './abstract-css-detector-bit-order-menu.js';
export type AbstractCssDetectorBitOrderMenuReport = ReturnType<
  typeof deriveAbstractCssDetectorBitOrderMenu
>;
export function verifyAbstractCssDetectorBitOrderMenu(
  input: AbstractCssDetectorBitOrderMenuRequest,
  claimed: AbstractCssDetectorBitOrderMenuReport,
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
      !Number.isSafeInteger(r.maximumIndependentDecoderWork) ||
      r.maximumIndependentDecoderWork < 1 ||
      r.maximumIndependentDecoderWork > 100000000
    )
      return mismatch('Original detector order independent cap invalid');
    const decoderReplay = verifyAbstractCssRepeatedFaultDecoderEnvelope(
        r.decoder,
        c.decoder,
        r.maximumIndependentDecoderWork,
      ),
      d = c.decoder.certificate;
    if (
      !decoderReplay.certificate ||
      Object.is(d.census.certificate, null) ||
      Object.is(d.census.certificate, undefined) ||
      JSON.stringify(decoderReplay) !== JSON.stringify(c.decoderReplay)
    )
      return mismatch('Original verified decoder table or record manifest differs');
    const checks = r.decoder.census.rounds[0]!.checks,
      R = r.decoder.census.rounds.length,
      k = checks.length,
      syndrome = Array.from({ length: (R + 1) * k }, (_, index) => ({
        index,
        kind: 'syndrome' as const,
        roundIndex: Math.floor(index / k),
        checkId: checks[index % k]!.id,
        basis: checks[index % k]!.basis,
        terminal: Math.floor(index / k) === R,
      })),
      herald = d.heraldedLocationIds.map((locationId, i) => {
        const loc = d.census.certificate.locations.find((x) => x.id === locationId)!;
        return {
          index: syndrome.length + i,
          kind: 'herald' as const,
          roundIndex: loc.roundIndex,
          locationId,
          locationKind: loc.kind,
        };
      }),
      labels = [...syndrome, ...herald],
      S = syndrome.length,
      H = herald.map((x) => x.index),
      all = Array.from({ length: labels.length }, (_, i) => i);
    const candidates0 = [
        { id: 'record-time-major', bitOrder: all },
        {
          id: 'check-major',
          bitOrder: [
            ...Array.from({ length: k }, (_, j) =>
              Array.from({ length: R + 1 }, (_, ri) => ri * k + j),
            ).flat(),
            ...H,
          ],
        },
        {
          id: 'X-then-Z-sector-major',
          bitOrder: [
            ...all.slice(0, S).filter((i) => checks[i % k]!.basis === 'X'),
            ...all.slice(0, S).filter((i) => checks[i % k]!.basis === 'Z'),
            ...H,
          ],
        },
        { id: 'terminal-first', bitOrder: [...all.slice(R * k, S), ...all.slice(0, R * k), ...H] },
        { id: 'herald-first', bitOrder: [...H, ...all.slice(0, S)] },
        {
          id: 'round-interleaved-herald-first',
          bitOrder: Array.from({ length: R + 1 }, (_, ri) => [
            ...herald.filter((x) => x.roundIndex === ri).map((x) => x.index),
            ...all.slice(ri * k, (ri + 1) * k),
          ]).flat(),
        },
      ],
      candidates = candidates0.filter(
        (v, i) =>
          candidates0.findIndex(
            (x) => JSON.stringify(x.bitOrder) === JSON.stringify(v.bitOrder),
          ) === i,
      );
    if (
      candidates.some(
        (x) => x.bitOrder.length !== labels.length || new Set(x.bitOrder).size !== labels.length,
      )
    )
      return mismatch('Original detector bit permutation population invalid');
    const expected = {
        decoder: c.decoder,
        decoderReplay,
        labels,
        candidates,
        originalBitCount: labels.length,
        globalVariableOrderOptimumEstablished: false as const,
        hardwareExecuted: false as const,
      },
      digest = createHash('sha256')
        .update(JSON.stringify([r, expected]))
        .digest('hex');
    if (
      !Object.is(p.status, 'derived-declared-CSS-detector-bit-order-menu') ||
      !Object.is(
        p.scope,
        'finite-declared-CSS-original-detector-record-structure-bit-order-menu',
      ) ||
      JSON.stringify(c) !== JSON.stringify({ ...expected, artifactDigest: digest })
    )
      return mismatch('Original structure-aware detector bit orders or labels differ');
    return {
      status: 'verified-declared-CSS-detector-bit-order-menu' as const,
      certificate: {
        artifactDigest: digest,
        labels,
        candidates,
        originalBitCount: labels.length,
        globalVariableOrderOptimumEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
