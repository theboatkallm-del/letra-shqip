// Rregullat e Xingut: shpërndarja, marrja e tokës, Xingu, pikët dhe lojtari kompjuter.
// Përdoren njësoj nga serveri (për të kontrolluar çdo hedhje) dhe nga faqja (për ndihmën).
// Letrat janë id tekstuale: 'S11' = J maç, 'D10' = 10 karo, 'C14' = A spathi. Rangu 2..14 (J = 11, A = 14).

export const SU = { S: '♠', H: '♥', C: '♣', D: '♦' };
export const SO = 'SHCD';
export const SUITS = ['S', 'H', 'C', 'D'];
export const J = 11;

export const rank = id => +id.slice(1);
export const lbl = r => r <= 10 ? String(r) : ({ 11: 'J', 12: 'Q', 13: 'K', 14: 'A' })[r];
export const ctext = id => lbl(rank(id)) + SU[id[0]];
export const sortH = h => h.sort((a, b) => rank(a) - rank(b) || SO.indexOf(a[0]) - SO.indexOf(b[0]));

export function deck() {
  const d = [];
  for (const s of SUITS) for (let r = 2; r <= 14; r++) d.push(s + r);
  return d;
}
export function shuffle(a, rnd = Math.random) {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

// Tre variantet. 'step' = sa shtyhet caku kur të dyja skuadrat e kalojnë në të njëjtin raund.
export const VARIANTS = {
  '4': { n: 4, deals: 3, target: 101, step: 50, xingOnly: false, name: 'me 4 letra' },
  '6': { n: 6, deals: 2, target: 101, step: 50, xingOnly: false, name: 'me 6 letra' },
  '12': { n: 12, deals: 1, target: 11, step: 5, xingOnly: true, name: 'me 12 letra' },
};
export const teamOf = p => p % 2;      // skuadra A = vendet 0 dhe 2, skuadra B = 1 dhe 3
export const partnerOf = p => (p + 2) % 4;

// Pikët e një letre të marrë (vetëm te variantet me 4 dhe 6 letra).
export const cardPts = id => (rank(id) === 14 || rank(id) === J ? 1 : 0) + (id === 'C2' ? 2 : 0) + (id === 'D10' ? 3 : 0);

// Përgatit një raund: toka, letrat e çdo shpërndarjeje dhe letra e zbuluar e ndarësit.
// Lojtari pas ndarësit pret letrat dhe hedh i pari. Nëse letra e hapur e tokës është fant,
// e merr ai që preu dhe në tokë vendoset një letër tjetër; atij i jepen më pak letra, që të ketë 12.
export function setupRound(vk, dealer, rnd = Math.random) {
  const v = VARIANTS[vk], d = shuffle(deck(), rnd);
  const cutter = (dealer + 1) % 4;
  const floor = d.splice(0, 4);
  const extras = [];
  while (rank(floor[3]) === J) { extras.push(floor[3]); floor[3] = d.shift(); }
  let owe = extras.length;
  const deals = [];
  for (let i = 0; i < v.deals; i++) {
    const row = [[], [], [], []];
    for (let k = 1; k <= 4; k++) {
      const p = (dealer + k) % 4;
      let c = v.n;
      if (p === cutter && owe) { const less = Math.min(owe, c); c -= less; owe -= less; }
      row[p] = d.splice(0, c);
    }
    deals.push(row);
  }
  const last = deals[v.deals - 1][dealer];
  return { floor, extras, cutter, deals, dealerCard: last[last.length - 1] };
}

// Çfarë ndodh kur hidhet letra id mbi tokën floor (lista id, e fundit është sipër).
// Kthen { take, xing, val } ku val janë pikët e Xingut (10 ose 20, ose 1 Xing te varianti me 12).
export function outcome(floor, id, vk) {
  if (!floor.length) return { take: false, xing: false, val: 0 };
  const top = floor[floor.length - 1];
  const match = rank(top) === rank(id);
  if (!match && rank(id) !== J) return { take: false, xing: false, val: 0 };
  const xing = match && floor.length === 1;
  const val = !xing ? 0 : VARIANTS[vk].xingOnly ? 1 : rank(id) === J ? 20 : 10;
  return { take: true, xing, val };
}

// Pikët e një skuadre në fund të raundit.
export function teamScore(vk, cards, xings, otherCards) {
  const v = VARIANTS[vk];
  const xingN = xings.length, xingPts = xings.reduce((a, b) => a + b, 0);
  if (v.xingOnly) return { xingN, xingPts, letra: cards.length, total: xingN };
  const as = cards.filter(c => rank(c) === 14).length;
  const cuna = cards.filter(c => rank(c) === J).length;
  const c2 = cards.includes('C2') ? 2 : 0, d10 = cards.includes('D10') ? 3 : 0;
  const shumica = cards.length > otherCards ? 3 : 0;   // 26–26: askush s'merr 3 pikët
  return { as, cuna, c2, d10, letra: cards.length, shumica, xingN, xingPts, total: as + cuna + c2 + d10 + shumica + xingPts };
}

// ======================= LOJTARI KOMPJUTER =======================
// k = {
//   vk, me, hand, counts[4],
//   floor: [{ id | null }]       (null = letër e mbyllur që s'e njoh)
//   seen: [id]                   letra që i kam parë të dalin (të hedhura, të hapura, të mbyllurat e njohura)
//   held: [{ id, p, inHand }]    letra publike që dihet ku janë (letra e ndarësit, fanti që mori prerësi)
//   scores: [A, B], target
// }

// Probabiliteti që një dorë me h letra nga N të panjohura të ketë të paktën një nga m letrat e kërkuara.
export function pHas(N, m, h) {
  if (m <= 0 || h <= 0) return 0;
  if (h > N - m) return 1;
  let q = 1;
  for (let i = 0; i < h; i++) q *= (N - m - i) / (N - i);
  return 1 - q;
}

export function botXing(k) {
  const v = VARIANTS[k.vk], ptsOn = !v.xingOnly;
  const hand = k.hand, nxt = (k.me + 1) % 4;
  const mine = new Set(hand);
  const known = new Set([...k.seen, ...k.held.map(x => x.id)].filter(c => !mine.has(c)));
  const N = Math.max(1, 52 - hand.length - known.size);
  // sa letra të një vlere janë ende të panjohura për mua
  const unknown = r => 4 - hand.filter(c => rank(c) === r).length - [...known].filter(c => rank(c) === r).length;
  // letra që lojtari pas meje dihet se i ka
  const nxtHeld = k.held.filter(x => x.inHand && x.p === nxt).map(x => x.id);
  const hNext = Math.max(0, k.counts[nxt] - nxtHeld.length);
  const pNext = r => nxtHeld.some(c => rank(c) === r) ? 1 : pHas(N, unknown(r), hNext);

  // Vlerat: te varianti me 12 letra vetëm Xingu ka rëndësi.
  const XV = 10;
  const xingVal = r => ptsOn && r === J ? 20 : XV;
  const per = ptsOn ? 0.12 : 0;                        // vlera e një letre për shumicën
  const avgHidden = ptsOn ? 0.3 : 0;                   // vlera mesatare e një letre të mbyllur
  const pileVal = cards => cards.reduce((a, c) => a + (c ? cardPts(c) * (ptsOn ? 1 : 0) : avgHidden) + per, 0);
  const left = hand.length;
  const jacksOut = 4 - unknown(J) - hand.filter(c => rank(c) === J).length;
  // Sa vlen të mbash një fant: më shumë kur ka ende shumë letra për t'u luajtur.
  const jKeep = (ptsOn ? 2.2 : 2.6) * Math.min(1, left / 4) + 0.6;
  // Rreziku i një letre kur do të duhet ta hap më vonë në tokë bosh.
  const leadRisk = c => pNext(rank(c)) * xingVal(rank(c));

  const floorIds = k.floor.map(f => f.id);
  const top = floorIds.length ? floorIds[floorIds.length - 1] : null;
  // Ndikimi i rezultatit: kush është afër fitores luan më i kujdesshëm.
  const myT = teamOf(k.me), lead = (k.scores?.[myT] ?? 0) - (k.scores?.[1 - myT] ?? 0);
  const caution = k.target ? Math.max(0.8, Math.min(1.3, 1 + lead / (k.target * 1.5))) : 1;

  let best = hand[0], bs = -Infinity;
  for (const c of hand) {
    const r = rank(c), o = outcome(floorIds.map(x => x ?? 'X0'), c, k.vk);
    let sc;
    if (o.take) {
      // Marr tokën: pikët, Xingu, dhe kundërshtari pas meje detyrohet të hapë tokën bosh për ortakun tim.
      sc = pileVal([...floorIds, c]) + (o.xing ? xingVal(r) : 0) + 1.2;
      if (r === J && rank(top) !== J) sc -= jKeep;                 // harxhova një fant
      // Ruajtja e përputhjes: nëse kjo letër do bënte Xing më vonë, marrja pa Xing e konsumon
      if (!o.xing && r !== J && unknown(r) >= 1 && floorIds.length >= 2) sc -= 0.6;
      // Te 12 letra, toka e madhe s'ka vlerë: marrja ka kuptim kryesisht për presionin
      if (!ptsOn && !o.xing) sc = 1.2 + (r === J ? -jKeep : 0) + (leadRisk(c) * 0.15);
    } else if (!floorIds.length) {
      // Hap tokën bosh: rreziku i Xingut nga lojtari pas meje.
      sc = -pNext(r) * xingVal(r) * caution;
      if (r !== J) sc -= pNext(J) * (ptsOn ? cardPts(c) + per : 0) * 0.7;
      if (r === J) sc -= jKeep;
      sc -= (ptsOn ? cardPts(c) * 0.4 : 0);                         // mos jep pikë pa nevojë
    } else {
      // Hedh mbi tokë me disa letra: s'ka rrezik Xingu, por toka mund të merret.
      const pile = pileVal([...floorIds, c]);
      const pTake = 1 - (1 - pNext(r)) * (1 - pNext(J) * 0.55);
      sc = -pTake * pile;
      sc += leadRisk(c) * 0.35;                                     // largoj një letër të rrezikshme
      sc -= ptsOn ? cardPts(c) * 0.5 : 0;
      if (r === J) sc -= jKeep + 2;                                 // fanti s'hidhet kështu (do merrte)
    }
    if (sc > bs) { bs = sc; best = c; }
  }
  return best;
}
