import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePairs, pairedSummary, studentTQuantile, PairInputError } from '../src/model.mjs';

const fixture = 'P01,10,8\nP02,12,9\nP03,11,10\nP04,13,9\nP05,9,9\nP06,20,18';
const run = (text, options) => pairedSummary(parsePairs(text), options);
function near(actual, expected, tolerance) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} differs from ${expected} by more than ${tolerance}`);
}
function location(text, row, column) {
  assert.throws(() => parsePairs(text), error => error instanceof PairInputError && error.row === row && error.column === column);
}

test('six synthetic pairs use within-row differences and n−1', () => {
  const s = run(fixture);
  assert.deepEqual(s.differences, [2, 3, 1, 4, 0, 2]);
  assert.equal(s.mean, 2);
  assert.equal(s.df, 5);
  near(s.sd, Math.sqrt(2), 1e-14);
  near(s.se, 1 / Math.sqrt(3), 1e-14);
  const half = 2.570581835636314 / Math.sqrt(3);
  near(s.ci.lower, 2 - half, 2e-10);
  near(s.ci.upper, 2 + half, 2e-10);
  assert.ok(s.ci.lower > 0);
});

test('reversing direction negates the mean and swaps negated endpoints at every level', () => {
  let previous = 0;
  for (const confidence of [0.9, 0.95, 0.99]) {
    const a = run(fixture, { direction: 'ab', confidence });
    const b = run(fixture, { direction: 'ba', confidence });
    a.differences.forEach((d, i) => assert.ok(b.differences[i] === -d));
    assert.equal(b.mean, -a.mean);
    near(b.ci.lower, -a.ci.upper, 1e-14);
    near(b.ci.upper, -a.ci.lower, 1e-14);
    assert.ok(a.margin > previous);
    previous = a.margin;
  }
});

test('mixed differences span zero; df 1 has a wide central interval', () => {
  const mixed = run('T1,2,5\nT2,4,2\nT3,2,1');
  assert.equal(mixed.mean, 0);
  assert.ok(mixed.ci.lower < 0 && mixed.ci.upper > 0);
  const two = run('T1,4,3\nT2,8,5');
  assert.equal(two.df, 1);
  near(two.se, 1, 1e-14);
  near(two.ci.lower, 2 - 12.7062047362, 1e-9);
  near(two.ci.upper, 2 + 12.7062047362, 1e-9);
});

test('one observation and constant differences retain descriptive results', () => {
  const one = run('T1,4,5');
  assert.deepEqual([one.status, one.mean, one.sd, one.se, one.ci], ['single', -1, null, null, null]);
  for (const d of [0, 3, -4]) {
    const s = run(`T1,${d},0\nT2,${d},0\nT3,${d},0`);
    assert.deepEqual([s.status, s.mean, s.sd, s.se, s.critical, s.ci], ['constant', d, 0, 0, null, null]);
  }
});

test('parser preserves order, accepts tabs, signs, exponents and outer blank lines', () => {
  assert.deepEqual(parsePairs('\r\n z-2\t+.5\t-1E-2\r\na_1,2.,+02\rP,0,0\np,0,0\n \n'), [
    { id: 'z-2', a: 0.5, b: -0.01 }, { id: 'a_1', a: 2, b: 2 },
    { id: 'P', a: 0, b: 0 }, { id: 'p', a: 0, b: 0 }
  ]);
  const duplicate = '\nS,1,2\ns,2,3\nS,3,4';
  location(duplicate, 4, 1);
  assert.throws(() => parsePairs(duplicate), /2 行目と重複/);
});

test('malformed input has physical row and column; entire set fails', () => {
  location('T,1,2\n\nU,1,2', 2, 1);
  location('T,1,2\nU', 2, 2);
  location('T,1,2\nU,3', 2, 3);
  location('T,1,2\nU,3,', 2, 3);
  location('T,1,2\nU,,4', 2, 2);
  location('T,1,2\nU,1,2,', 2, 4);
  location('\t1\t2', 1, 1);
  location('名,1,2', 1, 1);
  location('T 1,1,2', 1, 1);
  location(`${'T'.repeat(25)},1,2`, 1, 1);
  for (const value of ['NA', 'Infinity', '-Infinity', 'NaN', '0x10', '1_2', '1 2', '.', '2e', '１']) {
    location(`T,1,2\nU,3,${value}`, 2, 3);
  }
  assert.throws(() => parsePairs(' \r\n'), PairInputError);
});

test('row, text, ID and numeric token length boundaries', () => {
  const rows = Array.from({ length: 200 }, (_, i) => `T${i},${i},0`).join('\n');
  assert.equal(run(rows).df, 199);
  location(rows + '\nLAST,0,0', 201, 1);
  assert.equal(parsePairs('T,1,2'.padEnd(16384)).length, 1);
  assert.throws(() => parsePairs('T,1,2'.padEnd(16385)), PairInputError);
  assert.equal(parsePairs(`${'T'.repeat(24)},1.${'0'.repeat(62)},0`)[0].a, 1);
  location(`T,1.${'0'.repeat(63)},0`, 1, 2);
});

test('exact decimal magnitude bounds reject overflow, underflow and out-of-range near ties', () => {
  for (const value of ['1e309', '1e-400', '-9e-101', '1000000000.000000001', '-1000000001']) location(`T,${value},0`, 1, 2);
  assert.deepEqual(parsePairs('T,-.1e10,10e-101\nU,-0e-999,0'), [{ id: 'T', a: -1e9, b: 1e-100 }, { id: 'U', a: 0, b: 0 }]);
  const s = run('T,1e9,-1e9\nU,-1e9,1e9', { confidence: 0.99 });
  assert.deepEqual(s.differences, [2e9, -2e9]);
  assert.ok(Number.isFinite(s.ci.lower) && s.ci.lower < -2e9 && s.ci.upper > 2e9);
});

test('small scales, adjacent floats and cancellation retain meaningful variation', () => {
  const tiny = run('T,1e-100,0\nU,2e-100,0');
  near(tiny.mean, 1.5e-100, 1e-115);
  near(tiny.se, 0.5e-100, 1e-115);
  assert.ok(tiny.ci.lower < 0 && tiny.ci.upper > 2e-100);
  const adjacent = run('T,1,0\nU,1.0000000000000002,0');
  near(adjacent.sd, Number.EPSILON / Math.sqrt(2), 1e-30);
  assert.equal(adjacent.status, 'ok');
  const smallD = run('T,1.0000000000000002e-100,1e-100');
  assert.ok(smallD.mean > 0 && smallD.mean < 1e-100);
  const cancel = run('T,1e9,0\nU,1e-100,0\nV,-1e9,0');
  near(cancel.mean, 1e-100 / 3, 1e-116);
});

// Independent Student t reference quantiles, rounded to six decimal places.
const references = [
  [1, 6.313752, 12.706205, 63.656741],
  [2, 2.919986, 4.302653, 9.924843],
  [5, 2.015048, 2.570582, 4.032143],
  [199, 1.652547, 1.971957, 2.600760]
];
test('critical values match reference quantiles, grow with coverage and decrease with df', () => {
  const previousDf = [Infinity, Infinity, Infinity];
  for (const [df, ...expected] of references) {
    let previousP = 0;
    [0.95, 0.975, 0.995].forEach((p, i) => {
      const t = studentTQuantile(p, df);
      near(t, expected[i], 6e-7);
      near(studentTQuantile(1 - p, df), -t, 1e-11);
      assert.ok(t > previousP && t < previousDf[i]);
      previousP = t;
      previousDf[i] = t;
      if (df === 1) near(t, 1 / Math.tan(Math.PI * (1 - p)), 1e-10);
      if (df === 2) near(t, (2 * p - 1) / Math.sqrt(2 * p * (1 - p)), 1e-11);
    });
  }
});

test('median, center neighborhood and option bounds', () => {
  assert.equal(studentTQuantile(0.5, 199), 0);
  const p = 0.5 + Number.EPSILON;
  near(studentTQuantile(p, 1), Math.tan(Math.PI * (p - 0.5)), 1e-28);
  for (const df of [0, 1.5, 200]) assert.throws(() => studentTQuantile(0.975, df), RangeError);
  for (const p of [0, 1, NaN]) assert.throws(() => studentTQuantile(p, 5), RangeError);
  assert.throws(() => run(fixture, { confidence: 0.8 }), RangeError);
  assert.throws(() => run(fixture, { direction: 'other' }), RangeError);
  assert.throws(() => pairedSummary([{ id: 'T', a: Infinity, b: 1 }]), PairInputError);
});
