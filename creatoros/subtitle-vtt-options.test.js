'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseVtt, serializeVtt } = require('./subtitle-vtt');

const validVtt = 'WEBVTT\n\n00:00.000 --> 00:01.000\nCaption';

test('WebVTT parser rejects non-object options without leaking TypeError', () => {
  for (const options of [null, [], 'invalid', 1]) {
    assert.throws(() => parseVtt(validVtt, options), /options must be an object/);
  }
});

test('WebVTT serializer rejects non-object options without leaking TypeError', () => {
  const cues = [{ startMs: 0, endMs: 1000, text: 'Caption' }];
  for (const options of [null, [], 'invalid', 1]) {
    assert.throws(() => serializeVtt(cues, options), /options must be an object/);
  }
});
