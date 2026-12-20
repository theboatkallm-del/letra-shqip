// Klienti i Murlanit online. Serveri vendos gjithçka; këtu vetëm shfaqim dhe dërgojmë zgjedhjet.
import * as R from './rules.js';

const $ = i => document.getElementById(i);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
  del(k) { try { localStorage.removeItem(k); } catch {} },
};

// Në aplikacionin e telefonit, config.js vendos adresën e serverit (MURLAN_SERVER)
// dhe adresën e faqes që u dërgohet shokëve (MURLAN_WEB). Në faqen e zakonshme janë bosh.
const SERVER = window.MURLAN_SERVER || ((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host);
const WEB = window.MURLAN_WEB || location.origin;
const IN_APP = !!window.MURLAN_SERVER;

let ws = null, retry = 0, st = null, sel = [], deadlineAt = 0, pending = null;
let sess = store.get('murlan.sess');

// ---------- Lidhja ----------
function connect() {
  ws = new WebSocket(SERVER + '/ws/murlan');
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
    store.set('murlan.sess', sess);
    if (!IN_APP) try { history.replaceState(null, '', '?r=' + m.code); } catch {}
  } else if (m.t === 'resumeFail') {
    sess = null; st = null; store.del('murlan.sess');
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
  const label = esc(R.ctext(id));
  if (id[0] === 'J') {
    return `<${tag} class="card joker ${id === 'JR' ? 'red' : ''} ${cls}" data-id="${id}" aria-label="${label}"><span class="cr">XH</span><span class="cs">★</span></${tag}>`;
  }
  const red = 'HD'.includes(id[0]), s = R.SU[id[0]];
  return `<${tag} class="card ${red ? 'red' : ''} ${cls}" data-id="${id}" aria-label="${label}"><span class="cr">${R.lbl(R.val(id))}<br>${s}</span><span class="cs">${s}</span></${tag}>`;
}
$('fan').innerHTML = ['C3', 'H14', 'JR', 'S15', 'D13'].map(id => cardHTML(id)).join('');
document.querySelectorAll('.fan .card').forEach((c, i) => { c.style.transform = `rotate(${(i - 2) * 9}deg)`; });

// ---------- Shfaqja ----------
function show(id) { for (const s of ['home', 'lobby', 'game']) $(s).hidden = s !== id; }
const nm = i => i === st.room.you ? 'Ti' : (st.room.seats[i]?.name ?? '?');

function render() {
  if (!sess || !st) return show('home');
  if (!st.room.started) { show('lobby'); return renderLobby(); }
  show('game');
  renderGame();
}

function renderLobby() {
  const r = st.room, link = WEB + '/murlan/?r=' + r.code;
  $('lcode').textContent = r.code;
  $('bShare').hidden = !navigator.share;
  $('slots').innerHTML = r.seats.map((s, i) => s
    ? `<div class="slot"><div class="av">${esc(s.name[0])}</div><div><b>${esc(s.name)}</b><small>${[i === r.you ? 'Ti' : '', i === r.host ? 'krijoi dhomën' : '', s.connected ? '' : 'shkëputur'].filter(Boolean).join(' · ')}</small></div></div>`
    : `<div class="slot empty"><div class="av bot">?</div><div>Vend bosh<small>Do ta zërë kompjuteri</small></div></div>`).join('');
  const host = r.host === r.you;
  $('bStart').hidden = !host;
  const n = r.seats.filter(Boolean).length;
  $('lmsg').textContent = host
    ? (n < 4 ? `Jeni ${n}. Mund të presësh shokët ose ta fillosh tani: vendet bosh i zë kompjuteri.` : 'Jeni 4. Fillo lojën!')
    : `Po presim që ${r.seats[r.host]?.name ?? 'krijuesi'} ta fillojë lojën.`;
  $('bCopy').dataset.link = link;
}

function seatHTML(i) {
  const g = st.game, s = st.room.seats[i], n = g.counts[i], fin = g.finished.indexOf(i);
  let bub = '';
  if (fin >= 0) bub = `Mbaroi, vendi ${fin + 1}`;
  else if (g.phase === 'play' && g.turn === i) bub = s.bot ? 'Po mendon…' : 'Po mendon… <span class="cd"></span>';
  else if (g.phase === 'swap' && g.swap?.win === i) bub = 'Po zgjedh letrën…';
  else if (g.passed[i] && g.top) bub = 'Pas';
  else if (!s.bot && !s.connected) bub = 'Shkëputur';
  const stack = n
    ? `<div class="stack" role="img" aria-label="${n} letra">${'<i></i>'.repeat(Math.min(n, 3))}<b>${n}</b></div>`
    : `<div class="stack done" role="img" aria-label="pa letra"><b>✓</b></div>`;
  return `<div class="who"><div class="av ${s.bot ? 'bot' : ''}">${esc(s.name[0])}</div><div class="nm"><span>${esc(s.name)}</span><small>${g.scores[i]} pikë</small></div></div>${stack}<div class="bub">${bub}</div>`;
}

function selState() {
  const g = st.game, you = st.room.you;
  if (g.phase === 'swap') {
    if (g.swap.win !== you) return { ok: false, msg: `${nm(g.swap.win)} po zgjedh cilën letër t'i kthejë ${nm(g.swap.lose) === 'Ti' ? 'ty' : nm(g.swap.lose)}…` };
    return { ok: sel.length === 1, msg: `More ${R.ctext(g.swap.got)} nga ${nm(g.swap.lose)}. Zgjidh 1 letër për t'ia kthyer.` };
  }
  if (g.phase !== 'play') return { ok: false, msg: '' };
  if (g.finished.includes(you)) return { ok: false, msg: `Mbarove, vendi ${g.finished.indexOf(you) + 1}. Po presim të tjerët…` };
  if (g.turn !== you) return { ok: false, msg: `Po luan ${nm(g.turn)}…` };
  const topTxt = g.top ? R.desc(g.top, g.last.ids) : '';
  if (!sel.length) return { ok: false, msg: !g.top ? (g.mustS3 ? 'Ti fillon. Hedhja e parë duhet të ketë 3♠.' : 'Ti fillon dorën. Hidh çfarë kombinimi të duash.') : `Radha jote. Mund ${topTxt} ose thuaj pas.` };
  const c = R.classify(sel);
  if (!c) return { ok: false, msg: 'Ky nuk është kombinim i vlefshëm.' };
  if (g.mustS3 && !sel.includes('S3')) return { ok: false, msg: 'Hedhja e parë duhet të ketë 3♠.' };
  if (!R.beats(c, g.top)) return { ok: false, msg: `${R.desc(c, sel)} nuk e mund ${topTxt}.` };
  return { ok: true, msg: `Gati: ${R.desc(c, sel)}.` };
}

function renderGame() {
  const g = st.game, r = st.room, you = r.you;
  $('gcode').textContent = r.code;
  $('scores').innerHTML = r.seats.map((s, i) => `<span class="chip ${i === you ? 'me' : ''}">${esc(i === you ? 'Ti' : s.name)}<b>${g.scores[i]}</b></span>`).join('');
  [1, 2, 3].forEach(k => {
    const i = (you + k) % 4, el = $('s' + k), s = r.seats[i];
    el.innerHTML = seatHTML(i);
    el.classList.toggle('on', (g.phase === 'play' && g.turn === i) || (g.phase === 'swap' && g.swap?.win === i));
    el.classList.toggle('away', !s.bot && !s.connected);
  });
  const L = g.last;
  $('pcards').innerHTML = L ? L.ids.map(id => cardHTML(id)).join('') : '';
  $('pile').classList.toggle('old', !!(L && L.old));
  $('plbl').textContent = L ? (L.old ? `${nm(L.by)} e mori dorën` : `${nm(L.by)}: ${L.txt}`) : (g.phase === 'swap' ? 'Ndërrimi i letrave' : `Raundi ${g.round}`);

  sel = sel.filter(id => g.hand.includes(id));
  $('hand').innerHTML = g.hand.map(id => cardHTML(id, 'button', sel.includes(id) ? 'sel' : '')).join('');
  const myTurn = g.phase === 'play' && g.turn === you && !g.finished.includes(you);
  const mySwap = g.phase === 'swap' && g.swap?.win === you;
  $('me').classList.toggle('on', myTurn || mySwap);
  const s = selState();
  $('msg').innerHTML = esc(s.msg) + (myTurn || mySwap ? ' <span class="cd"></span>' : '');
  $('bPlay').textContent = mySwap ? 'Jep letrën' : 'Luaj';
  $('bPlay').disabled = !s.ok;
  $('bPass').disabled = !(myTurn && g.top);
  $('bPass').hidden = g.phase === 'swap';
  $('bHint').disabled = !myTurn;
  $('log').innerHTML = g.log.map(t => `<li>${esc(t)}</li>`).join('');

  const ov = $('ov'), dl = $('dlg');
  if (g.phase === 'roundEnd' || g.phase === 'over') {
    const pts = [3, 2, 1, 0];
    if (g.phase === 'over') {
      const mx = Math.max(...g.scores), w = g.scores.indexOf(mx);
      const rank = [0, 1, 2, 3].sort((a, b) => g.scores[b] - g.scores[a]).map(p => `<li><span>${esc(nm(p))}</span><b>${g.scores[p]}</b></li>`).join('');
      dl.innerHTML = `<h2>${w === you ? 'Fitove lojën!' : esc(nm(w)) + ' fitoi lojën'}</h2><p>Arriti i pari ${g.target} pikë pas ${g.round} raundesh.</p><ol>${rank}</ol><button class="pri" id="nx">Lojë e re</button>`;
    } else {
      const rows = g.res.map((p, i) => `<li><span>${i + 1}. ${esc(nm(p))}</span><span>+${pts[i]} pikë · <b>${g.scores[p]}</b></span></li>`).join('');
      dl.innerHTML = `<h2>Raundi ${g.round} mbaroi</h2><ol>${rows}</ol><p>${esc(nm(g.res[3]))} i jep ${g.res[0] === you ? 'ty' : esc(nm(g.res[0]))} letrën më të mirë. Raundi tjetër fillon pas <span class="cd"></span>.</p><button class="pri" id="nx">Vazhdo tani</button>`;
    }
    ov.classList.add('show');
  } else { ov.classList.remove('show'); dl.innerHTML = ''; }
  fit();
  tickCd();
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
$('bCreate').addEventListener('click', () => { const n = needName(); if (n) send({ t: 'create', name: n }); });
$('bSolo').addEventListener('click', () => { const n = needName(); if (n) send({ t: 'create', name: n, solo: true }); });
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
  try { await navigator.share({ title: 'Murlan', text: `Eja luaj Murlan me mua! Kodi i dhomës: ${st.room.code}`, url: $('bCopy').dataset.link }); } catch {}
});
$('bStart').addEventListener('click', () => send({ t: 'start' }));

