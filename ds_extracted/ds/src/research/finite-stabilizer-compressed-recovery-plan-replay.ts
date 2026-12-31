import { createHash } from 'node:crypto';
import { verifyFiniteSyndromeParityCompression } from './finite-syndrome-parity-compression-replay.js';
import type {
  FiniteStabilizerCompressedRecoveryRequest,
  compileFiniteStabilizerCompressedRecovery,
} from './finite-stabilizer-compressed-recovery-plan.js';
type Result = ReturnType<typeof compileFiniteStabilizerCompressedRecovery>;
/** Direct string Pauli commutation and signed multiplication table,
 * independent syndrome census and lookup validation. */
export function verifyFiniteStabilizerCompressedRecovery(
  r: FiniteStabilizerCompressedRecoveryRequest,
  p: Result,
) {
  const c = p.certificate,
    fail = (reason: string) => ({ status: 'proof-mismatch' as const, reason, certificate: null });
  if (!c) return { status: 'producer-withheld' as const, certificate: null };
  try {
    const valid = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h,
      n = r.stabilizerGenerators[0]?.length ?? 0,
      k = r.logicalX.length,
      s = r.stabilizerGenerators.length;
    const strings = [...r.stabilizerGenerators, ...r.logicalX, ...r.logicalZ];
    if (
      !Object.is(
        p.scope,
        'finite-stabilizer-ideal-correctable-error-enumeration-signed-parity-measurement-and-lookup-recovery',
      ) ||
      !valid(n, 3, 16) ||
      !valid(k, 1, Math.min(8, n - 1)) ||
      r.logicalZ.length !== k ||
      s !== n - k ||
      !valid(r.correctionRadius, 1, Math.min(3, n)) ||
      !valid(r.maximumEnumeratedErrors, 1, 1000000) ||
      !valid(r.maximumParityRows, 0, s) ||
      !valid(r.maximumParityWork, 1, 100000000) ||
      strings.some((x) => x.length !== n || !/^[IXYZ]+$/.test(x))
    )
      return fail('scope or frame domain');
    const comm = (a: string, b: string) => {
      let x = 0;
      for (let i = 0; i < n; i++) if (a[i] !== 'I' && b[i] !== 'I' && a[i] !== b[i]) x ^= 1;
      return x;
    };
    const S = r.stabilizerGenerators,
      X = r.logicalX,
      Z = r.logicalZ,
      L = [...X, ...Z];
    const rank = (rows: string[]) => {
      const mat = rows.map((row) =>
        [...row]
          .map((x) => +(x === 'X' || x === 'Y'))
          .concat([...row].map((x) => +(x === 'Z' || x === 'Y'))),
      );
      let q = 0;
      for (let i = 0; i < 2 * n; i++) {
        const j = mat.findIndex((v, z) => z >= q && v[i] === 1);
        if (j < 0) continue;
        [mat[j], mat[q]] = [mat[q]!, mat[j]!];
        for (let z = q + 1; z < mat.length; z++)
          if (mat[z]![i]) for (let c = i; c < 2 * n; c++) mat[z]![c] = mat[z]![c]! ^ mat[q]![c]!;
        q++;
      }
      return q;
    };
    if (
      rank([...S]) !== s ||
      rank(strings) !== n + k ||
      S.some((a) => S.some((b) => comm(a, b) !== 0)) ||
      L.some((a) => S.some((b) => comm(a, b) !== 0)) ||
      X.some(
        (a, i) => X.some((b) => comm(a, b) !== 0) || Z.some((b, j) => comm(a, b) !== +(i === j)),
      ) ||
      Z.some((a) => Z.some((b) => comm(a, b) !== 0))
    )
      return fail('stabilizer or logical frame defect');
    const signature = (error: string, checks: readonly string[]) =>
      checks.reduce((a, b, i) => a + comm(error, b) * 2 ** i, 0);
    const weight = (e: string) => [...e].filter((x) => x !== 'I').length;
    const alias = (
      c as {
        collision?: {
          first: string;
          second: string;
          syndrome: number;
          firstLogical: number;
          secondLogical: number;
        };
      }
    ).collision;
    if (alias !== undefined) {
      const { first, second, syndrome, firstLogical, secondLogical } = alias;
      if (
        !Object.is(p.status, 'finite-stabilizer-correction-radius-logical-alias-withheld') ||
        [first, second].some(
          (e) => e.length !== n || !/^[IXYZ]+$/.test(e) || weight(e) > r.correctionRadius,
        ) ||
        signature(first, S) !== syndrome ||
        signature(second, S) !== syndrome ||
        signature(first, L) !== firstLogical ||
        signature(second, L) !== secondLogical ||
        firstLogical === secondLogical
      )
        return fail('invalid logical alias witness');
      return {
        status: 'verified-finite-stabilizer-logical-alias-withheld' as const,
        certificate: { syndrome },
      };
    }
    if (
      !('artifactDigest' in c) ||
      !Object.is(p.status, 'certified-finite-stabilizer-compressed-recovery-plan')
    )
      return fail('unknown proof');
    if (
      c.n !== n ||
      c.k !== k ||
      c.stabilizerRank !== s ||
      c.correctionRadius !== r.correctionRadius ||
      !Object.is(c.logicalAliasAbsentOnCompleteDeclaredRadius, true) ||
      !Object.is(c.idealRecoveryForDeclaredPauliRadiusEstablished, true) ||
      !Object.is(c.actualMinimumDistanceEstablished, false) ||
      !Object.is(c.circuitLevelFaultToleranceOrHardwareEstablished, false)
    )
      return fail('scope mismatch');
    const map = new Map<number, { logical: number; count: number }>();
    let total = 0;
    let prior = [{ error: 'I'.repeat(n), last: -1 }];
    for (let w = 0; w <= r.correctionRadius; w++) {
      const next: Array<{ error: string; last: number }> = [];
      for (const x of prior) {
        if (++total > r.maximumEnumeratedErrors) return fail('error census cap');
        const syn = signature(x.error, S),
          logical = signature(x.error, L),
          old = map.get(syn);
        if (old && old.logical !== logical) return fail('logical alias on declared error radius');
        map.set(syn, { logical, count: (old?.count ?? 0) + 1 });
        if (w < r.correctionRadius)
          for (let j = x.last + 1; j < n; j++)
            for (const q of ['X', 'Y', 'Z'])
              next.push({ error: x.error.slice(0, j) + q + x.error.slice(j + 1), last: j });
      }
      prior = next;
    }
    const keys = [...map.keys()].sort((a, b) => a - b);
    if (total !== c.enumeratedErrors || c.lookup.length !== keys.length)
      return fail('lookup census mismatch');
    const expected = {
      syndromeBits: s,
      allowedSyndromes: keys,
      maximumParityRows: r.maximumParityRows,
      maximumWork: r.maximumParityWork,
    };
    if (JSON.stringify(expected) !== JSON.stringify(c.compressionInput))
      return fail('compression input differs');
    const replay = verifyFiniteSyndromeParityCompression(expected, c.compression);
    if (
      !replay.certificate ||
      !replay.certificate.allDeclaredSyndromesSeparated ||
      JSON.stringify(replay) !== JSON.stringify(c.compressionReplay) ||
      Object.is(c.compression.certificate, null)
    )
      return fail('compression proof mismatch');
    const sig = new Map(c.compression.certificate.signatures.map((x) => [x.syndrome, x.signature]));
    for (const [i, key] of keys.entries()) {
      const row = c.lookup[i]!,
        x = map.get(key)!;
      if (
        row.syndrome !== key ||
        row.logical !== x.logical ||
        row.allowedErrorCount !== x.count ||
        row.correction.length !== n ||
        !/^[IXYZ]+$/.test(row.correction) ||
        weight(row.correction) > r.correctionRadius ||
        signature(row.correction, S) !== key ||
        signature(row.correction, L) !== x.logical ||
        row.compressedSyndrome !== sig.get(key)
      )
        return fail('correction lookup defect');
    }
    const masks = c.compression.certificate.selectedParityMasks;
    if (c.measurements.length !== masks.length) return fail('signed measurement census');
    const pair = (a: string, b: string): { letter: string; phase: number } => {
      if (a === 'I') return { letter: b, phase: 0 };
      if (b === 'I') return { letter: a, phase: 0 };
      if (a === b) return { letter: 'I', phase: 0 };
      const cycle = 'XYZ',
        i = cycle.indexOf(a),
        j = cycle.indexOf(b);
      return { letter: cycle[3 - i - j]!, phase: (j - i + 3) % 3 === 1 ? 1 : 3 };
    };
    for (const [i, m] of masks.entries()) {
      const indices = Array.from({ length: s }, (_, j) => j).filter((j) => (m & (1 << j)) !== 0),
        row = c.measurements[i]!;
      let phase = 0,
        text = 'I'.repeat(n);
      for (const j of indices) {
        let next = '';
        for (let q = 0; q < n; q++) {
          const x = pair(text[q]!, S[j]![q]!);
          next += x.letter;
          phase = (phase + x.phase) % 4;
        }
        text = next;
      }
      if (
        phase % 2 !== 0 ||
        row.parityMask !== m ||
        JSON.stringify(row.generatorIndices) !== JSON.stringify(indices) ||
        row.pauli !== text ||
        row.sign !== (phase === 0 ? 1 : -1)
      )
        return fail('signed parity measurement defect');
    }
    const { artifactDigest, ...payload } = c;
    if (
      createHash('sha256')
        .update(JSON.stringify([r, payload]))
        .digest('hex') !== artifactDigest
    )
      return fail('artifact digest mismatch');
    return {
      status: 'verified-finite-stabilizer-compressed-recovery-plan' as const,
      certificate: {
        artifactDigest,
        verifiedErrors: total,
        verifiedSignedMeasurements: masks.length,
        idealRecoveryForDeclaredPauliRadiusEstablished: true as const,
      },
    };
  } catch (e) {
    return fail(e instanceof Error ? e.message : 'invalid recovery proof');
  }
}
