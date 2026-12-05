/**
 * Deterministic subtitle timing utilities for CreatorOS.
 * Pure local helpers: no network, model, storage, or provider calls.
 */
'use strict';

const MAX_CUES = 10000;
const MAX_TEXT_LENGTH = 2000;
const MAX_GROUP_CHARS = 500;
const MAX_GROUP_DURATION_MS = 600000;
const MAX_GROUP_GAP_MS = 60000;

function resolveMaxCues(options = {}) {
  const maxCues = options.maxCues ?? MAX_CUES;
  if (!Number.isInteger(maxCues) || maxCues < 0 || maxCues > MAX_CUES) {
    throw new Error('maxCues option is invalid');
  }
  return maxCues;
}

function toMilliseconds(value) {
  const match = /^(\d{2,}):(\d{2}):(\d{2})[,.](\d{1,3})$/.exec(String(value).trim());
  if (!match) throw new Error('invalid subtitle timestamp');
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  const seconds = Number(match[3]);
  const millis = Number(match[4].padEnd(3, '0'));
  if (minutes > 59 || seconds > 59) throw new Error('timestamp component out of range');
  const totalMs = (((hours * 60 + minutes) * 60 + seconds) * 1000) + millis;
  if (!Number.isSafeInteger(totalMs)) throw new Error('timestamp exceeds safe integer range');
  return totalMs;
}

function formatTimestamp(ms) {
  if (!Number.isSafeInteger(ms) || ms < 0) throw new Error('timestamp must be a non-negative safe integer');
  const hours = Math.floor(ms / 3600000);
  const minutes = Math.floor((ms % 3600000) / 60000);
  const seconds = Math.floor((ms % 60000) / 1000);
  const millis = ms % 1000;
  return [String(hours).padStart(2, '0'), String(minutes).padStart(2, '0'), String(seconds).padStart(2, '0')].join(':') + ',' + String(millis).padStart(3, '0');
}

function validateCues(cues, options = {}) {
  const errors = [];
  if (!Array.isArray(cues)) return { valid: false, errors: ['cues must be an array'] };
  if (cues.length > resolveMaxCues(options)) errors.push('too many subtitle cues');
  let previousStart = -1;
  let previousEnd = -1;
  for (let i = 0; i < cues.length; i++) {
    const cue = cues[i];
    if (!cue || !Number.isSafeInteger(cue.startMs) || !Number.isSafeInteger(cue.endMs) ||
        cue.startMs < 0 || cue.endMs <= cue.startMs) {
      errors.push(`cue ${i + 1} has invalid timing`);
      continue;
    }
    if (cue.startMs < previousStart) errors.push(`cue ${i + 1} is out of order`);
    if (options.noOverlap && cue.startMs < previousEnd) errors.push(`cue ${i + 1} overlaps the previous cue`);
    if (typeof cue.text !== 'string' || !cue.text.trim() || cue.text.length > MAX_TEXT_LENGTH ||
        cue.text.includes('-->')) {
      errors.push(`cue ${i + 1} has invalid text`);
    }
    previousStart = cue.startMs;
    previousEnd = cue.endMs;
  }
  return { valid: errors.length === 0, errors };
}

function parseSrt(input, options = {}) {
  if (typeof input !== 'string' || input.length > 20_000_000) throw new Error('SRT input is invalid or too large');
  const blocks = input.replace(/^\uFEFF/, '').trim().split(/\r?\n\s*\r?\n/).filter(Boolean);
  if (blocks.length > resolveMaxCues(options)) throw new Error('too many subtitle cues');
  const cues = blocks.map((block, index) => {
    const lines = block.split(/\r?\n/);
    const timingIndex = lines.findIndex(line => line.includes('-->'));
    if (timingIndex < 0) throw new Error(`cue ${index + 1} is missing timing`);
    if (timingIndex > 1 || (timingIndex === 1 && !/^\s*\d+\s*$/.test(lines[0]))) {
      throw new Error(`cue ${index + 1} has invalid SRT structure`);
    }
    const timing = /^\s*(\d{2,}:\d{2}:\d{2}[,.]\d{1,3})\s*-->\s*(\d{2,}:\d{2}:\d{2}[,.]\d{1,3})(?:\s+.*)?$/.exec(lines[timingIndex]);
    if (!timing) throw new Error(`cue ${index + 1} has malformed timing`);
    const textLines = lines.slice(timingIndex + 1);
    if (textLines.some(line => line.includes('-->'))) throw new Error(`cue ${index + 1} contains a timing delimiter in text`);
    return {
      index: index + 1,
      startMs: toMilliseconds(timing[1]),
      endMs: toMilliseconds(timing[2]),
      text: textLines.join('\n').trim()
    };
  });
  const validation = validateCues(cues, options);
  if (!validation.valid) throw new Error(validation.errors.join('; '));
  return cues;
}

