// Një dhomë loje: 4 vende, lojtarë njerëz ose kompjuter.
// Serveri e mban gjithë lojën; secili lojtar sheh vetëm letrat e veta.
import crypto from 'node:crypto';
import * as R from '../shared/murlan.js';

const BOT_NAMES = ['Arbën', 'Drita', 'Genti', 'Blerta', 'Ilir', 'Mira'];
export const TIMES = {
  turn: 40_000,        // sa kohë ka një njeri për të hedhur
  bot: 900,            // sa pret kompjuteri para se të hedhë
  away: 2_500,         // lojtar i shkëputur: kompjuteri luan për të
  swap: 30_000,        // kohë për të kthyer letrën
  roundEnd: 12_000,    // pauza midis raundeve
  lobbyGrace: 30_000,  // vendi në lobby ruhet kaq gjatë pas shkëputjes
  emptyLobby: 60_000,
  emptyGame: 10 * 60_000,
};
const TARGET = 21;

function send(ws, m) {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify(m));
}

export class Room {
  constructor(code, onEmpty) {
    this.code = code;
    this.seats = [null, null, null, null];
    this.host = -1;
    this.g = null;
    this.timer = null;
    this.emptyTimer = null;
    this.onEmpty = onEmpty;
  }

  // ---------- Lojtarët ----------
  nm(i) { return this.seats[i]?.name ?? '?'; }
  humans() { return this.seats.filter(s => s && !s.bot); }

  join(ws, name) {
    if (this.g) return send(ws, { t: 'error', msg: 'Loja në këtë dhomë ka filluar.' });
    const i = this.seats.findIndex(s => !s);
    if (i < 0) return send(ws, { t: 'error', msg: 'Dhoma është plot.' });
    const token = crypto.randomBytes(16).toString('hex');
    this.seats[i] = { name, token, ws, bot: false, connected: true };
    if (this.host < 0) this.host = i;
    ws.room = this; ws.seat = i;
    clearTimeout(this.emptyTimer);
    send(ws, { t: 'joined', code: this.code, seat: i, token });
    this.broadcast();
  }

  resume(ws, token) {
    if (typeof token !== 'string') return false;
    const i = this.seats.findIndex(s => s && !s.bot && s.token === token);
    if (i < 0) return false;
    const s = this.seats[i];
    if (s.ws && s.ws !== ws) { s.ws.room = null; try { s.ws.close(); } catch {} }
    s.ws = ws; s.connected = true;
    ws.room = this; ws.seat = i;
    clearTimeout(this.emptyTimer);
    send(ws, { t: 'joined', code: this.code, seat: i, token });
    this.tick();
    this.broadcast();
    return true;
  }

  disconnect(ws) {
    const i = ws.seat, s = this.seats[i];
    if (!s || s.ws !== ws) return;
    s.connected = false; s.ws = null;
    if (!this.g) {
      // Në lobby: ruaje vendin pak kohë, pastaj liroje.
      setTimeout(() => {
        if (!this.g && this.seats[i] === s && !s.connected) { this.seats[i] = null; this.fixHost(); this.broadcast(); }
      }, TIMES.lobbyGrace);
    }
    this.checkEmpty();
    this.tick();
    this.broadcast();
  }

  leave(ws) {
    const i = ws.seat, s = this.seats[i];
    if (!s || s.ws !== ws) return;
    ws.room = null;
    if (!this.g) this.seats[i] = null;
    else { s.bot = true; s.connected = false; s.ws = null; s.token = null; s.name += ' (kompjuter)'; this.log(`${s.name.replace(' (kompjuter)', '')} doli. Tani luan kompjuteri.`); }
    this.fixHost();
    this.checkEmpty();
    this.tick();
    this.broadcast();
  }

  fixHost() {
    const h = this.seats[this.host];
    if (!h || h.bot) this.host = this.seats.findIndex(s => s && !s.bot);
  }

  checkEmpty() {
    if (this.seats.some(s => s && !s.bot && s.connected)) return;
    clearTimeout(this.emptyTimer);
    this.emptyTimer = setTimeout(() => {
      if (!this.seats.some(s => s && !s.bot && s.connected)) { clearTimeout(this.timer); this.onEmpty(); }
    }, this.g ? TIMES.emptyGame : TIMES.emptyLobby);
  }

