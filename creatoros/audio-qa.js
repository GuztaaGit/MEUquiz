'use strict';

// Pure FFprobe metadata QA for CreatorOS audio assets. No media is fetched or decoded here.
const LIMITS = Object.freeze({
  maxDurationSeconds: 2 * 60 * 60,
  minSampleRate: 8000,
  maxSampleRate: 192000,
  maxChannels: 8,
  nearClipDbfs: -1,
  lowRmsDbfs: -35,
  highRmsDbfs: -8
});

function finiteNumber(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) return Number(value);
  return null;
}

function analyzeAudioProbe(probe, options = {}) {
  if (!probe || typeof probe !== 'object' || Array.isArray(probe)) throw new Error('ffprobe result must be an object');
  const streams = Array.isArray(probe.streams) ? probe.streams : [];
  const audio = streams.filter(stream => stream && stream.codec_type === 'audio');
  if (audio.length !== 1) throw new Error('expected exactly one audio stream');

  const stream = audio[0];
  const format = probe.format && typeof probe.format === 'object' ? probe.format : {};
  const duration = finiteNumber(stream.duration) ?? finiteNumber(format.duration);
  const sampleRate = finiteNumber(stream.sample_rate);
  const channels = finiteNumber(stream.channels);
  const maxDuration = finiteNumber(options.maxDurationSeconds) ?? LIMITS.maxDurationSeconds;
  if (!(duration > 0) || duration > maxDuration) throw new Error('audio duration is missing or outside allowed bounds');
  if (!Number.isInteger(sampleRate) || sampleRate < LIMITS.minSampleRate || sampleRate > LIMITS.maxSampleRate) {
    throw new Error('audio sample rate is missing or unsupported');
  }
  if (!Number.isInteger(channels) || channels < 1 || channels > LIMITS.maxChannels) {
    throw new Error('audio channel count is missing or unsupported');
  }

  const peakDbfs = finiteNumber(stream.tags && (stream.tags['lavfi.astats.Overall.Peak_level'] ?? stream.tags.peak_dbfs));
  const rmsDbfs = finiteNumber(stream.tags && (stream.tags['lavfi.astats.Overall.RMS_level'] ?? stream.tags.rms_dbfs));
  const warnings = [];
  if (peakDbfs !== null && peakDbfs >= LIMITS.nearClipDbfs) warnings.push('peak_near_clipping');
  if (rmsDbfs !== null && rmsDbfs < LIMITS.lowRmsDbfs) warnings.push('audio_level_very_low');
  if (rmsDbfs !== null && rmsDbfs > LIMITS.highRmsDbfs) warnings.push('audio_level_very_high');
  if (peakDbfs === null || rmsDbfs === null) warnings.push('level_measurements_unavailable');

  return {
    status: warnings.length ? 'review' : 'pass',
    durationSeconds: duration,
    sampleRate,
    channels,
    codec: typeof stream.codec_name === 'string' ? stream.codec_name : null,
    peakDbfs,
    rmsDbfs,
    warnings
  };
}

module.exports = { analyzeAudioProbe, AUDIO_QA_LIMITS: LIMITS };
