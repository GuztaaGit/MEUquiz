'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeWhisperTranscript } = require('./transcription-adapter');
const { serializeSrt, parseSrt, validateCues } = require('./subtitle-sync');
const { renderSubtitlePreview } = require('./subtitle-preview');

test('local Whisper transcript survives SRT round-trip and renders hostile text as inert preview markup', () => {
  const transcript = {
    transcription: [
      { offsets: { from: 0, to: 1000 }, text: 'Opening caption.' },
      { offsets: { from: 1500, to: 2800 }, text: 'Hello <img src=x onerror=alert(1)> & goodbye.' }
    ]
  };

  const cues = normalizeWhisperTranscript(transcript);
  assert.deepEqual(cues.map(({ startMs, endMs }) => [startMs, endMs]), [
    [0, 1000],
    [1500, 2800]
  ]);

  const srt = serializeSrt(cues, { noOverlap: true });
  const restored = parseSrt(srt, { noOverlap: true });
  assert.deepEqual(restored.map(cue => cue.text), cues.map(cue => cue.text));

  const preview = renderSubtitlePreview(restored, 1700);
  assert.match(preview, /aria-current="true"/);
  assert.match(preview, /Hello &lt;img src=x onerror=alert\(1\)&gt; &amp; goodbye\./);
  assert.doesNotMatch(preview, /<img src=x onerror=alert\(1\)>/);
});


test('subtitle cue limit treats zero as a valid hard limit', () => {
  const cue = { startMs: 0, endMs: 1000, text: 'One caption.' };
  assert.equal(validateCues([], { maxCues: 0 }).valid, true);
  assert.equal(validateCues([cue], { maxCues: 0 }).valid, false);
  assert.throws(() => parseSrt(serializeSrt([cue]), { maxCues: 0 }), /too many subtitle cues/);
  assert.doesNotThrow(() => parseSrt('', { maxCues: 0 }));
  assert.throws(() => validateCues([], { maxCues: -1 }), /maxCues option is invalid/);
});
