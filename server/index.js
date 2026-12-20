// Serveri i Letra Shqip: shërben faqet e tri lojërave dhe lidhjet WebSocket.
// Çdo lojë lidhet te /ws/<loja>; dhomat kanë kode të përbashkëta, që të mos përsëriten.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { Room as MurlanRoom } from './murlan.js';
import { Room as PkRoom } from './pesekateshi.js';
import { Room as XingRoom } from './xing.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;

const GAMES = {
  murlan: { Room: MurlanRoom, name: 'Murlan', modes: null },
  pesekateshi: { Room: PkRoom, name: 'Pesëkatëshi', modes: ['solo', 'team'] },
  xing: { Room: XingRoom, name: 'Xing', modes: ['4', '6', '12'] },
};

const FILES = {
  '/': '../public/index.html',
  '/index.html': '../public/index.html',
  '/home.css': '../public/home.css',
  '/privatesia': '../public/privatesia.html',
  '/privatesia.html': '../public/privatesia.html',
};
for (const g of Object.keys(GAMES)) {
  FILES[`/${g}/`] = `../public/${g}/index.html`;
  FILES[`/${g}/index.html`] = `../public/${g}/index.html`;
  FILES[`/${g}/app.js`] = `../public/${g}/app.js`;
  FILES[`/${g}/style.css`] = `../public/${g}/style.css`;
  FILES[`/${g}/rules.js`] = `../shared/${g}.js`;
}
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost'), { pathname } = url;
  if (pathname === '/health') { res.writeHead(200, { 'content-type': 'text/plain' }); return res.end('ok'); }
  // Në faqen e zakonshme config.js është bosh; aplikacioni i telefonit ka versionin e vet.
  if (pathname === '/config.js') { res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8' }); return res.end('// faqja e zakonshme\n'); }
  // /murlan → /murlan/ (që lidhjet relative të punojnë)
  if (GAMES[pathname.slice(1)]) { res.writeHead(301, { location: pathname + '/' + url.search }); return res.end(); }
  const rel = FILES[pathname];
  if (!rel) { res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }); return res.end('Nuk u gjet'); }
  try {
    const file = path.join(here, rel);
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? TYPES['.html'], 'cache-control': 'no-cache' });
    res.end(body);
  } catch {
    res.writeHead(500); res.end();
  }
});

const rooms = new Map();
const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function newCode() {
  let c;
  do c = Array.from({ length: 5 }, () => ALPHA[Math.floor(Math.random() * ALPHA.length)]).join('');
  while (rooms.has(c));
  return c;
}
const cleanName = n => String(n ?? '').replace(/[<>&"'`\u0000-\u001f]/g, '').trim().slice(0, 16) || 'Lojtar';
const send = (ws, m) => ws.readyState === 1 && ws.send(JSON.stringify(m));

const wss = new WebSocketServer({ server, maxPayload: 4096 });

wss.on('connection', (ws, req) => {
  const g = new URL(req.url, 'http://localhost').pathname.split('/')[2];
  if (!GAMES[g]) return ws.close();
  ws.game = g;
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });
  ws.on('message', raw => {
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m !== 'object') return;
    try { handle(ws, m); } catch (e) { console.error(e); }
  });
  ws.on('close', () => ws.room?.disconnect(ws));
});

function handle(ws, m) {
  const G = GAMES[ws.game];
  switch (m.t) {
    case 'create': {
      if (ws.room) ws.room.leave(ws);
      const r = new G.Room(newCode(), () => rooms.delete(r.code));
      r.game = ws.game;
      rooms.set(r.code, r);
      if (G.modes && G.modes.includes(String(m.mode))) r.mode = String(m.mode);
      r.join(ws, cleanName(m.name));
      if (m.solo) r.start();
      return;
    }
    case 'join': {
      const r = rooms.get(String(m.code ?? '').toUpperCase().trim());
      if (!r) return send(ws, { t: 'error', msg: 'Kjo dhomë nuk ekziston. Kontrollo kodin.' });
      if (r.game !== ws.game) return send(ws, { t: 'error', msg: `Ky kod është për ${GAMES[r.game].name}. Hape atë lojë dhe hyr me kodin.` });
      if (ws.room === r) return;
      if (ws.room) ws.room.leave(ws);
      return r.join(ws, cleanName(m.name));
    }
    case 'resume': {
      const r = rooms.get(String(m.code ?? ''));
      if (!r || r.game !== ws.game || !r.resume(ws, m.token)) send(ws, { t: 'resumeFail' });
      return;
    }
    case 'ping': return send(ws, { t: 'pong' });
    default:
      ws.room?.action(ws, m);
  }
}

// Mbyll lidhjet që nuk përgjigjen më.
const beat = setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) { ws.terminate(); continue; }
    ws.isAlive = false;
    ws.ping();
  }
}, 30_000);
wss.on('close', () => clearInterval(beat));

server.listen(PORT, () => console.log(`Letra Shqip po punon në http://localhost:${PORT}`));
