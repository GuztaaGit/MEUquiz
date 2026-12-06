const assert = require("node:assert/strict");

(async () => {
  const { mergeEvidence, normalizeHttpsUrl, sanitizeModelSources, sanitizeModelTrends } =
    await import("../supabase/functions/_shared/creatoros-evidence.mjs");

  assert.equal(normalizeHttpsUrl("https://example.com/article#section"), "https://example.com/article");
  assert.equal(normalizeHttpsUrl("https://example.com./article"), "https://example.com/article", "DNS root dot should be canonicalized");
  assert.equal(normalizeHttpsUrl("https://localhost./article"), null, "root dot must not bypass local hostname checks");
  assert.equal(normalizeHttpsUrl("https://user:pass@example.com/article"), null, "userinfo must not be retained in citations");
  assert.equal(normalizeHttpsUrl("https://localhost/article"), null);
  assert.equal(normalizeHttpsUrl("https://dev.localhost/article"), null);
  assert.equal(normalizeHttpsUrl("https://service.internal/article"), null);
  assert.equal(normalizeHttpsUrl("https://127.0.0.1/article"), null);
  assert.equal(normalizeHttpsUrl("https://[::1]/article"), null);
  assert.equal(normalizeHttpsUrl("https://0x7f000001/article"), null, "hex IPv4 must be rejected after URL canonicalization");
  assert.equal(normalizeHttpsUrl("https://2130706433/article"), null, "integer IPv4 must be rejected after URL canonicalization");
  assert.equal(normalizeHttpsUrl("https://0177.0.0.1/article"), null, "octal IPv4 must be rejected after URL canonicalization");
  assert.equal(normalizeHttpsUrl("https://example.com/article"), "https://example.com/article");
  assert.equal(normalizeHttpsUrl("https://example.com/" + "x".repeat(2048)), null);
  assert.equal(normalizeHttpsUrl({ toString: () => "https://example.com" }), null);

  let getterCalls = 0;
  const hostileSource = {};
  Object.defineProperty(hostileSource, "url", { get() { getterCalls += 1; throw new Error("getter executed"); } });
  Object.defineProperty(hostileSource, "title", { get() { getterCalls += 1; throw new Error("getter executed"); } });
  assert.deepEqual(sanitizeModelSources([hostileSource]), [], "accessor-backed source fields must be ignored");
  const hostileTrend = {};
  Object.defineProperty(hostileTrend, "source_url", { get() { getterCalls += 1; throw new Error("getter executed"); } });
  assert.deepEqual(sanitizeModelTrends([hostileTrend]), [], "accessor-backed trend fields must be ignored");
  let proxyTrapCalls = 0;
  const hostileProxy = new Proxy({}, { getOwnPropertyDescriptor() { proxyTrapCalls += 1; throw new Error("proxy trap executed"); } });
  assert.deepEqual(sanitizeModelSources([hostileProxy]), [], "throwing proxy descriptors must be rejected");
  assert.equal(getterCalls, 0, "sanitization must not invoke accessor properties");
  assert.equal(proxyTrapCalls, 1, "descriptor proxy traps may run but must be caught and not escape");

  const fabricated = {
    sources: [{ title: "Invented source", url: "https://fake.example/story", why_it_matters: "model claim" }],
    trends: [{ trend: "unsupported", source_url: "https://fake.example/story" }]
  };
  mergeEvidence(fabricated, []);
  assert.deepEqual(fabricated.sources, [], "model-provided sources must not become evidence");
  assert.deepEqual(fabricated.trends, [], "trends without tool citations must be discarded");
  assert.equal(fabricated.evidence_status, "no_verified_web_citations");

  const cited = {
    sources: [
      { title: "Model title", url: "https://news.example/item#frag", why_it_matters: "relevant" },
      { title: "Fabricated", url: "https://fake.example/item", why_it_matters: "not grounded" }
    ],
    trends: [
      { trend: "supported", relevance: "Relevant", source_title: "Verified headline", source_url: "https://news.example/item" },
      { trend: "unsupported", source_url: "https://fake.example/item" }
    ]
  };
  mergeEvidence(cited, [
    { title: "Verified headline", url: "https://news.example./item#frag" },
    { title: "Duplicate canonical host", url: "https://news.example/item" }
  ]);
  assert.equal(cited.sources.length, 1, "canonical hostnames should deduplicate citations");
  assert.equal(cited.sources[0].title, "Duplicate canonical host");
  assert.equal(cited.sources[0].url, "https://news.example/item");
  assert.equal(cited.trends.length, 1);
  assert.equal(cited.trends[0].trend, "supported");
  assert.equal(cited.evidence_status, "tool_citations_only");

  const invalid = { sources: [{ url: "javascript:alert(1)" }], trends: [] };
  mergeEvidence(invalid, [{ title: "Bad scheme", url: "javascript:alert(1)" }]);
  assert.deepEqual(invalid.sources, [], "non-HTTPS citation URLs must be rejected");

  console.log("CreatorOS evidence contract tests: OK");
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
