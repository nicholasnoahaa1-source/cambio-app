// Confere dólar e euro e envia Web Push para o iPhone, mesmo com o app fechado.
// Roda no GitHub Actions a cada ~5 min (ver .github/workflows/alerts.yml).
import fs from 'node:fs';
import webpush from 'web-push';

const { VAPID_PUBLIC, VAPID_PRIVATE, PUSH_CODE, STATE_FILE = 'state.json', TEST, GITHUB_OUTPUT } = process.env;
const NAMES = { USD: 'Dólar', EUR: 'Euro' };
const fmt = (n, d = 4) => n.toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d });

function output(k, v) { if (GITHUB_OUTPUT) fs.appendFileSync(GITHUB_OUTPUT, `${k}=${v}\n`); }

if (!PUSH_CODE) { console.log('Nenhum iPhone ativado ainda (secret PUSH_CODE vazio).'); process.exit(0); }
if (!VAPID_PUBLIC || !VAPID_PRIVATE) { console.error('Faltam as chaves VAPID.'); process.exit(1); }

let sub, cfg;
try {
  const raw = PUSH_CODE.trim().replace(/^CAMBIO1:/, '');
  ({ s: sub, c: cfg } = JSON.parse(Buffer.from(raw, 'base64').toString('utf8')));
  if (!sub?.endpoint || !sub?.keys) throw new Error('assinatura incompleta');
} catch (e) { console.error('Código de ativação inválido:', e.message); process.exit(1); }

webpush.setVapidDetails('https://nicholasnoahaa1-source.github.io/cambio-app/', VAPID_PUBLIC, VAPID_PRIVATE);

let state = {};
try { state = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8') || '{}'); } catch {}
state.last ??= {}; state.done ??= [];
const before = JSON.stringify(state);

async function send(title, body, tag) {
  try {
    await webpush.sendNotification(sub, JSON.stringify({ title, body, tag }), { TTL: 3600, urgency: 'high' });
    console.log('Enviado:', title, '|', body);
    return true;
  } catch (e) {
    if (e.statusCode === 404 || e.statusCode === 410) {
      console.error('O iPhone cancelou a assinatura. Gere um código novo no app.');
    } else console.error('Falha ao enviar:', e.statusCode, e.body || e.message);
    process.exitCode = 1;
    return false;
  }
}

// Consulta AwesomeAPI e Yahoo Finance ao mesmo tempo e usa, para cada moeda,
// a cotação mais recente. (A AwesomeAPI para de atualizar à noite; o Yahoo não.)
async function awesome() {
  const r = await fetch('https://economia.awesomeapi.com.br/json/last/USD-BRL,EUR-BRL');
  if (!r.ok) throw new Error(`AwesomeAPI respondeu ${r.status}`);
  const j = await r.json(), out = {};
  for (const c of ['USD', 'EUR']) out[c] = { bid: +j[c + 'BRL'].bid, ts: +j[c + 'BRL'].timestamp * 1000, src: 'AwesomeAPI' };
  return out;
}
async function yahoo() {
  const out = {};
  await Promise.all(['USD', 'EUR'].map(async c => {
    const r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${c}BRL=X?interval=1m&range=1d`, { headers: { 'User-Agent': 'Mozilla/5.0' } });
    if (!r.ok) throw new Error(`Yahoo respondeu ${r.status}`);
    const m = (await r.json()).chart.result[0].meta;
    out[c] = { bid: m.regularMarketPrice, ts: m.regularMarketTime * 1000, src: 'Yahoo' };
  }));
  return out;
}
async function getQuotes() {
  const [a, y] = await Promise.allSettled([awesome(), yahoo()]);
  if (a.status === 'rejected') console.log(a.reason.message);
  if (y.status === 'rejected') console.log(y.reason.message);
  const A = a.value || {}, Y = y.value || {}, q = {};
  for (const c of ['USD', 'EUR']) {
    const best = [A[c], Y[c]].filter(x => x && x.bid > 0).sort((p, n) => n.ts - p.ts)[0];
    if (!best) throw new Error('nenhuma fonte respondeu');
    q[c + 'BRL'] = best;
    console.log(`Fonte ${c}: ${best.src} (${new Date(best.ts).toLocaleTimeString('pt-BR')})`);
  }
  return q;
}
let q;
try { q = await getQuotes(); } catch (e) { console.error('Cotação indisponível:', e.message); process.exit(0); }

if (TEST === 'true') {
  const v = +q.USDBRL.bid;
  await send('Teste do Câmbio', `Alertas com o app fechado funcionando. Dólar agora R$ ${fmt(v)}`, 'cambio-test');
}

for (const c of ['USD', 'EUR']) {
  const v = +q[c + 'BRL']?.bid;
  if (!v) continue;
  console.log(`${c}: R$ ${fmt(v)}`);

  if (cfg[c]) {
    const ref = state.last[c];
    if (ref == null) state.last[c] = v;
    else {
      const pct = (v - ref) / ref * 100;
      if (Math.abs(pct) >= cfg.thr) {
        const up = pct > 0;
        if (await send(`${NAMES[c]} ${up ? 'subiu' : 'caiu'} ${fmt(Math.abs(pct), 2)}%`,
          `Agora R$ ${fmt(v)}, antes R$ ${fmt(ref)}`, 'cambio-' + c)) state.last[c] = v;
      }
    }
  }

  for (const t of cfg.targets || []) {
    if (t.cur !== c) continue;
    const key = `${t.cur}-${t.dir}-${t.val}`;
    if (state.done.includes(key)) continue;
    if ((t.dir === 'above' && v >= t.val) || (t.dir === 'below' && v <= t.val)) {
      if (await send(`${NAMES[c]} ${t.dir === 'above' ? 'passou de' : 'ficou abaixo de'} R$ ${fmt(t.val, 2)}`,
        `Preço-alvo atingido: R$ ${fmt(v)}`, 'cambio-' + c)) state.done.push(key);
    }
  }
}

// Grava ao menos uma vez por dia para o GitHub não pausar o agendamento por inatividade.
state.day = new Date().toISOString().slice(0, 10);
fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
output('changed', JSON.stringify(state) !== before ? 'true' : 'false');
