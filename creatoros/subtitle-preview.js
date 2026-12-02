/**
 * Safe, dependency-free subtitle preview markup for CreatorOS.
 * This helper only renders validated local cues; it does not load media or execute HTML.
 */
'use strict';

const { validateCues } = require('./subtitle-sync');

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderSubtitlePreview(cues, currentTimeMs = 0) {
  const validation = validateCues(cues);
  if (!validation.valid) throw new Error(validation.errors.join('; '));
  if (!Number.isInteger(currentTimeMs) || currentTimeMs < 0) {
    throw new Error('preview time must be a non-negative integer');
  }

  const activeIndex = cues.findIndex(cue => currentTimeMs >= cue.startMs && currentTimeMs < cue.endMs);
  const items = cues.map((cue, index) => {
    const active = index === activeIndex;
    const text = escapeHtml(cue.text.trim()).replace(/\n/g, '<br>');
    return '<li class="subtitle-cue' + (active ? ' is-active' : '') + '"' +
      ' data-cue-index="' + index + '"' +
      (active ? ' aria-current="true"' : '') + '>' +
      '<span class="subtitle-cue-time">' + escapeHtml(String(cue.startMs)) + ' ms</span>' +
      '<span class="subtitle-cue-text">' + text + '</span></li>';
  }).join('');
  const content = items || '<li class="subtitle-preview-empty" role="status">Nenhuma legenda adicionada ainda.</li>';

  return '<section class="creatoros-subtitle-preview" role="region" aria-label="Prévia das legendas">' +
    '<ol class="subtitle-cue-list">' + content + '</ol></section>';
}

module.exports = { escapeHtml, renderSubtitlePreview };
