// Klienti i Xingut online. Serveri vendos gjithçka; këtu vetëm shfaqim dhe dërgojmë zgjedhjet.
import * as R from './rules.js';

const $ = i => document.getElementById(i);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
  del(k) { try { localStorage.removeItem(k); } catch {} },
};

// Në aplikacionin e telefonit, config.js vendos adresën e serverit (XG_SERVER) dhe të faqes (XG_WEB).
const SERVER = window.XG_SERVER || ((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host);
const WEB = window.XG_WEB || location.origin;
const IN_APP = !!window.XG_SERVER;
const KEY = 'xg.sess';
const VNOTE = {
  '4': '3 shpërndarje me nga 4 letra. Numërohen pikët, deri në 101.',
  '6': '2 shpërndarje me nga 6 letra. Numërohen pikët, deri në 101.',
  '12': '12 letra njëherësh. Numërohen vetëm Xinget, deri në 11.',
};

let ws = null, retry = 0, st = null, sel = null, deadlineAt = 0, pending = null, lastFlash = null;
let sess = store.get(KEY);
let homeMode = ['4', '6', '12'].includes(store.get('xg.mode')) ? store.get('xg.mode') : '6';

// ---------- Lidhja ----------
function connect() {
  ws = new WebSocket(SERVER + '/ws/xing');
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
const backHTML = () => '<div class="card back" aria-label="letër e mbyllur"></div>';
const chip = id => `<b class="${'HD'.includes(id[0]) ? 'red' : ''}">${esc(R.ctext(id))}</b>`;
$('floors').innerHTML = [['H11', 'S11'], ['D8', 'C8'], ['D10', 'C2', 'S14']]
  .map(f => `<div>${f.map(id => cardHTML(id)).join('')}</div>`).join('');

// ---------- Shfaqja ----------
function show(id) { for (const s of ['home', 'lobby', 'game']) $(s).hidden = s !== id; }
const nm = i => i === st.room.you ? 'Ti' : (st.room.seats[i]?.name ?? '?');
const teamName = t => `Skuadra ${t ? 'B' : 'A'}`;
const myTeam = () => R.teamOf(st.room.you);

function setSeg(el, mode) { el.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.mode === mode))); }

function render() {
  setSeg($('segHome'), homeMode);
  $('vnoteHome').textContent = VNOTE[homeMode];
  if (!sess || !st) return show('home');
  if (!st.room.started) { show('lobby'); return renderLobby(); }
  show('game');
  renderGame();
}

function renderLobby() {
  const r = st.room, link = WEB + '/xing/?r=' + r.code;
  $('lcode').textContent = r.code;
  $('bShare').hidden = !navigator.share;
  setSeg($('segLobby'), r.mode);
  $('vnoteLobby').textContent = VNOTE[r.mode];
  const host = r.host === r.you;
  $('segLobby').querySelectorAll('button').forEach(b => { b.disabled = !host; });
  $('slots').innerHTML = r.seats.map((s, i) => {
    const tm = `<span class="tm">${teamName(i % 2)}</span>`;
    return s
      ? `<div class="slot"><div class="av">${esc(s.name[0])}</div><div><b>${esc(s.name)}</b><small>${[i === r.you ? 'Ti' : '', i === r.host ? 'krijoi dhomën' : '', s.connected ? '' : 'shkëputur'].filter(Boolean).join(' · ')}</small></div>${tm}</div>`
      : `<div class="slot empty"><div class="av bot">?</div><div>Vend bosh<small>Do ta zërë kompjuteri</small></div>${tm}</div>`;
  }).join('');
  const n = r.seats.filter(Boolean).length;
  $('lmsg').textContent = 'Vendi 1 me 3 janë Skuadra A, vendi 2 me 4 Skuadra B. ' + (host
    ? (n < 4 ? `Jeni ${n}. Mund të presësh shokët ose ta fillosh tani.` : 'Jeni 4. Fillo lojën!')
    : `Po presim që ${r.seats[r.host]?.name ?? 'krijuesi'} ta fillojë lojën.`);
  $('bStart').hidden = !host;
  $('bCopy').dataset.link = link;
}

const myTurn = () => st.game.phase === 'play' && st.game.turn === st.room.you;

