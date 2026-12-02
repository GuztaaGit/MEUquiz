'use strict';

/**
 * Convert local Whisper / whisper.cpp transcript JSON into CreatorOS subtitle cues.
 * This adapter is intentionally offline: it reads already-produced transcript data
 * and never downloads media, invokes a model, or calls a provider.
 */
const { groupTimedWords, validateCues } = require('./subtitle-sync');

const MAX_INPUT_CHARS = 20_000_000;
const MAX_SEGMENTS = 200_000;
const MAX_WORDS = 200_000;
const MAX_TEXT = 2_000;

function parseTime(value, label) {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) return value;
  if (typeof value !== 'string') throw new Error(label + ' timestamp is invalid');
  const match = /^(\d{2,}):(\d{2}):(\d{2})(?:[,.](\d{1,3}))?$/.exec(value.trim());
  if (!match) throw new Error(label + ' timestamp is invalid');
  const h = Number(match[1]), m = Number(match[2]), s = Number(match[3]);
  if (m > 59 || s > 59) throw new Error(label + ' timestamp is out of range');
  return h * 3600 + m * 60 + s + Number((match[4] || '').padEnd(3, '0')) / 1000;
}

function getSegmentTimes(segment, index) {
  if (segment && segment.offsets && Number.isFinite(segment.offsets.from) && Number.isFinite(segment.offsets.to)) {
    // whisper.cpp offsets are milliseconds.
    return { start: segment.offsets.from / 1000, end: segment.offsets.to / 1000 };
  }
  const timestamps = segment && segment.timestamps;
  const startValue = segment && segment.start !== undefined ? segment.start : timestamps && timestamps.from;
  const endValue = segment && segment.end !== undefined ? segment.end : timestamps && timestamps.to;
  return {
    start: parseTime(startValue, 'segment ' + (index + 1) + ' start'),
    end: parseTime(endValue, 'segment ' + (index + 1) + ' end')
  };
}

function normalizeWhisperTranscript(input, options = {}) {
  let payload = input;
  if (typeof input === 'string') {
    if (input.length > MAX_INPUT_CHARS) throw new Error('transcript input is too large');
    try { payload = JSON.parse(input); }
    catch { throw new Error('transcript JSON is malformed'); }
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('transcript must be a JSON object');
  }
  const segments = Array.isArray(payload.segments) ? payload.segments :
    Array.isArray(payload.transcription) ? payload.transcription : null;
  if (!segments) throw new Error('transcript has no segments');
  const maxSegments = options.maxSegments ?? MAX_SEGMENTS;
  const maxWords = options.maxWords ?? MAX_WORDS;
  if (!Number.isInteger(maxSegments) || maxSegments < 0 || maxSegments > MAX_SEGMENTS) {
    throw new Error('maxSegments option is invalid');
  }
  if (!Number.isInteger(maxWords) || maxWords < 0 || maxWords > MAX_WORDS) {
    throw new Error('maxWords option is invalid');
  }
  if (segments.length > maxSegments) throw new Error('too many transcript segments');

  const cues = [];
  let wordCount = 0;
  for (let i = 0; i < segments.length; i++) {
    const segment = segments[i];
    if (!segment || typeof segment.text !== 'string' || !segment.text.trim() || segment.text.length > MAX_TEXT) {
      throw new Error('segment ' + (i + 1) + ' has invalid text');
    }
    const { start, end } = getSegmentTimes(segment, i);
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start) {
      throw new Error('segment ' + (i + 1) + ' has invalid timing');
    }
    if (Array.isArray(segment.words) && segment.words.length) {
      wordCount += segment.words.length;
      if (wordCount > maxWords) throw new Error('too many transcript words');
      const words = segment.words.map((word, j) => {
        const wordStart = parseTime(word && word.start, 'word start');
        const wordEnd = parseTime(word && word.end, 'word end');
        const text = word && (typeof word.word === 'string' ? word.word : word.text);
        if (typeof text !== 'string' || !text.trim() || text.length > MAX_TEXT ||
            wordStart < start - 0.25 || wordEnd > end + 0.25 || wordEnd <= wordStart) {
          throw new Error('word ' + (j + 1) + ' in segment ' + (i + 1) + ' is invalid');
        }
        return { text: text.trim(), start: wordStart, end: wordEnd };
      });
      cues.push(...groupTimedWords(words, options));
    } else {
      cues.push({ startMs: Math.round(start * 1000), endMs: Math.round(end * 1000), text: segment.text.trim() });
    }
  }

  // Preserve transcript segment order; reject bad ordering/overlap instead of
  // silently sorting and concealing a faulty timestamp source.
  const validation = validateCues(cues, { noOverlap: options.noOverlap !== false });
  if (!validation.valid) throw new Error(validation.errors.join('; '));
  return cues;
}

module.exports = { normalizeWhisperTranscript };
