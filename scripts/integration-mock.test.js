const assert = require('node:assert/strict');

process.env.SUPABASE_URL = 'https://mock-project.supabase.co';
process.env.SUPABASE_ANON_KEY = 'mock-anon-key';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'mock-service-role-key';
process.env.QUIZ_SIGNING_SECRET = 'mock-quiz-signing-secret-with-enough-entropy';
process.env.GEMINI_API_KEY = 'mock-gemini-key';
process.env.ADMIN_EMAILS = 'admin@electrolearn.test';
process.env.ASAAS_API_KEY = 'mock-asaas-key';

const axios = require('axios');
const checkoutPayloads = [];
const analyticsRows = [];

const user = {
  id: '00000000-0000-4000-8000-000000000001',
  email: 'admin@electrolearn.test',
  user_metadata: { name: 'Aluno de teste' }
};

const profile = {
  id: user.id,
  email: user.email,
  name: 'Aluno de teste',
  subscription_status: 'active',
  subscription_plan: 'monthly',
  access_until: new Date(Date.now() + 30 * 86400000).toISOString(),
  asaas_subscription_id: 'sub_mock_123',
  score: 0,
  progress: {},
  lesson_progress: {},
  quiz_scores: {},
  level_access_mode: 'progressive',
  level_access_levels: []
};

const quiz = [
  { type: 'tf', question: 'Corrente elétrica é medida em ampères?', answer: 'Verdadeiro', explanation: 'O ampère é a unidade de corrente.' },
  { type: 'tf', question: 'Tensão elétrica é medida em watts?', answer: 'Falso', explanation: 'Tensão é medida em volts.' },
  { type: 'tf', question: 'Um disjuntor ajuda a proteger o circuito?', answer: 'Verdadeiro', explanation: 'Ele interrompe situações anormais.' },
  { type: 'tf', question: 'É seguro trabalhar sempre com o circuito energizado?', answer: 'Falso', explanation: 'O circuito deve ser desenergizado.' },
  { type: 'disc', question: 'O que é tensão elétrica?', answer: 'É a diferença de potencial elétrico entre dois pontos.', explanation: 'A tensão impulsiona a corrente.' },
  { type: 'disc', question: 'O que é corrente elétrica?', answer: 'É o movimento ordenado de cargas elétricas.', explanation: 'Corrente representa o fluxo de cargas.' },
  { type: 'disc', question: 'Para que serve um disjuntor?', answer: 'Protege o circuito contra sobrecorrentes e curtos-circuitos.', explanation: 'O disjuntor interrompe correntes perigosas.' },
  { type: 'disc', question: 'Qual cuidado básico antecede uma intervenção?', answer: 'Desenergizar, bloquear e verificar a ausência de tensão.', explanation: 'A segurança vem antes da intervenção.' }
];

function geminiPayload(text) {
  return { candidates: [{ content: { parts: [{ text }] } }] };
}

function requestText(config) {
  return config?.contents?.[0]?.parts?.find(part => part.text)?.text || '';
}

axios.get = async (url, config = {}) => {
  if (url.includes('/rest/v1/conversion_analytics_events')) return { data: analyticsRows.slice() };
  if (url.endsWith('/auth/v1/user')) return { data: user };
  if (url.includes('/rest/v1/profiles?')) return { data: [{ ...profile }] };
  throw new Error(`GET não simulado: ${url}`);
};

axios.patch = async (url, payload) => {
  if (!url.includes('/rest/v1/profiles?')) throw new Error(`PATCH não simulado: ${url}`);
  Object.assign(profile, payload);
  return { data: null };
};

axios.delete = async url => {
  if (url.includes('/rest/v1/conversion_analytics_events')) { const cutoff=decodeURIComponent(url.split('created_at=lt.')[1]||''); if(cutoff) for(let i=analyticsRows.length-1;i>=0;i--) if(analyticsRows[i].created_at<cutoff)analyticsRows.splice(i,1); return {data:null}; }
  if (!url.includes('/subscriptions/sub_mock_123')) throw new Error(`DELETE não simulado: ${url}`);
  return { data: null };
};

axios.post = async (url, payload) => {
  if (url.includes('/rest/v1/conversion_analytics_events')) { for(const row of payload) analyticsRows.push({...row,created_at:new Date().toISOString()}); return {data:null}; }
  if (url.includes('/checkouts')) { checkoutPayloads.push(payload); return { data: { url: `https://checkout.asaas.test/mock-${checkoutPayloads.length}` } }; }
  if (!url.includes('generativelanguage.googleapis.com')) throw new Error(`POST não simulado: ${url}`);
  const prompt = requestText(payload);
  if (prompt.includes('Crie 8 perguntas')) return { data: geminiPayload(JSON.stringify(quiz)) };
  if (prompt.includes('Corrija somente as respostas discursivas')) {
    const results = quiz.slice(4).map((question, offset) => ({
      index: offset + 4,
      correct: true,
      feedback: 'Resposta tecnicamente correta.',
      missing: '',
      idealAnswer: question.answer
    }));
    return { data: geminiPayload(JSON.stringify({ results })) };
  }
  throw new Error(`Prompt Gemini não simulado: ${prompt.slice(0, 80)}`);
};

