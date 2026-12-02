const MAX_SOURCES = 8;
const MAX_TITLE = 300;
const MAX_EXCERPT = 600;
const MAX_URL = 2048;

function safeHttpUrl(value) {
  if (typeof value !== "string" || value.length > MAX_URL) return null;
  let url;
  try { url = new URL(value); } catch { return null; }
  if (url.protocol !== "https:" || url.username || url.password) return null;
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (!host || !host.includes(".") || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local")) return null;
  // Citation sources must use public, named HTTPS hosts, not IP literals or local targets.
  if (host.startsWith("[") || /^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return null;
  url.hostname = host;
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
  const validEvidence = normalizeEvidence(Array.isArray(evidence) ? evidence.slice(0, MAX_SOURCES) : []);
  const evidenceCoverage = Math.min(1, validEvidence.length / 3);
  const specificity = Math.min(1, words.size / 18);
  const feasible = Number.isFinite(idea?.estimatedSeconds) && idea.estimatedSeconds >= 15 && idea.estimatedSeconds <= 180 ? 1 : 0.4;
  return Math.round((completeness * 35 + evidenceCoverage * 30 + specificity * 20 + feasible * 15) * 100) / 100;
}

function buildEvidenceBrief(topic, idea, rawSources) {
  if (typeof topic !== "string" || !topic.trim() || topic.length > 500) throw new TypeError("topic is required");
  if (!idea || typeof idea.title !== "string" || !idea.title.trim()) throw new TypeError("idea.title is required");
  const sources = normalizeEvidence(rawSources);
  if (sources.length === 0) throw new Error("At least one valid HTTPS source with an excerpt is required");
  const brief = {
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
    score: scoreIdea(idea, sources),
    status: "draft_requires_human_review"
  };
  const integrity = validateCitationIntegrity(brief);
  if (!integrity.valid) throw new Error("Generated brief failed citation integrity: " + integrity.errors.join("; "));
  return brief;
}

function validateCitationIntegrity(brief) {
  const errors = [];
  const evidence = Array.isArray(brief?.evidence) ? brief.evidence : [];
  const ids = new Set();

  for (const source of evidence) {
    if (!source || typeof source.id !== "string" || !/^S[1-8]$/.test(source.id)) {
      errors.push("evidence contains an invalid citation ID");
      continue;
    }
    if (ids.has(source.id)) errors.push("evidence contains duplicate citation IDs");
    ids.add(source.id);
    if (safeHttpUrl(source.url) !== source.url) errors.push("evidence contains an unsafe or non-normalized URL");
    if (typeof source.title !== "string" || !source.title.trim() ||
        typeof source.excerpt !== "string" || !source.excerpt.trim()) {
      errors.push("evidence source is missing a title or excerpt");
    }
  }

  const factualBasis = brief?.editorialBrief?.factualBasis;
  if (!Array.isArray(factualBasis) || factualBasis.length === 0) {
    errors.push("editorial factual basis is missing");
  } else {
    const basisIds = new Set();
    const sourceById = new Map(evidence.filter(source => source && typeof source.id === "string").map(source => [source.id, source]));
    for (const item of factualBasis) {
      const source = item && sourceById.get(item.citation);
      if (!source) {
        errors.push("factual basis references an unknown citation");
        continue;
      }
      basisIds.add(item.citation);
      if (item.title !== source.title || item.url !== source.url || item.excerpt !== source.excerpt) {
        errors.push("factual basis content does not match its cited source");
      }
    }
    if (basisIds.size !== ids.size) errors.push("factual basis does not cover every evidence source");
  }

  const beats = Array.isArray(brief?.scriptBeats) ? brief.scriptBeats : [];
  if (beats.length === 0) errors.push("script beats are missing");
  for (const beat of beats) {
    const citations = Array.isArray(beat?.citations) ? beat.citations : [];
    for (const citation of citations) {
      if (!ids.has(citation)) errors.push("script beat references an unknown citation");
    }
    if (["Context", "Evidence", "Implication"].includes(beat?.purpose) &&
        !citations.some(citation => ids.has(citation))) {
      errors.push("factual script beat is missing a valid citation");
    }
  }

  if (brief?.status !== "draft_requires_human_review") {
    errors.push("brief must remain in human review");
  }
  return { valid: errors.length === 0, errors };
}

module.exports = { safeHttpUrl, normalizeEvidence, scoreIdea, buildEvidenceBrief, validateCitationIntegrity };
