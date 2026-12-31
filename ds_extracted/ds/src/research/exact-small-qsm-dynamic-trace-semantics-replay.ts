import { createHash } from 'node:crypto';
import type {
  ExactSmallQsmDynamicTraceSemanticsRequest,
  certifyExactSmallQsmDynamicTraceSemantics,
} from './exact-small-qsm-dynamic-trace-semantics.js';
import type { QsmDynamicHomeEvent } from './finite-qsm-dynamic-home-trace.js';
import { verifyFiniteQsmDynamicHomeTrace } from './finite-qsm-dynamic-home-trace-replay.js';

type Result = ReturnType<typeof certifyExactSmallQsmDynamicTraceSemantics>;
type Coeff = readonly [bigint, bigint, bigint, bigint];
type Gate = { kind: string; bits: readonly number[] };
const zero: Coeff = [0n, 0n, 0n, 0n];
const one: Coeff = [1n, 0n, 0n, 0n];
const add = (x: Coeff, y: Coeff): Coeff => [x[0] + y[0], x[1] + y[1], x[2] + y[2], x[3] + y[3]];
const neg = (x: Coeff): Coeff => [-x[0], -x[1], -x[2], -x[3]];
const isZero = (x: Coeff) => x.every((k) => k === 0n);
function rotate(x: Coeff, e: number): Coeff {
  let y = x;
  for (let k = 0; k < ((e % 8) + 8) % 8; k++) y = [-y[3], y[0], y[1], y[2]];
  return y;
}
/** Independent sparse path sum in Z[zeta8]/(zeta8^4+1), tracked with
 * an overall power-of-two denominator. No producer field arithmetic. */
