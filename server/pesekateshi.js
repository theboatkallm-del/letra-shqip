// Një dhomë e Pesëkatëshit: 4 vende, njerëz ose kompjuter, individualisht ose me ortak.
// Serveri e mban gjithë lojën; secili lojtar sheh vetëm letrat e veta.
import crypto from 'node:crypto';
import * as R from '../shared/pesekateshi.js';

const BOT_NAMES = ['Arbën', 'Drita', 'Genti', 'Blerta', 'Ilir', 'Mira'];
export const TIMES = {
  turn: 40_000,        // sa kohë ka një njeri për të hedhur
  give: 30_000,        // sa kohë ka për të zgjedhur letrën që jep
  bot: 800,            // sa pret kompjuteri para se të hedhë
  trickPause: 1_200,   // dora e mbyllur qëndron e dukshme pak para se të vazhdohet
  takePause: 900,      // pauzë kur lojtari s'ka letër dhe merr nga tjetri
  away: 2_500,         // lojtar i shkëputur: kompjuteri luan për të
  subEnd: 14_000,      // pauza pas çdo Minuseje ose Shtate
  lobbyGrace: 30_000,
  emptyLobby: 60_000,
  emptyGame: 10 * 60_000,
};
const MAX_SHTATA_MOVES = 3000;  // mbrojtje nga një lojë që s'mbaron kurrë

function send(ws, m) {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify(m));
}

export class Room {
  constructor(code, onEmpty) {
    this.code = code;
    this.seats = [null, null, null, null];
    this.host = -1;
    this.mode = 'solo';         // 'solo' = individualisht, 'team' = me ortak
    this.g = null;
    this.timer = null;
    this.emptyTimer = null;
    this.onEmpty = onEmpty;
  }

