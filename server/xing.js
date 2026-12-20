// Një dhomë e Xingut: 4 vende, dy skuadra (vendi 1 me 3, vendi 2 me 4), njerëz ose kompjuter.
// Serveri e mban gjithë lojën; secili lojtar sheh vetëm letrat e veta.
import crypto from 'node:crypto';
import * as R from '../shared/xing.js';

const BOT_NAMES = ['Arbën', 'Drita', 'Genti', 'Blerta', 'Ilir', 'Mira'];
export const TIMES = {
  turn: 40_000,        // sa kohë ka një njeri për të hedhur
  bot: 900,            // sa pret kompjuteri para se të hedhë
  deal: 1_200,         // pauzë para shpërndarjes së radhës
  away: 2_500,         // lojtar i shkëputur: kompjuteri luan për të
  roundEnd: 15_000,    // pauza pas çdo raundi
  lobbyGrace: 30_000,
  emptyLobby: 60_000,
  emptyGame: 10 * 60_000,
};

function send(ws, m) {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify(m));
}

export class Room {
  constructor(code, onEmpty) {
    this.code = code;
    this.seats = [null, null, null, null];
    this.host = -1;
    this.mode = '6';            // varianti: '4', '6' ose '12'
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
        if (R.VARIANTS[m.mode]) this.mode = String(m.mode);
        return this.broadcast();
      case 'start':
        if (g) return;
        if (p !== this.host) return err('Vetëm ai që krijoi dhomën mund ta fillojë lojën.');
        return this.start();
      case 'play': {
        if (!g || g.phase !== 'play' || g.turn !== p) return err('Nuk është radha jote.');
        const id = String(m.id);
        if (!g.hands[p].includes(id)) return err('Kjo letër nuk është në dorën tënde.');
        return this.play(p, id);
      }
      case 'next':
        if (!g) return;
        if (g.phase === 'roundEnd') return this.newRound();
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
    this.g.log.length = Math.min(this.g.log.length, 18);
  }

  team(t) { return `${this.nm(t)} + ${this.nm(t + 2)}`; }

  newGame() {
    const old = this.g, vk = this.mode;
    this.g = {
      vk, round: 0, dealer: Math.floor(Math.random() * 4), totals: [0, 0],
      target: R.VARIANTS[vk].target, history: [], log: old ? old.log : [], hands: [[], [], [], []],
    };
    this.log(`Loja e re ${R.VARIANTS[vk].name}: ${this.team(0)} kundër ${this.team(1)}.`);
    this.newRound(true);
  }

  newRound(first = false) {
    const g = this.g, v = R.VARIANTS[g.vk];
    if (!first) g.dealer = (g.dealer + 1) % 4;
    g.round++;
    const s = R.setupRound(g.vk, g.dealer);
    Object.assign(g, {
      phase: 'play', floor: s.floor.map((id, i) => ({ id, hidden: i < 3 })),
      deals: s.deals, dealNo: 0, cutter: s.cutter, extras: s.extras.slice(),
      dealerCard: s.dealerCard, dealerCardOut: false,
      hiddenIds: s.floor.slice(0, 3), hiddenTeam: -1,
      captured: [[], []], xings: [[], []], lastCap: -1, last: null, res: null,
      seen: [s.floor[3], ...s.extras], hands: [[], [], [], []], turn: s.cutter,
    });
    this.log(`Raundi ${g.round}: ndan ${this.nm(g.dealer)}, pret ${this.nm(s.cutter)}. Letra e ndarësit: ${R.ctext(s.dealerCard)}.`);
    if (s.extras.length) {
      g.hands[s.cutter].push(...s.extras);
      this.log(`Letra e hapur ishte fant (${s.extras.map(R.ctext).join(', ')}) dhe e mori ${this.nm(s.cutter)}.`);
    }
    this.dealNext();
  }

  dealNext() {
    const g = this.g, row = g.deals[g.dealNo];
    row.forEach((cards, p) => { g.hands[p].push(...cards); R.sortH(g.hands[p]); });
    const v = R.VARIANTS[g.vk];
    if (v.deals > 1) this.log(`Shpërndarja ${g.dealNo + 1} nga ${v.deals}.`);
    g.phase = 'play';
    this.after();
  }

  play(p, id) {
    const g = this.g;
    g.hands[p] = g.hands[p].filter(x => x !== id);
    if (id === g.dealerCard) g.dealerCardOut = true;
    g.extras = g.extras.filter(x => x !== id);
    g.seen.push(id);
    const ids = g.floor.map(f => f.id);
    const o = R.outcome(ids, id, g.vk), t = R.teamOf(p);
    if (o.take) {
      const n = ids.length + 1;
      g.captured[t].push(...ids, id);
      if (g.floor.some(f => f.hidden) && g.hiddenTeam < 0) g.hiddenTeam = t;
      g.floor = [];
      g.lastCap = t;
      if (o.xing) {
        g.xings[t].push(o.val);
        const what = R.VARIANTS[g.vk].xingOnly ? '1 Xing' : `+${o.val} pikë`;
        this.log(`XING! ${this.nm(p)} me ${R.ctext(id)} (${what}).`);
      } else this.log(`${this.nm(p)} mori tokën me ${R.ctext(id)} (${n} letra).`);
      g.last = { p, id, kind: o.xing ? 'xing' : 'take', n, val: o.val, under: ids[ids.length - 1] };
    } else {
      g.floor.push({ id, hidden: false });
      g.last = { p, id, kind: 'put' };
    }
    g.turn = (p + 1) % 4;
    if (g.hands.every(h => !h.length)) {
      if (g.dealNo < g.deals.length - 1) { g.dealNo++; g.phase = 'deal'; return this.after(); }
      return this.endRound();
    }
    this.after();
  }

