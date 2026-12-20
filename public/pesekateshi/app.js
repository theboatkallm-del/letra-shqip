// Klienti i Pesëkatëshit online. Serveri vendos gjithçka; këtu vetëm shfaqim dhe dërgojmë zgjedhjet.
import * as R from './rules.js';

const $ = i => document.getElementById(i);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
  del(k) { try { localStorage.removeItem(k); } catch {} },
};

// Në aplikacionin e telefonit, config.js vendos adresën e serverit (PK_SERVER) dhe të faqes (PK_WEB).
const SERVER = window.PK_SERVER || window.MURLAN_SERVER || ((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host);
const WEB = window.PK_WEB || window.MURLAN_WEB || location.origin;
const IN_APP = !!(window.PK_SERVER || window.MURLAN_SERVER);
const KEY = 'pk.sess';

let ws = null, retry = 0, st = null, sel = null, deadlineAt = 0, pending = null;
let sess = store.get(KEY);
let homeMode = store.get('pk.mode') === 'team' ? 'team' : 'solo';

// ---------- Lidhja ----------
function connect() {
  ws = new WebSocket(SERVER + '/ws/pesekateshi');
  ws.onopen = () => {
    retry = 0;
    $('net').hidden = true;
    if (sess) ws.send(JSON.stringify({ t: 'resume', code: sess.code, token: sess.token }));
    if (pending) { ws.send(JSON.stringify(pending)); pending = null; }
  };
  ws.onmessage = e => { let m; try { m = JSON.parse(e.data); } catch { return; } onMsg(m); };
  ws.onclose = () => {
    ws = null;
    $('net').textContent = 'Po rilidhemi me serverin…';
    $('net').hidden = false;
    setTimeout(connect, Math.min(5000, 500 * 2 ** retry++));
  };
}
function send(m) {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify(m));
  else pending = m;
}
function onMsg(m) {
  if (m.t === 'joined') {
    sess = { code: m.code, token: m.token };
    store.set(KEY, sess);
    if (!IN_APP) try { history.replaceState(null, '', '?r=' + m.code); } catch {}
  } else if (m.t === 'resumeFail') {
    sess = null; st = null; store.del(KEY);
    render();
  } else if (m.t === 'state') {
    st = m;
    deadlineAt = m.game?.left ? Date.now() + m.game.left : 0;
    render();
  } else if (m.t === 'error') toast(m.msg);
}

let toastT;
function toast(t) {
  const el = $('toast');
  el.textContent = t; el.hidden = false;
  clearTimeout(toastT);
  toastT = setTimeout(() => { el.hidden = true; }, 3200);
}

// ---------- Letrat ----------
function cardHTML(id, tag = 'div', cls = '') {
  const red = 'HD'.includes(id[0]), s = R.SU[id[0]];
  return `<${tag} class="card ${red ? 'red' : ''} ${cls}" data-id="${id}" aria-label="${esc(R.ctext(id))}"><span class="cr">${R.lbl(R.rank(id))}<br>${s}</span><span class="cs">${s}</span></${tag}>`;
}
$('floors').innerHTML = [['S13', 'H12'], ['C7', 'D7', 'H7'], ['S14', 'H2'], ['D12', 'C13', 'S7'], ['H14']]
  .map(f => `<div>${f.map(id => cardHTML(id)).join('')}</div>`).join('');

// ---------- Shfaqja ----------
function show(id) { for (const s of ['home', 'lobby', 'game']) $(s).hidden = s !== id; }
const nm = i => i === st.room.you ? 'Ti' : (st.room.seats[i]?.name ?? '?');
const nmTo = i => i === st.room.you ? 'ty' : (st.room.seats[i]?.name ?? '?');
const isTeam = () => (st.game?.mode ?? st.room.mode) === 'team';
const signed = v => (v > 0 ? '+' : '') + v;

function setSeg(el, mode) { el.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.mode === mode))); }