const app = require('../server');

async function main() {
  const server = app.listen(0);
  await new Promise(resolve => server.once('listening', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const headers = { Authorization: 'Bearer mock-user-token', 'Content-Type': 'application/json' };

  async function request(path, options = {}) {
    return fetch(`${baseUrl}${path}`, { headers, ...options });
  }

  async function json(path, options = {}) {
    const response = await request(path, options);
    const body = await response.json();
    return { response, body };
  }

  try {
    const health = await fetch(`${baseUrl}/api/health`);
    assert.equal(health.status, 200);
    assert.equal(health.headers.get('x-content-type-options'), 'nosniff');
    assert.match(health.headers.get('content-security-policy') || '', /frame-ancestors 'none'/);

    const asset = await fetch(`${baseUrl}/assets/professional.css`);
    assert.equal(asset.status, 200);
    assert.equal(asset.headers.get('strict-transport-security'), 'max-age=31536000; includeSubDomains');

    const creatoros = await fetch(`${baseUrl}/creatoros`);
    assert.equal(creatoros.status, 200);
    assert.equal(new URL(creatoros.url).pathname, '/creatoros');
    assert.equal(creatoros.headers.get('cache-control'), 'no-store, max-age=0, must-revalidate');
    const creatorosHtml = await creatoros.text();
    assert.match(creatorosHtml, /<title>CreatorOS Studio<\/title>/);
    assert.match(creatorosHtml, /href="\/creatoros\/manifest\.json"/);
    assert.match(creatorosHtml, /@supabase\/supabase-js@2/);
    assert.match(creatorosHtml, /<style>/);

    const creatorosSlash = await fetch(`${baseUrl}/creatoros/`);
    assert.equal(creatorosSlash.status, 200);
    assert.equal(new URL(creatorosSlash.url).pathname, '/creatoros/');

    const creatorosManifest = await fetch(`${baseUrl}/creatoros/manifest.json`);
    assert.equal(creatorosManifest.status, 200);
    assert.match(creatorosManifest.headers.get('content-type') || '', /application\/json/);
    const manifest = await creatorosManifest.json();
    assert.equal(manifest.start_url, '/creatoros/');
    assert.equal(manifest.scope, '/creatoros/');

    const weeklyPix = await json('/api/create-checkout', { method: 'POST', body: JSON.stringify({ plan: 'weekly', method: 'pix' }) });
    assert.equal(weeklyPix.response.status, 200);
    assert.match(weeklyPix.body.url, /^https:\/\/checkout\.asaas\.test\//);
    assert.equal(checkoutPayloads[0].billingTypes[0], 'PIX');
    assert.equal(checkoutPayloads[0].chargeTypes[0], 'DETACHED', 'PIX deve ser pagamento avulso, sem recorrência.');
    assert.equal(checkoutPayloads[0].items[0].value, 21.9);

    const monthlyCard = await json('/api/create-checkout', { method: 'POST', body: JSON.stringify({ plan: 'monthly', method: 'card' }) });
    assert.equal(monthlyCard.response.status, 200);
    assert.equal(checkoutPayloads[1].billingTypes[0], 'CREDIT_CARD');
    assert.equal(checkoutPayloads[1].chargeTypes[0], 'RECURRENT', 'Cartão deve criar recorrência.');
    assert.equal(checkoutPayloads[1].subscription.cycle, 'MONTHLY');
    assert.equal(checkoutPayloads[1].items[0].value, 75.99);

    const invalidCheckout = await json('/api/create-checkout', { method: 'POST', body: JSON.stringify({ plan: 'unknown', method: 'pix' }) });
    assert.equal(invalidCheckout.response.status, 400, 'Plano inválido não deve abrir checkout.');

    const analyticsSession='00000000-0000-4000-8000-000000000099';
    const analyticsEvents=['landing_view','pricing_view','pricing_click','signup_start','signup_submit','signup_email_sent','signup_confirmed','checkout_start','payment_confirmed'].map(event=>({event,plan:'monthly',method:'card',source:'instagram',device:'mobile'}));
    const analyticsPost=await json('/api/analytics/events',{method:'POST',body:JSON.stringify({sessionId:analyticsSession,events:analyticsEvents})});
    assert.equal(analyticsPost.response.status,202);
    assert.equal(analyticsPost.body.accepted,5,'A API deve limitar cada lote a cinco eventos.');
    assert.equal(analyticsRows.length,5);
    const analyticsPost2=await json('/api/analytics/events',{method:'POST',body:JSON.stringify({sessionId:analyticsSession,events:analyticsEvents.slice(5)})});
    assert.equal(analyticsPost2.response.status,202);
    assert.equal(analyticsPost2.body.accepted,4);
    assert.equal(analyticsRows.length,9);
    assert.ok(analyticsRows.every(row=>!Object.hasOwn(row,'user_id')&&!Object.hasOwn(row,'email')&&!Object.hasOwn(row,'ip')),'Nenhuma identificação pessoal deve ser persistida.');
    const invalidAnalytics=await json('/api/analytics/events',{method:'POST',body:JSON.stringify({sessionId:'invalid',event:'landing_view'})});
    assert.equal(invalidAnalytics.response.status,400,'Sessões inválidas devem ser rejeitadas.');
    const analyticsDashboard=await json('/api/admin/conversion-analytics?days=30');
    assert.equal(analyticsDashboard.response.status,200);
    assert.equal(analyticsDashboard.body.funnel[0].sessions,1);
    assert.equal(analyticsDashboard.body.funnel[2].sessions,1);
    assert.equal(analyticsDashboard.body.funnel[4].sessions,1);
    assert.equal(analyticsDashboard.body.funnel[6].sessions,1,'A confirmação de cadastro deve ser registrada.');
    assert.equal(analyticsDashboard.body.funnel[7].sessions,1,'O checkout deve ser registrado no segundo lote.');
    assert.equal(analyticsDashboard.body.funnel[8].sessions,1,'O pagamento confirmado deve ser registrado no segundo lote.');
    assert.equal(analyticsDashboard.body.sources[0].key,'instagram');
    assert.equal(analyticsDashboard.body.days,30);

    const initial = await json('/api/my-progress');
    assert.equal(initial.response.status, 200);
    assert.deepEqual(initial.body.progress, {});

    const forgedProgress = await json('/api/my-progress', {
      method: 'PUT',
      body: JSON.stringify({ progress: { 60: 100 }, score: 999999 })
    });
    assert.equal(forgedProgress.response.status, 409);
    assert.deepEqual(profile.progress, {});

    const lesson = await json('/api/learning/levels/1/lessons/0/complete', { method: 'POST' });
    assert.equal(lesson.response.status, 200);
    assert.equal(lesson.body.levelProgress, 20);

    const generated = await json('/api/generate-quiz', {
      method: 'POST',
      body: JSON.stringify({ levelId: 1, levelTitle: 'Conceitos básicos', topics: 'tensão e corrente' })
    });
    assert.equal(generated.response.status, 200);
    assert.equal(generated.body.questions.length, 8);
    assert.ok(generated.body.attemptToken);
    assert.ok(generated.body.questions.every(question => !Object.hasOwn(question, 'answer')));

    const answers = quiz.map(question => question.answer);
    const graded = await json('/api/grade-quiz', {
      method: 'POST',
      body: JSON.stringify({ levelId: 1, attemptToken: generated.body.attemptToken, answers })
    });
    assert.equal(graded.response.status, 200);
    assert.equal(graded.body.quizPercent, 100);
    assert.equal(graded.body.levelProgress, 60);

    const levelTwo = await json('/api/generate-quiz', {
      method: 'POST',
      body: JSON.stringify({ levelId: 2, levelTitle: 'Lei de Ohm', topics: 'tensão, corrente e resistência' })
    });
    assert.equal(levelTwo.response.status, 200, 'O nível seguinte deve liberar quando o anterior alcançar 50%.');

    const levelThree = await json('/api/generate-quiz', {
      method: 'POST',
      body: JSON.stringify({ levelId: 3, levelTitle: 'Potência elétrica', topics: 'potência e energia' })
    });
    assert.equal(levelThree.response.status, 403, 'Um nível posterior não pode ser acessado antecipadamente.');
    assert.equal(levelThree.body.levelBlocked, true);

    const tokenParts = generated.body.attemptToken.split('.');
    const middle = Math.floor(tokenParts[1].length / 2);
    tokenParts[1] = `${tokenParts[1].slice(0, middle)}${tokenParts[1][middle] === 'A' ? 'B' : 'A'}${tokenParts[1].slice(middle + 1)}`;
    const tampered = tokenParts.join('.');
    const originalConsoleError = console.error;
    console.error = () => {};
    let tamperedAttempt;
    try {
      tamperedAttempt = await json('/api/grade-quiz', {
        method: 'POST',
        body: JSON.stringify({ levelId: 1, attemptToken: tampered, answers })
      });
    } finally {
      console.error = originalConsoleError;
    }
    assert.equal(tamperedAttempt.response.status, 400);

    await json('/api/learning/levels/1/lessons/1/complete', { method: 'POST' });
    const completed = await json('/api/learning/levels/1/lessons/2/complete', { method: 'POST' });
    assert.equal(completed.response.status, 200);
    assert.equal(completed.body.levelProgress, 100);
    assert.equal(completed.body.levelCompleted, true);

    // Mesmo com o acesso expirado, o usuário deve conseguir cancelar a recorrência.
    profile.access_until = new Date(Date.now() - 1000).toISOString();
    const cancel = await json('/api/subscription/cancel', { method: 'POST' });
    assert.equal(cancel.response.status, 200, 'Cancelamento deve funcionar mesmo sem acesso ativo.');
    assert.equal(profile.subscription_status, 'cancelled');
    assert.equal(profile.asaas_subscription_id, null);

    console.log('Integração simulada aprovada: checkout PIX/cartão, preços, recorrência, segurança, progresso, quiz, bloqueio de níveis e cancelamento após expiração.');
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
