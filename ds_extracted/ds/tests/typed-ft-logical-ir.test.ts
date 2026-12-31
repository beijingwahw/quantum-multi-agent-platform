import assert from 'node:assert/strict';
import test from 'node:test';
import {
  verifyTypedFtLogicalIr as verify,
  type FtLogicalCodeType,
  type TypedFtLogicalOperation,
} from '../src/research/typed-ft-logical-ir.js';
const steane: FtLogicalCodeType = {
  id: 'steane3',
  family: 'steane',
  distance: 3,
  physicalBlockQubits: 7,
  syndromeBits: 6,
  temporarySyndromeQubits: 3,
  allowedCliffords: ['h', 'x', 'z', 's', 'cx', 'cz'],
};
const surface: FtLogicalCodeType = {
  id: 'surface5',
  family: 'surface',
  distance: 5,
  physicalBlockQubits: 25,
  syndromeBits: 24,
  temporarySyndromeQubits: 24,
  allowedCliffords: ['h', 'x', 'z', 'cx', 'cz'],
};
const t = (id: string, cycle: number, duration = 1) => ({ id, cycle, duration });
const init = (output: string, cycle = 0, codeId = 'steane3'): TypedFtLogicalOperation => ({
  ...t('init-' + output, cycle),
  kind: 'init',
  codeId,
  output,
});
const measure = (input: string, outputBit: string, cycle: number): TypedFtLogicalOperation => ({
  ...t('measure-' + outputBit, cycle),
  kind: 'measure',
  input,
  outputBit,
});
test('typed logical Bell circuit counts physical block lifetimes without counting every SSA version as a new qubit', () => {
  const operations: TypedFtLogicalOperation[] = [
    init('a'),
    init('b'),
    { ...t('h', 1), kind: 'clifford1', gate: 'h', input: 'a', output: 'a1' },
    { ...t('cx', 2), kind: 'clifford2', gate: 'cx', inputs: ['a1', 'b'], outputs: ['a2', 'b2'] },
    measure('a2', 'm0', 3),
    measure('b2', 'm1', 3),
  ];
  const result = verify({ codes: [steane], operations, returnedLogicalValues: [] });
  assert.equal(result.peakPhysicalQubits, 14);
  assert.equal(result.peakLogicalBlocks, 2);
  assert.equal(result.makespan, 4);
  assert.equal(result.logicalGates, 2);
  assert.equal(result.returnedLogicalBlocks, 0);
});
test('syndrome and typed deferred Pauli-frame lifecycle with actual width and temporary workspace', () => {
  const operations: TypedFtLogicalOperation[] = [
    init('q'),
    {
      ...t('extract', 1, 2),
      kind: 'extract-syndrome',
      input: 'q',
      output: 'q1',
      syndrome: 's',
      bits: 6,
    },
    {
      ...t('defer', 3),
      kind: 'defer-correction',
      input: 'q1',
      syndrome: 's',
      output: 'q2',
      frame: 'f',
    },
    { ...t('apply', 4), kind: 'apply-frame', input: 'q2', frame: 'f', output: 'q3' },
    measure('q3', 'm', 5),
  ];
  const result = verify({ codes: [steane], operations, returnedLogicalValues: [] });
  assert.equal(result.peakPhysicalQubits, 10);
  assert.equal(result.syndromeExtractions, 1);
  assert.equal(result.deferredFrames, 1);
  assert.equal(result.physicalCorrections, 1);
  assert.throws(
    () =>
      verify({
        codes: [steane],
        operations: operations.map((op) =>
          op.kind === 'extract-syndrome' ? { ...op, bits: 24 } : op,
        ),
        returnedLogicalValues: [],
      }),
    /syndrome width/,
  );
  const stale: TypedFtLogicalOperation[] = [
    ...operations.slice(0, 3),
    { ...t('illegal', 4), kind: 'clifford1', gate: 'h', input: 'q2', output: 'gone' },
  ];
  assert.throws(
    () => verify({ codes: [steane], operations: stale, returnedLogicalValues: ['gone'] }),
    /unresolved/,
  );
});
test('serial magic preparation and explicit distillation resources can dominate encoded circuit footprint', () => {
  const ops: TypedFtLogicalOperation[] = [init('q')];
  const ids = Array.from({ length: 15 }, (_, i) => 'm' + i);
  for (const id of ids)
    ops.push({
      ...t('prep-' + id, 0),
      kind: 'prepare-magic',
      codeId: 'steane3',
      magic: 'T',
      output: id,
      resourceQubits: 10,
    });
  ops.push(
    {
      ...t('distill', 1, 2),
      kind: 'distill-15-to-1',
      inputs: ids,
      output: 'good',
      outputQubits: 10,
      workspaceQubits: 20,
    },
    { ...t('inject', 3), kind: 'inject-t', input: 'q', magicInput: 'good', output: 'q1' },
    measure('q1', 'bit', 4),
  );
  const result = verify({ codes: [steane], operations: ops, returnedLogicalValues: [] });
  assert.equal(result.peakPhysicalQubits, 177);
  assert.equal(result.peakMagicStates, 15);
  assert.equal(result.magicPrepared, 16);
  assert.equal(result.magicConsumed, 16);
  assert.equal(result.distillations, 1);
  assert.equal(result.makespan, 5);
});
test('verifier rejects ECC mixing, consumed SSA reuse, stale readout, wrong magic, and unconsumed quantum resources', () => {
  const check = (
    operations: TypedFtLogicalOperation[],
    pattern: RegExp,
    returnedLogicalValues: string[] = [],
  ) =>
    assert.throws(
      () => verify({ codes: [steane, surface], operations, returnedLogicalValues }),
      pattern,
    );
  check(
    [
      init('a'),
      init('b', 0, 'surface5'),
      { ...t('mix', 1), kind: 'clifford2', gate: 'cx', inputs: ['a', 'b'], outputs: ['c', 'd'] },
    ],
    /incompatible ECC/,
    ['c', 'd'],
  );
  check(
    [
      init('a'),
      { ...t('h', 1), kind: 'clifford1', gate: 'h', input: 'a', output: 'b' },
      { ...t('z', 2), kind: 'clifford1', gate: 'z', input: 'a', output: 'c' },
    ],
    /consumed SSA/,
  );
  check(
    [
      init('a'),
      init('b'),
      measure('a', 'bit', 2),
      {
        ...t('early', 2),
        kind: 'clifford1',
        gate: 'x',
        input: 'b',
        output: 'c',
        conditionBit: 'bit',
      },
    ],
    /feed-forward/,
  );
  check(
    [
      init('a'),
      {
        ...t('prep', 0),
        kind: 'prepare-magic',
        codeId: 'steane3',
        magic: 'CCZ',
        output: 'm',
        resourceQubits: 3,
      },
      { ...t('t', 1), kind: 'inject-t', input: 'a', magicInput: 'm', output: 'b' },
    ],
    /wrong magic/,
  );
  check([init('a')], /unconsumed/);
  check(
    [
      init('a'),
      init('b'),
      {
        ...t('extract', 1),
        kind: 'extract-syndrome',
        input: 'a',
        output: 'a1',
        syndrome: 's',
        bits: 6,
      },
      { ...t('wrong', 2), kind: 'correct', input: 'b', syndrome: 's', output: 'b1' },
    ],
    /stale or cross-logical/,
  );
});
test('a returned logical value retains one physical block and all quantum resources cannot be aliased', () => {
  const result = verify({ codes: [steane], operations: [init('a')], returnedLogicalValues: ['a'] });
  assert.equal(result.returnedLogicalBlocks, 1);
  assert.equal(result.peakPhysicalQubits, 7);
  assert.throws(
    () =>
      verify({
        codes: [steane],
        operations: [
          init('a'),
          {
            ...t('bad-cx', 1),
            kind: 'clifford2',
            gate: 'cx',
            inputs: ['a', 'a'],
            outputs: ['b', 'c'],
          },
        ],
        returnedLogicalValues: [],
      }),
    /aliased/,
  );
});

