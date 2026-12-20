// Rregullat e Pesëkatëshit: Minuset (Derri) dhe Shtatat.
// Përdoren njësoj nga serveri (për të kontrolluar çdo hedhje) dhe nga faqja (për të treguar çfarë lejohet).
// Letrat janë id tekstuale: 'S13' = K maç, 'H12' = Q kupë, 'C14' = A spathi. Rangu 2..14 (A = 14).

export const SU = { S: '♠', H: '♥', C: '♣', D: '♦' };
export const SO = 'SHCD';            // rendi i luleve në dorë (ngjyrat alternohen)
export const SUITS = ['S', 'H', 'C', 'D'];

export const suit = id => id[0];
export const rank = id => +id.slice(1);
export const lbl = r => r <= 10 ? String(r) : ({ 11: 'J', 12: 'Q', 13: 'K', 14: 'A' })[r];
export const ctext = id => lbl(rank(id)) + SU[id[0]];
export const sortH = h => h.sort((a, b) => SO.indexOf(a[0]) - SO.indexOf(b[0]) || rank(a) - rank(b));

export function deck() {
  const d = [];
  for (const s of SUITS) for (let r = 2; r <= 14; r++) d.push(s + r);
  return d;
}
export function shuffle(a, rnd = Math.random) {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

export const KATE = 5;                       // 5 kate: secili ka Minuse + Shtata
export const SHTATA_PTS = [32, 16, 8, 4];    // pikët e Shtatave sipas radhës së mbarimit
export const partnerOf = p => (p + 2) % 4;   // me ortak: 0 me 2, 1 me 3
export const teamOf = p => p % 2;

// Sa "mendon" kompjuteri: sa shpërndarje të mundshme të letrave të fshehura provon për çdo vendim.
// 0 = vetëm rregullat e shpejta (pa provë).
export const BOT = { samples: 32, budget: 60, shtataBudget: 120 };

const ALL = deck();
const deckSuit = s => Array.from({ length: 13 }, (_, i) => s + (i + 2));
const others = me => [0, 1, 2, 3].filter(q => q !== me);

// Shpërndan rastësisht letrat e panjohura te lojtarët e tjerë, sipas numrit të letrave që ka secili
// dhe duke respektuar lulet që dihet se s'i kanë (voids). Kthen hands[4] ose null.
function dealUnknown(unknown, me, myHand, need, voids, rnd) {
  for (let tries = 0; tries < 30; tries++) {
    const hands = [[], [], [], []];
    hands[me] = myHand.slice();
    const left = need.slice();
    const cards = shuffle(unknown.slice(), rnd);
    if (voids) {
      const ok = c => others(me).filter(q => left[q] > 0 && !voids[q].includes(c[0]));
      cards.sort((a, b) => ok(a).length - ok(b).length);
    }
    let fail = false;
    for (const c of cards) {
      const cand = others(me).filter(q => left[q] > 0 && !(voids && voids[q].includes(c[0])));
      if (!cand.length) { fail = true; break; }
      // Zgjedh lojtarin me peshë sipas vendeve të lira.
      let tot = cand.reduce((a, q) => a + left[q], 0), x = rnd() * tot, q = cand[0];
      for (const y of cand) { x -= left[y]; if (x < 0) { q = y; break; } }
      hands[q].push(c); left[q]--;
    }
    if (!fail) return hands;
    if (tries > 20) voids = null;   // nëse s'gjendet dot, harroji kufizimet
  }
  return null;
}

// ======================= MINUSET =======================

// Pikët e një letre të marrë: derri −16, çdo çupë −4, çdo kupë −2 (Q♥ = −6).
export const pts = id => (id === 'S13' ? -16 : 0) + (rank(id) === 12 ? -4 : 0) + (id[0] === 'H' ? -2 : 0);

// Letrat që lejohen: duhet ndjekur lulja e hapur nëse e ke.
export function legalMinus(hand, trick) {
  if (!trick.length) return hand.slice();
  const ls = trick[0].id[0];
  const f = hand.filter(c => c[0] === ls);
  return f.length ? f : hand.slice();
}

// Kush e merr dorën: letra më e madhe e lules së hapur.
export function trickWinner(trick) {
  const ls = trick[0].id[0];
  let w = trick[0];
  for (const t of trick) if (t.id[0] === ls && rank(t.id) > rank(w.id)) w = t;
  return w.p;
}

// Pikët e Minuseve për një lojtar: +2 për çdo dorë dhe minuset e letrave të marra.
export const minusScore = (taken, tricks) => tricks * 2 + taken.reduce((a, c) => a + pts(c), 0);

// Sa rrezik ka mbajtja e një letre në dorë (sa më i lartë, aq më mirë të shitet).
// "Letra më e rrezikshme është ajo që mund të të detyrojë të marrësh pikë negative më vonë."
function danger(c, hand, seen) {
  const s = c[0], r = rank(c);
  let d = 0;
  // Derri: vetëm A♠ e mund. Nëse A♠ ka dalë ose e kam unë, s'ka kush ta marrë: duhet shitur.
  if (c === 'S13') d += seen.has('S14') ? 11 : hand.includes('S14') ? 10 : 8;
  if (c === 'S14' && !seen.has('S13')) d += 4;      // asi maç mund të marrë derrin
  if (r === 12) d += s === 'H' ? 3.5 : 2.5;          // çupat, Q♥ më e rënda
  if (s === 'H') d += 1 + Math.max(0, r - 8) * 0.3;
  if (r > 9) d += (r - 9) * 0.5;
  // Letër që është bërë më e larta e mbetur: rrezikon të marrë dorë.
  const higherOut = deckSuit(s).filter(x => rank(x) > r && !seen.has(x)).length;
  if (r >= 10 && higherOut === 0) d += 1.5;
  // Boshatisja e lules: letra e fundit e një luleje jep liri për të shitur.
  const mineInSuit = hand.filter(x => x[0] === s).length;
  if (mineInSuit === 1) d += 1.5; else if (mineInSuit === 2) d += 0.5;
  return d;
}

// Rregullat e shpejta te Minuset. k = { hand, trick, played, voids, me, team }
function hMinus(k) {
  const legal = legalMinus(k.hand, k.trick);
  if (legal.length === 1) return legal[0];
  const seen = new Set(k.played);
  for (const t of k.trick) seen.add(t.id);
  for (const c of k.hand) seen.add(c);
  const pos = k.trick.length;
  const later = [1, 2, 3].slice(0, 3 - pos).map(i => (k.me + i) % 4);
  const ls = pos ? k.trick[0].id[0] : null;
  const winNow = pos ? k.trick.find(t => t.p === trickWinner(k.trick)) : null;
  const trickPts = k.trick.reduce((a, t) => a + pts(t.id), 0);
  const partner = k.team ? partnerOf(k.me) : -1;
  const isFriend = q => q === k.me || q === partner;

  let best = legal[0], bs = -Infinity;
  for (const c of legal) {
    const s = c[0], r = rank(c), lead = ls || s;
    const following = s === lead;
    let pMe = 0, pFriend = 0;
    if (following && (!winNow || r > rank(winNow.id))) {
      const higher = deckSuit(lead).filter(x => rank(x) > r && !seen.has(x));
      const canCover = later.filter(q => !k.voids[q].includes(lead));
      if (!higher.length || !canCover.length) pMe = 1;
      else {
        const penaltyIn = trickPts + pts(c);
        // Kur dora ka minuse, kundërshtarët shmangen dhe nuk e mbulojnë letrën.
        const enemiesAfter = canCover.filter(q => !isFriend(q)).length;
        if (penaltyIn <= -4 && enemiesAfter) pMe = 0.85;
        else pMe = Math.pow(1 - 0.6 * canCover.length / 3, Math.min(higher.length, 4));
      }
    } else if (winNow && isFriend(winNow.p) && winNow.p !== k.me) {
      // Ortaku po e merr dorën: mos i shit minus.
      const higher = deckSuit(ls).filter(x => rank(x) > rank(winNow.id) && !seen.has(x));
      const canCover = later.filter(q => !k.voids[q].includes(ls));
      pFriend = !higher.length || !canCover.length ? 1 : 0.55;
    }
    // Lojtarët pas meje që s'e kanë lulen mund të shesin minuse mbi dorën time.
    const dumpsLater = later.filter(q => k.voids[q].includes(lead) && !isFriend(q)).length;
    const takeVal = 2 + trickPts + pts(c) - dumpsLater * 3 - (later.length - dumpsLater) * 0.5;
    let sc = pMe * takeVal + danger(c, k.hand, seen);
    if (pFriend) sc += pFriend * pts(c) * 1.2;
    // Gjuetia e derrit: kur s'e kam derrin dhe A♠ s'është te unë, maçi i vogël e shtyn derrin jashtë.
    if (!pos && s === 'S' && r < 12 && !k.hand.includes('S13') && !seen.has('S13') && !k.hand.includes('S14')) sc += 1.2;
    if (sc > bs) { bs = sc; best = c; }
  }
  return best;
}

// Luan pjesën e mbetur të Minuseve me rregullat e shpejta; kthen pikët e secilit nga kjo pikë e tutje.
function rolloutMinus(hands, trick, played, voids, team, turn) {
  const score = [0, 0, 0, 0];
  while (true) {
    if (trick.length === 4) {
      const w = trickWinner(trick);
      score[w] += 2 + trick.reduce((a, t) => a + pts(t.id), 0);
      for (const t of trick) played.push(t.id);
      trick = [];
      turn = w;
      if (!hands[w].length) return score;
    }
    const p = turn;
    const c = hMinus({ hand: hands[p], trick, played, voids, me: p, team });
    if (trick.length && c[0] !== trick[0].id[0] && !voids[p].includes(trick[0].id[0])) voids[p].push(trick[0].id[0]);
    hands[p] = hands[p].filter(x => x !== c);
    trick.push({ p, id: c });
    turn = (p + 1) % 4;
  }
}

// Lojtari kompjuter te Minuset. k = { hand, trick, played, voids, me, team, counts }
// Provon secilën letër në shumë shpërndarje të mundshme të letrave që s'i sheh dhe zgjedh
// atë me pikët mesatare më të mira (me ortak: pikët e skuadrës).
export function botMinus(k, opt = {}) {
  const legal = legalMinus(k.hand, k.trick);
  if (legal.length === 1) return legal[0];
  const samples = opt.samples ?? BOT.samples;
  if (!samples) return hMinus(k);
  const rnd = opt.rnd || Math.random;
  const n = Math.max(4, Math.min(samples, Math.floor(BOT.budget / legal.length)));
  const seen = new Set([...k.played, ...k.trick.map(t => t.id), ...k.hand]);
  const unknown = ALL.filter(c => !seen.has(c));
  const inTrick = new Set(k.trick.map(t => t.p));
  const base = 13 - k.played.length / 4;
  const need = [0, 1, 2, 3].map(q => q === k.me ? 0 : (k.counts?.[q] ?? (base - (inTrick.has(q) ? 1 : 0))));
  const partner = partnerOf(k.me);
  const val = s => k.team ? s[k.me] + s[partner] : s[k.me];
  const tot = new Map(legal.map(c => [c, 0]));
  let done = 0;
  for (let i = 0; i < n; i++) {
    const world = dealUnknown(unknown, k.me, k.hand, need, k.voids, rnd);
    if (!world) continue;
    done++;
    for (const c of legal) {
      const hands = world.map(h => h.slice());
      hands[k.me] = hands[k.me].filter(x => x !== c);
      const voids = k.voids.map(v => v.slice());
      if (k.trick.length && c[0] !== k.trick[0].id[0] && !voids[k.me].includes(k.trick[0].id[0])) voids[k.me].push(k.trick[0].id[0]);
      const s = rolloutMinus(hands, [...k.trick, { p: k.me, id: c }], k.played.slice(), voids, k.team, (k.me + 1) % 4);
      tot.set(c, tot.get(c) + val(s));
    }
  }
  if (!done) return hMinus(k);
  const h = hMinus(k);
  let best = h, bs = tot.get(h) / done + 0.15;          // pak përparësi për zgjedhjen e rregullave
  for (const c of legal) { const v = tot.get(c) / done; if (v > bs) { bs = v; best = c; } }
  return best;
}

// ======================= SHTATAT =======================

// Te Shtatat asi është në skajin e poshtëm: A=1, 2..13 (K). Asi mund të vendoset
// edhe pas mbretit; atëherë tavolina e shënon si hi = 14.
export const sv = id => { const r = rank(id); return r === 14 ? 1 : r; };
export const svId = (s, v) => s + (v === 1 || v === 14 ? 14 : v);

// table[s] = null (lulja s'është hapur) ose { lo, hi }.
export const emptyTable = () => ({ S: null, H: null, C: null, D: null });

export function legalShtata(hand, table) {
  return hand.filter(c => {
    const t = table[c[0]], v = sv(c);
    if (!t) return v === 7;
    if (v === 1) return t.lo === 2 || t.hi === 13;    // asi: pas dyshit ose pas mbretit
    return v === t.lo - 1 || v === t.hi + 1;
  });
}
export function applyShtata(table, id) {
  const s = id[0], v = sv(id), t = table[s];
  if (!t) table[s] = { lo: 7, hi: 7 };
  else if (v === 1) { if (t.lo === 2) t.lo = 1; else t.hi = 14; }
  else if (v === t.lo - 1) t.lo = v;
  else t.hi = v;
}
const aceOnTable = t => t && (t.lo === 1 || t.hi === 14);
const tableHas = (table, id) => {
  const t = table[id[0]], v = sv(id);
  if (!t) return false;
  if (v === 1) return aceOnTable(t);
  return v >= t.lo && v <= Math.min(t.hi, 13);
};

// Sa letra duhen vendosur para se kjo letër të bëhet e luajtshme.
function dist(c, table) {
  const t = table[c[0]], v = sv(c);
  if (!t) return v === 1 ? 6 : Math.abs(v - 7);
  if (v === 1) return Math.min(t.lo - 2, 13 - t.hi);
  return v < t.lo ? t.lo - 1 - v : v - (t.hi + 1);
}

// Letrat që mbeten të bllokuara pa këtë letër (në drejtimin që ajo hap). Asi s'bllokon asgjë.
function beyond(c, table) {
  const s = c[0], v = sv(c), t = table[s], out = [];
  if (v === 1) return out;
  const ace = !aceOnTable(t);
  if (!t) {
    for (let x = 6; x >= 2; x--) out.push(svId(s, x));
    for (let x = 8; x <= 13; x++) out.push(svId(s, x));
  } else if (v < 7) for (let x = v - 1; x >= 2; x--) out.push(svId(s, x));
  else for (let x = v + 1; x <= 13; x++) out.push(svId(s, x));
  // Asi bllokohet vetëm nëse edhe krahu tjetër s'ka mbaruar.
  if (ace && (!t || (v < 7 ? t.hi < 13 : t.lo > 2))) out.push(s + 14);
  return out;
}
// Zinxhiri: sa letra të mia vijnë menjëherë pas kësaj, pa ndërprerje.
function chain(c, table, mine) {
  const s = c[0], v = sv(c), t = table[s];
  if (v === 1) return 0;
  const run = dir => {
    let n = 0, x = v + dir;
    for (; x >= 2 && x <= 13 && mine.has(svId(s, x)); x += dir) n++;
    if ((x === 1 || x === 14) && mine.has(s + 14)) n++;
    return n;
  };
  if (!t) return run(1) + run(-1);
  return v < 7 ? run(-1) : run(1);
}

// Peshat e rregullave të shpejta te Shtatat (të zgjedhura me mijëra lojëra prove).
export const W = { myB: 2, chain: 0.5, block: 0.5, after: 0.8, stuck: 3, seven: 2, end: 0.6, next: 0.8, sig: 1.5 };
// Rregullat e shpejta te Shtatat. k = { hand, table, me, team, counts }
function hShtata(k) {
  const legal = legalShtata(k.hand, k.table);
  if (legal.length <= 1) return legal[0] ?? null;
  const mine = new Set(k.hand);
  const partner = k.team ? partnerOf(k.me) : -1;
  const next = nextActive(k.me, k.counts);
  const enemies = [0, 1, 2, 3].filter(q => q !== k.me && q !== partner && k.counts[q] > 0);
  const close = enemies.some(q => k.counts[q] <= 3);
  const friendClose = partner >= 0 && k.counts[partner] > 0 && k.counts[partner] <= 3;
  const ending = k.hand.length <= 3;                  // afër mbarimit: sigurohu të mbarosh
  let best = legal[0], bs = -Infinity;
  for (const c of legal) {
    const b = beyond(c, k.table);
    const myB = b.filter(x => mine.has(x)).length, theirB = b.length - myB;
    let blockW = close ? 1.6 : 0.8;
    if (ending) blockW *= 0.4;
    if (k.team) blockW *= friendClose ? 0.15 : 0.6;   // disa nga letrat e bllokuara janë të ortakut
    // Rezerva e lëvizjeve: sa letra do të kem të luajtshme pas kësaj.
    const t2 = { ...k.table, [c[0]]: k.table[c[0]] && { ...k.table[c[0]] } };
    applyShtata(t2, c);
    const rest = k.hand.filter(x => x !== c);
    const after = legalShtata(rest, t2).length;
    let sc = myB * W.myB + chain(c, k.table, mine) * W.chain - theirB * blockW * W.block + Math.min(after, 3) * W.after;
    if (rest.length && !after) sc -= W.stuck;         // mos mbet pa lëvizje
    if (sv(c) === 7 && myB === 0) sc -= W.seven;      // mos hap shtatën vetëm sepse mundesh
    // Letrat fundore (A, 2, K) s'i hapin rrugë askujt: hidhi kur s'ke nevojë për to si rezervë.
    if (!b.length) sc += W.end;
    // Lojtari pas meje: nëse kjo letër i hap rrugë atij që po mbaron, shmange.
    if (next >= 0 && enemies.includes(next) && k.counts[next] <= 2) sc -= theirB * W.next;
    if (sc > bs) { bs = sc; best = c; }
  }
  return best;
}

// Kur lojtari pas teje s'ka letër, ti zgjedh cilën t'i japësh. k = { hand, table, me, to, team }
// "A po i jap një barrë apo një çelës?"
function hGive(k) {
  const mine = new Set(k.hand);
  const friend = k.team && k.to === partnerOf(k.me);
  let best = k.hand[0], bs = -Infinity;
  for (const c of k.hand) {
    const d = dist(c, k.table);
    let sc;
    if (friend) sc = -d * 2;                          // ortakut jepi letrën që luhet më shpejt
    else {
      sc = d * 2;                                     // kundërshtarit jepi një barrë: letrën më larg tavolinës
      if (d === 0) sc -= 4 + beyond(c, k.table).filter(x => !mine.has(x)).length;   // jo çelësin
      sc -= chain(c, k.table, mine) * 0.5;            // mos e prish zinxhirin tim
    }
    if (sc > bs) { bs = sc; best = c; }
  }
  return best;
}
const nextActive = (p, counts) => { for (let i = 1; i <= 3; i++) { const q = (p + i) % 4; if (counts[q] > 0) return q; } return -1; };
const prevActive = (p, counts) => { for (let i = 1; i <= 3; i++) { const q = (p - i + 4) % 4; if (counts[q] > 0) return q; } return -1; };

// Luan pjesën e mbetur të Shtatave; kthen vendin (0..3) e secilit lojtar.
// hands: duart e plota; place0: sa lojtarë kanë mbaruar tashmë; turn: kush luan tani.
function rolloutShtata(hands, table, team, turn, place0) {
  const place = [-1, -1, -1, -1];
  let placed = place0;
  for (let q = 0; q < 4; q++) if (!hands[q].length) place[q] = -2;   // kanë mbaruar më parë
  const counts = () => hands.map(h => h.length);
  const done = q => { if (!hands[q].length && place[q] === -1) place[q] = placed++; };
  for (let moves = 0; moves < 300 && placed < 3; moves++) {
    const p = turn;
    const legal = legalShtata(hands[p], table);
    if (legal.length) {
      const c = legal.length === 1 ? legal[0] : hShtata({ hand: hands[p], table, me: p, team, counts: counts() });
      hands[p] = hands[p].filter(x => x !== c);
      applyShtata(table, c);
      done(p);
      turn = nextActive(p, counts());
    } else {
      const from = prevActive(p, counts());
      if (from < 0) break;
      const c = hGive({ hand: hands[from], table, me: from, to: p, team });
      hands[from] = hands[from].filter(x => x !== c);
      hands[p].push(c);
      done(from);
      turn = nextActive(p, counts());
    }
    if (turn < 0) break;
  }
  // Të mbeturit renditen sipas numrit të letrave.
  const rest = [0, 1, 2, 3].filter(q => place[q] === -1).sort((a, b) => hands[a].length - hands[b].length);
  for (const q of rest) place[q] = placed++;
  return place;
}

// Provon secilin veprim në shumë shpërndarje të mundshme të letrave të të tjerëve.
function simShtata(k, cands, apply, opt) {
  const samples = opt.samples ?? BOT.samples;
  const rnd = opt.rnd || Math.random;
  const n = Math.max(8, Math.min(samples, Math.floor(BOT.shtataBudget / cands.length)));
  const onTable = new Set(ALL.filter(c => tableHas(k.table, c)));
  const mine = new Set(k.hand);
  const unknown = ALL.filter(c => !mine.has(c) && !onTable.has(c));
  const need = k.counts.map((x, q) => q === k.me ? 0 : x);
  const place0 = k.counts.filter(x => x === 0).length;
  const partner = partnerOf(k.me);
  const pv = pl => pl >= 0 ? SHTATA_PTS[pl] : 0;
  const val = pl => k.team ? pv(pl[k.me]) + pv(pl[partner]) : pv(pl[k.me]);
  const tot = new Map(cands.map(c => [c, []]));
  for (let i = 0; i < n; i++) {
    const world = dealUnknown(unknown, k.me, k.hand, need, null, rnd);
    if (!world) continue;
    for (const c of cands) {
      const hands = world.map(h => h.slice());
      const table = {};
      for (const s of SUITS) table[s] = k.table[s] && { ...k.table[s] };
      const turn = apply(hands, table, c);
      // Nëse unë mbarova me këtë veprim, vendi im është i radhës.
      let pl;
      if (!hands[k.me].length) {
        pl = rolloutShtata(hands, table, k.team, turn, place0 + 1);
        pl[k.me] = place0;
      } else pl = rolloutShtata(hands, table, k.team, turn, place0);
      tot.get(c).push(val(pl));
    }
  }
  return tot;
}

// Zgjedh letrën e provuar vetëm kur del qartë më mirë se zgjedhja e rregullave të shpejta
// (krahasim në të njëjtat shpërndarje, që fati të mos e ngatërrojë).
function pickSure(h, cands, tot) {
  const base = tot.get(h);
  if (!base?.length) return h;
  let best = h, bm = 0;
  for (const c of cands) {
    if (c === h) continue;
    const d = tot.get(c).map((x, i) => x - base[i]), n = d.length;
    const m = d.reduce((a, x) => a + x, 0) / n;
    const sd = Math.sqrt(d.reduce((a, x) => a + (x - m) ** 2, 0) / Math.max(1, n - 1));
    if (m > bm && m > W.sig * sd / Math.sqrt(n) && m > 0.5) { bm = m; best = c; }
  }
  return best;
}

// Lojtari kompjuter te Shtatat. k = { hand, table, me, team, counts }
export function botShtata(k, opt = {}) {
  const legal = legalShtata(k.hand, k.table);
  if (legal.length <= 1) return legal[0] ?? null;
  const h = hShtata(k);
  if (!(opt.samples ?? BOT.samples) || !k.counts) return h;
  const tot = simShtata(k, legal, (hands, table, c) => {
    hands[k.me] = hands[k.me].filter(x => x !== c);
    applyShtata(table, c);
    return nextActive(k.me, hands.map(x => x.length));
  }, opt);
  return pickSure(h, legal, tot);
}

// Kur lojtari pas teje s'ka letër, ti zgjedh cilën t'i japësh. k = { hand, table, me, to, team, counts }
export function botGive(k, opt = {}) {
  const h = hGive(k);
  if (k.hand.length <= 1 || !(opt.samples ?? BOT.samples) || !k.counts) return h;
  const tot = simShtata(k, k.hand, (hands, table, c) => {
    hands[k.me] = hands[k.me].filter(x => x !== c);
    hands[k.to].push(c);
    return nextActive(k.to, hands.map(x => x.length));
  }, opt);
  return pickSure(h, k.hand, tot);
}
