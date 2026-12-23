// Prova locale: http://localhost:8787 con Telegram simulato su un'altra porta (nessun dato esce dal PC).
// Token da usare: 123456:abcdefghijklmnopqrstuvwxyz   Messaggi del gruppo: http://localhost:8099/messaggi
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { FakeTelegram } from './fake.js';
const tg = new FakeTelegram(), FAKE = 'http://localhost:8099', ROOT = path.resolve(import.meta.dirname, '../docs');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };

http.createServer(async (q, r) => {
  r.setHeader('access-control-allow-origin', '*'); r.setHeader('content-type', 'application/json; charset=utf-8');
  if (q.url === '/messaggi') return r.end(JSON.stringify({ pinned: tg.pinned, msgs: [...tg.msgs.values()], privati: [...tg.priv].map(([id, m]) => [id, [...m.values()]]), log: tg.log }));
  const press = /^\/avvia\?(\d+)&(\w+)$/.exec(q.url);
  if (press) { tg.pressStart(Number(press[1]), press[2]); return r.end('{}'); }
  if (q.method !== 'POST') return r.writeHead(405).end('{}');
  let b = ''; for await (const c of q) b += c;
  const [, token, method] = /^\/bot([^/]+)\/(\w+)$/.exec(q.url);
  const a = tg.handle(token, method, Object.fromEntries(new URLSearchParams(b)));
  r.writeHead(a.ok ? 200 : a.error_code).end(JSON.stringify(a));
}).listen(8099, '127.0.0.1');

http.createServer(async (q, r) => {
  const name = new URL(q.url, 'http://x').pathname, file = path.join(ROOT, name === '/' ? 'index.html' : name);
  try {
    if (!file.startsWith(ROOT)) throw 0;
    let data = await fs.readFile(file); const ext = path.extname(file);
    if (ext === '.js' || ext === '.html') data = data.toString().replaceAll('https://api.telegram.org', FAKE);
    r.writeHead(200, { 'content-type': TYPES[ext] || 'application/octet-stream', 'cache-control': 'no-store' }).end(data);
  } catch { r.writeHead(404).end(); }
}).listen(8787, '127.0.0.1', () => console.log('http://localhost:8787'));
