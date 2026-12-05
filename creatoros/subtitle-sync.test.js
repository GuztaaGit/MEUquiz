const test = require('node:test');
const assert = require('node:assert/strict');
const {
  toMilliseconds, formatTimestamp, validateCues, parseSrt, serializeSrt, shiftCues, groupTimedWords
} = require('./subtitle-sync');

test('SRT timestamp parsing and formatting round-trip', () => {
  assert.equal(toMilliseconds('00:01:02,345'), 62345);
  assert.equal(toMilliseconds('00:01:02.5'), 62500);
  assert.equal(formatTimestamp(62345), '00:01:02,345');
  assert.throws(() => toMilliseconds('00:61:00,000'), /out of range/);
});

test('SRT parser handles BOM, CRLF, cue text and optional cue settings', () => {
  const srt = '\uFEFF1\r\n00:00:01,000 --> 00:00:02,250 align:start\r\nOlá mundo!\r\n\r\n2\r\n00:00:03,000 --> 00:00:04,000\r\nSegunda linha.';
  const cues = parseSrt(srt, { noOverlap: true });
  assert.equal(cues.length, 2);
  assert.equal(cues[0].text, 'Olá mundo!');
  assert.equal(cues[1].startMs, 3000);
  assert.equal(parseSrt(serializeSrt(cues)).length, 2);
});

test('parser and validator reject malformed, reversed, unordered and overlapping cues', () => {
  assert.throws(() => parseSrt('1\n00:00:02,000 --> 00:00:01,000\nBad'), /invalid timing/);
  const cues = [
    { startMs: 0, endMs: 2000, text: 'A' },
    { startMs: 1000, endMs: 3000, text: 'B' }
  ];
  assert.equal(validateCues(cues, { noOverlap: true }).valid, false);
  assert.throws(() => serializeSrt(cues, { noOverlap: true }), /overlaps/);
});

test('time shifting preserves cue duration and clamps start to zero', () => {
  const original = [{ startMs: 100, endMs: 800, text: 'Hello' }];
  const shifted = shiftCues(original, -500);
  assert.deepEqual(shifted.map(({startMs,endMs})=>({startMs,endMs})), [{startMs:0,endMs:700}]);
  assert.equal(original[0].startMs, 100);
  assert.throws(() => shiftCues(original, 12.5), /integer/);
});

test('word timestamps are grouped by readable length, duration and pauses', () => {
  const cues = groupTimedWords([
    {text:'This',start:0,end:0.3},{text:'is',start:0.31,end:0.5},{text:'a',start:0.51,end:0.6},
    {text:'short',start:0.61,end:0.9},{text:'caption.',start:0.91,end:1.3},
    {text:'Next',start:3,end:3.4},{text:'thought.',start:3.41,end:3.9}
  ], { maxChars: 25, maxDurationMs: 2000, maxGapMs: 800 });
  assert.equal(cues.length, 2);
  assert.equal(cues[0].text, 'This is a short caption.');
  assert.equal(cues[1].text, 'Next thought.');
  assert.ok(cues.every(c => c.endMs > c.startMs));
});

test('word grouping rejects malformed segments and invalid limits', () => {
  assert.throws(() => groupTimedWords([{text:'bad',start:1,end:0.5}]), /invalid/);
  assert.throws(() => groupTimedWords([], {maxChars:3}), /invalid/);
});

test('SRT serializer flattens multiline cue text to preserve block boundaries', () => {
  const cues = [{ startMs: 0, endMs: 1000, text: 'First line\n\nSecond line' }];
  const serialized = serializeSrt(cues);
  const parsed = parseSrt(serialized);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].text, 'First line  Second line');
});

test('SRT parser rejects timing lines hidden after cue text', () => {
  const injected = '1\n00:00:00,000 --> 00:00:01,000\nCaption\n00:00:02,000 --> 00:00:03,000\nInjected';
  assert.throws(() => parseSrt(injected), /timing delimiter/);
});

test('SRT parser rejects misplaced timing lines and serializer rejects delimiter text', () => {
  assert.throws(() => parseSrt('Caption\n00:00:00,000 --> 00:00:01,000\nText'), /invalid SRT structure/);
  assert.throws(() => serializeSrt([{ startMs: 0, endMs: 1000, text: 'literal --> delimiter' }]), /invalid text/);
});
