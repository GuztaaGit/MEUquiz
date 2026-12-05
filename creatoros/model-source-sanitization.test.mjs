import test from "node:test";
import assert from "node:assert/strict";
import { sanitizeModelSources, mergeEvidence } from "../supabase/functions/_shared/creatoros-evidence.mjs";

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
