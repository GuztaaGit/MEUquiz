const MAX_SOURCES = 8;
const MAX_TITLE = 300;
const MAX_EXCERPT = 600;

function safeHttpUrl(value) {
  if (typeof value !== "string" || value.length > 2048) return null;
  let url;
  try { url = new URL(value); } catch { return null; }
  if (url.protocol !== "https:" || url.username || url.password) return null;
  const host = url.hostname.toLowerCase();
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local")) return null;
  // Reject IP literals entirely: this avoids private/link-local/metadata targets and
  // keeps citation URLs on public, named HTTPS origins.
  if (host.startsWith("[") || /^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return null;
  return url.toString();
}

function normalizeEvidence(items) {
  if (!Array.isArray(items)) throw new TypeError("sources must be an array");
  if (items.length > MAX_SOURCES) throw new RangeError("too many sources");
  const seen = new Set();
  const normalized = [];
  for (const item of items) {
    const url = safeHttpUrl(item?.url);
    const title = typeof item?.title === "string" ? item.title.trim().slice(0, MAX_TITLE) : "";
    const excerpt = typeof item?.excerpt === "string" ? item.excerpt.trim().slice(0, MAX_EXCERPT) : "";
    if (!url || !title || !excerpt) continue;
    if (seen.has(url)) continue;
    seen.add(url);
    normalized.push({ id: "S" + (normalized.length + 1), title, url, excerpt });
  }
  return normalized;
}

function scoreIdea(idea, evidence = []) {
  const text = [idea?.title, idea?.hook, idea?.angle].filter(v => typeof v === "string").join(" ");
  const words = new Set(text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || []);
  const completeness = ["title", "hook", "angle", "audience", "format"].filter(k =>
    typeof idea?.[k] === "string" && idea[k].trim().length >= 8).length / 5;
  const evidenceCoverage = evidence.length ? Math.min(1, evidence.length / 3) : 0;
  const specificity = Math.min(1, words.size / 18);
  const feasible = Number.isFinite(idea?.estimatedSeconds) && idea.estimatedSeconds >= 15 && idea.estimatedSeconds <= 180 ? 1 : 0.4;
  return Math.round((completeness * 35 + evidenceCoverage * 30 + specificity * 20 + feasible * 15) * 100) / 100;
}

function buildEvidenceBrief(topic, idea, rawSources) {
  if (typeof topic !== "string" || !topic.trim() || topic.length > 500) throw new TypeError("topic is required");
  if (!idea || typeof idea.title !== "string" || !idea.title.trim()) throw new TypeError("idea.title is required");
  const sources = normalizeEvidence(rawSources);
  if (sources.length === 0) throw new Error("At least one valid HTTPS source with an excerpt is required");
  return {
    topic: topic.trim(),
    idea: { title: idea.title.trim(), hook: String(idea.hook || "").trim(), angle: String(idea.angle || "").trim() },
    editorialBrief: {
      objective: "Explain the topic accurately and make the cited evidence understandable to the intended audience.",
      angle: String(idea.angle || idea.hook || idea.title).trim(),
      audience: String(idea.audience || "general audience").trim(),
      factualBasis: sources.map(({ id, title, url, excerpt }) => ({ citation: id, title, url, excerpt }))
    },
    scriptBeats: [
      { beat: 1, purpose: "Hook", prompt: String(idea.hook || idea.title).trim(), citations: [] },
      { beat: 2, purpose: "Context", prompt: "Introduce the topic using the factual basis.", citations: sources.slice(0, 2).map(s => s.id) },
      { beat: 3, purpose: "Evidence", prompt: "Explain the strongest sourced finding without extending beyond its excerpt.", citations: sources.map(s => s.id) },
      { beat: 4, purpose: "Implication", prompt: "Explain why the evidence matters; distinguish inference from fact.", citations: sources.map(s => s.id) },
      { beat: 5, purpose: "Close", prompt: "Summarize the supported takeaway and invite a thoughtful next step.", citations: [] }
    ],
    evidence: sources,
    score: scoreIdea({ ...idea, title: idea.title }, sources),
    status: "draft_requires_human_review"
  };
}

module.exports = { safeHttpUrl, normalizeEvidence, scoreIdea, buildEvidenceBrief };