function seatHTML(i) {
  const g = st.game, s = st.room.seats[i], n = g.counts[i];
  let bub = '';
  if (g.phase === 'play' && g.turn === i) bub = s.bot ? 'Po mendon…' : 'Po mendon… <span class="cd"></span>';
  else if (g.last && g.last.p === i) bub = g.last.kind === 'xing' ? 'XING!' : g.last.kind === 'take' ? 'Mori tokën' : `Hodhi ${esc(R.ctext(g.last.id))}`;
  else if (!s.bot && !s.connected) bub = 'Shkëputur';
  const mate = i === R.partnerOf(st.room.you);
  const roles = [i === g.dealer ? 'ndan' : '', i === g.cutter ? 'preu' : ''].filter(Boolean).join(' · ');
  const dc = g.dealerCard && i === g.dealer ? `<span class="dc">Letra e ndarësit ${chip(g.dealerCard)}</span>` : '';
  const ex = i === g.cutter && g.know.held.some(h => h.p === i && h.id !== g.dealerCard)
    ? g.know.held.filter(h => h.p === i && h.id !== g.dealerCard).map(h => `<span class="dc">Ka ${chip(h.id)}</span>`).join('') : '';
  const stack = n
    ? `<div class="stack" role="img" aria-label="${n} letra">${'<i></i>'.repeat(Math.min(n, 3))}<b>${n}</b></div>`
    : `<div class="stack done" role="img" aria-label="pa letra"><b>0</b></div>`;
  return `<div class="who"><div class="av ${s.bot ? 'bot' : ''} ${mate ? 'mate' : ''}">${esc(s.name[0])}</div><div class="nm"><span>${esc(s.name)}${mate ? ' · ortaku' : ''}</span><small>${teamName(i % 2)}${roles ? ' · ' + roles : ''}</small></div></div>${stack}${dc}${ex}<div class="bub">${bub}</div>`;
}

function centerHTML() {
  const g = st.game, f = g.floor;
  let html;
  if (!f.length) html = '<div class="floor"><div class="empty">Toka bosh</div></div>';
  else {
    const shown = f.slice(-8);
    html = '<div class="floor">' + shown.map((c, k) => {
      const top = k === shown.length - 1;
      return c.h ? backHTML() : cardHTML(c.id, 'div', top ? 'top' + (f.length === 1 ? ' solo' : '') : '');
    }).join('') + '</div>';
  }
  const hk = g.hiddenKnown ? `<div class="hidk">Të mbyllurat që mori skuadra jote: ${g.hiddenKnown.map(chip).join(' ')}</div>` : '';
  let lbl;
  if (!f.length) lbl = g.last && g.last.kind !== 'put' ? `${nm(g.last.p)} ${g.last.p === st.room.you ? 'more' : 'mori'} tokën. Hapet bosh.` : 'Toka bosh';
  else if (f.length === 1) lbl = `1 letër në tokë: mundësi për Xing me ${R.lbl(R.rank(f[0].id))}`;
  else lbl = `${f.length} letra në tokë · sipër ${R.ctext(f[f.length - 1].id)}`;
  const mt = myTeam();
  const fc = `<div class="fcount">Ju: ${g.captured[mt]} letra, ${g.xings[mt].n} Xing<br>Ata: ${g.captured[1 - mt]} letra, ${g.xings[1 - mt].n} Xing</div>`;
  return { html: html + fc + hk, lbl };
}

function message() {
  const g = st.game, you = st.room.you;
  if (g.phase === 'deal') return { ok: false, msg: `Po ndahen letrat për shpërndarjen ${g.dealNo + 1}…` };
  if (g.phase !== 'play') return { ok: false, msg: '' };
  if (g.turn !== you) return { ok: false, msg: `Po luan ${nm(g.turn)}…` };
  const ids = g.floor.map(f => f.id ?? 'X0');
  if (sel) {
    const o = R.outcome(ids, sel, g.vk);
    const what = o.xing ? 'bën XING' : o.take ? 'merr tokën' : g.floor.length ? 'mbetet në tokë' : 'hap tokën';
    return { ok: true, msg: `${R.ctext(sel)} ${what}. Shtyp Luaj (ose prek dy herë letrën).` };
  }
  if (!g.floor.length) return { ok: false, msg: 'Toka është bosh: zgjidh një letër të sigurt për ta hapur.' };
  return { ok: false, msg: 'Radha jote. Zgjidh një letër.' };
}

function renderGame() {
  const g = st.game, r = st.room, you = r.you, v = R.VARIANTS[g.vk];
  $('gcode').textContent = r.code;
  $('katb').textContent = `${v.deals > 1 ? `Shpërndarja ${g.dealNo + 1}/${v.deals} · ` : ''}Raundi ${g.round} · deri në ${g.target}${v.xingOnly ? ' Xinge' : ''}`;
  const mt = myTeam();
  $('scores').innerHTML = [mt, 1 - mt].map(t => `<span class="chip ${t === mt ? 'me' : 'team'}">${t === mt ? 'Ju' : 'Ata'}<b>${g.totals[t]}</b></span>`).join('');
  [1, 2, 3].forEach(k => {
    const i = (you + k) % 4, el = $('s' + k), s = r.seats[i];
    el.innerHTML = seatHTML(i);
    el.classList.toggle('on', g.phase === 'play' && g.turn === i);
    el.classList.toggle('away', !s.bot && !s.connected);
  });
  const c = centerHTML();
  $('pc').innerHTML = c.html;
  $('plbl').textContent = c.lbl;
  // "XING!" shfaqet për pak sekonda pas çdo Xingu
  const fk = g.last && g.last.kind === 'xing' ? `${g.round}-${g.last.p}-${g.last.id}` : null;
  if (fk && fk !== lastFlash) {
    lastFlash = fk;
    $('flash').textContent = `XING! ${g.last.val}${v.xingOnly ? '' : ' pikë'}`.replace('XING! 1', 'XING!');
    setTimeout(() => { if (lastFlash === fk) $('flash').textContent = ''; }, 2500);
  }

  const mine = myTurn();
  if (sel && !g.hand.includes(sel)) sel = null;
  const ids = g.floor.map(f => f.id ?? 'X0');
  $('hand').innerHTML = g.hand.map(id => {
    const o = mine ? R.outcome(ids, id, g.vk) : null;
    return cardHTML(id, 'button', [sel === id ? 'sel' : '', o && o.take ? 'take' : ''].join(' '));
  }).join('');
  $('me').classList.toggle('on', mine);
  const m = message();
  $('msg').innerHTML = esc(m.msg) + (mine ? ' <span class="cd"></span>' : '');
  $('bPlay').disabled = !m.ok;
  $('bHint').disabled = !mine;
  $('log').innerHTML = g.log.map(t => `<li>${esc(t)}</li>`).join('');
  renderHist();
  renderOverlay();
  fit();
  tickCd();
}

