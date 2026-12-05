'use strict';

const { validateCues, toMilliseconds, formatTimestamp } = require('./subtitle-sync');
const MAX_INPUT_LENGTH = 20_000_000;

function assertOptions(options) {
  if (!options || typeof options !== 'object' || Array.isArray(options)) {
    throw new Error('WebVTT options must be an object');
  }
  try {
    const prototype = Object.getPrototypeOf(options);
    if (prototype !== Object.prototype && prototype !== null) {
      throw new Error('WebVTT options must be a plain object');
    }
    const descriptors = Object.getOwnPropertyDescriptors(options);
    const keys = Reflect.ownKeys(descriptors);
    if (keys.some(key => typeof key !== 'string' || !['maxCues', 'noOverlap'].includes(key))) {
      throw new Error('WebVTT options contain an unsupported key');
    }
    const normalized = {};
    for (const key of keys) {
      const descriptor = descriptors[key];
      if (!Object.prototype.hasOwnProperty.call(descriptor, 'value')) {
        throw new Error('WebVTT options must not contain accessor properties');
      }
      normalized[key] = descriptor.value;
    }
    if (normalized.noOverlap !== undefined && typeof normalized.noOverlap !== 'boolean') {
      throw new Error('WebVTT noOverlap option must be a boolean');
    }
    return normalized;
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('WebVTT options')) throw error;
    throw new Error('WebVTT options could not be safely inspected');
  }
}

function parseVttTimestamp(value) {
  const timestamp = String(value).trim();
  if (/^\d{2,}:\d{2}:\d{2}\.\d{1,3}$/.test(timestamp)) {
    return toMilliseconds(timestamp.replace('.', ','));
  }
  const short = /^(\d{2,}):(\d{2})\.(\d{1,3})$/.exec(timestamp);
  if (!short) throw new Error('invalid WebVTT timestamp');
  const minutes = Number(short[1]);
  const seconds = Number(short[2]);
  const millis = Number(short[3].padEnd(3, '0'));
  if (seconds > 59) throw new Error('timestamp component out of range');
  const totalMs = (minutes * 60 * 1000) + (seconds * 1000) + millis;
  if (!Number.isSafeInteger(totalMs)) throw new Error('timestamp exceeds safe integer range');
  return totalMs;
}

function formatVttTimestamp(ms) {
  return formatTimestamp(ms).replace(',', '.');
}

function parseVtt(input, options = {}) {
  options = assertOptions(options);
  if (typeof input !== 'string' || input.length > MAX_INPUT_LENGTH) throw new Error('WebVTT input is invalid or too large');
  const normalized = input.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  if (!/^WEBVTT(?:[ \t].*)?\n/.test(normalized)) throw new Error('WebVTT header is missing or malformed');
  const headerEnd = normalized.search(/\n[ \t]*\n/);
  if (headerEnd < 0) throw new Error('WebVTT header section is not terminated');
  const body = normalized.slice(headerEnd).replace(/^\n[ \t]*\n/, '');
  const blocks = body.trim().split(/\n[ \t]*\n/).filter(Boolean);
  const maxCues = options.maxCues ?? 10000;
  if (!Number.isInteger(maxCues) || maxCues < 0 || maxCues > 10000) throw new Error('maxCues option is invalid');
  const cueBlocks = blocks.filter(block => !/^(NOTE|STYLE|REGION)(?:[ \t]|$)/.test(block));
  if (cueBlocks.length > maxCues) throw new Error('too many subtitle cues');
  const cues = cueBlocks.map((block, index) => {
    const lines = block.split('\n');
    const timingIndex = lines[0].includes('-->') ? 0 : 1;
    if (timingIndex >= lines.length || (timingIndex === 1 && (!lines[0].trim() || lines[0].includes('-->')))) {
      throw new Error('cue ' + (index + 1) + ' has invalid WebVTT structure');
    }
    const timing = /^\s*(\d{2,}:\d{2}:\d{2}\.\d{1,3}|\d{2,}:\d{2}\.\d{1,3})\s*-->\s*(\d{2,}:\d{2}:\d{2}\.\d{1,3}|\d{2,}:\d{2}\.\d{1,3})(?:[ \t]+[^\r\n]*)?\s*$/.exec(lines[timingIndex]);
    if (!timing) throw new Error('cue ' + (index + 1) + ' has malformed WebVTT timing');
    const textLines = lines.slice(timingIndex + 1);
    if (!textLines.length || textLines.some(line => line.includes('-->'))) throw new Error('cue ' + (index + 1) + ' has invalid text');
    return { index: index + 1, startMs: parseVttTimestamp(timing[1]), endMs: parseVttTimestamp(timing[2]), text: textLines.join('\n').trim() };
  });
  const validation = validateCues(cues, options);
  if (!validation.valid) throw new Error(validation.errors.join('; '));
  return cues;
}

function serializeVtt(cues, options = {}) {
  options = assertOptions(options);
  const validation = validateCues(cues, options);
  if (!validation.valid) throw new Error(validation.errors.join('; '));
  const body = cues.map((cue, index) => (index + 1) + '\n' + formatVttTimestamp(cue.startMs) + ' --> ' + formatVttTimestamp(cue.endMs) + '\n' + cue.text.trim().replace(/[\r\n]+/g, ' ')).join('\n\n');
  return 'WEBVTT\n\n' + body + (cues.length ? '\n' : '');
}

module.exports = { parseVttTimestamp, formatVttTimestamp, parseVtt, serializeVtt };
