const test = require('node:test');
const assert = require('node:assert/strict');
const { safeHttpUrl, normalizeEvidence, scoreIdea, buildEvidenceBrief, validateCitationIntegrity } = require('./research-evidence');

test('citation URLs accept public HTTPS domains and reject unsafe schemes/targets', () => {
  assert.equal(safeHttpUrl('https://example.org/report'), 'https://example.org/report');
  for (const url of [
    'http://example.org', 'javascript:alert(1)', 'https://user:pass@example.org',
    'https://localhost/admin', 'https://127.0.0.1/', 'https://169.254.169.254/latest/meta-data/',
    'https://service.local/path', 'https://intranet/path', 'https://[::1]/', 'not a URL'
  ]) assert.equal(safeHttpUrl(url), null, url);
});

test('evidence is normalized, deduplicated, bounded, and assigned stable citation IDs', () => {
  const sources = normalizeEvidence([
    { title: ' A ', url: 'https://example.org/a', excerpt: ' Fact one ' },
    { title: 'Duplicate', url: 'https://example.org/a', excerpt: 'Different text' },
    { title: 'Bad', url: 'http://example.org/b', excerpt: 'Ignore' },
    { title: 'B', url: 'https://example.net/b', excerpt: 'Fact two' }
  ]);
  assert.deepEqual(sources.map(s => s.id), ['S1', 'S2']);
  assert.equal(sources[0].title, 'A');
  assert.equal(sources[0].excerpt, 'Fact one');
  assert.ok(sources.every(s => s.title.length <= 300 && s.excerpt.length <= 600));
});

test('brief ties factual basis and script beats to normalized citations', () => {
  const brief = buildEvidenceBrief('Renewable energy', {
    title: 'How solar changes a home', hook: 'A simple bill-saving question',
    angle: 'Explain rooftop solar with practical context', audience: 'homeowners', format: 'vertical video', estimatedSeconds: 60
  }, [
    { title: 'Solar report', url: 'https://example.org/solar', excerpt: 'The report describes installed capacity and trends.' },
    { title: 'Grid overview', url: 'https://example.net/grid', excerpt: 'The overview explains grid integration.' }
  ]);
  assert.equal(brief.status, 'draft_requires_human_review');
  assert.deepEqual(brief.editorialBrief.factualBasis.map(x => x.citation), ['S1', 'S2']);
  assert.deepEqual(brief.scriptBeats[2].citations, ['S1', 'S2']);
  assert.ok(brief.score >= 0 && brief.score <= 100);
});

test('brief refuses to produce factual copy without a valid cited source', () => {
  assert.throws(() => buildEvidenceBrief('Topic', { title: 'Idea' }, [
    { title: 'Unsafe', url: 'http://example.org', excerpt: 'Claim' }
  ]), /HTTPS source/);
});

test('idea score is deterministic and invalid source objects cannot inflate evidence score', () => {
  const idea = { title: 'Clear title', hook: 'A strong opening question', angle: 'Specific explanatory angle', audience: 'new learners', format: 'vertical video', estimatedSeconds: 45 };
  const valid = [
    {title:'A',url:'https://a.example.org',excerpt:'Supported evidence'},
    {title:'B',url:'https://b.example.org',excerpt:'More evidence'}
  ];
  assert.equal(scoreIdea(idea, valid), scoreIdea(idea, valid));
  assert.equal(scoreIdea(idea, [{}, {}, {}]), scoreIdea(idea, []));
  assert.ok(scoreIdea(idea, valid) > scoreIdea({ title: 'x' }, []));
});

test('source count and prompt limits are enforced', () => {
  assert.throws(() => normalizeEvidence(Array(9).fill({title:'x',url:'https://x.example.org',excerpt:'y'})), /too many sources/);
  assert.throws(() => buildEvidenceBrief('x'.repeat(501), {title:'Idea'}, [{title:'Source',url:'https://example.org',excerpt:'Fact'}]), /topic is required/);
});

test('citation integrity validator accepts a generated brief and rejects broken references', () => {
  const brief = buildEvidenceBrief('Energy storage', {
    title: 'Why storage matters', hook: 'What happens after sunset?',
    angle: 'Explain storage using sourced context', audience: 'general audience',
    format: 'vertical video', estimatedSeconds: 45
  }, [
    { title: 'Storage report', url: 'https://example.org/storage', excerpt: 'Storage helps shift electricity over time.' },
    { title: 'Grid report', url: 'https://example.net/grid', excerpt: 'Grid operators balance supply and demand.' }
  ]);
  assert.deepEqual(validateCitationIntegrity(brief), { valid: true, errors: [] });

  const unknown = structuredClone(brief);
  unknown.scriptBeats[2].citations.push('S99');
  assert.equal(validateCitationIntegrity(unknown).valid, false);
  assert.ok(validateCitationIntegrity(unknown).errors.includes('script beat references an unknown citation'));

  const uncited = structuredClone(brief);
  uncited.scriptBeats[2].citations = [];
  assert.ok(validateCitationIntegrity(uncited).errors.includes('factual script beat is missing a valid citation'));

  const mismatched = structuredClone(brief);
  mismatched.editorialBrief.factualBasis = [];
  assert.ok(validateCitationIntegrity(mismatched).errors.includes('editorial factual basis is missing'));

  const tampered = structuredClone(brief);
  tampered.editorialBrief.factualBasis[0].excerpt = 'An unrelated claim not present in the source.';
  assert.ok(validateCitationIntegrity(tampered).errors.includes('factual basis content does not match its cited source'));
});

test('citation integrity validator rejects duplicate IDs and non-review status', () => {
  const brief = buildEvidenceBrief('Grid', { title: 'Grid basics' }, [
    { title: 'One', url: 'https://one.example.org', excerpt: 'One fact.' },
    { title: 'Two', url: 'https://two.example.org', excerpt: 'Two fact.' }
  ]);
  brief.evidence[1].id = brief.evidence[0].id;
  brief.status = 'ready_to_publish';
  const result = validateCitationIntegrity(brief);
  assert.equal(result.valid, false);
  assert.ok(result.errors.includes('evidence contains duplicate citation IDs'));
  assert.ok(result.errors.includes('brief must remain in human review'));
});