  endRound() {
    const g = this.g, v = R.VARIANTS[g.vk];
    const rest = g.floor.map(f => f.id);
    if (rest.length && g.lastCap >= 0) {
      g.captured[g.lastCap].push(...rest);
      this.log(`Letrat që mbetën në tokë (${rest.length}) i merr skuadra ${g.lastCap ? 'B' : 'A'}.`);
    }
    g.floor = [];
    const sc = [0, 1].map(t => R.teamScore(g.vk, g.captured[t], g.xings[t], g.captured[1 - t].length));
    sc.forEach((s, t) => g.totals[t] += s.total);
    g.history.push(sc.map(s => s.total));
    g.res = { sc };
    const reached = g.totals.map(x => x >= g.target);
    if (reached[0] && reached[1]) {
      g.target += v.step;
      g.res.extended = g.target;
      this.log(`Të dyja skuadrat e kaluan cakun. Loja shtyhet deri në ${g.target}${v.xingOnly ? ' Xinge' : ' pikë'}.`);
      g.phase = 'roundEnd';
    } else if (reached[0] || reached[1]) {
      g.winner = reached[0] ? 0 : 1;
      g.phase = 'over';
      this.log(`Fitoi skuadra ${g.winner ? 'B' : 'A'} (${this.team(g.winner)})!`);
    } else g.phase = 'roundEnd';
    this.after();
  }

  // ---------- Kohëmatësit ----------
  after() { this.tick(); this.broadcast(); }

  tick() {
    clearTimeout(this.timer);
    const g = this.g;
    if (!g) return;
    g.deadline = 0;
    let ms = 0, fn = null, who = -1;
    if (g.phase === 'deal') {
      ms = TIMES.deal;
      fn = () => this.g.phase === 'deal' && this.dealNext();
    } else if (g.phase === 'play') {
      who = g.turn;
      const s = this.seats[who];
      ms = s.bot ? TIMES.bot : s.connected ? TIMES.turn : TIMES.away;
      fn = () => this.autoMove(who);
    } else if (g.phase === 'roundEnd') {
      ms = TIMES.roundEnd;
      fn = () => this.g.phase === 'roundEnd' && this.newRound();
    }
    if (!fn) return;
    if (g.phase === 'roundEnd' || (who >= 0 && !this.seats[who].bot)) g.deadline = Date.now() + ms;
    this.timer = setTimeout(fn, ms);
  }

  // Çfarë di një lojtar: e njëjta gjë që i dërgohet faqes, që kompjuteri të mos shohë letra të fshehura.
  know(p) {
    const g = this.g, v = R.VARIANTS[g.vk], mine = R.teamOf(p) === g.hiddenTeam;
    const finalDealt = g.dealNo === v.deals - 1 && g.phase !== 'deal';
    const held = [];
    if (!g.dealerCardOut) held.push({ id: g.dealerCard, p: g.dealer, inHand: finalDealt });
    for (const id of g.extras) held.push({ id, p: g.cutter, inHand: true });
    return {
      vk: g.vk, me: p, hand: g.hands[p], counts: g.hands.map(h => h.length),
      floor: g.floor.map(f => ({ id: f.hidden ? null : f.id })),
      seen: mine ? [...g.seen, ...g.hiddenIds] : g.seen.slice(),
      held, scores: g.totals, target: g.target,
    };
  }

  autoMove(p) {
    const g = this.g;
    if (!g || g.phase !== 'play' || g.turn !== p) return;
    this.play(p, R.botXing(this.know(p)));
  }

  // ---------- Çfarë sheh secili ----------
  view(p) {
    const room = {
      code: this.code, host: this.host, you: p, started: !!this.g, mode: this.g ? this.g.vk : this.mode,
      seats: this.seats.map(s => s ? { name: s.name, bot: s.bot, connected: s.connected } : null),
    };
    const g = this.g;
    if (!g) return { t: 'state', room };
    const v = R.VARIANTS[g.vk];
    return {
      t: 'state', room,
      game: {
        vk: g.vk, round: g.round, dealer: g.dealer, cutter: g.cutter, phase: g.phase, turn: g.turn,
        dealNo: g.dealNo, deals: v.deals, totals: g.totals, target: g.target, history: g.history, log: g.log,
        res: g.res, winner: g.winner ?? -1,
        counts: g.hands.map(h => h.length), hand: g.hands[p],
        floor: g.floor.map(f => f.hidden ? { h: 1 } : { id: f.id }),
        dealerCard: g.dealerCardOut ? null : g.dealerCard,
        hiddenKnown: R.teamOf(p) === g.hiddenTeam ? g.hiddenIds : null,
        know: this.know(p),
        captured: g.captured.map(c => c.length), xings: g.xings.map(x => ({ n: x.length, pts: x.reduce((a, b) => a + b, 0) })),
        last: g.last, lastCap: g.lastCap,
        left: g.deadline ? Math.max(0, g.deadline - Date.now()) : 0,
      },
    };
  }

  broadcast() {
    this.seats.forEach((s, i) => { if (s && s.ws && s.connected) send(s.ws, this.view(i)); });
  }
}
