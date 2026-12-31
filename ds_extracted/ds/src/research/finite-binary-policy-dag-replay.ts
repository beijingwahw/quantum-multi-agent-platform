import { createHash } from 'node:crypto';
import type {
  FiniteBinaryPolicyDagRequest,
  FiniteBinaryPolicyDagNode,
  compileFiniteBinaryPolicyDag,
} from './finite-binary-policy-dag.js';
export type FiniteBinaryPolicyDagReport = ReturnType<typeof compileFiniteBinaryPolicyDag>;
/** Check every original record plus exact symbolic path multiplicities
 * for all possible input words. Extra accepted unknown patterns are
 * impossible when per-action population exactly matches original records. */
export function verifyFiniteBinaryPolicyDag(
  input: FiniteBinaryPolicyDagRequest,
  claimed: FiniteBinaryPolicyDagReport,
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
    const bits = r.inputBitCount,
      safe = (x: number, min: number, max: number) =>
        Number.isSafeInteger(x) && x >= min && x <= max;
    if (
      !safe(bits, 1, 1024) ||
      !safe(r.entries.length, 0, 100000) ||
      !safe(r.maximumNodes, 1, 100000) ||
      !safe(r.maximumWork, 1, 100000000) ||
      new Set(r.entries.map((x) => x.record)).size !== r.entries.length ||
      r.entries.some(
        (x) =>
          typeof x.record !== 'string' ||
          x.record.length !== bits ||
          !/^[01]+$/.test(x.record) ||
          typeof x.action !== 'string' ||
          !x.action.length ||
          x.action.length > 4096,
      )
    )
      return mismatch('Original finite binary policy manifest invalid');
    const sortLevels = Math.ceil(Math.log2(r.entries.length + 1)),
      maxActionLength = r.entries.reduce((m, x) => Math.max(m, x.action.length), 0),
      work =
        BigInt(r.entries.length) *
          BigInt(bits * (2 * sortLevels + 8) + maxActionLength * (sortLevels + 2) + 20) +
        BigInt(Math.min(r.maximumNodes, 1 + r.entries.length * (bits + 1))) * 4n,
      nodes = c.nodes;
    if (
      work > BigInt(r.maximumWork) ||
      !safe(nodes.length, 1, r.maximumNodes) ||
      !safe(c.root, 0, nodes.length - 1)
    )
      return mismatch('Original DAG node/work cap exceeded');
    const terminals = new Map<string | null, number>(),
      branches = new Set<string>(),
      depths = Array<number>(nodes.length).fill(0);
    for (const [i, node] of nodes.entries()) {
      if (node.id !== i) return mismatch('Original DAG node identity/order differs');
      if (node.kind === 'terminal') {
        if (
          (node.action !== null &&
            (typeof node.action !== 'string' ||
              !node.action.length ||
              node.action.length > 4096)) ||
          terminals.has(node.action)
        )
          return mismatch('Duplicate or invalid policy terminal');
        terminals.set(node.action, i);
        continue;
      }
      if (
        !Object.is(node.kind, 'branch') ||
        !safe(node.bitIndex, 0, bits - 1) ||
        !safe(node.zero, 0, i - 1) ||
        !safe(node.one, 0, i - 1) ||
        node.zero === node.one
      )
        return mismatch('Original DAG branch is invalid or unreduced');
      for (const child of [nodes[node.zero]!, nodes[node.one]!])
        if (child.kind === 'branch' && child.bitIndex <= node.bitIndex)
          return mismatch('DAG variable order not strictly increasing');
      const key = JSON.stringify([node.bitIndex, node.zero, node.one]);
      if (branches.has(key)) return mismatch('Duplicate unreduced DAG branch');
      branches.add(key);
      depths[i] = 1 + Math.max(depths[node.zero]!, depths[node.one]!);
    }
    const expectedActionCounts = new Map<string, number>();
    for (const row of r.entries)
      expectedActionCounts.set(row.action, (expectedActionCounts.get(row.action) ?? 0) + 1);
    if (
      !terminals.has(null) ||
      terminals.size !== expectedActionCounts.size + 1 ||
      [...expectedActionCounts.keys()].some((x) => !terminals.has(x))
    )
      return mismatch('Original exact policy terminal population differs');
    const lookup = (record: string) => {
      let at = c.root,
        tests = 0;
      for (;;) {
        const node = nodes[at]!;
        if (node.kind === 'terminal') return { action: node.action, tests };
        tests++;
        at = record[node.bitIndex] === '0' ? node.zero : node.one;
      }
    };
    for (const row of r.entries) {
      const result = lookup(row.record);
      if (result.action !== row.action) return mismatch('Original policy record action differs');
    }
    const pow = (e: number) => 1n << BigInt(e),
      multiplicities = Array<bigint>(nodes.length).fill(0n),
      root = nodes[c.root]!;
    multiplicities[c.root] = pow(root.kind === 'terminal' ? bits : root.bitIndex);
    for (let i = nodes.length - 1; i >= 0; i--) {
      const node = nodes[i]!,
        m = multiplicities[i]!;
      if (node.kind === 'terminal') continue;
      if (m === 0n) return mismatch('Unreachable nonterminal policy DAG branch');
      for (const j of [node.zero, node.one]) {
        const child = nodes[j]!,
          skipped =
            child.kind === 'terminal'
              ? bits - node.bitIndex - 1
              : child.bitIndex - node.bitIndex - 1;
        multiplicities[j] = multiplicities[j]! + m * pow(skipped);
      }
    }
    const unknown = pow(bits) - BigInt(r.entries.length);
    if (multiplicities[terminals.get(null)!] !== unknown)
      return mismatch('Original unknown input-word population differs');
    for (const [action, count] of expectedActionCounts)
      if (multiplicities[terminals.get(action)!] !== BigInt(count))
        return mismatch('Original exact policy action population differs');
    const sorted = r.entries.map((x) => x.record).sort();
    let unshared = sorted.length ? bits : 0;
    for (let i = 1; i < sorted.length; i++) {
      const a = sorted[i - 1]!,
        b = sorted[i]!;
      let lcp = 0;
      while (lcp < bits && a[lcp] === b[lcp]) lcp++;
      unshared += bits - 1 - lcp;
    }
    const expected = {
        root: c.root,
        nodes,
        knownRecords: r.entries.length,
        unknownRecords: String(unknown),
        actionCounts: [...expectedActionCounts.entries()]
          .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
          .map(([action, count]) => ({ action, records: String(count) })),
        unsharedBranchCount: unshared,
        reducedBranchCount: branches.size,
        maximumBitTests: depths[c.root]!,
        requiredWork: String(work),
        fixedBitOrderReducedEstablished: true as const,
        globalVariableOrderOptimumEstablished: false as const,
      },
      digest = createHash('sha256')
        .update(JSON.stringify([r, expected]))
        .digest('hex');
    if (
      !Object.is(p.status, 'compiled-finite-binary-policy-DAG') ||
      !Object.is(p.scope, 'finite-fixed-bit-order-reduced-sparse-policy-decision-DAG') ||
      JSON.stringify(c) !== JSON.stringify({ ...expected, artifactDigest: digest })
    )
      return mismatch('Original complete policy DAG function, reduction or work proof differs');
    return {
      status: 'verified-finite-binary-policy-DAG' as const,
      certificate: {
        artifactDigest: digest,
        root: c.root,
        nodes,
        knownRecords: r.entries.length,
        unknownRecords: String(unknown),
        maximumBitTests: depths[c.root]!,
        reducedBranchCount: branches.size,
        fixedBitOrderReducedEstablished: true as const,
        globalVariableOrderOptimumEstablished: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
/** Resolve a concrete bit record only after semantic verification. */
export function resolveVerifiedFiniteBinaryPolicyRecord(
  input: FiniteBinaryPolicyDagRequest,
  claimed: FiniteBinaryPolicyDagReport,
  record: string,
) {
  if (
    typeof record !== 'string' ||
    record.length !== input.inputBitCount ||
    !/^[01]+$/.test(record)
  )
    throw new RangeError('Invalid original policy input record');
  const v = verifyFiniteBinaryPolicyDag(input, claimed);
  if (!v.certificate)
    return { status: 'unverified-finite-binary-policy-DAG' as const, action: null, bitTests: null };
  const nodes: readonly FiniteBinaryPolicyDagNode[] = v.certificate.nodes;
  let i = v.certificate.root,
    bitTests = 0;
  for (;;) {
    const node = nodes[i]!;
    if (node.kind === 'terminal')
      return {
        status:
          node.action === null
            ? ('unknown-record-withheld' as const)
            : ('verified-known-policy-record' as const),
        action: node.action,
        bitTests,
      };
    bitTests++;
    i = record[node.bitIndex] === '0' ? node.zero : node.one;
  }
}
