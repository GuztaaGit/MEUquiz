import test from "node:test";
import assert from "node:assert/strict";
import { sanitizeModelSources, sanitizeModelTrends, mergeEvidence } from "../supabase/functions/_shared/creatoros-evidence.mjs";

test("model sources are canonicalized, bounded, and filtered through public HTTPS policy", () => {
  const sources = sanitizeModelSources([
    null,
    "https://example.org/not-an-object",
    { title: "  Source A  ", url: "https://example.org./report#section", why_it_matters: "  Context  " },
    { title: "Unsafe scheme", url: "http://example.org/report" },
    { title: "Local host", url: "https://localhost/private" },
    { title: "Single-label intranet host", url: "https://metadata/latest" },
    { title: "Single-label router host", url: "https://router/admin" },
    { title: "Reserved invalid TLD", url: "https://host.invalid/report" },
    { title: "Reserved onion TLD", url: "https://hidden.onion/report" },
    { title: "IP literal", url: "https://169.254.169.254/latest/meta-data/" },
    { title: "Credential URL", url: "https://user:pass@example.org/report" }
  ]);

  assert.deepEqual(sources, [{
    title: "Source A",
    url: "https://example.org/report",
    why_it_matters: "Context"
  }]);
});

test("model source sanitizer caps fields and respects the maximum result count", () => {
  const sources = Array.from({ length: 20 }, (_, index) => ({
    title: "T".repeat(400),
    url: `https://source${index}.example.org/path`,
    why_it_matters: "W".repeat(900)
  }));

  const clean = sanitizeModelSources(sources, 4);
  assert.equal(clean.length, 4);
  assert.ok(clean.every((item) => item.title.length === 300));
  assert.ok(clean.every((item) => item.why_it_matters.length === 600));
  assert.deepEqual(sanitizeModelSources(sources, 0), []);
});

test("evidence merge canonicalizes trend URLs and keeps only tool-cited sources", () => {
  const result = {
    sources: [{ title: "Source", url: "https://example.org./report#fragment", why_it_matters: "Relevant" }],
    trends: [
      { trend: "Verified", relevance: "Relevant", source_title: "Source", source_url: "https://example.org/report#other" },
      { trend: "Unverified", relevance: "Guess", source_title: "Guess", source_url: "https://other.example.org/" },
      { trend: "Unsafe", relevance: "Bad", source_title: "Bad", source_url: "http://example.org/" }
    ]
  };
  mergeEvidence(result, [{ title: "Source", url: "https://example.org/report" }]);

  assert.equal(result.sources.length, 1);
  assert.equal(result.sources[0].url, "https://example.org/report");
  assert.deepEqual(result.trends, [{
    trend: "Verified",
    relevance: "Relevant",
    source_title: "Source",
    source_url: "https://example.org/report"
  }]);
});

test("trend sanitizer canonicalizes URLs, rejects non-string fields, and bounds output", () => {
  const trends = sanitizeModelTrends([
    null,
    { trend: { text: "injected" }, relevance: "why", source_url: "https://example.org/a" },
    { trend: "missing relevance", relevance: {}, source_url: "https://example.org/b" },
    { trend: "  Verified trend  ", relevance: "  " + "R".repeat(700) + "  ", source_title: "  " + "T".repeat(400) + "  ", source_url: "https://example.org./story#fragment" },
    ...Array.from({ length: 12 }, (_, index) => ({ trend: "Trend " + index, relevance: "Relevant", source_url: "https://source" + index + ".example.org/" }))
  ]);
  assert.equal(trends.length, 8);
  assert.equal(trends[0].trend, "Verified trend");
  assert.equal(trends[0].source_url, "https://example.org/story");
  assert.equal(trends[0].relevance.length, 600);
  assert.equal(trends[0].source_title.length, 300);
  assert.ok(trends.every((item) => typeof item.trend === "string" && typeof item.relevance === "string"));
  assert.deepEqual(sanitizeModelTrends(trends, 0), []);
});

test("evidence merge never coerces object-valued trend text into strings", () => {
  const result = {
    sources: [],
    trends: [
      { trend: { toString: "unsafe" }, relevance: "Relevant", source_url: "https://example.org/story" },
      { trend: "Verified", relevance: "Relevant", source_url: "https://example.org/story" }
    ]
  };
  mergeEvidence(result, [{ title: "Story", url: "https://example.org/story" }]);
  assert.deepEqual(result.trends, [{
    trend: "Verified",
    relevance: "Relevant",
    source_title: "https://example.org/story",
    source_url: "https://example.org/story"
  }]);
});


test("trend sanitizer deduplicates canonical source and case-insensitive trend text before applying cap", () => {
  const trends = sanitizeModelTrends([
    { trend: "Unique A", relevance: "first", source_url: "https://example.org./story#one" },
    { trend: " unique a ", relevance: "duplicate", source_url: "https://example.org/story#two" },
    { trend: "Unique B", relevance: "second", source_url: "https://example.org/story" },
    { trend: "Unique C", relevance: "third", source_url: "https://example.org/story" }
  ], 3);

  assert.deepEqual(trends.map((item) => item.trend), ["Unique A", "Unique B", "Unique C"]);
  assert.equal(trends.length, 3);
});