function render() {
  setSeg($('segHome'), homeMode);
  if (!sess || !st) return show('home');
  if (!st.room.started) { show('lobby'); return renderLobby(); }
  show('game');
  renderGame();
}

function renderLobby() {
  const r = st.room, link = WEB + '/pesekateshi/?r=' + r.code, team = r.mode === 'team';
  $('lcode').textContent = r.code;
  $('bShare').hidden = !navigator.share;
  setSeg($('segLobby'), r.mode);
  const host = r.host === r.you;
  $('segLobby').querySelectorAll('button').forEach(b => { b.disabled = !host; });
  $('slots').innerHTML = r.seats.map((s, i) => {
    const tm = team ? `<span class="tm">Ekipi ${i % 2 ? 'B' : 'A'}</span>` : '';
    return s
      ? `<div class="slot"><div class="av">${esc(s.name[0])}</div><div><b>${esc(s.name)}</b><small>${[i === r.you ? 'Ti' : '', i === r.host ? 'krijoi dhomën' : '', s.connected ? '' : 'shkëputur'].filter(Boolean).join(' · ')}</small></div>${tm}</div>`
      : `<div class="slot empty"><div class="av bot">?</div><div>Vend bosh<small>Do ta zërë kompjuteri</small></div>${tm}</div>`;
  }).join('');
  const n = r.seats.filter(Boolean).length;
  $('lmsg').textContent = (team ? 'Me ortak: vendi 1 me 3 (ekipi A), vendi 2 me 4 (ekipi B). ' : '') + (host
    ? (n < 4 ? `Jeni ${n}. Mund të presësh shokët ose ta fillosh tani.` : 'Jeni 4. Fillo lojën!')
    : `Po presim që ${r.seats[r.host]?.name ?? 'krijuesi'} ta fillojë lojën.`);
  $('bStart').hidden = !host;
  $('bCopy').dataset.link = link;
}

// Letrat që lejohen tani për mua
function legalNow() {
  const g = st.game, you = st.room.you;
  if (g.phase === 'give') return g.give.from === you ? g.hand.slice() : [];
  if (g.phase !== 'play' || g.turn !== you || g.pause) return [];
  return g.sub === 'minus' ? R.legalMinus(g.hand, g.trick) : R.legalShtata(g.hand, g.table);
}

function seatHTML(i) {
  const g = st.game, r = st.room, s = r.seats[i], n = g.counts[i];
  const fin = g.sub === 'shtata' ? g.finished.indexOf(i) : -1;
  let bub = '';
  if (fin >= 0) bub = `Mbaroi, vendi ${fin + 1}`;
  else if (g.phase === 'play' && g.turn === i && !g.pause) bub = s.bot ? 'Po mendon…' : 'Po mendon… <span class="cd"></span>';
  else if (g.phase === 'give' && g.give.from === i) bub = 'Po zgjedh letrën…';
  else if (g.phase === 'give' && g.give.to === i) bub = 'Merr një letër';
  else if (!s.bot && !s.connected) bub = 'Shkëputur';
  const mate = isTeam() && i === R.partnerOf(r.you);
  const mp = g.sub === 'minus' && g.minusNow ? `<span class="mp ${g.minusNow[i] < 0 ? 'neg' : ''}">${signed(g.minusNow[i])}</span>` : '';
  const stack = n
    ? `<div class="stack" role="img" aria-label="${n} letra">${'<i></i>'.repeat(Math.min(n, 3))}<b>${n}</b></div>`
    : `<div class="stack done" role="img" aria-label="pa letra"><b>✓</b></div>`;
  return `<div class="who"><div class="av ${s.bot ? 'bot' : ''} ${mate ? 'mate' : ''}">${esc(s.name[0])}</div><div class="nm"><span>${esc(s.name)}${mate ? ' · ortaku' : ''}</span><small>${g.totals[i]} pikë</small></div></div>${stack}${mp}<div class="bub">${bub}</div>`;
}

