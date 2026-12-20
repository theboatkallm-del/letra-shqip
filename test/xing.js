// Teston motorin e Xingut: luan shumë lojëra të plota me kompjuterë dhe kontrollon rregullat.
import assert from 'node:assert/strict';
import { Room, TIMES } from '../server/xing.js';
import * as R from '../shared/xing.js';

for (const k of Object.keys(TIMES)) TIMES[k] = 0;
// Në Windows setTimeout(0) zgjat ~15 ms; në test e zëvendësojmë me setImmediate.
const realSet = globalThis.setTimeout, realClear = globalThis.clearTimeout;
globalThis.setTimeout = (fn, ms, ...a) => ms ? realSet(fn, ms, ...a) : { imm: setImmediate(fn, ...a) };
globalThis.clearTimeout = t => t && t.imm ? clearImmediate(t.imm) : realClear(t);

// ---- Kontrolle të rregullave ----
const o = (f, c) => R.outcome(f, c, '6');
assert.deepEqual(o([], 'S9'), { take: false, xing: false, val: 0 });
assert.deepEqual(o(['H9'], 'S9'), { take: true, xing: true, val: 10 });
assert.deepEqual(o(['D11'], 'C11'), { take: true, xing: true, val: 20 });
assert.deepEqual(o(['D13'], 'C11'), { take: true, xing: false, val: 0 }, 'fanti mbi letër të vetme s\'është Xing');
assert.deepEqual(o(['H3', 'D9'], 'S9'), { take: true, xing: false, val: 0 });
assert.deepEqual(o(['H3', 'D8'], 'S9'), { take: false, xing: false, val: 0 });
assert.equal(R.outcome(['D11'], 'C11', '12').val, 1);
assert.equal(R.deck().reduce((a, c) => a + R.cardPts(c), 0), 13);
// Fanti në tokë: e merr prerësi dhe i jepen më pak letra
for (let i = 0; i < 400; i++) {
  for (const vk of ['4', '6', '12']) {
    const s = R.setupRound(vk, i % 4);
    const all = [...s.floor, ...s.extras, ...s.deals.flat(2)];
    assert.equal(new Set(all).size, 52);
    assert.notEqual(R.rank(s.floor[3]), 11);
    const per = [0, 1, 2, 3].map(p => s.deals.reduce((a, row) => a + row[p].length, 0) + (p === s.cutter ? s.extras.length : 0));
    assert.deepEqual(per, [12, 12, 12, 12]);
    assert.ok(s.deals[s.deals.length - 1][i % 4].includes(s.dealerCard));
  }
}
const t1 = R.teamScore('6', ['S14', 'C2', 'D10', 'H11'], [10, 20], 48);
assert.equal(t1.total, 1 + 1 + 2 + 3 + 0 + 30);

// ---- Lojëra të plota ----
function playGame(vk) {
  return new Promise((resolve, reject) => {
    const room = new Room('T', () => {});
    room.mode = vk;
    let checks = 0, rounds = 0, xings = 0;
    const orig = room.after.bind(room);
    room.after = () => {
      const g = room.g;
      try {
        const undealt = g.deals.slice(g.phase === 'deal' ? g.dealNo : g.dealNo + 1).flat(2);
        const all = [...g.hands.flat(), ...g.floor.map(f => f.id), ...g.captured.flat(), ...undealt];
        assert.equal(all.length, 52, 'numri i letrave');
        assert.equal(new Set(all).size, 52, 'letër e dyfishtë');
        if (g.phase === 'roundEnd' || g.phase === 'over') {
          if (g.res && g.res.counted !== true) {
            g.res.counted = true; rounds++;
            const [a, b] = g.res.sc;
            assert.equal(a.letra + b.letra, 52, 'të gjitha letrat i merr dikush');
            xings += a.xingN + b.xingN;
            if (!R.VARIANTS[vk].xingOnly) {
              const base = a.total + b.total - a.xingPts - b.xingPts;
              assert.equal(base, a.letra === 26 ? 13 : 16, 'pikët bazë të raundit');
            }
          }
        }
        // Kompjuteri nuk duhet të shohë letrat e mbyllura të skuadrës tjetër
        if (g.phase === 'play' && g.hiddenTeam !== R.teamOf(g.turn)) {
          const k = room.know(g.turn);
          for (const h of g.hiddenIds) if (!g.seen.includes(h)) assert.ok(!k.seen.includes(h), 'kompjuteri pa letër të mbyllur');
        }
        checks++;
      } catch (e) { return reject(e); }
      orig();
      if (g.phase === 'roundEnd') setImmediate(() => room.action({ seat: 0 }, { t: 'next' }));
      if (g.phase === 'over') {
        try {
          const v = R.VARIANTS[vk];
          assert.ok(g.totals[g.winner] >= g.target && g.totals[1 - g.winner] < g.target, 'fituesi');
        } catch (e) { return reject(e); }
        resolve({ checks, rounds, xings, target: g.target });
      }
    };
    room.start();
  });
}

const out = [];
for (const vk of ['4', '6', '12']) {
  let c = 0, r = 0, x = 0, ext = 0;
  for (let i = 0; i < 15; i++) {
    const res = await playGame(vk);
    c += res.checks; r += res.rounds; x += res.xings; if (res.target > R.VARIANTS[vk].target) ext++;
  }
  out.push(`${vk} letra: 15 lojëra, ${r} raunde, ${(x / r).toFixed(1)} Xinge për raund, ${ext} të shtyra, ${c} kontrolle`);
}
console.log('OK\n' + out.join('\n'));
process.exit(0);
