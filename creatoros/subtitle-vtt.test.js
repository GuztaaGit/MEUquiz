'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseVtt, serializeVtt, parseVttTimestamp, formatVttTimestamp } = require('./subtitle-vtt');

test('WebVTT timestamps support short and full forms without precision loss', () => {
  assert.equal(parseVttTimestamp('01:02.5'), 62500);
  assert.equal(parseVttTimestamp('00:01:02.345'), 62345);
  assert.equal(formatVttTimestamp(62345), '00:01:02.345');
  assert.throws(() => parseVttTimestamp('00:99.000'), /out of range/);
  assert.throws(() => parseVttTimestamp('999999999999999999:00.000'), /safe integer/);
});

test('WebVTT parses BOM, CRLF, cue identifiers and timing settings', () => {
  const input = '\uFEFFWEBVTT\r\n\r\nintro\r\n00:01.000 --> 00:02.250 align:start\r\nHello\r\n\r\n00:03.000 --> 00:04.000\r\nWorld';
  const cues = parseVtt(input);
  assert.deepEqual(cues.map(c => [c.startMs, c.endMs, c.text]), [[1000,2250,'Hello'],[3000,4000,'World']]);
});

test('WebVTT serializer round-trips cues and rejects delimiter injection', () => {
  const cues = [{startMs: 1250, endMs: 2300, text: 'First line\nSecond line'}];
  const output = serializeVtt(cues);
  assert.match(output, /^WEBVTT\n\n1\n00:00:01\.250 --> 00:00:02\.300\nFirst line Second line/);
  assert.equal(parseVtt(output)[0].text, 'First line Second line');
  assert.throws(() => serializeVtt([{startMs:0,endMs:1000,text:'caption --> injected'}]), /invalid text/);
});

test('WebVTT rejects malformed header, misplaced timing and unsafe cue limits', () => {
  assert.throws(() => parseVtt('not vtt\n\n00:00.000 --> 00:01.000\nText'), /header/);
  assert.throws(() => parseVtt('WEBVTT\n00:00.000 --> 00:01.000\nText'), /not terminated/);
  assert.throws(() => parseVtt('WEBVTT\n\ncaption\nextra\n00:00.000 --> 00:01.000\nText'), /malformed WebVTT timing/);
  assert.throws(() => parseVtt('WEBVTT\n\n00:00.000 --> 00:01.000\nText', {maxCues:0}), /too many/);
});
