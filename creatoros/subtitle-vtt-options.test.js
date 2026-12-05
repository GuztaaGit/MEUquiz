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

test('WebVTT options are copied from data properties without invoking getters', () => {
  let getterCalled = false;
  const options = {};
  Object.defineProperty(options, 'maxCues', {
    enumerable: true,
    get() {
      getterCalled = true;
      return 1;
    }
  });
  assert.throws(() => parseVtt(validVtt, options), /accessor properties/);
  assert.equal(getterCalled, false);
});

test('WebVTT options reject unknown keys and non-boolean noOverlap', () => {
  assert.throws(() => parseVtt(validVtt, { maxCue: 1 }), /unsupported key/);
  assert.throws(() => serializeVtt([{ startMs: 0, endMs: 1000, text: 'Caption' }], { noOverlap: 'yes' }), /noOverlap option must be a boolean/);
});

test('WebVTT accepts null-prototype option records', () => {
  const options = Object.create(null);
  options.maxCues = 1;
  assert.equal(parseVtt(validVtt, options).length, 1);
});