function centerHTML() {
  const g = st.game, you = st.room.you, rel = p => (p - you + 4) % 4;
  if (g.sub === 'minus') {
    const cur = g.trick.length ? g.trick : (g.lastTrick ? g.lastTrick.cards : []);
    const old = !g.trick.length && g.lastTrick && !g.pause;
    const w = cur.length === 4 ? R.trickWinner(cur) : -1;
    const cells = cur.map(t => `<div class="t${rel(t.p)}">${cardHTML(t.id, 'div', t.p === w ? 'win' : '')}</div>`).join('');
    let lbl;
    if (cur.length === 4 && g.lastTrick && !g.trick.length) lbl = `${nm(g.lastTrick.by)} e ${g.lastTrick.by === you ? 'more' : 'mori'} dorën (${signed(g.lastTrick.net)})`;
    else if (!cur.length) lbl = `Dora ${g.trickNo + 1} nga 13`;
    else lbl = `Dora ${g.trickNo + 1} nga 13 · hapi ${nm(g.trick[0].p)} me ${R.SU[g.trick[0].id[0]]}`;
    return { html: `<div class="trick ${old ? 'old' : ''}">${cells}</div>`, lbl };
  }
  const rows = R.SUITS.map(s => {
    const t = g.table[s], red = 'HD'.includes(s);
    let run = '<em>e pahapur</em>', pad = 6;
    if (t) {
      const ids = [];
      for (let v = t.lo; v <= t.hi; v++) ids.push(R.svId(s, v));
      run = ids.map(id => cardHTML(id, 'div', g.last && g.last.id === id ? 'new' : '')).join('');
      pad = t.lo - 1;   // shtatat e të katër luleve bien në një kolonë
    }
    return `<div class="srow"><span class="sl ${red ? 'red' : ''}">${R.SU[s]}</span><div class="run" style="padding-left:calc(var(--sw)*.45*${pad})">${run}</div></div>`;
  }).join('');
  const lbl = g.last ? `${nm(g.last.by)}: ${R.ctext(g.last.id)}` : `${nm(g.starter)} fillon me një shtatë`;
  return { html: `<div class="rows">${rows}</div>`, lbl };
}

function message() {
  const g = st.game, you = st.room.you;
  if (g.phase === 'give') {
    if (g.give.from === you) return { ok: !!sel, msg: `${nm(g.give.to)} s'ka letër. Zgjidh 1 letër t'ia japësh.`, btn: 'Jep letrën' };
    if (g.give.to === you) return { ok: false, msg: `S'ke letër për të hedhur. ${nm(g.give.from)} po zgjedh cilën letër të të japë…` };
    return { ok: false, msg: `${nm(g.give.to)} merr një letër nga ${nm(g.give.from) === 'Ti' ? 'ty' : nm(g.give.from)}…` };
  }
  if (g.phase !== 'play') return { ok: false, msg: '' };
  if (g.pause) return { ok: false, msg: g.lastTrick ? `${nm(g.lastTrick.by)} e ${g.lastTrick.by === you ? 'more' : 'mori'} dorën.` : '' };
  if (g.sub === 'shtata' && g.finished.includes(you)) return { ok: false, msg: `Mbarove, vendi ${g.finished.indexOf(you) + 1}. Po presim të tjerët…` };
  if (g.turn !== you) return { ok: false, msg: `Po luan ${nm(g.turn)}…` };
  const legal = legalNow();
  if (sel && legal.includes(sel)) return { ok: true, msg: `Gati: ${R.ctext(sel)}. Shtyp Luaj (ose prek dy herë letrën).`, btn: 'Luaj' };
  if (g.sub === 'minus') {
    if (!g.trick.length) return { ok: false, msg: 'Ti hap dorën. Zgjidh çfarëdo letre.', btn: 'Luaj' };
    const ls = g.trick[0].id[0];
    return { ok: false, msg: g.hand.some(c => c[0] === ls) ? `Radha jote. Duhet të ndjekësh ${R.SU[ls]}.` : `S'ke ${R.SU[ls]}: mund të hedhësh çfarëdo letre.`, btn: 'Luaj' };
  }
  return { ok: false, msg: `Radha jote. Letrat e ndriçuara mund të hidhen (${legal.length}).`, btn: 'Luaj' };
}

