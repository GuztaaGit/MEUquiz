'use strict';

function safeCaption(value) {
  return String(value ?? '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/gu, ' ')
    .trim()
    .slice(0, 500);
}

function wrapText(value, maxChars = 26) {
  if (!Number.isInteger(maxChars) || maxChars < 1 || maxChars > 500) {
    throw new TypeError('maxChars must be an integer from 1 to 500');
  }
  const words = String(value ?? '').trim().split(/\s+/u).filter(Boolean);
  const lines = [];
  let line = '';

  for (const word of words) {
    const chars = [...word];
    if (!line && chars.length > maxChars) {
      for (let i = 0; i < chars.length; i += maxChars) {
        const chunk = chars.slice(i, i + maxChars).join('');
        if (i + maxChars < chars.length) lines.push(chunk);
        else line = chunk;
      }
      continue;
    }
    const candidate = line ? line + ' ' + word : word;
    if (line && [...candidate].length > maxChars) {
      lines.push(line);
      line = word;
    } else {
      line = candidate;
    }
  }
  if (line) lines.push(line);
  return lines.slice(0, 7);
}

module.exports = { safeCaption, wrapText };
