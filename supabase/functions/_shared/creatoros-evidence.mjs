/** @param {unknown} value */
export function normalizeHttpsUrl(value) {
  try {
    const url = new URL(String(value));
    if (url.protocol !== "https:") return null;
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