function renderGame() {
  const g = st.game, r = st.room, you = r.you, team = g.mode === 'team';
  $('gcode').textContent = r.code;
  $('katb').textContent = `Kati ${g.kat} nga ${R.KATE} · ${g.sub === 'minus' ? 'Minuset' : 'Shtatat'}`;
  let chips = r.seats.map((s, i) => `<span class="chip ${i === you ? 'me' : ''}">${esc(i === you ? 'Ti' : s.name)}<b>${g.totals[i]}</b></span>`).join('');
  if (team) {
    const ta = g.totals[0] + g.totals[2], tb = g.totals[1] + g.totals[3];
    chips = `<span class="chip team">Ekipi A<b>${ta}</b></span><span class="chip team">Ekipi B<b>${tb}</b></span>` + chips;
  }
  $('scores').innerHTML = chips;
  [1, 2, 3].forEach(k => {
    const i = (you + k) % 4, el = $('s' + k), s = r.seats[i];
    el.innerHTML = seatHTML(i);
    el.classList.toggle('on', (g.phase === 'play' && g.turn === i && !g.pause) || (g.phase === 'give' && g.give.from === i));
    el.classList.toggle('away', !s.bot && !s.connected);
  });
  const c = centerHTML();
  $('pc').innerHTML = c.html;
  $('plbl').textContent = c.lbl;

  const legal = legalNow();
  if (sel && !g.hand.includes(sel)) sel = null;
  const hand = g.sub === 'shtata' ? g.hand.slice().sort((a, b) => R.SO.indexOf(a[0]) - R.SO.indexOf(b[0]) || R.sv(a) - R.sv(b)) : g.hand;
  const active = legal.length > 0;
  $('hand').innerHTML = hand.map(id => cardHTML(id, 'button', [sel === id ? 'sel' : '', active && !legal.includes(id) ? 'dim' : ''].join(' '))).join('');
  const myTurn = g.phase === 'play' && g.turn === you && !g.pause;
  const myGive = g.phase === 'give' && g.give.from === you;
  $('me').classList.toggle('on', myTurn || myGive);
  const m = message();
  $('msg').innerHTML = esc(m.msg) + (myTurn || myGive ? ' <span class="cd"></span>' : '');
  $('bPlay').textContent = m.btn || 'Luaj';
  $('bPlay').disabled = !m.ok;
  $('bHint').disabled = !(myTurn || myGive);
  $('log').innerHTML = g.log.map(t => `<li>${esc(t)}</li>`).join('');
  renderHist();
  renderOverlay();
  fit();
  tickCd();
}

function renderHist() {
  const g = st.game, r = st.room;
  const names = r.seats.map((s, i) => i === r.you ? 'Ti' : s.name);
  const cell = v => v == null ? '<td></td>' : `<td class="${v < 0 ? 'neg' : ''}">${signed(v)}</td>`;
  const rows = g.history.map((h, k) => [
    `<tr><td>Kati ${k + 1} · Minuset</td>${[0, 1, 2, 3].map(i => cell(h.minus?.[i])).join('')}</tr>`,
    `<tr><td>Kati ${k + 1} · Shtatat</td>${[0, 1, 2, 3].map(i => cell(h.shtata?.[i])).join('')}</tr>`,
  ].join('')).join('');
  let foot = `<tr><td>Gjithsej</td>${g.totals.map(v => `<td>${v}</td>`).join('')}</tr>`;
  if (g.mode === 'team') foot += `<tr><td>Ekipi A / B</td><td colspan="2">A: ${g.totals[0] + g.totals[2]}</td><td colspan="2">B: ${g.totals[1] + g.totals[3]}</td></tr>`;
  $('hist').innerHTML = `<thead><tr><th></th>${names.map(n => `<th>${esc(n)}</th>`).join('')}</tr></thead><tbody>${rows}</tbody><tfoot>${foot}</tfoot>`;
}