  // ---------- Lojtarët ----------
  nm(i) { return this.seats[i]?.name ?? '?'; }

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
    else {
      this.log(`${s.name} doli. Tani luan kompjuteri.`);
      s.bot = true; s.connected = false; s.ws = null; s.token = null; s.name += ' (kompjuter)';
    }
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
      case 'mode':
        if (g || p !== this.host) return;
        this.mode = m.mode === 'team' ? 'team' : 'solo';
        return this.broadcast();
      case 'start':
        if (g) return;
        if (p !== this.host) return err('Vetëm ai që krijoi dhomën mund ta fillojë lojën.');
        return this.start();
      case 'play': {
        if (!g || g.phase !== 'play' || g.turn !== p || g.pause) return err('Nuk është radha jote.');
        const id = String(m.id);
        if (!g.hands[p].includes(id)) return err('Kjo letër nuk është në dorën tënde.');
        if (g.sub === 'minus') {
          if (!R.legalMinus(g.hands[p], g.trick).includes(id)) return err('Duhet të ndjekësh lulen e hapur.');
          return this.playMinus(p, id);
        }
        if (!R.legalShtata(g.hands[p], g.table).includes(id)) return err('Kjo letër nuk mund të hidhet tani.');
        return this.playShtata(p, id);
      }
      case 'give': {
        if (!g || g.phase !== 'give' || g.give.from !== p) return;
        const id = String(m.id);
        if (!g.hands[p].includes(id)) return err('Kjo letër nuk është në dorën tënde.');
        return this.give(id);
      }
      case 'next':
        if (!g) return;
        if (g.phase === 'subEnd') return this.nextSub();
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
    this.g.log.length = Math.min(this.g.log.length, 16);
  }

  newGame() {
    const old = this.g;
    this.g = {
      mode: this.mode, kat: 0, starter: -1, totals: [0, 0, 0, 0],
      history: [], log: old ? old.log : [], hands: [[], [], [], []],
    };
    this.log(this.mode === 'team'
      ? `Loja e re me ortak: ${this.nm(0)} me ${this.nm(2)}, ${this.nm(1)} me ${this.nm(3)}.`
      : 'Loja e re, individualisht.');
    this.startKat();
  }

  deal() {
    const d = R.shuffle(R.deck());
    this.g.hands = [0, 1, 2, 3].map(i => R.sortH(d.slice(i * 13, i * 13 + 13)));
  }

  startKat() {
    const g = this.g;
    g.kat++;
    if (g.starter < 0) {
      g.starter = Math.floor(Math.random() * 4);
      this.log(`Me short, letrat i pret ${this.nm(g.starter)}.`);
    } else g.starter = (g.starter + 1) % 4;
    g.history.push({ minus: null, shtata: null });
    this.startMinus();
  }

  startMinus() {
    const g = this.g;
    this.deal();
    Object.assign(g, {
      sub: 'minus', phase: 'play', turn: g.starter, trick: [], lastTrick: null,
      taken: [[], [], [], []], tricks: [0, 0, 0, 0], played: [], voids: [[], [], [], []], trickNo: 0,
      table: null, finished: [], give: null, res: null, moves: 0,
    });
    this.log(`Kati ${g.kat}: Minuset. Fillon ${this.nm(g.starter)}.`);
    this.after();
  }

  startShtata() {
    const g = this.g;
    this.deal();
    Object.assign(g, {
      sub: 'shtata', phase: 'play', turn: g.starter, trick: [], lastTrick: null,
      table: R.emptyTable(), finished: [], give: null, res: null, moves: 0, last: null,
    });
    this.log(`Kati ${g.kat}: Shtatat. Fillon ${this.nm(g.starter)}.`);
    this.beginTurn();
  }

  // --- Minuset ---
  playMinus(p, id) {
    const g = this.g;
    const ls = g.trick[0]?.id[0];
    if (ls && id[0] !== ls && !g.voids[p].includes(ls)) g.voids[p].push(ls);
    g.hands[p] = g.hands[p].filter(x => x !== id);
    g.trick.push({ p, id });
    if (g.trick.length < 4) { g.turn = (p + 1) % 4; return this.after(); }
    // Dora mbyllet
    const w = R.trickWinner(g.trick), ids = g.trick.map(t => t.id);
    g.taken[w].push(...ids);
    g.tricks[w]++;
    g.played.push(...ids);
    const net = 2 + ids.reduce((a, c) => a + R.pts(c), 0);
    g.lastTrick = { cards: g.trick, by: w, net };
    if (ids.includes('S13')) this.log(`${this.nm(w)} mori derrin! (${net} pikë në këtë dorë)`);
    else if (net < 0) this.log(`${this.nm(w)} mori dorën me ${net} pikë.`);
    g.trick = [];
    g.trickNo++;
    g.turn = w;
    g.pause = true;   // dora e mbyllur shihet pak, pastaj vazhdon
    this.after();
  }

  endMinus() {
    const g = this.g;
    const sc = [0, 1, 2, 3].map(i => R.minusScore(g.taken[i], g.tricks[i]));
    sc.forEach((v, i) => g.totals[i] += v);
    g.history[g.kat - 1].minus = sc;
    g.res = { sub: 'minus', pts: sc };
    g.phase = 'subEnd';
    this.log(`Minuset e katit ${g.kat} mbaruan.`);
    this.after();
  }

  // --- Shtatat ---
  activeNext(p) { for (let k = 1; k <= 4; k++) { const q = (p + k) % 4; if (!this.g.finished.includes(q)) return q; } return -1; }
  activePrev(p) { for (let k = 1; k <= 4; k++) { const q = (p - k + 4) % 4; if (!this.g.finished.includes(q)) return q; } return -1; }

  // Në fillim të radhës: nëse lojtari s'ka letër që hidhet, merr një nga lojtari para tij.
  beginTurn() {
    const g = this.g;
    if (!R.legalShtata(g.hands[g.turn], g.table).length) {
      g.give = { from: this.activePrev(g.turn), to: g.turn };
      g.phase = 'give';
      this.log(`${this.nm(g.turn)} s'ka letër dhe merr një nga ${this.nm(g.give.from)}.`);
    } else g.phase = 'play';
    this.after();
  }

  playShtata(p, id) {
    const g = this.g;
    g.hands[p] = g.hands[p].filter(x => x !== id);
    R.applyShtata(g.table, id);
    g.last = { by: p, id };
    g.moves++;
    this.log(`${this.nm(p)}: ${R.ctext(id)}`);
    if (!g.hands[p].length) this.finish(p);
    this.nextShtata(p);
  }

  give(id) {
    const g = this.g, { from, to } = g.give;
    g.hands[from] = g.hands[from].filter(x => x !== id);
    g.hands[to].push(id);
    R.sortH(g.hands[to]);
    g.give = null;
    g.moves++;
    this.log(`${this.nm(from)} i dha një letër ${this.nm(to)}.`);
    if (!g.hands[from].length) this.finish(from);
    this.nextShtata(to);
  }

  finish(p) {
    const g = this.g;
    g.finished.push(p);
    this.log(`${this.nm(p)} mbaroi letrat, vendi ${g.finished.length}.`);
  }

  nextShtata(p) {
    const g = this.g;
    if (g.finished.length >= 3 || g.moves > MAX_SHTATA_MOVES) return this.endShtata();
    g.turn = this.activeNext(p);
    this.beginTurn();
  }

  endShtata() {
    const g = this.g;
    // Të mbeturit renditen sipas numrit të letrave (zakonisht mbetet vetëm një).
    const rest = [0, 1, 2, 3].filter(i => !g.finished.includes(i)).sort((a, b) => g.hands[a].length - g.hands[b].length);
    g.finished.push(...rest);
    const sc = [0, 0, 0, 0];
    g.finished.forEach((p, i) => sc[p] = R.SHTATA_PTS[i]);
    sc.forEach((v, i) => g.totals[i] += v);
    g.history[g.kat - 1].shtata = sc;
    g.res = { sub: 'shtata', pts: sc, order: g.finished.slice() };
    g.phase = g.kat >= R.KATE ? 'over' : 'subEnd';
    this.log(`Shtatat e katit ${g.kat} mbaruan. I pari: ${this.nm(g.finished[0])}.`);
    if (g.phase === 'over') this.log('Loja mbaroi pas 5 kateve.');
    this.after();
  }

  nextSub() {
    const g = this.g;
    if (g.res?.sub === 'minus') this.startShtata();
    else this.startKat();
  }

  // ---------- Kohëmatësit ----------
  after() { this.tick(); this.broadcast(); }

  tick() {
    clearTimeout(this.timer);
    const g = this.g;
    if (!g) return;
    g.deadline = 0;
    let ms = 0, fn = null, who = -1;
    if (g.phase === 'play' && g.pause) {
      ms = TIMES.trickPause;
      fn = () => {
        g.pause = false;
        if (g.trickNo >= 13) return this.endMinus();
        this.after();
      };
    } else if (g.phase === 'play') {
      who = g.turn;
      const s = this.seats[who];
      ms = s.bot ? TIMES.bot : s.connected ? TIMES.turn : TIMES.away;
      fn = () => this.autoMove(who);
    } else if (g.phase === 'give') {
      who = g.give.from;
      const s = this.seats[who];
      ms = s.bot ? Math.max(TIMES.bot, TIMES.takePause) : s.connected ? TIMES.give : TIMES.away;
      fn = () => this.autoGive();
    } else if (g.phase === 'subEnd') {
      ms = TIMES.subEnd;
      fn = () => this.g.phase === 'subEnd' && this.nextSub();
    }
    if (!fn) return;
    if (g.phase === 'subEnd' || (who >= 0 && !this.seats[who].bot)) g.deadline = Date.now() + ms;
    this.timer = setTimeout(fn, ms);
  }

  know(p) {
    const g = this.g;
    return {
      hand: g.hands[p], trick: g.trick, played: g.played, voids: g.voids, table: g.table,
      me: p, team: g.mode === 'team', counts: g.hands.map(h => h.length),
    };
  }

  autoMove(p) {
    const g = this.g;
    if (!g || g.phase !== 'play' || g.turn !== p || g.pause) return;
    if (g.sub === 'minus') return this.playMinus(p, R.botMinus(this.know(p)));
    const c = R.botShtata(this.know(p));
    if (c) this.playShtata(p, c);
    else this.beginTurn();
  }

  autoGive() {
    const g = this.g;
    if (!g || g.phase !== 'give') return;
    const k = this.know(g.give.from);
    k.to = g.give.to;
    this.give(R.botGive(k));
  }

  // ---------- Çfarë sheh secili ----------
  view(p) {
    const room = {
      code: this.code, host: this.host, you: p, started: !!this.g, mode: this.g ? this.g.mode : this.mode,
      seats: this.seats.map(s => s ? { name: s.name, bot: s.bot, connected: s.connected } : null),
    };
    const g = this.g;
    if (!g) return { t: 'state', room };
    return {
      t: 'state', room,
      game: {
        mode: g.mode, kat: g.kat, sub: g.sub, phase: g.phase, turn: g.turn, starter: g.starter, pause: !!g.pause,
        totals: g.totals, history: g.history, log: g.log, res: g.res,
        counts: g.hands.map(h => h.length), hand: g.hands[p],
        trick: g.trick, lastTrick: g.lastTrick, trickNo: g.trickNo,
        tricks: g.tricks ?? null,
        played: g.sub === 'minus' ? g.played : [], voids: g.sub === 'minus' ? g.voids : null,
        minusNow: g.sub === 'minus' ? [0, 1, 2, 3].map(i => R.minusScore(g.taken[i], g.tricks[i])) : null,
        table: g.table, finished: g.finished, last: g.last ?? null, give: g.give,
        left: g.deadline ? Math.max(0, g.deadline - Date.now()) : 0,
      },
    };
  }

  broadcast() {
    this.seats.forEach((s, i) => { if (s && s.ws && s.connected) send(s.ws, this.view(i)); });
  }
}
