// Teston motorin e lojës: luan shumë lojë të plota vetëm me kompjuterë dhe kontrollon rregullat.
import assert from 'node:assert/strict';
import { Room, TIMES } from '../server/murlan.js';
import * as R from '../shared/murlan.js';

for (const k of Object.keys(TIMES)) TIMES[k] = 0;
// Në Windows setTimeout(0) zgjat ~15 ms; në test e zëvendësojmë me setImmediate.
const realSet = globalThis.setTimeout, realClear = globalThis.clearTimeout;
globalThis.setTimeout = (fn, ms, ...a) => ms ? realSet(fn, ms, ...a) : { imm: setImmediate(fn, ...a) };
globalThis.clearTimeout = t => t && t.imm ? clearImmediate(t.imm) : realClear(t);

// Kontrolle të rregullave
const c = ids => R.classify(ids);
assert.equal(c(['S3', 'H4', 'D5', 'C6', 'S7']).v, 7);
assert.equal(c(['H14', 'S15', 'D3', 'C4', 'S5']).v, 5);
assert.equal(c(['S15', 'D3', 'C4', 'S5', 'H6']).v, 6);
assert.equal(c(['S13', 'H14', 'S15', 'D3', 'C4']), null);
assert.equal(c(['S3', 'H4', 'D5', 'C6', 'JR']), null);
assert.ok(R.beats(c(['S3', 'H3', 'D3', 'C3']), c(['JR'])));
assert.ok(!R.beats(c(['S4', 'H4']), c(['S5', 'H5'])));

function playGame(seed) {
  return new Promise((resolve, reject) => {
    const room = new Room('TEST' + seed, () => {});
    let checks = 0;
    const orig = room.after.bind(room);
    room.after = () => {
      const g = room.g;
      try {
        const total = g.hands.reduce((a, h) => a + h.length, 0);
        const played = new Set(g.hands.flat());
        assert.equal(played.size, total, 'letër e dyfishtë');
        if (g.phase === 'play') assert.ok(!g.finished.includes(g.turn), 'radha te lojtar që ka mbaruar');
        checks++;
      } catch (e) { return reject(e); }
      orig();
      if (g.phase === 'roundEnd') setImmediate(() => room.action({ seat: 0 }, { t: 'next' }));
      if (g.phase === 'over') resolve({ rounds: g.round, scores: g.scores, checks });
    };
    room.start();
  });
}

const results = [];
for (let i = 0; i < 30; i++) results.push(await playGame(i));
const rounds = results.reduce((a, r) => a + r.rounds, 0);
console.log(`OK: ${results.length} lojë të plota, ${rounds} raunde, ${results.reduce((a, r) => a + r.checks, 0)} kontrolle.`);
process.exit(0);
