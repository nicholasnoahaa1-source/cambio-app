// Câmbio — widget para iPhone (app Scriptable)
// Tamanhos: pequeno, médio, grande e Tela Bloqueada.
// No widget pequeno, escreva EUR em "Parameter" para mostrar o euro.

const APP_URL = 'https://nicholasnoahaa1-source.github.io/cambio-app/';
const API = 'https://economia.awesomeapi.com.br/json';
const INK = new Color('#000000'), PAPER = new Color('#ffffff'), MUT = new Color('#9a9a9a'), LINE = new Color('#ffffff', 0.14);
const NAMES = { USD: 'Dólar', EUR: 'Euro' }, SYM = { USD: '$', EUR: '€' };

const fmt = (n, d = 4) => n.toFixed(d).replace('.', ',');

async function json(url) { const r = new Request(url); r.timeoutInterval = 15; return r.loadJSON(); }

async function getData() {
  const out = {};
  try {
    const last = await json(`${API}/last/USD-BRL,EUR-BRL`);
    for (const c of ['USD', 'EUR']) {
      const q = last[c + 'BRL'];
      out[c] = { bid: +q.bid, pct: +q.pctChange, high: +q.high, low: +q.low, ts: +q.timestamp * 1000 };
    }
  } catch (e) {
    // Reserva: Yahoo Finance
    for (const c of ['USD', 'EUR']) {
      const m = (await json(`https://query1.finance.yahoo.com/v8/finance/chart/${c}BRL=X?interval=1m&range=1d`)).chart.result[0].meta;
      out[c] = { bid: m.regularMarketPrice, pct: (m.regularMarketPrice / m.chartPreviousClose - 1) * 100, ts: Date.now() };
    }
  }
  for (const c of ['USD', 'EUR']) {
    try {
      const h = await json(`${API}/${c}-BRL/40`);
      const s = h.map(x => ({ t: +x.timestamp, v: +x.bid })).sort((a, b) => a.t - b.t).map(x => x.v);
      s.push(out[c].bid);
      out[c].series = s;
    } catch (e) { out[c].series = [out[c].bid, out[c].bid]; }
  }
  // Guarda a última leitura para mostrar algo mesmo sem internet
  const fm = FileManager.local(), p = fm.joinPath(fm.documentsDirectory(), 'cambio-cache.json');
  fm.writeString(p, JSON.stringify(out));
  return out;
}

async function loadData() {
  try { return { d: await getData(), stale: false }; }
  catch (e) {
    const fm = FileManager.local(), p = fm.joinPath(fm.documentsDirectory(), 'cambio-cache.json');
    if (fm.fileExists(p)) return { d: JSON.parse(fm.readString(p)), stale: true };
    throw e;
  }
}

// Mini-gráfico desenhado em branco sobre fundo preto
function spark(series, w, h) {
  const ctx = new DrawContext();
  ctx.size = new Size(w, h); ctx.opaque = false; ctx.respectScreenScale = true;
  const mn = Math.min(...series), mx = Math.max(...series), pad = (mx - mn) * 0.15 || mx * 0.001;
  const lo = mn - pad, hi = mx + pad;
  const pts = series.map((v, i) => new Point(i / (series.length - 1) * (w - 6) + 1, h - 4 - (v - lo) / (hi - lo) * (h - 8)));
  const area = new Path();
  area.move(new Point(pts[0].x, h)); area.addLines(pts); area.addLine(new Point(pts[pts.length - 1].x, h)); area.closeSubpath();
  ctx.addPath(area); ctx.setFillColor(new Color('#ffffff', 0.12)); ctx.fillPath();
  const line = new Path(); line.addLines(pts);
  ctx.addPath(line); ctx.setStrokeColor(PAPER); ctx.setLineWidth(2); ctx.strokePath();
  // linha tracejada na abertura
  const base = pts[0].y;
  for (let x = 0; x < w; x += 6) { const p = new Path(); p.move(new Point(x, base)); p.addLine(new Point(x + 2, base)); ctx.addPath(p); ctx.setStrokeColor(new Color('#ffffff', 0.25)); ctx.setLineWidth(1); ctx.strokePath(); }
  const e = pts[pts.length - 1];
  ctx.setFillColor(PAPER); ctx.fillEllipse(new Rect(e.x - 3.5, e.y - 3.5, 7, 7));
  return ctx.getImage();
}

function text(stack, s, size, weight, color = PAPER) {
  const t = stack.addText(s);
  t.font = weight === 'bold' ? Font.boldSystemFont(size) : weight === 'semibold' ? Font.semiboldSystemFont(size) : weight === 'light' ? Font.lightSystemFont(size) : Font.systemFont(size);
  t.textColor = color; t.lineLimit = 1; t.minimumScaleFactor = 0.5;
  return t;
}

