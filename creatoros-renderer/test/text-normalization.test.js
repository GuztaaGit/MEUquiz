'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { safeCaption, wrapText } = require('../text-normalization');

test('safeCaption turns actual newlines and control characters into spaces', () => {
  assert.equal(safeCaption('  first\r\nsecond\tthird\u0000 end  '), 'first second third end');
});

test('safeCaption collapses Unicode whitespace and enforces 500 characters', () => {
  assert.equal(safeCaption('a\u00a0\u2003b'), 'a b');
  assert.equal(safeCaption('x'.repeat(600)).length, 500);
});

test('wrapText splits on whitespace and bounds line lengths', () => {
  assert.deepEqual(wrapText('one   two\nthree four', 8), ['one two', 'three', 'four']);
  assert.deepEqual(wrapText('abcdefghij', 4), ['abcd', 'efgh', 'ij']);
});

test('wrapText rejects invalid line widths', () => {
  for (const width of [0, -1, 1.5, 501, NaN]) {
    assert.throws(() => wrapText('hello', width), /maxChars/);
  }
});
