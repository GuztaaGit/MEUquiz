/** @param {unknown} value */
export function normalizeHttpsUrl(value) {
  if (typeof value !== "string" || value.length === 0 || value.length > 2048) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password) return null;

    // DNS treats a trailing root dot as equivalent; canonicalize it so
    // local-host checks and evidence deduplication use the same hostname.
    const hostname = url.hostname.toLowerCase().replace(/\.$/, "");
    if (
      !hostname ||
      hostname === "localhost" ||
      hostname.endsWith(".localhost") ||
      hostname.endsWith(".local") ||
      hostname.endsWith(".internal") ||
      hostname.endsWith(".test") ||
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
  const modelSources = Array.isArray(result.sources) ? result.sources : [];
  result.sources = verified.slice(0, 12).map((source) => ({
    title: source.title,
    url: source.url,
    why_it_matters:
      modelSources.find((item) => normalizeHttpsUrl(item?.url) === source.url)?.why_it_matters ||
      "Fonte efetivamente citada pela ferramenta de pesquisa."
  }));

  result.trends = (Array.isArray(result.trends) ? result.trends : [])
    .filter((trend) => {
      const url = normalizeHttpsUrl(trend?.source_url);
      return url && evidence.has(url);
    })
    .slice(0, 8);

  result.evidence_status = verified.length ? "tool_citations_only" : "no_verified_web_citations";
  result.fact_check_notice = verified.length
    ? "As fontes abaixo foram citadas pela ferramenta web nesta execução. Isso não significa que cada afirmação do roteiro esteja comprovada; revise as alegações antes de publicar."
    : "A ferramenta não retornou citações web verificáveis nesta execução. O conteúdo não deve ser tratado como pesquisa factual confirmada.";

  return result;
}