  // ---------- Mesazhet nga lojtarët ----------
  action(ws, m) {
    const p = ws.seat, g = this.g;
    const err = msg => send(ws, { t: 'error', msg });
    switch (m.t) {
      case 'leave': return this.leave(ws);
      case 'start':
        if (g) return;
        if (p !== this.host) return err('Vetëm ai që krijoi dhomën mund ta fillojë lojën.');
        return this.start();
      case 'play': {
        if (!g || g.phase !== 'play' || g.turn !== p) return err('Nuk është radha jote.');
        const ids = Array.isArray(m.ids) ? m.ids.map(String).slice(0, 14) : [];
        if (!ids.length || new Set(ids).size !== ids.length || !ids.every(id => g.hands[p].includes(id))) return err('Këto letra nuk janë në dorën tënde.');
        const c = R.classify(ids);
        if (!c) return err('Ky nuk është kombinim i vlefshëm.');
        if (g.mustS3 && !ids.includes('S3')) return err('Hedhja e parë duhet të ketë 3♠.');
        if (!R.beats(c, g.top)) return err('Ky kombinim nuk e mund atë në tavolinë.');
        return this.play(p, ids);
      }
      case 'pass':
        if (!g || g.phase !== 'play' || g.turn !== p) return err('Nuk është radha jote.');
        if (!g.top) return err('Ti fillon dorën: duhet të hedhësh diçka.');
        return this.pass(p);
      case 'give': {
        if (!g || g.phase !== 'swap' || g.swap.win !== p) return;
        const id = String(m.id);
        if (!g.hands[p].includes(id)) return err('Kjo letër nuk është në dorën tënde.');
        return this.give(id);
      }
      case 'next':
        if (!g) return;
        if (g.phase === 'roundEnd') return this.newRound({ win: g.res[0], lose: g.res[3] });
        if (g.phase === 'over') return this.newGame();
        return;
    }
  }

  // ---------- Loja ----------
  start() {
    const used = new Set(this.seats.filter(Boolean).map(s => s.name));
    const free = BOT_NAMES.filter(n => !used.has(n));
    this.seats = this.seats.map(s => s ?? { name: free.shift() ?? 'Kompjuter', bot: true, connected: false, ws: null, token: null });
    this.newGame();
  }

  log(t) {
    if (!this.g) return;
    this.g.log.unshift(t);
    this.g.log.length = Math.min(this.g.log.length, 14);
  }

  newGame() {
    const old = this.g;
    this.g = { scores: [0, 0, 0, 0], round: 0, log: old ? old.log : [], hands: [[], [], [], []] };
    this.newRound(null);
  }

  newRound(prev) {
    const g = this.g;
    g.round++;
    const d = R.shuffle(R.deck());
    g.hands = [[], [], [], []];
    const st = prev ? prev.lose : Math.floor(Math.random() * 4);
    d.forEach((id, i) => g.hands[(st + i) % 4].push(id));
    g.hands.forEach(R.sortH);
    Object.assign(g, { finished: [], top: null, last: null, passed: [0, 0, 0, 0], lastBy: -1, swap: null, res: null });
    this.log(`Raundi ${g.round} filloi.`);
    if (!prev) {
      g.mustS3 = true;
      g.turn = g.hands.findIndex(h => h.includes('S3'));
      g.phase = 'play';
      this.log(`${this.nm(g.turn)} ka 3♠ dhe fillon.`);
    } else {
      g.mustS3 = false;
      g.turn = prev.lose;
      const lh = g.hands[prev.lose], best = lh[lh.length - 1];
      g.hands[prev.lose] = lh.filter(x => x !== best);
      g.hands[prev.win].push(best);
      R.sortH(g.hands[prev.win]);
      this.log(`${this.nm(prev.lose)} i jep ${this.nm(prev.win)} letrën më të mirë: ${R.ctext(best)}.`);
      g.phase = 'swap';
      g.swap = { win: prev.win, lose: prev.lose, got: best };
    }
    this.after();
  }

  give(id) {
    const g = this.g, { win, lose } = g.swap;
    g.hands[win] = g.hands[win].filter(x => x !== id);
    g.hands[lose].push(id);
    R.sortH(g.hands[lose]);
    g.swap = null;
    g.phase = 'play';
    this.log(`${this.nm(win)} i ktheu një letër ${this.nm(lose)}. Fillon ${this.nm(lose)}.`);
    this.after();
  }

  play(p, ids) {
    const g = this.g, c = R.classify(ids);
    g.hands[p] = g.hands[p].filter(x => !ids.includes(x));
    g.top = { ...c, by: p };
    g.last = { ids: ids.slice().sort(R.cmp), by: p, txt: R.desc(c, ids), old: false };
    g.lastBy = p;
    g.passed = [0, 0, 0, 0];
    g.mustS3 = false;
    this.log(`${this.nm(p)}: ${R.desc(c, ids)}`);
    if (!g.hands[p].length) {
      g.finished.push(p);
      this.log(`${this.nm(p)} mbaroi letrat, vendi ${g.finished.length}.`);
      if (g.finished.length === 3) return this.endRound();
    }
    this.advance(p);
  }

