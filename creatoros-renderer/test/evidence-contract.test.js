const test = require("node:test");
const assert = require("node:assert/strict");

test("only actual HTTPS web-search citations become verified sources", async () => {
  const { mergeEvidence } = await import("../../supabase/functions/_shared/creatoros-evidence.mjs");
  const result = {
    sources: [
      { title: "Model-suggested source", url: "https://invented.example/article", why_it_matters: "Model claim" },
      { title: "Citation label", url: "https://verified.example/report#model-fragment", why_it_matters: "Relevant context" }
    ],
    trends: [
      { trend: "Supported trend", source_url: "https://verified.example/report", relevance: "Evidence exists" },
      { trend: "Unsupported trend", source_url: "https://invented.example/article", relevance: "No citation" }
    ]
  };

  mergeEvidence(result, [
    { title: "Tool citation", url: "https://verified.example/report#citation-fragment" },
    { title: "Unsafe scheme", url: "javascript:alert(1)" },
    { title: "Insecure URL", url: "http://not-https.example" }
  ]);

  assert.equal(result.sources.length, 1);
  assert.equal(result.sources[0].title, "Tool citation");
  assert.equal(result.sources[0].why_it_matters, "Relevant context");
  assert.equal(result.trends.length, 1);
  assert.equal(result.trends[0].trend, "Supported trend");
  assert.equal(result.evidence_status, "tool_citations_only");
  assert.match(result.fact_check_notice, /não significa que cada afirmação/);
});

test("clears unverified model URLs and explicitly marks a research run with no citations", async () => {
  const { mergeEvidence } = await import("../../supabase/functions/_shared/creatoros-evidence.mjs");
  const result = {
    sources: [{ title: "Unverified", url: "https://model-only.example" }],
    trends: [{ trend: "Unverified trend", source_url: "https://model-only.example" }]
  };

  mergeEvidence(result, []);

  assert.deepEqual(result.sources, []);
  assert.deepEqual(result.trends, []);
  assert.equal(result.evidence_status, "no_verified_web_citations");
  assert.match(result.fact_check_notice, /não deve ser tratado como pesquisa factual confirmada/);
});
