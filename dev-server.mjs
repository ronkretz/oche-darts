// Lokaler Test-Server: macht das Gleiche wie Cloudflare (App + /api),
// speichert die Konten aber in der Datei .dev-daten.json.
// Start: node dev-server.mjs   (oder Doppelklick auf start.command)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const PORT = +(process.env.PORT || 8765);
const DB = process.env.OCHE_DB || path.join(dir, '.dev-daten.json');
const worker = (await import(pathToFileURL(path.join(dir, 'worker.js')).href)).default;

let db = {};
try { db = JSON.parse(fs.readFileSync(DB, 'utf8')); } catch {}
const persist = () => fs.writeFileSync(DB, JSON.stringify(db));
const KV = {
  async get(k, o) { const v = db[k]; if (v === undefined || (v.exp && v.exp < Date.now())) return null; return o?.type === 'json' ? JSON.parse(v.v) : v.v; },
  async put(k, v, o) { db[k] = { v: String(v), exp: o?.expirationTtl ? Date.now() + o.expirationTtl * 1000 : 0 }; persist(); },
  async delete(k) { delete db[k]; persist(); },
};
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png' };
const ASSETS = {
  async fetch(req) {
    let p = decodeURIComponent(new URL(req.url).pathname);
    if (p.endsWith('/')) p += 'index.html';
    const file = path.join(dir, 'public', path.normalize(p).replace(/^(\.\.[/\\])+/, ''));
    if (!file.startsWith(path.join(dir, 'public')) || !fs.existsSync(file)) return new Response('Nicht gefunden', { status: 404 });
    return new Response(fs.readFileSync(file), { headers: { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' } });
  },
};

http.createServer(async (req, res) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const body = chunks.length ? Buffer.concat(chunks) : undefined;
  const request = new Request(`http://localhost:${PORT}${req.url}`, { method: req.method, headers: req.headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : body });
  const r = await worker.fetch(request, { DATEN: KV, ASSETS });
  res.writeHead(r.status, Object.fromEntries(r.headers));
  res.end(Buffer.from(await r.arrayBuffer()));
}).listen(PORT, '127.0.0.1', () => console.log(`Oche läuft auf http://localhost:${PORT}`));
