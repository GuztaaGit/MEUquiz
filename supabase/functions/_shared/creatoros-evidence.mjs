/** @param {unknown} value */
function ownData(value, key) {
  if (!value || (typeof value !== "object" && typeof value !== "function")) return undefined;
  try {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    return descriptor && Object.prototype.hasOwnProperty.call(descriptor, "value")
      ? descriptor.value
      : undefined;
  } catch {
    return undefined;
  }
}

/** @param {unknown} value */
export function normalizeHttpsUrl(value) {
  if (typeof value !== "string" || value.length === 0 || value.length > 2048) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password) return null;
    const hostname = url.hostname.toLowerCase().replace(/\.$/, "");
    const specialUseSuffixes = [".localhost", ".local", ".internal", ".test", ".invalid", ".onion", ".arpa"];
    if (
      !hostname || !hostname.includes(".") || hostname === "localhost" ||
      specialUseSuffixes.some((suffix) => hostname.endsWith(suffix)) ||
      hostname.includes(":") || /^\d{1,3}(?:\.\d{1,3}){3}$/.test(hostname)
    ) return null;
    url.hostname = hostname;
    url.hash = "";
    return url.toString();
  } catch {
    return null;
  }
}

/** @param {unknown} sources @param {number} limit */
export function sanitizeModelSources(sources, limit = 12) {
  if (!Array.isArray(sources)) return [];
  const max = Number.isInteger(limit) ? Math.max(0, Math.min(limit, 12)) : 12;
  if (max === 0) return [];
  const clean = [];
  for (const source of sources) {
    if (!source || typeof source !== "object" || Array.isArray(source)) continue;
    const url = normalizeHttpsUrl(ownData(source, "url"));
    if (!url) continue;
    const rawTitle = ownData(source, "title");
    const rawWhy = ownData(source, "why_it_matters");
    const title = typeof rawTitle === "string" ? rawTitle.trim().slice(0, 300) : "";
    const why = typeof rawWhy === "string" ? rawWhy.trim().slice(0, 600) : "";
    clean.push({ title: title || url, url, why_it_matters: why });
    if (clean.length >= max) break;
  }
  return clean;
}

/** @param {unknown} trends @param {number} limit */
export function sanitizeModelTrends(trends, limit = 8) {
  if (!Array.isArray(trends)) return [];
  const max = Number.isInteger(limit) ? Math.max(0, Math.min(limit, 8)) : 8;
  if (max === 0) return [];
  const clean = [];
  const seen = new Set();
  for (const item of trends) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const url = normalizeHttpsUrl(ownData(item, "source_url"));
    if (!url) continue;
    const rawTrend = ownData(item, "trend");
    const rawRelevance = ownData(item, "relevance");
    const trend = typeof rawTrend === "string" ? rawTrend.trim().slice(0, 300) : "";
    const relevance = typeof rawRelevance === "string" ? rawRelevance.trim().slice(0, 600) : "";
    if (!trend || !relevance) continue;
    const key = url + "\n" + trend.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const rawSourceTitle = ownData(item, "source_title");
    const sourceTitle = typeof rawSourceTitle === "string" ? rawSourceTitle.trim().slice(0, 300) : "";
    clean.push({ trend, relevance, source_title: sourceTitle || url, source_url: url });
    if (clean.length >= max) break;
  }
  return clean;
}

/** @param {Record<string, any>} result @param {Array<{title?: string, url?: string}>} citations */
export function mergeEvidence(result, citations) {
  const evidence = new Map();
  for (const citation of Array.isArray(citations) ? citations : []) {
    const url = normalizeHttpsUrl(ownData(citation, "url"));
    if (url) {
      const rawTitle = ownData(citation, "title");
      evidence.set(url, { title: typeof rawTitle === "string" ? rawTitle.slice(0, 300) : url, url });
    }
  }
  const verified = [...evidence.values()];
  const modelSources = sanitizeModelSources(ownData(result, "sources"));
  result.sources = verified.slice(0, 12).map((source) => ({
    title: source.title,
    url: source.url,
    why_it_matters:
      modelSources.find((item) => item.url === source.url)?.why_it_matters ||
      "Fonte efetivamente citada pela ferramenta de pesquisa."
  }));
  result.trends = sanitizeModelTrends(ownData(result, "trends"))
    .filter((trend) => evidence.has(trend.source_url));
  result.evidence_status = verified.length ? "tool_citations_only" : "no_verified_web_citations";
  result.fact_check_notice = verified.length
    ? "As fontes abaixo foram citadas pela ferramenta web nesta execução. Isso não significa que cada afirmação do roteiro esteja comprovada; revise as alegações antes de publicar."
    : "A ferramenta não retornou citações web verificáveis nesta execução. O conteúdo não deve ser tratado como pesquisa factual confirmada.";
  return result;
}