export function verifyExactSmallQsmDynamicTraceSemantics(
  r: ExactSmallQsmDynamicTraceSemanticsRequest,
  p: Result,
) {
  const fail = (reason: string) => ({
    status: 'proof-mismatch' as const,
    reason,
    certificate: null,
  });
  const c = p.certificate;
  if (!c) return { status: 'producer-withheld' as const, certificate: null };
  try {
    const n = r.trace.access.objectIds.length,
      supported = new Set(['h', 'x', 'y', 'z', 's', 'sdg', 't', 'tdg', 'cx', 'cz', 'swap']);
    if (
      !Object.is(p.status, 'certified-exact-small-QSM-dynamic-trace-semantics') ||
      !Object.is(
        p.scope,
        'finite-exact-ideal-fixed-gate-QSM-dynamic-trace-data-unitary-and-clean-auxiliary-return',
      ) ||
      !Number.isSafeInteger(n) ||
      n < 1 ||
      n > 4 ||
      !Number.isSafeInteger(r.maximumLiveAuxiliaries) ||
      r.maximumLiveAuxiliaries < 0 ||
      r.maximumLiveAuxiliaries > 4 ||
      !Number.isSafeInteger(r.maximumSemanticWork) ||
      r.maximumSemanticWork < 1 ||
      r.maximumSemanticWork > 10000000 ||
      !Number.isSafeInteger(r.maxRationalBits) ||
      r.maxRationalBits < 1 ||
      r.maxRationalBits > 4096 ||
      r.trace.access.operations.some((x) => !supported.has(x.gate))
    )
      return fail('unsupported input or status');
    const check = verifyFiniteQsmDynamicHomeTrace(r.trace, c.trace);
    if (
      Object.is(c.trace.certificate, null) ||
      !check.certificate ||
      JSON.stringify(check) !== JSON.stringify(c.traceReplay)
    )
      return fail('invalid original trace replay');
    const objects = r.trace.access.objectIds,
      homes = new Map(r.trace.initialObjectHomes.map((x) => [x.objectId, x.siteId])),
      rows = new Map(r.trace.access.operations.map((x) => [x.id, x]));
    const slots: Array<{ object: string; site: string } | null> = Array<null>(
      r.maximumLiveAuxiliaries,
    ).fill(null);
    const original: Gate[] = r.trace.access.operations.map((x) => ({
        kind: x.gate,
        bits: x.operands.map((q) => objects.indexOf(q)),
      })),
      expanded: Gate[] = [];
    let peak = 0;
    const apply = (e: QsmDynamicHomeEvent) => {
      if (e.action === 'move') {
        homes.set(e.objectId, e.destinationSiteId);
        return;
      }
      const q = e.auxiliary.objectId,
        site = e.auxiliary.destinationSiteId;
      const slot =
        e.action === 'create'
          ? slots.indexOf(null)
          : slots.findIndex((x) => x?.object === q && x.site === site);
      if (slot < 0) throw new Error('auxiliary slot unavailable');
      slots[slot] = e.action === 'create' ? { object: q, site } : null;
      expanded.push({ kind: 'cx', bits: [objects.indexOf(q), n + slot] });
      peak = Math.max(peak, slots.filter((x) => x !== null).length);
    };
    for (const row of c.trace.certificate.trace) {
      row.eventsBefore.forEach(apply);
      const g = rows.get(row.operationId)!;
      expanded.push({
        kind: g.gate,
        bits: g.operands.map((q) =>
          homes.get(q) === row.executionSiteId
            ? objects.indexOf(q)
            : n + slots.findIndex((x) => x?.object === q && x.site === row.executionSiteId),
        ),
      });
    }
    c.trace.certificate.finalRetirements.forEach(apply);
    if (slots.some((x) => x !== null)) return fail('live auxiliaries after retirement');
    const d = 2 ** n,
      D = 2 ** (n + peak),
      work = d * (D * (expanded.length + 1) + d * (original.length + 1));
    if (
      work > r.maximumSemanticWork ||
      c.requiredSemanticWork !== work ||
      c.dataQubits !== n ||
      c.verifiedBasisInputs !== d ||
      c.peakLiveAuxiliaryQubits !== peak ||
      c.originalIdealGateCount !== original.length ||
      c.expandedIdealGateCount !== expanded.length ||
      !Object.is(c.exactIdealDataActionAndCleanAuxiliaryReturn, true) ||
      !Object.is(c.physicalTeleportationProtocolEstablished, false) ||
      !Object.is(c.physicalNoiseOrHardwareExecuted, false)
    )
      return fail('scope or resource mismatch');
    const run = (gs: Gate[], basis: number, width: number) => {
      let paths = new Map<number, Coeff>([[basis, one]]),
        den = 0;
      for (const g of gs) {
        const nxt = new Map<number, Coeff>();
        const [u, v] = g.bits;
        if (u === undefined || u < 0 || u >= width || (v !== undefined && (v < 0 || v >= width)))
          throw new RangeError('wire outside allocated slots');
        const push = (i: number, a: Coeff) => {
          const z = add(nxt.get(i) ?? zero, a);
          if (isZero(z)) nxt.delete(i);
          else nxt.set(i, z);
        };
        for (const [i, a] of paths) {
          const k = (i >> u) & 1,
            flip = i ^ (1 << u),
            l = v === undefined ? 0 : (i >> v) & 1;
          switch (g.kind) {
            case 'h': {
              const w = add(rotate(a, 1), neg(rotate(a, 3)));
              push(i & ~(1 << u), w);
              push(i | (1 << u), k ? neg(w) : w);
              break;
            }
            case 'x':
              push(flip, a);
              break;
            case 'y':
              push(flip, rotate(a, k ? 6 : 2));
              break;
            case 'z':
              push(i, k ? neg(a) : a);
              break;
            case 's':
              push(i, rotate(a, 2 * k));
              break;
            case 'sdg':
              push(i, rotate(a, 6 * k));
              break;
            case 't':
              push(i, rotate(a, k));
              break;
            case 'tdg':
              push(i, rotate(a, 7 * k));
              break;
            case 'cx':
              push(k ? i ^ (1 << v!) : i, a);
              break;
            case 'cz':
              push(i, k && l ? neg(a) : a);
              break;
            case 'swap':
              push(k === l ? i : i ^ (1 << u) ^ (1 << v!), a);
              break;
            default:
              throw new Error('unsupported gate');
          }
        }
        if (g.kind === 'h') den++;
        paths = nxt;
      }
      return { paths, den };
    };
    for (let b = 0; b < d; b++) {
      const x = run(original, b, n),
        y = run(expanded, b, n + peak),
        m = Math.max(x.den, y.den),
        xs = 1n << BigInt(m - x.den),
        ys = 1n << BigInt(m - y.den);
      for (let j = 0; j < D; j++) {
        const a = x.paths.get(j) ?? zero,
          b = y.paths.get(j) ?? zero;
        if (a.some((v, i) => v * xs !== b[i]! * ys))
          return fail('independent ideal amplitude or clean-slot mismatch');
      }
    }
    const { artifactDigest, ...payload } = c;
    if (
      createHash('sha256')
        .update(JSON.stringify([r, payload]))
        .digest('hex') !== artifactDigest
    )
      return fail('artifact digest mismatch');
    return {
      status: 'verified-exact-small-QSM-dynamic-trace-semantics' as const,
      certificate: {
        verifiedBasisInputs: d,
        independentCyclotomicIntegerPathSum: true as const,
        artifactDigest,
      },
    };
  } catch (e) {
    return fail(e instanceof Error ? e.message : 'invalid trace');
  }
}