// Alta: etiqueta branca cheia. Queda: só contorno. (Sem depender de cor.)
function chip(stack, pct, size = 11) {
  const up = pct >= 0, c = stack.addStack();
  c.setPadding(3, 7, 3, 7); c.cornerRadius = 9; c.centerAlignContent();
  if (up) c.backgroundColor = PAPER; else { c.borderColor = PAPER; c.borderWidth = 1; }
  text(c, `${up ? '▲ +' : '▼ −'}${fmt(Math.abs(pct), 2)}%`, size, 'semibold', up ? INK : PAPER);
}

function coin(stack, c, d = 22) {
  const s = stack.addStack();
  s.size = new Size(d, d); s.cornerRadius = d / 2; s.centerAlignContent();
  if (c === 'USD') s.backgroundColor = PAPER; else { s.borderColor = PAPER; s.borderWidth = 1.5; }
  text(s, SYM[c], d * 0.55, 'bold', c === 'USD' ? INK : PAPER);
}

function price(stack, v, size) {
  const row = stack.addStack(); row.bottomAlignContent();
  const [i, f] = fmt(v).split(',');
  text(row, 'R$ ', size * 0.45, 'regular', MUT);
  text(row, `${i},${f.slice(0, 2)}`, size, 'semibold');
  text(row, f.slice(2), size * 0.6, 'light', MUT);
}

function column(parent, c, q, chartW, chartH, big) {
  const col = parent.addStack(); col.layoutVertically();
  const head = col.addStack(); head.centerAlignContent();
  coin(head, c, big ? 24 : 22); head.addSpacer(7);
  const hn = head.addStack(); hn.layoutVertically();
  text(hn, `${c}/BRL`, 10, 'regular', MUT); text(hn, NAMES[c], 13, 'semibold');
  col.addSpacer(big ? 10 : 6);
  price(col, q.bid, big ? 34 : 26);
  col.addSpacer(4);
  const r = col.addStack(); r.centerAlignContent(); chip(r, q.pct); r.addSpacer(5); text(r, 'hoje', 10, 'regular', MUT);
  col.addSpacer(big ? 10 : 6);
  const img = col.addImage(spark(q.series, chartW, chartH)); img.imageSize = new Size(chartW, chartH);
  return col;
}

function footer(w, ts, stale) {
  const f = w.addStack(); f.centerAlignContent();
  const dot = f.addStack(); dot.size = new Size(6, 6); dot.cornerRadius = 3; dot.backgroundColor = stale ? MUT : PAPER;
  f.addSpacer(5);
  const t = new Date(ts);
  text(f, `${stale ? 'Sem conexão, última leitura' : 'Atualizado'} às ${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`, 10, 'regular', MUT);
}

async function build() {
  const fam = config.widgetFamily || 'medium';
  const { d, stale } = await loadData();
  const w = new ListWidget();
  w.url = APP_URL;
  w.refreshAfterDate = new Date(Date.now() + 5 * 60 * 1000);

  if (fam === 'accessoryInline') {
    w.addText(`US$ ${fmt(d.USD.bid, 2)} ${d.USD.pct >= 0 ? '▲' : '▼'}  € ${fmt(d.EUR.bid, 2)} ${d.EUR.pct >= 0 ? '▲' : '▼'}`);
    return w;
  }
  if (fam === 'accessoryRectangular' || fam === 'accessoryCircular') {
    for (const c of ['USD', 'EUR']) {
      const q = d[c], row = w.addStack();
      const t = row.addText(`${SYM[c]} ${fmt(q.bid, 3)}`); t.font = Font.semiboldSystemFont(14);
      row.addSpacer(4);
      const p = row.addText(`${q.pct >= 0 ? '▲' : '▼'}${fmt(Math.abs(q.pct), 2)}%`); p.font = Font.systemFont(11);
    }
    return w;
  }

  w.backgroundColor = INK;
  if (fam === 'small') {
    const c = (args.widgetParameter || 'USD').trim().toUpperCase() === 'EUR' ? 'EUR' : 'USD';
    w.setPadding(14, 14, 12, 14);
    column(w, c, d[c], 130, 34, false);
    w.addSpacer();
    footer(w, d[c].ts, stale);
    return w;
  }
  const big = fam === 'large' || fam === 'extraLarge';
  w.setPadding(big ? 18 : 14, 16, big ? 16 : 12, 16);
  if (big) {
    const h = w.addStack(); text(h, 'Câmbio ao vivo', 20, 'bold'); w.addSpacer(14);
  }
  const row = w.addStack(); row.topAlignContent();
  column(row, 'USD', d.USD, big ? 140 : 132, big ? 110 : 34, big);
  row.addSpacer();
  const sep = row.addStack(); sep.size = new Size(1, big ? 230 : 110); sep.backgroundColor = LINE;
  row.addSpacer();
  column(row, 'EUR', d.EUR, big ? 140 : 132, big ? 110 : 34, big);
  w.addSpacer();
  footer(w, d.USD.ts, stale);
  return w;
}

const widget = await build();
if (config.runsInWidget) Script.setWidget(widget);
else await widget.presentMedium();
Script.complete();
