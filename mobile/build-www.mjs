// Përgatit dosjen www/ për aplikacionin: kopjon faqet e tri lojërave dhe shkruan config.js
// me adresën e serverit nga server.json (ose nga LETRA_URL).
import { cp, mkdir, rm, readFile, writeFile } from 'node:fs/promises';

const here = new URL('.', import.meta.url);
const www = new URL('www/', here);
const cfg = JSON.parse(await readFile(new URL('server.json', here), 'utf8'));
const url = String(process.env.LETRA_URL || cfg.url || '').trim().replace(/\/+$/, '');

if (!/^https:\/\/[^/\s]+$/.test(url) || url.includes('VENDOS')) {
  console.error('Vendos adresën e serverit (p.sh. https://letra-shqip.onrender.com) te mobile/server.json.');
  process.exit(1);
}

await rm(www, { recursive: true, force: true });
await mkdir(www, { recursive: true });
await cp(new URL('../public/', here), www, { recursive: true });
for (const g of ['murlan', 'pesekateshi', 'xing']) {
  await cp(new URL(`../shared/${g}.js`, here), new URL(`${g}/rules.js`, www));
}
const ws = JSON.stringify(url.replace(/^https:/, 'wss:')), web = JSON.stringify(url);
await writeFile(new URL('config.js', www),
  `// Adresa e serverit për të tria lojërat\n` +
  `window.MURLAN_SERVER = window.PK_SERVER = window.XG_SERVER = ${ws};\n` +
  `window.MURLAN_WEB = window.PK_WEB = window.XG_WEB = ${web};\n`);
console.log('www/ gati, serveri:', url);
