import assert from 'node:assert/strict';
import { test } from 'node:test';
import { matchLine } from '../src/core/lines';

test('keeps the line when the file has not changed', () => {
  assert.equal(matchLine(['a', 'b', 'c'], 1, ['a', 'b', 'c']), 1);
});

test('follows a line that moved and prefers the closest copy', () => {
  assert.equal(matchLine(['a', 'b'], 1, ['x', 'y', 'a', 'b']), 3);
  assert.equal(matchLine(['b', 'x', 'x', 'b'], 3, ['b', 'x', 'x', 'x', 'b']), 4);
});

test('falls back to the same number within the file', () => {
  assert.equal(matchLine(['a', 'gone'], 1, ['a', 'c', 'd']), 1);
  assert.equal(matchLine(['a', 'b', 'gone'], 2, ['a']), 0);
  assert.equal(matchLine(['a', ''], 1, ['', 'a']), 1);
});
