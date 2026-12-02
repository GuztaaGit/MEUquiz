'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { analyzeAudioProbe } = require('./audio-qa');

const cleanProbe = {
  format: { duration: '42.5' },
  streams: [{
    codec_type: 'audio', codec_name: 'aac', sample_rate: '48000', channels: 2,
    tags: { peak_dbfs: '-3.0', rms_dbfs: '-18.0' }
  }]
};

test('accepts bounded supported audio and returns technical metadata', () => {
  const result = analyzeAudioProbe(cleanProbe);
  assert.equal(result.status, 'pass');
  assert.equal(result.durationSeconds, 42.5);
  assert.equal(result.sampleRate, 48000);
  assert.equal(result.channels, 2);
  assert.deepEqual(result.warnings, []);
});

test('flags near clipping and overly hot RMS without modifying audio', () => {
  const probe = structuredClone(cleanProbe);
  probe.streams[0].tags.peak_dbfs = '-0.2';
  probe.streams[0].tags.rms_dbfs = '-5';
  const result = analyzeAudioProbe(probe);
  assert.equal(result.status, 'review');
  assert.deepEqual(result.warnings, ['peak_near_clipping', 'audio_level_very_high']);
});

test('flags very low RMS and missing measurements as review', () => {
  const probe = structuredClone(cleanProbe);
  probe.streams[0].tags = { rms_dbfs: '-48' };
  const result = analyzeAudioProbe(probe);
  assert.equal(result.status, 'review');
  assert.ok(result.warnings.includes('audio_level_very_low'));
  assert.ok(result.warnings.includes('level_measurements_unavailable'));
});

test('rejects missing, multiple, unsupported and excessive audio streams', () => {
  assert.throws(() => analyzeAudioProbe({ streams: [] }), /exactly one audio stream/);
  assert.throws(() => analyzeAudioProbe({ streams: [cleanProbe.streams[0], cleanProbe.streams[0]] }), /exactly one audio stream/);
  const badRate = structuredClone(cleanProbe);
  badRate.streams[0].sample_rate = '1000';
  assert.throws(() => analyzeAudioProbe(badRate), /sample rate/);
  const long = structuredClone(cleanProbe);
  long.format.duration = '999999';
  assert.throws(() => analyzeAudioProbe(long), /duration/);
});

test('rejects malformed probe data and invalid duration override', () => {
  assert.throws(() => analyzeAudioProbe(null), /object/);
  assert.throws(() => analyzeAudioProbe(cleanProbe, { maxDurationSeconds: -1 }), /duration/);
});
