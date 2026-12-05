'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { toMilliseconds, formatTimestamp, validateCues, groupTimedWords, shiftCues } = require('./subtitle-sync');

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

test('subtitle grouping caps oversized options and individual word text', () => {
  const words = [{ text: 'hello', start: 0, end: 0.5 }];
  assert.throws(() => groupTimedWords(words, { maxChars: 501 }), /grouping options are invalid/);
  assert.throws(() => groupTimedWords(words, { maxDurationMs: 600001 }), /grouping options are invalid/);
  assert.throws(() => groupTimedWords(words, { maxGapMs: 60001 }), /grouping options are invalid/);
  assert.throws(() => groupTimedWords([{ text: 'x'.repeat(2001), start: 0, end: 0.5 }]), /word segment 1 is invalid/);
});

test('zero maxGapMs splits words across any positive gap', () => {
  const words = [
    { text: 'one', start: 0, end: 0.4 },
    { text: 'two', start: 0.5, end: 0.9 }
  ];
  assert.equal(groupTimedWords(words, { maxGapMs: 0 }).length, 2);
  assert.equal(groupTimedWords(words, { maxGapMs: 100 }).length, 1);
});

test('subtitle shifts reject offsets outside safe integer precision', () => {
  const cues = [{ startMs: 1000, endMs: 2000, text: 'safe' }];
  assert.throws(() => shiftCues(cues, Number.MAX_SAFE_INTEGER + 1), /safe integer number of milliseconds/);
  assert.throws(() => shiftCues(cues, Number.MAX_SAFE_INTEGER), /safe integer range/);
  assert.deepEqual(cues, [{ startMs: 1000, endMs: 2000, text: 'safe' }]);
});