function leave() {
  send({ t: 'leave' });
  sess = null; st = null; sel = [];
  store.del('murlan.sess');
  if (!IN_APP) try { history.replaceState(null, '', location.pathname); } catch {}
  render();
}
$('bLeave1').addEventListener('click', leave);
$('bLeave2').addEventListener('click', () => {
  if (confirm('Do të dalësh nga loja? Kompjuteri do të luajë në vendin tënd.')) leave();
});

$('hand').addEventListener('click', e => {
  const b = e.target.closest('.card');
  if (!b || !st?.game) return;
  const g = st.game, id = b.dataset.id;
  if (g.phase === 'swap') { if (g.swap.win !== st.room.you) return; sel = sel.includes(id) ? [] : [id]; }
  else if (g.phase === 'play' && !g.finished.includes(st.room.you)) sel = sel.includes(id) ? sel.filter(x => x !== id) : [...sel, id];
  else return;
  renderGame();
});
$('bPlay').addEventListener('click', () => {
  if (!selState().ok) return;
  const g = st.game;
  if (g.phase === 'swap') send({ t: 'give', id: sel[0] });
  else send({ t: 'play', ids: sel.slice() });
  sel = [];
});
$('bPass').addEventListener('click', () => { sel = []; send({ t: 'pass' }); });
$('bHint').addEventListener('click', () => {
  const g = st.game, you = st.room.you;
  const fake = { hands: g.counts.map((n, i) => i === you ? g.hand : Array(n).fill('X')), top: g.top, mustS3: g.mustS3, finished: g.finished };
  const m = R.decide(fake, you, true);
  if (m) { sel = m.slice(); renderGame(); }
  else $('msg').textContent = 'Nuk ke asgjë që e mund këtë. Thuaj pas.';
});
$('ov').addEventListener('click', e => { if (e.target.id === 'nx') send({ t: 'next' }); });

render();
connect();
