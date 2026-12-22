import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  improveJobShopSchedule,
  propagateJobShopWindows,
  validateJobShopSchedule,
  type JobShopOperation,
  type JobShopStartWindow,
} from '../src/index.js';

const operations: readonly JobShopOperation[] = [
  { id: 'end', resource: 'b', duration: 2, after: ['one', 'two', 'one'] },
  { id: 'one', resource: 'a', duration: 3 },
  { id: 'two', resource: 'a', duration: 1 },
];

describe('job-shop windows', () => {
  it('propagates fan-in constraints without depending on input order', () => {
    const result = propagateJobShopWindows(operations, 6);
    assert.equal(result.status, 'not-ruled-out');
    if (result.status !== 'not-ruled-out') return;
    assert.equal(result.lowerBound, 5);
    assert.deepEqual(result.windows.get('one'), { earliest: 0, latest: 1 });
    assert.deepEqual(result.windows.get('two'), { earliest: 0, latest: 3 });
    assert.deepEqual(result.windows.get('end'), { earliest: 3, latest: 4 });
    assert.equal(result.timeIndexedVariables, 8);
  });

  it('uses both critical-path and unary-resource bounds', () => {
    assert.deepEqual(propagateJobShopWindows(operations, 4), {
      status: 'infeasible',
      lowerBound: 5,
    });
    assert.deepEqual(
      propagateJobShopWindows(
        [
          { id: 'x', resource: 'r', duration: 3 },
          { id: 'y', resource: 'r', duration: 3 },
        ],
        5,
      ),
      { status: 'infeasible', lowerBound: 6 },
    );
  });

  it('lets only a complete precedence- and resource-feasible witness tighten the upper bound', () => {
    const starts = (one: number, two: number, end: number) =>
      new Map([
        ['one', one],
        ['two', two],
        ['end', end],
      ]);
    assert.equal(validateJobShopSchedule(operations, starts(0, 3, 4), 6), 6);
    assert.equal(validateJobShopSchedule(operations, starts(0, 2, 4), 6), null);
    assert.equal(validateJobShopSchedule(operations, starts(0, 3, 3), 6), null);
    assert.equal(validateJobShopSchedule(operations, starts(0, 3, 4), 5), null);
    assert.equal(validateJobShopSchedule(operations, new Map([['one', 0]]), 6), null);
    assert.equal(validateJobShopSchedule(operations, starts(0, 3, 3.5), 6), null);
  });

  it('never prunes an actually feasible start on a small enumerated instance', () => {
    const result = propagateJobShopWindows(operations, 7);
    assert.equal(result.status, 'not-ruled-out');
    if (result.status !== 'not-ruled-out') return;
    let count = 0;
    for (let a = 0; a <= 7; a += 1) {
      for (let b = 0; b <= 7; b += 1) {
        for (let c = 0; c <= 7; c += 1) {
          const starts = new Map([
            ['one', a],
            ['two', b],
            ['end', c],
          ]);
          if (validateJobShopSchedule(operations, starts, 7) === null) continue;
          count += 1;
          for (const [id, start] of starts) {
            const { earliest, latest }: JobShopStartWindow = result.windows.get(id)!;
            assert.ok(start >= earliest && start <= latest);
          }
        }
      }
    }
    assert.ok(count > 0);
  });

  it('rejects malformed instances and accepts an empty shop', () => {
    assert.throws(
      () => propagateJobShopWindows([{ ...operations[0]!, after: ['end'] }], 6),
      /Cyclic/,
    );
    assert.throws(() => propagateJobShopWindows([operations[0]!], 6), /Unknown/);
    assert.throws(() => propagateJobShopWindows([operations[1]!, operations[1]!], 6), /unique/);
    assert.throws(() => propagateJobShopWindows(operations, -1), /horizon/);
    assert.equal(validateJobShopSchedule([], new Map(), 0), 0);
  });
});

it('decreases horizons after each accepted witness without certifying a solver miss', () => {
  const seed = new Map([
    ['one', 0],
    ['two', 4],
    ['end', 6],
  ]);
  const horizons: number[] = [];
  const result = improveJobShopSchedule(
    operations,
    seed,
    (horizon, windows) => {
      horizons.push(horizon);
      assert.equal(windows.get('end')?.latest, horizon - 2);
      return horizon === 7
        ? new Map([
            ['one', 0],
            ['two', 3],
            ['end', 4],
          ])
        : null;
    },
    3,
  );
  assert.deepEqual(horizons, [7, 5]);
  assert.equal(result.makespan, 6);
  assert.equal(result.lowerBound, 5);
  assert.equal(result.stop, 'no-witness');
});

it('keeps the incumbent on invalid output and certifies optimality at a proven bound', () => {
  const seed = new Map([
    ['one', 0],
    ['two', 4],
    ['end', 6],
  ]);
  const invalid = improveJobShopSchedule(operations, seed, () => seed, 2);
  assert.equal(invalid.stop, 'invalid-witness');
  assert.equal(invalid.makespan, 8);
  const independent = operations.filter(({ id }) => id !== 'end');
  const optimal = improveJobShopSchedule(
    independent,
    new Map([
      ['one', 0],
      ['two', 5],
    ]),
    () =>
      new Map([
        ['one', 0],
        ['two', 3],
      ]),
    2,
  );
  assert.equal(optimal.stop, 'optimal');
  assert.equal(optimal.makespan, 4);
});
