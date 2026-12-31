import { createHash } from 'node:crypto';
import {
  boundedCatalystCyclotomic,
  type CatalystCyclotomic,
} from './bounded-catalyst-cyclotomic.js';
import {
  compileFiniteQsmDynamicHomeTrace,
  type FiniteQsmDynamicHomeTraceRequest,
  type QsmDynamicHomeEvent,
} from './finite-qsm-dynamic-home-trace.js';
import { verifyFiniteQsmDynamicHomeTrace } from './finite-qsm-dynamic-home-trace-replay.js';
export interface ExactSmallQsmDynamicTraceSemanticsRequest {
  readonly trace: FiniteQsmDynamicHomeTraceRequest;
  readonly maximumLiveAuxiliaries: number;
  readonly maxRationalBits: number;
  readonly maximumSemanticWork: number;
}
type IdealGate = {
  gate: 'h' | 'x' | 'y' | 'z' | 's' | 'sdg' | 't' | 'tdg' | 'cx' | 'cz' | 'swap';
  qubits: number[];
};
const gates = new Set(['h', 'x', 'y', 'z', 's', 'sdg', 't', 'tdg', 'cx', 'cz', 'swap']);
/** Bounded exact ideal logical/isometric semantics of a declared QSM
 * trace. Cat representation creation is ideal CNOT onto a clean slot,
 * retirement inverse CNOT, teledata is relabeling of the one data wire.
 * No physical Bell measurement protocol or calibrated error is modeled. */
