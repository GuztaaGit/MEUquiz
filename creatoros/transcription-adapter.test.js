'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeWhisperTranscript } = require('./transcription-adapter');

test('normalizes Whisper verbose JSON word timestamps into subtitle cues', () => {
  const cues = normalizeWhisperTranscript({
    segments: [{
      start: 0, end: 1.2, text: 'Hello there.',
      words: [
        { start: 0, end: 0.42, word: ' Hello' },
        { start: 0.5, end: 1.2, word: ' there.' }
      ]
    }]
  });
  assert.deepEqual(cues, [{ startMs: 0, endMs: 1200, text: 'Hello there.' }]);
});

test('supports whisper.cpp transcription timestamps expressed as offsets', () => {
  const cues = normalizeWhisperTranscript({
    transcription: [
      { offsets: { from: 1000, to: 2200 }, text: 'Local model output.' },
      { offsets: { from: 3000, to: 4100 }, text: 'Second segment.' }
    ]
  });
  assert.equal(cues.length, 2);
  assert.equal(cues[0].startMs, 1000);
  assert.equal(cues[1].endMs, 4100);
});

test('accepts SRT-like timestamp strings and JSON text input', () => {
  const cues = normalizeWhisperTranscript(JSON.stringify({
    segments: [{ start: '00:00:02,250', end: '00:00:03,000', text: 'Timestamp text.' }]
  }));
  assert.deepEqual(cues, [{ startMs: 2250, endMs: 3000, text: 'Timestamp text.' }]);
});

test('preserves segment order when transcript mixes word-level and segment-level timestamps', () => {
  const cues = normalizeWhisperTranscript({
    segments: [
      { start: 0, end: 1, text: 'Hello.', words: [{ start: 0, end: 1, word: 'Hello.' }] },
      { start: 1.5, end: 2.5, text: 'Fallback segment.' },
      { start: 3, end: 4, text: 'Again.', words: [{ start: 3, end: 4, word: 'Again.' }] }
    ]
  });
  assert.deepEqual(cues.map(c => c.text), ['Hello.', 'Fallback segment.', 'Again.']);
});

test('rejects malformed JSON, invalid timing, unsafe segment count and absent transcript', () => {
  assert.throws(() => normalizeWhisperTranscript('{bad'), /malformed/);
  assert.throws(() => normalizeWhisperTranscript({}), /no segments/);
  assert.throws(() => normalizeWhisperTranscript({ segments: [{ start: 1, end: 1, text: 'bad' }] }), /invalid timing/);
  assert.throws(() => normalizeWhisperTranscript({ segments: [{ start: 0, end: 1, text: 'a' }] }, { maxSegments: 0 }), /too many/);
});

test('rejects word timestamps outside their parent segment, word overflow and overlapping cues', () => {
  assert.throws(() => normalizeWhisperTranscript({
    segments: [{ start: 1, end: 2, text: 'word', words: [{ start: 0, end: 1.5, word: ' word' }] }]
  }), /invalid/);
  assert.throws(() => normalizeWhisperTranscript({
    segments: [{ start: 0, end: 1, text: 'two', words: [{ start: 0, end: 0.4, word: 'one' }, { start: 0.5, end: 1, word: 'two' }] }]
  }, { maxWords: 1 }), /too many transcript words/);
  assert.throws(() => normalizeWhisperTranscript({
    segments: [
      { start: 0, end: 2, text: 'First.' },
      { start: 1, end: 3, text: 'Overlap.' }
    ]
  }), /overlaps/);
});