function renderHist() {
  const g = st.game, r = st.room;
  const rows = g.history.map((h, k) => `<tr><td>Raundi ${k + 1}</td><td>${h[0]}</td><td>${h[1]}</td></tr>`).join('');
  $('hist').innerHTML = `<thead><tr><th></th><th>A (${esc(nm(0))} + ${esc(nm(2))})</th><th>B (${esc(nm(1))} + ${esc(nm(3))})</th></tr></thead><tbody>${rows}</tbody><tfoot><tr><td>Gjithsej</td><td>${g.totals[0]}</td><td>${g.totals[1]}</td></tr></tfoot>`;
}

function renderOverlay() {
  const g = st.game, ov = $('ov'), dl = $('dlg'), v = R.VARIANTS[g.vk];
  if (g.phase !== 'roundEnd' && g.phase !== 'over') { ov.classList.remove('show'); dl.innerHTML = ''; return; }
  const [a, b] = g.res.sc;
  const line = (label, x, y) => `<li><span>${label}</span><span>A <b>${x}</b> · B <b>${y}</b></span></li>`;
  let rows;
  if (v.xingOnly) rows = line('Xinge', a.xingN, b.xingN) + line('Letra të marra', a.letra, b.letra);
  else rows = line('Asat', a.as, b.as) + line('Fantët', a.cuna, b.cuna) + line('2♣', a.c2, b.c2) + line('10♦', a.d10, b.d10)
    + line(`Shumica (${a.letra}–${b.letra} letra)`, a.shumica, b.shumica) + line(`Xinge (${a.xingN}–${b.xingN})`, a.xingPts, b.xingPts)
    + line('Raundi gjithsej', a.total, b.total);
  const tot = `<p>Rezultati: Skuadra A <b>${g.totals[0]}</b> · Skuadra B <b>${g.totals[1]}</b> (deri në ${g.target}${v.xingOnly ? ' Xinge' : ''})</p>`;
  const ext = g.res.extended ? `<p>Të dyja skuadrat e kaluan cakun: loja shtyhet deri në ${g.res.extended}.</p>` : '';
  if (g.phase === 'over') {
    const won = g.winner === myTeam();
    dl.innerHTML = `<h2>${won ? 'Fitoi skuadra juaj!' : 'Fitoi skuadra tjetër'}</h2><ol>${rows}</ol>${tot}<button class="pri" id="nx">Lojë e re</button>`;
  } else {
    dl.innerHTML = `<h2>Raundi ${g.round} mbaroi</h2><ol>${rows}</ol>${tot}${ext}<p>Raundi tjetër pas <span class="cd"></span>.</p><button class="pri" id="nx">Vazhdo tani</button>`;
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
new ResizeObserver(fit).observe($('hand'));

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
  homeMode = b.dataset.mode; store.set('xg.mode', homeMode); render();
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
  try { await navigator.share({ title: 'Xing', text: `Eja luaj Xing me mua! Kodi i dhomës: ${st.room.code}`, url: $('bCopy').dataset.link }); } catch {}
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

function act(id) { send({ t: 'play', id }); sel = null; }
$('hand').addEventListener('click', e => {
  const b = e.target.closest('.card');
  if (!b || !st?.game || !myTurn()) return;
  sel = sel === b.dataset.id ? null : b.dataset.id;
  renderGame();
});
$('hand').addEventListener('dblclick', e => {
  const b = e.target.closest('.card');
  if (b && myTurn()) act(b.dataset.id);
});
$('bPlay').addEventListener('click', () => { if (sel && myTurn()) act(sel); });
$('bHint').addEventListener('click', () => {
  if (!myTurn()) return;
  sel = R.botXing(st.game.know);
  renderGame();
});
$('ov').addEventListener('click', e => { if (e.target.id === 'nx') send({ t: 'next' }); });

render();
connect();
