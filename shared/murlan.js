// Rregullat e Murlanit: përdoren njësoj nga serveri dhe nga klienti.
// Letrat janë id tekstuale: 'S3' = 3 maç, 'H14' = A kupë, 'D15' = 2 karo, 'JB'/'JR' = xhokerët.
// Vlera: 3..13 = 3..K, 14 = A, 15 = 2, 16 = xhokeri i zi, 17 = xhokeri i kuq.

export const SU = { S: '♠', C: '♣', D: '♦', H: '♥' };
export const SO = 'SCDH';

export const val = id => id === 'JB' ? 16 : id === 'JR' ? 17 : +id.slice(1);
export const lbl = v => v <= 10 ? String(v) : ({ 11: 'J', 12: 'Q', 13: 'K', 14: 'A', 15: '2', 16: 'Xh i zi', 17: 'Xh i kuq' })[v];
export const ctext = id => id[0] === 'J' ? (id === 'JR' ? 'Xhokeri i kuq' : 'Xhokeri i zi') : lbl(val(id)) + SU[id[0]];
export const cmp = (a, b) => val(a) - val(b) || SO.indexOf(a[0]) - SO.indexOf(b[0]);
export const sortH = h => h.sort(cmp);

export function deck() {
  const d = [];
  for (const s of SO) for (let v = 3; v <= 15; v++) d.push(s + v);
  d.push('JB', 'JR');
  return d;
}

export function shuffle(a, rnd = Math.random) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Kthen llojin e kombinimit, ose null nëse nuk është i vlefshëm.
export function classify(ids) {
  const n = ids.length;
  if (!n) return null;
  const vs = ids.map(val).sort((a, b) => a - b);
  if (vs.every(v => v === vs[0])) {
    if (n === 1) return { t: 'single', n, v: vs[0] };
    if (n === 2) return { t: 'pair', n, v: vs[0] };
    if (n === 3) return { t: 'triple', n, v: vs[0] };
    if (n === 4) return { t: 'bomb', n, v: vs[0] };
    return null;
  }
  const run = a => a.every((v, i) => i === 0 || v === a[i - 1] + 1);
  // Varg i zakonshëm: 3 deri A
  if (n >= 5 && vs[n - 1] <= 14 && run(vs)) return { t: 'straight', n, v: vs[n - 1] };
  // Varg që fillon nga A (A-2-3…) ose nga 2 (2-3-4…)
  if (n >= 5 && vs.includes(15)) {
    const lo = vs.map(v => v === 14 ? 1 : v === 15 ? 2 : v).sort((a, b) => a - b);
    if (lo[n - 1] <= 13 && run(lo)) return { t: 'straight', n, v: lo[n - 1], lo: true, st: lo[0] };
  }
  return null;
}

export function beats(c, top) {
  if (!top) return true;
  if (c.t === 'bomb') return top.t !== 'bomb' || c.v > top.v;
  if (top.t === 'bomb') return false;
  return c.t === top.t && c.n === top.n && c.v > top.v;
}

export function desc(c, ids) {
  const r = lbl(c.v);
  if (c.t === 'single') return ctext(ids[0]);
  if (c.t === 'pair') return 'çift ' + r;
  if (c.t === 'triple') return 'treshe ' + r;
  if (c.t === 'bomb') return 'BOMBË me ' + r;
  return `varg ${c.lo ? (c.st === 1 ? 'A' : '2') : lbl(c.v - c.n + 1)} deri ${r}`;
}

export function groups(h) {
  const g = {};
  for (const id of h) (g[val(id)] ??= []).push(id);
  return g;
}

export function cands(h) {
  const g = groups(h), out = [];
  for (const v in g) {
    const a = g[v];
    out.push(a.slice(0, 1));
    if (a.length >= 2) out.push(a.slice(0, 2));
    if (a.length >= 3) out.push(a.slice(0, 3));
    if (a.length === 4) out.push(a.slice());
  }
  for (let s = 3; s <= 10; s++) {
    const run = [];
    for (let v = s; v <= 14 && g[v]; v++) { run.push(g[v][0]); if (run.length >= 5) out.push(run.slice()); }
  }
  if (g[15]) {
    const run = [g[15][0]];
    for (let v = 3; v <= 13 && g[v]; v++) { run.push(g[v][0]); if (run.length >= 5) out.push(run.slice()); }
  }
  if (g[14] && g[15]) {
    const run = [g[14][0], g[15][0]];
    for (let v = 3; v <= 13 && g[v]; v++) { run.push(g[v][0]); if (run.length >= 5) out.push(run.slice()); }
  }
  return out.map(ids => ({ ids, c: classify(ids) })).filter(x => x.c);
}

// Zgjedhja e lojtarit kompjuter. g = { hands, top, mustS3, finished }.
// Kthen id-të për t'u hedhur, ose null për pas.
export function decide(g, p, forHint) {
  const h = g.hands[p], top = g.top;
  const whole = classify(h);
  if (whole && beats(whole, top) && (!g.mustS3 || h.includes('S3'))) return h.slice();
  let cs = cands(h);
  if (g.mustS3) cs = cs.filter(x => x.ids.includes('S3'));
  if (top) cs = cs.filter(x => beats(x.c, top));
  if (!cs.length) return null;
  const opp = [0, 1, 2, 3].filter(i => i !== p && !g.finished.includes(i));
  const close = opp.some(i => g.hands[i].length <= 3), one = opp.some(i => g.hands[i].length === 1);
  const gr = groups(h);
  const sc = x => {
    let k = x.c.v * 2 - (x.ids.length - 1) * 3;
    const u = {};
    x.ids.forEach(id => { const v = val(id); u[v] = (u[v] || 0) + 1; });
    for (const v in u) { const have = gr[v].length; if (have > u[v]) k += have === 4 ? 25 : 5; }
    if (x.c.t === 'bomb') k += close ? 5 : 40;
    if (x.c.lo) k += close ? 0 : 12;
    if (one && x.c.t === 'single') k = 40 - x.c.v * 2;
    return k;
  };
  cs.sort((a, b) => sc(a) - sc(b));
  const b = cs[0];
  if (top && !forHint && !close) {
    if (b.c.t === 'bomb' && h.length > 4) return null;
    if (b.c.v >= 15 && h.length > 6 && top.v < 13) return null;
  }
  return b.ids;
}
