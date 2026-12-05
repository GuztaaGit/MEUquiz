/** @param {unknown} value */
export function normalizeHttpsUrl(value) {
  if (typeof value !== "string" || value.length === 0 || value.length > 2048) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password) return null;

    // DNS treats a trailing root dot as equivalent; canonicalize it so
    // local-host checks and evidence deduplication use the same hostname.
    const hostname = url.hostname.toLowerCase().replace(/\.$/, "");
    const specialUseSuffixes = [".localhost", ".local", ".internal", ".test", ".invalid", ".onion", ".arpa"];
    if (
      !hostname ||
      !hostname.includes(".") ||
      hostname === "localhost" ||
      specialUseSuffixes.some((suffix) => hostname.endsWith(suffix)) ||
      hostname.includes(":") ||
      /^\d{1,3}(?:\.\d{1,3}){3}$/.test(hostname)
    ) return null;

    url.hostname = hostname;
    url.hash = "";
    return url.toString();
  } catch {
    return null;
  }
}

/**
 * Bound and canonicalize model-suggested sources before evidence matching.
 * Only public HTTPS URLs survive; never coerce arbitrary values into URLs.
 * @param {unknown} sources
 * @param {number} limit
 */
export function sanitizeModelSources(sources, limit = 12) {
  if (!Array.isArray(sources)) return [];
  const max = Number.isInteger(limit) ? Math.max(0, Math.min(limit, 12)) : 12;
  if (max === 0) return [];
  const clean = [];
  for (const source of sources) {
    if (!source || typeof source !== "object" || Array.isArray(source)) continue;
    const url = normalizeHttpsUrl(source.url);
    if (!url) continue;
    const title = typeof source.title === "string" ? source.title.trim().slice(0, 300) : "";
    const why = typeof source.why_it_matters === "string" ? source.why_it_matters.trim().slice(0, 600) : "";
    clean.push({ title: title || url, url, why_it_matters: why });
    if (clean.length >= max) break;
  }
  return clean;
}

/**
 * Keep only bounded, plain-text trend records with canonical public HTTPS URLs.
 * @param {unknown} trends
 * @param {number} limit
 */
export function sanitizeModelTrends(trends, limit = 8) {
  if (!Array.isArray(trends)) return [];
  const max = Number.isInteger(limit) ? Math.max(0, Math.min(limit, 8)) : 8;
  if (max === 0) return [];
  const clean = [];
  const seen = new Set();
  for (const item of trends) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const url = normalizeHttpsUrl(item.source_url);
    if (!url) continue;
    const trend = typeof item.trend === "string" ? item.trend.trim().slice(0, 300) : "";
    const relevance = typeof item.relevance === "string" ? item.relevance.trim().slice(0, 600) : "";
    if (!trend || !relevance) continue;

    // Deduplicate after URL and text normalization. Otherwise repeated model
    // records can crowd out distinct evidence-backed trends at the 8-item cap.
    const key = `${url}\n${trend.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const sourceTitle = typeof item.source_title === "string" ? item.source_title.trim().slice(0, 300) : "";
    clean.push({ trend, relevance, source_title: sourceTitle || url, source_url: url });
    if (clean.length >= max) break;
  }
  return clean;
}

/**
 * Keep only URLs actually returned as Responses web-search citations.
 * @param {Record<string, any>} result
 * @param {Array<{title?: string, url?: string}>} citations
 */
export function mergeEvidence(result, citations) {
  const evidence = new Map();
  for (const citation of Array.isArray(citations) ? citations : []) {
    const url = normalizeHttpsUrl(citation?.url);
    if (url) evidence.set(url, { title: String(citation.title || url).slice(0, 300), url });
  }

  const verified = [...evidence.values()];
  const modelSources = sanitizeModelSources(result.sources);
  result.sources = verified.slice(0, 12).map((source) => ({
    title: source.title,
    url: source.url,
    why_it_matters:
      modelSources.find((item) => normalizeHttpsUrl(item?.url) === source.url)?.why_it_matters ||
      "Fonte efetivamente citada pela ferramenta de pesquisa."
  }));

  result.trends = sanitizeModelTrends(result.trends)
    .filter((trend) => evidence.has(trend.source_url));

  result.evidence_status = verified.length ? "tool_citations_only" : "no_verified_web_citations";
  result.fact_check_notice = verified.length
    ? "As fontes abaixo foram citadas pela ferramenta web nesta execução. Isso não significa que cada afirmação do roteiro esteja comprovada; revise as alegações antes de publicar."
    : "A ferramenta não retornou citações web verificáveis nesta execução. O conteúdo não deve ser tratado como pesquisa factual confirmada.";

  return result;
}
