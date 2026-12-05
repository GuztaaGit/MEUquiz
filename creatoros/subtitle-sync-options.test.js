'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { toMilliseconds, formatTimestamp, validateCues, groupTimedWords } = require('./subtitle-sync');

test('subtitle timestamps must remain within JavaScript safe integer precision', () => {
  assert.throws(() => toMilliseconds('999999999999999999:00:00,000'), /safe integer range/);
  assert.throws(() => formatTimestamp(Number.MAX_SAFE_INTEGER + 1), /safe integer/);
  assert.equal(validateCues([{ startMs: Number.MAX_SAFE_INTEGER + 1, endMs: Number.MAX_SAFE_INTEGER + 2, text: 'unsafe' }]).valid, false);
});

test('zero-valued invalid grouping limits are rejected instead of replaced by defaults', () => {
  const words = [{ text: 'hello', start: 0, end: 0.5 }];
  assert.throws(() => groupTimedWords(words, { maxChars: 0 }), /grouping options are invalid/);
  assert.throws(() => groupTimedWords(words, { maxDurationMs: 0 }), /grouping options are invalid/);
  assert.equal(groupTimedWords(words, { maxGapMs: 0 }).length, 1);
});
