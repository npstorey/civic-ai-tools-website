// SCRATCH, reverted in the next commit: a deliberately failing test, to show
// that a red shard turns `build / test / lint / typecheck` red.
import test from 'node:test';
import assert from 'node:assert/strict';

test('deliberately failing test for the shard proof', () => {
  assert.equal(1, 2, 'this test fails on purpose');
});
