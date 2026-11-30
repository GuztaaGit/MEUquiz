import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: cors });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const auth = req.headers.get("Authorization") ?? "";
  if (!auth.startsWith("Bearer ")) return json({ error: "Sessão ausente." }, 401);
  const token = auth.slice(7);
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const openaiKey = Deno.env.get("OPENAI_API_KEY");
  if (!supabaseUrl || !anonKey) return json({ error: "Configuração Supabase incompleta." }, 500);
  if (!openaiKey) return json({ error: "OPENAI_API_KEY ainda não configurada no Supabase Secrets." }, 503);

  // Verify the caller's JWT against Supabase Auth; never trust a user id sent in the body.
  const userResp = await fetch(`${supabaseUrl}/auth/v1/user`, {
    headers: { Authorization: `Bearer ${token}`, apikey: anonKey },
  });
  if (!userResp.ok) return json({ error: "Sessão inválida ou expirada." }, 401);
  const user = await userResp.json();

  let body: any;
  try { body = await req.json(); } catch { return json({ error: "JSON inválido." }, 400); }
  const prompt = typeof body?.prompt === "string" ? body.prompt.trim() : "";
  const niche = typeof body?.niche === "string" ? body.niche.trim().slice(0, 180) : "";
  const platform = typeof body?.platform === "string" ? body.platform.trim().slice(0, 80) : "TikTok / Reels / Shorts";
  if (!prompt) return json({ error: "Escreva o que você quer que o agente produza." }, 400);
  if (prompt.length > 10000) return json({ error: "Prompt muito longo (máximo 10 mil caracteres)." }, 400);

  const instructions = `Você é o CreatorOS Research & Script Agent, um agente de produção de conteúdo que trabalha para o proprietário do CreatorOS.
Faça pesquisa atual quando relevante usando web_search. Não invente fontes, dados, tendências ou estatísticas. Diferencie fatos, hipóteses e recomendações. Responda em português brasileiro, com linguagem natural, sem enrolação.
Produza um pacote que o usuário irá revisar (nunca publique nem execute ações externas):
1) RESUMO DA DIREÇÃO
2) 5 IDEIAS (título, ângulo, público, diferencial, potencial de retenção; evite promessas de viralização)
3) IDEIA RECOMENDADA e por quê
4) BRIEFING (objetivo, público, tom, formato/plataforma, duração, mensagem central, CTA, referências verificáveis)
5) ROTEIRO (gancho 0-3s, cenas/visual, fala/narração, texto na tela, ritmo, CTA; timestamps aproximados para vídeo curto)
6) LEGENDA + 5 opções de título + hashtags relevantes e moderadas
7) CHECKLIST DE REVISÃO (clareza, factualidade, direitos autorais, segurança, adequação)
8) FONTES (links retornados pela pesquisa, quando houver; se não houver, declarar claramente)
Não copie roteiros ou texto de terceiros. Não invente citações. A aprovação humana é obrigatória.`;

  try {
    const apiResp = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: { Authorization: `Bearer ${openaiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "gpt-6.2-sol",
        instructions,
        input: `Nicho: ${niche || "não especificado"}\nPlataforma: ${platform}\nPedido do usuário: ${prompt}`,
        tools: [{ type: "web_search" }],
        max_output_tokens: 5000,
      }),
    });
    const result = await apiResp.json();
    if (!apiResp.ok) {
      const message = result?.error?.message || "Falha na API OpenAI.";
      return json({ error: message }, apiResp.status >= 500 ? 502 : 400);
    }
    const outputText = (result.output || []).flatMap((item: any) =>
      item.type === "message" ? (item.content || []).filter((c: any) => c.type === "output_text").map((c: any) => c.text) : []
    ).join("\n");
    const sources = (result.output || []).flatMap((item: any) =>
      (item.content || []).flatMap((c: any) => (c.annotations || []).filter((a: any) => a.type === "url_citation").map((a: any) => ({ title: a.title, url: a.url }))
    );
    return json({ output: outputText, sources, response_id: result.id, user_id: user.id });
  } catch (e) {
    return json({ error: "Não foi possível conectar ao serviço de IA.", detail: String(e) }, 502);
  }
});