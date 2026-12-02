/* CreatorOS Hook Lab — provider-neutral adaptation of the MIT viral-hooks skill.
 * Source inspiration: https://github.com/vyralcontent/content-skills/tree/main/skills/viral-hooks
 * Adapted for CreatorOS: no external calls, no claim of guaranteed virality.
 */
"use strict";
(function(root){
  const STOP=new Set(["o","a","os","as","de","do","da","dos","das","e","em","no","na","para","por","com","um","uma","se","que","como","sobre"]);
  const clean=value=>String(value||"").replace(/\\s+/g," ").trim();
  const words=value=>clean(value).toLowerCase().replace(/[^\\p{L}\\p{N}\\s]/gu," ").split(/\\s+/).filter(Boolean);
  function scoreHook(verbal,visual,onScreen){
    const v=clean(verbal),vis=clean(visual),text=clean(onScreen),w=words(v),tw=words(text);
    const checks={
      specific:w.some(x=>/\\d/.test(x))||w.filter(x=>x.length>=6&&!STOP.has(x)).length>=2,
      payoff:/(como|por que|porque|erro|segredo|antes|depois|resultado|descubra|muda|econom|evit|aprend|vale|funciona|pare|teste|revel)/i.test(v),
      concise:w.length>=4&&w.length<=16,
      noFiller:!/^((oi|ol[aá]|bom dia|pessoal|gente|hoje eu vou|nesse v[ií]deo|vamos falar)\\b)/i.test(v),
      visualReady:vis.length>=12,
      textLayer:tw.length>=3&&tw.length<=7
    };
    const score=Math.round(Object.values(checks).filter(Boolean).length/6*100);
    const feedback=[];
    if(!checks.specific)feedback.push("Inclua um detalhe concreto, número ou assunto específico.");
    if(!checks.payoff)feedback.push("Deixe claro o benefício, descoberta ou tensão.");
    if(!checks.concise)feedback.push("Ajuste a fala para cerca de 4–16 palavras (aprox. 3 segundos).");
    if(!checks.noFiller)feedback.push("Retire a introdução genérica e comece pela ideia.");
    if(!checks.visualReady)feedback.push("Descreva uma ação/primeiro quadro visual observável.");
    if(!checks.textLayer)feedback.push("Texto na tela: use 3–7 palavras para funcionar sem áudio.");
    return {score,checks,feedback,verbal:v,visual:vis,on_screen_text:text};
  }
  function candidates(topic,seed){
    const t=clean(topic)||"essa ideia",s=clean(seed);
    const list=[
      ["Curiosity gap","Tem um detalhe sobre "+t+" que muda tudo."],
      ["Contrarian","O que quase todo mundo erra sobre "+t+"."],
      ["Mistake","Se você faz isso com "+t+", pare por 3 segundos."],
      ["Concrete payoff","Entenda "+t+" em menos de 30 segundos."],
      ["Investigation","Eu fui investigar "+t+" e encontrei algo inesperado."],
      ["Before / after","Antes de tentar "+t+", veja isto."],
      ["Open loop","A parte mais importante de "+t+" quase sempre fica de fora."],
      ["Direct challenge","Você consegue explicar "+t+" sem cometer este erro?"]
    ];
    if(s)list.unshift(["Original / refined",s]);
    return list.slice(0,9).map(([archetype,verbal])=>{
      const onScreen=words(verbal).slice(0,5).join(" ");
      const visual="Primeiro quadro: mostrar "+t+" em ação; usar um close-up ou comparação visual clara.";
      return {archetype,verbal,visual,on_screen_text:onScreen,audit:scoreHook(verbal,visual,onScreen)};
    });
  }
  const api={scoreHook,candidates};
  if(typeof module!=="undefined"&&module.exports)module.exports=api;
  if(root)root.CreatorOSHookAudit=api;
})(typeof window!=="undefined"?window:globalThis);
