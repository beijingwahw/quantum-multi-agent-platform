import { createHash } from 'node:crypto';
import type {
  FiniteSyndromeParityCompressionRequest,
  compressFiniteSyndromeParities,
} from './finite-syndrome-parity-compression.js';
type Result = ReturnType<typeof compressFiniteSyndromeParities>;
export function verifyFiniteSyndromeParityCompression(
  r: FiniteSyndromeParityCompressionRequest,
  p: Result,
) {
  const c = p.certificate,
    fail = (reason: string) => ({ status: 'proof-mismatch' as const, reason, certificate: null });
  if (!c) return { status: 'producer-withheld' as const, certificate: null };
  try {
    const valid = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
    if (
      !Object.is(
        p.scope,
        'finite-declared-correctable-syndrome-separation-by-binary-linear-parity-measurements',
      ) ||
      !valid(r.syndromeBits, 1, 16) ||
      !valid(r.maximumParityRows, 0, r.syndromeBits) ||
      !valid(r.maximumWork, 1, 100000000) ||
      r.allowedSyndromes.length < 1 ||
      r.allowedSyndromes.length > 4096 ||
      r.allowedSyndromes.some((x) => !valid(x, 0, 2 ** r.syndromeBits - 1)) ||
      new Set(r.allowedSyndromes).size !== r.allowedSyndromes.length ||
      c.selectedParityMasks.length > r.maximumParityRows ||
      c.selectedParityMasks.some((x) => !valid(x, 1, 2 ** r.syndromeBits - 1)) ||
      !Object.is(c.hardwareRecoveryEstablished, false)
    )
      return fail('scope or population');
    const parity = (x: number) => {
      let a = 0;
      while (x) {
        a ^= x & 1;
        x >>>= 1;
      }
      return a;
    };
    const s = [...r.allowedSyndromes].sort((a, b) => a - b),
      diff = new Set<number>();
    let work = 0;
    for (let i = 0; i < s.length; i++)
      for (let j = 0; j < i; j++) {
        if (++work > r.maximumWork) return fail('work cap');
        diff.add(s[i]! ^ s[j]!);
      }
    if (
      c.distinctNonzeroDifferenceCount !== diff.size ||
      c.allowedSyndromeCount !== s.length ||
      c.newlySeparatedDifferenceCounts.length !== c.selectedParityMasks.length
    )
      return fail('difference population mismatch');
    for (const [i, m] of c.selectedParityMasks.entries()) {
      let maxHit = -1,
        best = 0;
      for (let mask = 1; mask < 2 ** r.syndromeBits; mask++) {
        let hit = 0;
        for (const d of diff) {
          if (++work > r.maximumWork) return fail('work cap');
          hit += parity(mask & d);
        }
        if (hit > maxHit) {
          maxHit = hit;
          best = mask;
        }
      }
      if (maxHit <= 0 || best !== m || maxHit !== c.newlySeparatedDifferenceCounts[i])
        return fail('selected parity not the exact declared greedy choice');
      for (const d of diff) if (parity(m & d)) diff.delete(d);
    }
    const signatures = s.map((syndrome) => ({
      syndrome,
      signature: c.selectedParityMasks
        .map((m) => parity(syndrome & m))
        .reduce((a, b, i) => a + b * 2 ** i, 0),
    }));
    const separated = new Set(signatures.map((x) => x.signature)).size === s.length,
      lower = s.length <= 1 ? 0 : (s.length - 1).toString(2).length;
    if (
      c.work !== work ||
      JSON.stringify(signatures) !== JSON.stringify(c.signatures) ||
      c.remainingDifferenceCount !== diff.size ||
      c.witnessRemainingDifference !== ([...diff].sort((a, b) => a - b)[0] ?? null) ||
      c.informationTheoreticMinimumRows !== lower ||
      c.allDeclaredSyndromesSeparated !== separated ||
      c.minimumRowCountEstablished !== (separated && c.selectedParityMasks.length === lower) ||
      (!separated && c.selectedParityMasks.length !== r.maximumParityRows) ||
      !Object.is(
        p.status,
        separated
          ? 'certified-finite-syndrome-parity-compression'
          : 'syndrome-parity-greedy-cap-not-established',
      )
    )
      return fail('signature or optimum claim differs');
    const { artifactDigest, ...payload } = c;
    if (
      createHash('sha256')
        .update(JSON.stringify([r, payload]))
        .digest('hex') !== artifactDigest
    )
      return fail('digest mismatch');
    return {
      status: 'verified-finite-syndrome-parity-compression' as const,
      certificate: {
        artifactDigest,
        allDeclaredSyndromesSeparated: separated,
        verifiedSignatures: signatures.length,
        minimumRowCountEstablished: c.minimumRowCountEstablished,
      },
    };
  } catch (e) {
    return fail(e instanceof Error ? e.message : 'invalid parity proof');
  }
}