function renderOverlay() {
  const g = st.game, ov = $('ov'), dl = $('dlg'), you = st.room.you, team = g.mode === 'team';
  if (g.phase !== 'subEnd' && g.phase !== 'over') { ov.classList.remove('show'); dl.innerHTML = ''; return; }
  const res = g.res;
  const order = [0, 1, 2, 3].sort((a, b) => res.pts[b] - res.pts[a]);
  const rows = order.map(p => `<li><span>${esc(nm(p))}</span><span>${signed(res.pts[p])} · gjithsej <b>${g.totals[p]}</b></span></li>`).join('');
  const teamLine = team ? `<p>Ekipi A (${esc(nm(0))} + ${esc(nm(2))}): <b>${g.totals[0] + g.totals[2]}</b> · Ekipi B (${esc(nm(1))} + ${esc(nm(3))}): <b>${g.totals[1] + g.totals[3]}</b></p>` : '';
  if (g.phase === 'over') {
    let title;
    if (team) {
      const ta = g.totals[0] + g.totals[2], tb = g.totals[1] + g.totals[3];
      const mine = you % 2 ? tb : ta, theirs = you % 2 ? ta : tb;
      title = mine === theirs ? 'Barazim!' : mine > theirs ? 'Fitoi ekipi juaj!' : 'Fitoi ekipi tjetër';
    } else {
      const mx = Math.max(...g.totals), w = g.totals.indexOf(mx);
      title = w === you ? 'Fitove lojën!' : `${esc(nm(w))} fitoi lojën`;
    }
    const fin = [0, 1, 2, 3].sort((a, b) => g.totals[b] - g.totals[a]).map(p => `<li><span>${esc(nm(p))}</span><b>${g.totals[p]}</b></li>`).join('');
    dl.innerHTML = `<h2>${title}</h2><p>Mbaruan të 5 katet.</p>${teamLine}<ol>${fin}</ol><button class="pri" id="nx">Lojë e re</button>`;
  } else {
    const what = res.sub === 'minus' ? 'Minuset' : 'Shtatat';
    const next = res.sub === 'minus' ? `Vijojnë Shtatat e katit ${g.kat}` : `Vijon kati ${g.kat + 1}: Minuset`;
    dl.innerHTML = `<h2>${what} e katit ${g.kat}</h2><ol>${rows}</ol>${teamLine}<p>${next} pas <span class="cd"></span>.</p><button class="pri" id="nx">Vazhdo tani</button>`;
  }
  ov.classList.add('show');
}

function tickCd() {
  const s = deadlineAt ? Math.max(0, Math.ceil((deadlineAt - Date.now()) / 1000)) : 0;
  document.querySelectorAll('.cd').forEach(el => { el.textContent = s ? s + ' s' : ''; });
}
setInterval(tickCd, 500);

function fit() {
  const h = $('hand'), n = h.children.length;
  if (!n) return;
  const cw = h.children[0].offsetWidth, W = h.clientWidth;
  let ov = n > 1 ? (W - n * cw) / (n - 1) : 0;
  ov = Math.min(6, Math.max(-cw * 0.72, ov));
  h.style.setProperty('--ov', ov + 'px');
}
const ro = new ResizeObserver(fit);
ro.observe($('hand'));

// ---------- Veprimet ----------
const nameEl = $('name');
nameEl.value = store.get('letra.name') || '';
nameEl.addEventListener('input', () => store.set('letra.name', nameEl.value));
const qCode = new URLSearchParams(location.search).get('r');
if (qCode) $('code').value = qCode.toUpperCase().slice(0, 5);

