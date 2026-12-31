import { createHash } from 'node:crypto';
import { boundedComplexRational, serializeSignedRational } from './bounded-complex-rational.js';
import type {
  ShorCoherentDoubleFaultAuditRequest,
  certifyShorCoherentDoubleFaultAudit,
} from './shor-coherent-double-fault-audit.js';
type Gate = { kind: 'H'; q: number } | { kind: 'P'; mask: number; target: number };
type Amp = { re: number; im: number };
type Paths = Map<number, Amp>;
type Pair = readonly [Paths, Paths];
type Fault = { q: number; p: number };
export type ShorCoherentDoubleFaultAuditReport = ReturnType<
  typeof certifyShorCoherentDoubleFaultAudit
>;
function add(dst: Paths, k: number, re: number, im: number) {
  const old = dst.get(k);
  if (old) {
    re += old.re;
    im += old.im;
  }
  if (re || im) dst.set(k, { re, im });
  else dst.delete(k);
}
function gate(s: Paths, g: Gate) {
  const out: Paths = new Map();
  for (const [k, a] of s) {
    if (g.kind === 'H') {
      const bit = 1 << g.q,
        sign = k & bit ? -1 : 1;
      add(out, k & ~bit, a.re, a.im);
      add(out, k | bit, sign * a.re, sign * a.im);
    } else add(out, (k & g.mask) === g.mask ? k ^ (1 << g.target) : k, a.re, a.im);
  }
  return out;
}
function fault(s: Paths, { q, p }: Fault) {
  if (p === 0) return s;
  const out: Paths = new Map();
  for (const [k, a] of s) {
    const bit = 1 << q,
      sign = k & bit ? -1 : 1;
    if (p === 1) add(out, k ^ bit, a.re, a.im);
    else if (p === 2) add(out, k ^ bit, -sign * a.im, sign * a.re);
    else add(out, k, sign * a.re, sign * a.im);
  }
  return out;
}
const step = (s: Pair, g: Gate): Pair => [gate(s[0], g), gate(s[1], g)];
const error = (s: Pair, f: Fault): Pair => [fault(s[0], f), fault(s[1], f)];
function overlap(s: Pair) {
  const projected: Paths = new Map();
  for (let logical = 0; logical < 2; logical++) {
    let norm = 0;
    for (const [k, a] of s[logical]!) {
      norm += a.re ** 2 + a.im ** 2;
      if ((k & 1) === logical) add(projected, k >> 1, a.re, a.im);
    }
    if (norm !== 64) throw new Error('Independent double-fault logical branch norm invariant');
  }
  let n = 0;
  for (const a of projected.values()) n += a.re ** 2 + a.im ** 2;
  return n;
}
function program() {
  const H = (q: number): Gate => ({ kind: 'H', q }),
    C = (c: number, t: number): Gate => ({ kind: 'P', mask: 1 << c, target: t }),
    T = (c: number, d: number, t: number): Gate => ({
      kind: 'P',
      mask: (1 << c) | (1 << d),
      target: t,
    });
  const E = [
      C(0, 3),
      C(0, 6),
      H(0),
      H(3),
      H(6),
      C(0, 1),
      C(0, 2),
      C(3, 4),
      C(3, 5),
      C(6, 7),
      C(6, 8),
    ],
    R = [
      C(0, 2),
      C(0, 1),
      T(1, 2, 0),
      C(3, 5),
      C(3, 4),
      T(4, 5, 3),
      C(6, 8),
      C(6, 7),
      T(7, 8, 6),
      H(0),
      H(3),
      H(6),
      C(0, 3),
      C(0, 6),
      T(3, 6, 0),
    ],
    operands = [
      [0, 2],
      [0, 1],
      [1, 2, 0],
      [3, 5],
      [3, 4],
      [4, 5, 3],
      [6, 8],
      [6, 7],
      [7, 8, 6],
      [0],
      [3],
      [6],
      [0, 3],
      [0, 6],
      [3, 6, 0],
    ];
  const menus = operands.map((qs) =>
    Array.from({ length: 4 ** qs.length - 1 }, (_, i) => {
      let n = i + 1;
      return qs.map((q) => {
        const p = n % 4;
        n = Math.floor(n / 4);
        return { q, p };
      });
    }),
  );
  return { E, R, menus };
}
/** Independent logical-branch path replay of every ordered pair of
 * distinct fault locations. Recompute exact summed Choi overlaps and
 * per-pair population digests without invoking the producer. */
export function verifyShorCoherentDoubleFaultAudit(
  input: ShorCoherentDoubleFaultAuditRequest,
  claimed: ShorCoherentDoubleFaultAuditReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    b = r.maxIntegerBits;
  if (
    !Number.isSafeInteger(r.maxPairPatterns) ||
    r.maxPairPatterns < 1 ||
    r.maxPairPatterns > 63729 ||
    !Number.isSafeInteger(b) ||
    b < 1 ||
    b > 4096
  )
    throw new RangeError('Invalid bounded Shor double-fault replay');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    A = boundedComplexRational(b),
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    { E, R, menus } = program(),
    start: Pair = [new Map([[0, { re: 1, im: 0 }]]), new Map([[1, { re: 1, im: 0 }]])],
    encoded = E.reduce(step, start);
  if (r.maxPairPatterns !== 63729 || c.pairRows.length !== 105)
    return mismatch('complete pair population absent');
  try {
    let k = 0,
      patterns = 0,
      totalBad = 0,
      coefficient = A.f(0n),
      baseline = encoded;
    for (let i = 0; i < R.length; i++) {
      baseline = step(baseline, R[i]!);
      for (let j = i + 1; j < R.length; j++) {
        const menuI = menus[i]!,
          menuJ = menus[j]!,
          n = menuI.length * menuJ.length,
          hash = createHash('sha256');
        let loss = 0,
          bad = 0;
        for (const [a, fi] of menuI.entries()) {
          const afterI = R.slice(i + 1, j + 1).reduce(step, fi.reduce(error, baseline));
          for (const [z, fj] of menuJ.entries()) {
            const out = R.slice(j + 1).reduce(step, fj.reduce(error, afterI)),
              f = overlap(out);
            hash.update(JSON.stringify([a, z, f]) + '\n');
            loss += 256 - f;
            if (f !== 256) bad++;
          }
        }
        const mean = A.f(BigInt(loss), BigInt(n * 256));
        coefficient = A.add(coefficient, mean);
        patterns += n;
        totalBad += bad;
        const expected = {
          firstOperation: i,
          secondOperation: j,
          patternCount: n,
          rawLogicalFailures: bad,
          patternOverlapDigest: hash.digest('hex'),
          meanDoubleFaultInfidelity: serializeSignedRational(mean),
        };
        if (JSON.stringify(c.pairRows[k++]) !== JSON.stringify(expected))
          return mismatch('independent double-fault location-pair response differs');
      }
    }
    const exact = serializeSignedRational(coefficient);
    if (
      JSON.stringify([
        c.locationPairs,
        c.totalPairPatterns,
        c.rawLogicalFailureCount,
        c.sumPairConditionalInfidelities,
        c.hardwareExecuted,
      ]) !== JSON.stringify([k, patterns, totalBad, exact, false])
    )
      return mismatch('complete double-fault aggregate differs');
    return {
      status: 'verified-Shor-coherent-double-fault-audit' as const,
      certificate: {
        locationPairs: k,
        totalPairPatterns: patterns,
        rawLogicalFailureCount: totalBad,
        sumPairConditionalInfidelities: exact,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'Shor-double-fault-replay-integer-budget-exhausted' as const,
        certificate: null,
      };
    throw e;
  }
}