test('64 independently enumerated time-slot resource sweeps match typed SSA half-open lifetime peak', () => {
  let seed = 15213;
  const random = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % n;
  };
  for (let trial = 0; trial < 64; trial++) {
    const intervals: Array<{
      start: number;
      end: number;
      physical: number;
      logical: number;
      magic: number;
    }> = [];
    const operations: TypedFtLogicalOperation[] = [];
    for (let i = 0; i < 1 + (trial % 6); i++) {
      const q = 'q' + i,
        m = 'm' + i,
        out = 'o' + i,
        initStart = random(10),
        prepStart = random(10);
      const injectStart = Math.max(initStart + 1, prepStart + 2) + random(4),
        measureStart = injectStart + 1 + random(3),
        resourceQubits = 1 + random(15),
        workspaceQubits = random(10);
      operations.push(
        init(q, initStart),
        {
          ...t('prep-' + i, prepStart, 2),
          kind: 'prepare-magic',
          magic: 'T',
          codeId: 'steane3',
          output: m,
          resourceQubits,
          workspaceQubits,
        },
        {
          ...t('inject-' + i, injectStart),
          kind: 'inject-t',
          input: q,
          magicInput: m,
          output: out,
        },
        measure(out, 'bit' + i, measureStart),
      );
      intervals.push(
        { start: initStart, end: measureStart + 1, physical: 7, logical: 1, magic: 0 },
        { start: prepStart, end: injectStart + 1, physical: resourceQubits, logical: 0, magic: 1 },
        { start: prepStart, end: prepStart + 2, physical: workspaceQubits, logical: 0, magic: 0 },
      );
    }
    const result = verify({ codes: [steane], operations, returnedLogicalValues: [] });
    const census = Array.from({ length: result.makespan }, (_, cycle) =>
      intervals
        .filter((v) => v.start <= cycle && cycle < v.end)
        .reduce(
          (s, v) => ({
            physical: s.physical + v.physical,
            logical: s.logical + v.logical,
            magic: s.magic + v.magic,
          }),
          { physical: 0, logical: 0, magic: 0 },
        ),
    );
    assert.equal(result.peakPhysicalQubits, Math.max(...census.map((v) => v.physical)));
    assert.equal(result.peakLogicalBlocks, Math.max(...census.map((v) => v.logical)));
    assert.equal(result.peakMagicStates, Math.max(...census.map((v) => v.magic)));
  }
});