function serializeSrt(cues, options = {}) {
  const validation = validateCues(cues, options);
  if (!validation.valid) throw new Error(validation.errors.join('; '));
  return cues.map((cue, index) => `${index + 1}\n${formatTimestamp(cue.startMs)} --> ${formatTimestamp(cue.endMs)}\n${cue.text.trim().replace(/[\r\n]+/g, ' ')}`).join('\n\n') + (cues.length ? '\n' : '');
}

function shiftCues(cues, offsetMs, options = {}) {
  if (!Number.isSafeInteger(offsetMs)) throw new Error('offset must be a safe integer number of milliseconds');
  const validation = validateCues(cues);
  if (!validation.valid) throw new Error(validation.errors.join('; '));
  const shifted = cues.map(cue => {
    const durationMs = cue.endMs - cue.startMs;
    const startMs = Math.max(0, cue.startMs + offsetMs);
    const endMs = startMs + durationMs;
    if (!Number.isSafeInteger(startMs) || !Number.isSafeInteger(endMs)) {
      throw new Error('shifted cue exceeds safe integer range');
    }
    return { ...cue, startMs, endMs };
  });
  const after = validateCues(shifted, options);
  if (!after.valid) throw new Error(after.errors.join('; '));
  return shifted;
}

function groupTimedWords(words, options = {}) {
  if (!Array.isArray(words) || words.length > 200000) throw new Error('word segments are invalid or too large');
  const maxChars = options.maxChars ?? 42;
  const maxDurationMs = options.maxDurationMs ?? 5000;
  const gapMs = options.maxGapMs ?? 900;
  if (![maxChars, maxDurationMs, gapMs].every(Number.isSafeInteger) ||
      maxChars < 8 || maxChars > MAX_GROUP_CHARS ||
      maxDurationMs < 500 || maxDurationMs > MAX_GROUP_DURATION_MS ||
      gapMs < 0 || gapMs > MAX_GROUP_GAP_MS) {
    throw new Error('subtitle grouping options are invalid');
  }
  const normalized = words.map((word, index) => {
    if (!word || typeof word.text !== 'string' || !word.text.trim() || word.text.length > MAX_TEXT_LENGTH ||
        !Number.isFinite(word.start) || !Number.isFinite(word.end) || word.start < 0 || word.end <= word.start) {
      throw new Error(`word segment ${index + 1} is invalid`);
    }
    return { text: word.text.trim(), startMs: Math.round(word.start * 1000), endMs: Math.round(word.end * 1000) };
  });
  const cues = [];
  let current = null;
  for (const word of normalized) {
    const nextText = current ? `${current.text} ${word.text}` : word.text;
    const split = current && (nextText.length > maxChars || word.endMs - current.startMs > maxDurationMs ||
      word.startMs - current.endMs > gapMs);
    if (split) {
      cues.push(current);
      current = null;
    }
    if (!current) current = { startMs: word.startMs, endMs: word.endMs, text: word.text };
    else {
      current.text = `${current.text} ${word.text}`;
      current.endMs = Math.max(current.endMs, word.endMs);
    }
  }
  if (current) cues.push(current);
  const validation = validateCues(cues);
  if (!validation.valid) throw new Error(validation.errors.join('; '));
  return cues;
}

module.exports = { toMilliseconds, formatTimestamp, validateCues, parseSrt, serializeSrt, shiftCues, groupTimedWords };
