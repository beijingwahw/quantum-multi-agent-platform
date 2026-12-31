import { createHash } from 'node:crypto';
import type {
  certifyCssFiniteSyndromeConfinement,
  CssFiniteSyndromeConfinementRequest,
} from './css-finite-syndrome-confinement.js';
export type CssFiniteSyndromeConfinementReport = ReturnType<
  typeof certifyCssFiniteSyndromeConfinement
>;
const count = (x: bigint) => {
  let n = 0;
  while (x) {
    x &= x - 1n;
    n++;
  }
  return n;
};
/** A bounded distance labeling is certified by root identity, every state's
 * descending predecessor, and all neighbors of states below the boundary.
 * These independent local conditions prove exact shortest distances and
 * complete radius coverage without repeating the BFS producer. */
export function verifyCssFiniteSyndromeConfinement(
  input: CssFiniteSyndromeConfinementRequest,
  claimed: CssFiniteSyndromeConfinementReport,
  maxReplayWork: number,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    scope = 'independent-finite-syndrome-distance-label-closure-and-confinement-proof' as const;
  if (
    !Number.isSafeInteger(maxReplayWork) ||
    maxReplayWork < 1 ||
    maxReplayWork > 2_000_000 ||
    !Number.isSafeInteger(r.qubits) ||
    r.qubits < 1 ||
    r.qubits > 128 ||
    !Number.isSafeInteger(r.scale) ||
    r.scale < 0 ||
    r.scale > r.qubits ||
    !Number.isSafeInteger(r.maxSyndromeStates) ||
    r.maxSyndromeStates < 1 ||
    r.maxSyndromeStates > 200000 ||
    !Number.isSafeInteger(r.maxTransitions) ||
    r.maxTransitions < 1 ||
    r.maxTransitions > 2_000_000
  )
    throw new RangeError('Invalid confinement replay request');
  if (p.status !== 'certified-finite')
    return { status: 'claimed-proof-withheld' as const, scope, certificate: null };
  const c = p.certificate,
    n = r.qubits,
    m = r.xChecks.length + r.zChecks.length;
  if (
    m < 1 ||
    m > 128 ||
    [...r.xChecks, ...r.zChecks].some(
      (x) => typeof x !== 'string' || x.length !== n || !/^[01]+$/.test(x) || !x.includes('1'),
    )
  )
    throw new RangeError('Invalid original CSS check rows');
  for (const x of r.xChecks)
    for (const z of r.zChecks) {
      let parity = 0;
      for (let i = 0; i < n; i++) if (x[i] === '1' && z[i] === '1') parity ^= 1;
      if (parity !== 0) throw new RangeError('Noncommuting original CSS check rows');
    }
  const mismatch = (reason: string) => ({
    status: 'proof-mismatch' as const,
    scope,
    reason,
    certificate: null,
  });
  const digest = createHash('sha256')
    .update(JSON.stringify([n, r.xChecks, r.zChecks]))
    .digest('hex');
  if (
    c.modelDigest !== digest ||
    c.qubits !== n ||
    c.checks !== m ||
    c.scale !== r.scale ||
    c.population.length !== c.syndromeStates ||
    c.population.length > r.maxSyndromeStates
  )
    return mismatch('original code or bounded syndrome population');
  const single = Array.from({ length: n }, (_, i) => {
    let x = 0n,
      z = 0n;
    for (const [j, row] of r.xChecks.entries()) if (row[i] === '1') z |= 1n << BigInt(j);
    for (const [j, row] of r.zChecks.entries())
      if (row[i] === '1') x |= 1n << BigInt(j + r.xChecks.length);
    return { x, z };
  });
  const generators = [
      ...new Set(single.flatMap((v) => [v.x, v.z, v.x ^ v.z]).filter((x) => x !== 0n)),
    ],
    labels = new Map<bigint, number>();
  const parse = (x: string) =>
    typeof x === 'string' && x.length <= Math.ceil(m / 4) && /^(0|[1-9a-f][0-9a-f]*)$/.test(x)
      ? BigInt('0x' + x)
      : null;
  let numerator = 0,
    denominator = 1;
  for (const row of c.population) {
    const s = parse(row.syndrome),
      d = row.reducedWeight;
    if (
      s === null ||
      s >= 1n << BigInt(m) ||
      labels.has(s) ||
      !Number.isSafeInteger(d) ||
      d < 0 ||
      d > r.scale ||
      (s === 0n) !== (d === 0)
    )
      return mismatch('invalid or duplicate syndrome distance label');
    labels.set(s, d);
    if (d > 0) {
      const w = count(s);
      if (d * denominator > numerator * w) {
        numerator = d;
        denominator = w;
      }
    }
  }
  if (labels.get(0n) !== 0) return mismatch('missing syndrome root');
  let work = 0,
    producerTransitions = 0;
  for (const [s, d] of labels) {
    let hasPredecessor = d === 0;
    for (const a of generators) {
      if (work === maxReplayWork)
        return { status: 'label-replay-work-exhausted' as const, scope, certificate: null };
      work++;
      const neighbor = labels.get(s ^ a);
      if (d < r.scale) {
        producerTransitions++;
        if (neighbor === undefined || neighbor > d + 1)
          return mismatch('incomplete distance-radius neighbor closure');
      }
      if (neighbor === d - 1) hasPredecessor = true;
    }
    if (!hasPredecessor) return mismatch('distance label lacks descending predecessor');
  }
  if (
    c.transitions !== producerTransitions ||
    producerTransitions > r.maxTransitions ||
    c.maxCheckWeight !==
      Math.max(
        ...[...r.xChecks, ...r.zChecks].map((x) => Array.from(x).filter((y) => y === '1').length),
      ) ||
    c.maxSiteCheckDegree !== Math.max(...single.map((x) => count(x.x) + count(x.z)))
  )
    return mismatch('false degree or transition resource summary');
  const gcd = (a: number, b: number) => {
      while (b !== 0) {
        const t = a % b;
        a = b;
        b = t;
      }
      return a;
    },
    div = gcd(numerator, denominator);
  if (
    c.kappaNumerator !== String(numerator / div) ||
    c.kappaDenominator !== String(denominator / div) ||
    typeof c.witnessPauli !== 'string' ||
    c.witnessPauli.length !== n ||
    !/^[IXYZ]+$/.test(c.witnessPauli)
  )
    return mismatch('false confinement coefficient or malformed Pauli witness');
  let syndrome = 0n,
    weight = 0;
  for (const [i, e] of Array.from(c.witnessPauli).entries())
    if (e !== 'I') {
      weight++;
      if (e === 'X' || e === 'Y') syndrome ^= single[i]!.x;
      if (e === 'Z' || e === 'Y') syndrome ^= single[i]!.z;
    }
  if (
    c.witnessSyndrome !== syndrome.toString(16) ||
    c.witnessReducedWeight !== weight ||
    c.witnessSyndromeWeight !== count(syndrome) ||
    labels.get(syndrome) !== weight ||
    (numerator > 0 && weight === 0) ||
    weight * denominator !== numerator * count(syndrome)
  )
    return mismatch('false minimum-weight confinement witness');
  return {
    status: 'verified-finite' as const,
    scope,
    certificate: {
      modelDigest: digest,
      scale: r.scale,
      syndromeStates: labels.size,
      kappaNumerator: c.kappaNumerator,
      kappaDenominator: c.kappaDenominator,
      replayWork: work,
      familyThresholdClaimAllowed: false as const,
    },
  };
}
