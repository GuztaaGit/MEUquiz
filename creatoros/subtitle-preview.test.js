const test = require('node:test');
const assert = require('node:assert/strict');
const { renderSubtitlePreview, escapeHtml } = require('./subtitle-preview');
const { parseSrt } = require('./subtitle-sync');

test('escapes subtitle markup and preserves line breaks as safe br elements', () => {
  const html = renderSubtitlePreview([
    { startMs: 0, endMs: 1200, text: '<img src=x onerror="alert(1)">\n& goodbye' }
  ], 400);
  assert.doesNotMatch(html, /<img/);
  assert.match(html, /&lt;img src=x onerror=&quot;alert\(1\)&quot;&gt;/);
  assert.match(html, /<br>/);
  assert.match(html, /&amp; goodbye/);
  assert.match(html, /aria-current="true"/);
});

test('marks exactly the cue active at the requested preview time', () => {
  const html = renderSubtitlePreview([
    { startMs: 0, endMs: 1000, text: 'First' },
    { startMs: 1000, endMs: 2000, text: 'Second' }
  ], 1000);
  assert.equal((html.match(/aria-current="true"/g) || []).length, 1);
  assert.match(html, /data-cue-index="1" aria-current="true"/);
});

test('renders an accessible empty state when there are no subtitle cues', () => {
  const html = renderSubtitlePreview([], 0);
  assert.match(html, /role="status"/);
  assert.match(html, /Nenhuma legenda adicionada ainda\./);
  assert.doesNotMatch(html, /aria-current="true"/);
});

test('rejects invalid time and invalid cues', () => {
  assert.throws(() => renderSubtitlePreview([], -1), /non-negative integer/);
  assert.throws(() => renderSubtitlePreview([{startMs:2,endMs:1,text:'bad'}]), /invalid timing/);
});

test('HTML escaper handles all special characters', () => {
  assert.equal(escapeHtml('&<>"\''), '&amp;&lt;&gt;&quot;&#39;');
});

test('empty SRT imports into the accessible empty preview state', () => {
  const cues = parseSrt('');
  assert.deepEqual(cues, []);
  const html = renderSubtitlePreview(cues, 0);
  assert.match(html, /role="status"/);
  assert.match(html, /Nenhuma legenda adicionada ainda\./);
  assert.doesNotMatch(html, /class="subtitle-cue is-active"/);
});

test('BOM, whitespace and CRLF-only SRT files normalize to an empty preview', () => {
  for (const source of ['\uFEFF', ' \t\r\n\r\n ', '\uFEFF\r\n\r\n']) {
    const cues = parseSrt(source);
    assert.deepEqual(cues, []);
    const html = renderSubtitlePreview(cues, 0);
    assert.match(html, /role="status"/);
    assert.doesNotMatch(html, /aria-current="true"/);
  }
});