function needName() {
  const n = nameEl.value.trim();
  if (!n) { toast('Shkruaj emrin tënd fillimisht.'); nameEl.focus(); return null; }
  return n;
}
$('segHome').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  homeMode = b.dataset.mode; store.set('pk.mode', homeMode); setSeg($('segHome'), homeMode);
});
$('segLobby').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b || b.disabled) return;
  send({ t: 'mode', mode: b.dataset.mode });
});
$('bCreate').addEventListener('click', () => { const n = needName(); if (n) send({ t: 'create', name: n, mode: homeMode }); });
$('bSolo').addEventListener('click', () => { const n = needName(); if (n) send({ t: 'create', name: n, mode: homeMode, solo: true }); });
$('bJoin').addEventListener('click', () => {
  const n = needName(); if (!n) return;
  const c = $('code').value.trim().toUpperCase();
  if (c.length !== 5) { toast('Kodi i dhomës ka 5 shkronja.'); $('code').focus(); return; }
  send({ t: 'join', code: c, name: n });
});
$('code').addEventListener('keydown', e => { if (e.key === 'Enter') $('bJoin').click(); });
$('bCopy').addEventListener('click', async () => {
  const link = $('bCopy').dataset.link;
  try { await navigator.clipboard.writeText(link); toast('Lidhja u kopjua.'); }
  catch { toast('Kodi: ' + st.room.code); }
});
$('bShare').addEventListener('click', async () => {
  try { await navigator.share({ title: 'Pesëkatëshi', text: `Eja luaj Pesëkatësh me mua! Kodi i dhomës: ${st.room.code}`, url: $('bCopy').dataset.link }); } catch {}
});
$('bStart').addEventListener('click', () => send({ t: 'start' }));

function leave() {
  send({ t: 'leave' });
  sess = null; st = null; sel = null;
  store.del(KEY);
  if (!IN_APP) try { history.replaceState(null, '', location.pathname); } catch {}
  render();
}
$('bLeave1').addEventListener('click', leave);
$('bLeave2').addEventListener('click', () => {
  if (confirm('Do të dalësh nga loja? Kompjuteri do të luajë në vendin tënd.')) leave();
});

function act(id) {
  const g = st.game;
  if (g.phase === 'give') send({ t: 'give', id });
  else send({ t: 'play', id });
  sel = null;
}
$('hand').addEventListener('click', e => {
  const b = e.target.closest('.card');
  if (!b || !st?.game) return;
  const id = b.dataset.id, legal = legalNow();
  if (!legal.length) return;
  if (!legal.includes(id)) { toast(st.game.sub === 'minus' ? 'Duhet të ndjekësh lulen e hapur.' : 'Kjo letër nuk mund të hidhet tani.'); return; }
  sel = sel === id ? null : id;
  renderGame();
});
$('hand').addEventListener('dblclick', e => {
  const b = e.target.closest('.card');
  if (b && legalNow().includes(b.dataset.id)) act(b.dataset.id);
});
$('bPlay').addEventListener('click', () => { if (sel && legalNow().includes(sel)) act(sel); });
$('bHint').addEventListener('click', () => {
  const g = st.game, you = st.room.you;
  const k = {
    hand: g.hand, trick: g.trick, played: g.played || [], voids: g.voids || [[], [], [], []], table: g.table,
    me: you, team: g.mode === 'team', counts: g.counts,
  };
  let c;
  if (g.phase === 'give') { k.to = g.give.to; c = R.botGive(k); }
  else c = g.sub === 'minus' ? R.botMinus(k) : R.botShtata(k);
  if (c) { sel = c; renderGame(); }
});
$('ov').addEventListener('click', e => { if (e.target.id === 'nx') send({ t: 'next' }); });

render();
connect();