export function certifyExactSmallQsmDynamicTraceSemantics(
  input: ExactSmallQsmDynamicTraceSemanticsRequest,
) {
  const r = structuredClone(input),
    scope =
      'finite-exact-ideal-fixed-gate-QSM-dynamic-trace-data-unitary-and-clean-auxiliary-return' as const,
    safe = (x: number, min: number, max: number) => Number.isSafeInteger(x) && x >= min && x <= max,
    n = r.trace.access.objectIds.length;
  if (
    !safe(n, 1, 4) ||
    !safe(r.maximumLiveAuxiliaries, 0, 4) ||
    !safe(r.maximumSemanticWork, 1, 10000000) ||
    r.trace.access.operations.some((x) => !gates.has(x.gate))
  )
    return {
      status: 'exact-QSM-trace-unsupported-width-or-gate-family-withheld' as const,
      scope,
      certificate: null,
    };
  const trace = compileFiniteQsmDynamicHomeTrace(r.trace),
    traceReplay = verifyFiniteQsmDynamicHomeTrace(r.trace, trace);
  if (!trace.certificate || !traceReplay.certificate)
    return {
      status: 'exact-QSM-trace-original-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const ops = new Map(r.trace.access.operations.map((x) => [x.id, x])),
    dataIndex = new Map(r.trace.access.objectIds.map((x, i) => [x, i])),
    home = new Map(r.trace.initialObjectHomes.map((x) => [x.objectId, x.siteId])),
    live = new Map<string, number>(),
    key = (objectId: string, siteId: string) => JSON.stringify([objectId, siteId]),
    program: IdealGate[] = [],
    original: IdealGate[] = r.trace.access.operations.map((x) => ({
      gate: x.gate as IdealGate['gate'],
      qubits: x.operands.map((q) => dataIndex.get(q)!),
    }));
  let maxLive = 0;
  const event = (e: QsmDynamicHomeEvent) => {
    if (e.action === 'move') {
      home.set(e.objectId, e.destinationSiteId);
      return true;
    }
    const x = e.auxiliary,
      k = key(x.objectId, x.destinationSiteId);
    if (e.action === 'create') {
      const occupied = new Set(live.values());
      let slot = -1;
      for (let i = 0; i < r.maximumLiveAuxiliaries; i++)
        if (!occupied.has(n + i)) {
          slot = n + i;
          break;
        }
      if (slot < 0) return false;
      live.set(k, slot);
      program.push({ gate: 'cx', qubits: [dataIndex.get(x.objectId)!, slot] });
      maxLive = Math.max(maxLive, live.size);
    } else {
      const slot = live.get(k)!;
      program.push({ gate: 'cx', qubits: [dataIndex.get(x.objectId)!, slot] });
      live.delete(k);
    }
    return true;
  };
  for (const s of trace.certificate.trace) {
    for (const e of s.eventsBefore)
      if (!event(e))
        return {
          status: 'exact-QSM-trace-live-auxiliary-cap-withheld' as const,
          scope,
          certificate: null,
        };
    const op = ops.get(s.operationId)!;
    program.push({
      gate: op.gate as IdealGate['gate'],
      qubits: op.operands.map((q) =>
        home.get(q) === s.executionSiteId
          ? dataIndex.get(q)!
          : live.get(key(q, s.executionSiteId))!,
      ),
    });
  }
  for (const e of trace.certificate.finalRetirements)
    if (!event(e))
      return {
        status: 'exact-QSM-trace-live-auxiliary-cap-withheld' as const,
        scope,
        certificate: null,
      };
  if (live.size !== 0) throw new Error('Original verified QSM trace leaked ideal slot');
  const dim = 2 ** (n + maxLive),
    logical = 2 ** n,
    work = logical * (dim * (program.length + 1) + logical * (original.length + 1));
  if (work > r.maximumSemanticWork)
    return {
      status: 'exact-QSM-trace-semantic-work-withheld' as const,
      scope,
      certificate: null,
    };
  const a = boundedCatalystCyclotomic(r.maxRationalBits);
  const run = (ops: IdealGate[], width: number, basis: number) => {
    let state = Array<CatalystCyclotomic>(2 ** width).fill(a.zero);
    state[basis] = a.one;
    for (const g of ops) {
      const out = Array<CatalystCyclotomic>(state.length).fill(a.zero),
        bit = 1 << g.qubits[0]!,
        b = 1 << (g.qubits[1] ?? 0);
      if (g.gate === 'h') {
        for (let i = 0; i < state.length; i++)
          if ((i & bit) === 0) {
            out[i] = a.mul(a.h, a.add(state[i]!, state[i | bit]!));
            out[i | bit] = a.mul(a.h, a.add(state[i]!, a.neg(state[i | bit]!)));
          }
      } else
        for (let i = 0; i < state.length; i++) {
          const set = (i & bit) !== 0;
          switch (g.gate) {
            case 'x':
              out[i ^ bit] = state[i]!;
              break;
            case 'y':
              out[i ^ bit] = a.mul(set ? a.neg(a.imag) : a.imag, state[i]!);
              break;
            case 'z':
              out[i] = set ? a.neg(state[i]!) : state[i]!;
              break;
            case 's':
              out[i] = set ? a.mul(a.imag, state[i]!) : state[i]!;
              break;
            case 'sdg':
              out[i] = set ? a.mul(a.neg(a.imag), state[i]!) : state[i]!;
              break;
            case 't':
              out[i] = set ? a.mul(a.t, state[i]!) : state[i]!;
              break;
            case 'tdg':
              out[i] = set ? a.mul(a.conj(a.t), state[i]!) : state[i]!;
              break;
            case 'cx':
              out[set ? i ^ b : i] = state[i]!;
              break;
            case 'cz':
              out[i] = set && (i & b) !== 0 ? a.neg(state[i]!) : state[i]!;
              break;
            case 'swap':
              out[set !== ((i & b) !== 0) ? i ^ bit ^ b : i] = state[i]!;
              break;
          }
        }
      state = out;
    }
    return state;
  };
  for (let basis = 0; basis < logical; basis++) {
    const ref = run(original, n, basis),
      actual = run(program, n + maxLive, basis);
    if (actual.some((x, i) => !a.eq(x, i < logical ? ref[i]! : a.zero)))
      return {
        status: 'exact-QSM-trace-logical-action-or-auxiliary-return-not-established' as const,
        scope,
        certificate: null,
      };
  }
  const certificate = {
    trace,
    traceReplay,
    originalIdealGateCount: original.length,
    expandedIdealGateCount: program.length,
    dataQubits: n,
    peakLiveAuxiliaryQubits: maxLive,
    verifiedBasisInputs: logical,
    requiredSemanticWork: work,
    exactIdealDataActionAndCleanAuxiliaryReturn: true as const,
    physicalTeleportationProtocolEstablished: false as const,
    physicalNoiseOrHardwareExecuted: false as const,
  };
  return {
    status: 'certified-exact-small-QSM-dynamic-trace-semantics' as const,
    scope,
    certificate: {
      ...certificate,
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([r, certificate]))
        .digest('hex'),
    },
  };
}