  pass(p) {
    this.g.passed[p] = 1;
    this.log(`${this.nm(p)}: pas`);
    this.advance(p);
  }

  active() { return [0, 1, 2, 3].filter(i => !this.g.finished.includes(i)); }
  nextP(p) {
    for (let k = 1; k <= 4; k++) { const q = (p + k) % 4; if (!this.g.finished.includes(q)) return q; }
    return -1;
  }

  advance(p) {
    const g = this.g;
    const others = this.active().filter(i => i !== g.lastBy);
    if (others.every(i => g.passed[i])) {
      const w = g.lastBy;
      g.top = null;
      if (g.last) g.last.old = true;
      g.passed = [0, 0, 0, 0];
      g.turn = g.finished.includes(w) ? this.nextP(w) : w;
      this.log(`${this.nm(g.turn)} fillon dorën e re.`);
    } else g.turn = this.nextP(p);
    this.after();
  }

  endRound() {
    const g = this.g;
    g.finished.push(this.active()[0]);
    [3, 2, 1, 0].forEach((pt, i) => g.scores[g.finished[i]] += pt);
    g.res = g.finished.slice();
    const mx = Math.max(...g.scores);
    g.phase = mx >= TARGET && g.scores.filter(s => s === mx).length === 1 ? 'over' : 'roundEnd';
    this.log(`Raundi ${g.round} mbaroi. I pari doli ${this.nm(g.res[0])}.`);
    if (g.phase === 'over') this.log(`${this.nm(g.scores.indexOf(mx))} fitoi lojën me ${mx} pikë!`);
    this.after();
  }

  // ---------- Kohëmatësit ----------
  after() { this.tick(); this.broadcast(); }

  tick() {
    clearTimeout(this.timer);
    const g = this.g;
    if (!g) return;
    g.deadline = 0;
    let ms = 0, fn = null;
    if (g.phase === 'play') {
      const s = this.seats[g.turn], p = g.turn;
      ms = s.bot ? TIMES.bot : s.connected ? TIMES.turn : TIMES.away;
      fn = () => this.autoMove(p, !s.bot && s.connected);
    } else if (g.phase === 'swap') {
      const s = this.seats[g.swap.win];
      ms = s.bot ? TIMES.bot : s.connected ? TIMES.swap : TIMES.away;
      fn = () => this.g.phase === 'swap' && this.give(this.g.hands[this.g.swap.win][0]);
    } else if (g.phase === 'roundEnd') {
      ms = TIMES.roundEnd;
      fn = () => this.g.phase === 'roundEnd' && this.newRound({ win: this.g.res[0], lose: this.g.res[3] });
    }
    if (fn) {
      const human = g.phase === 'roundEnd' || !this.seats[g.phase === 'swap' ? g.swap.win : g.turn].bot;
      if (human) g.deadline = Date.now() + ms;
      this.timer = setTimeout(fn, ms);
    }
  }

  autoMove(p, timedOut) {
    const g = this.g;
    if (!g || g.phase !== 'play' || g.turn !== p) return;
    if (timedOut) {
      // Njeriu nuk hodhi në kohë: pas, ose letra më e dobët kur fillon ai.
      if (g.top) return this.pass(p);
      return this.play(p, R.decide(g, p, true));
    }
    const m = R.decide(g, p, false);
    if (m) this.play(p, m);
    else if (g.top) this.pass(p);
    else this.play(p, R.decide(g, p, true));
  }

  // ---------- Çfarë sheh secili ----------
  view(p) {
    const room = {
      code: this.code, host: this.host, you: p, started: !!this.g,
      seats: this.seats.map(s => s ? { name: s.name, bot: s.bot, connected: s.connected } : null),
    };
    const g = this.g;
    if (!g) return { t: 'state', room };
    return {
      t: 'state', room,
      game: {
        scores: g.scores, round: g.round, phase: g.phase, turn: g.turn, top: g.top, last: g.last,
        passed: g.passed, finished: g.finished, mustS3: g.mustS3, res: g.res, log: g.log,
        left: g.deadline ? Math.max(0, g.deadline - Date.now()) : 0,
        counts: g.hands.map(h => h.length), hand: g.hands[p],
        swap: g.swap ? { win: g.swap.win, lose: g.swap.lose, got: g.swap.win === p ? g.swap.got : null } : null,
        target: TARGET,
      },
    };
  }

  broadcast() {
    this.seats.forEach((s, i) => { if (s && s.ws && s.connected) send(s.ws, this.view(i)); });
  }
}
