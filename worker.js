// ============================================================
//  Oche-Server (Cloudflare Worker)
//  Konten + gespeicherter Fortschritt in Cloudflare KV ("DATEN").
//  Alles andere (die App selbst) sind normale Dateien aus public/.
// ============================================================

const NAME = /^[a-z0-9_.-]{3,20}$/;
const MAX_BODY = 5 * 1024 * 1024;
const SESSION_TTL = 60 * 60 * 24 * 365; // 1 Jahr angemeldet bleiben

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });

const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
const randomHex = n => hex(crypto.getRandomValues(new Uint8Array(n)));

// Passwörter werden nie im Klartext gespeichert, nur als PBKDF2-Hash mit Salz.
async function hashPassword(password, salt) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: 100000 }, key, 256);
  return hex(bits);
}
function sameText(a, b) { // Vergleich ohne Zeit-Unterschiede
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

async function readJSON(req) {
  const text = await req.text();
  if (text.length > MAX_BODY) throw new Error('zu gross');
  return JSON.parse(text || '{}');
}

async function newSession(env, name, display) {
  const token = randomHex(32);
  await env.DATEN.put('session:' + token, name, { expirationTtl: SESSION_TTL });
  return json({ token, name, display });
}

async function userFromRequest(req, env) {
  const m = /^Bearer ([a-f0-9]{64})$/.exec(req.headers.get('authorization') || '');
  if (!m) return null;
  return env.DATEN.get('session:' + m[1]);
}

// Zwei Geräte können gleichzeitig Daten haben: wir vereinen beide Listen.
function mergeRecords(a = [], b = []) {
  const map = new Map();
  for (const r of [...a, ...b]) {
    if (!r || typeof r.id !== 'string') continue;
    const old = map.get(r.id);
    if (!old || (r.updated || 0) > (old.updated || 0)) map.set(r.id, r);
  }
  return [...map.values()].sort((x, y) => (x.date || 0) - (y.date || 0));
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(req);
    const route = url.pathname.slice(5);

    try {
      // ---------- Registrieren ----------
      if (route === 'register' && req.method === 'POST') {
        const { name: raw = '', password = '' } = await readJSON(req);
        const display = String(raw).trim().slice(0, 20);
        const name = display.toLowerCase();
        if (!NAME.test(name)) return json({ error: 'Name: 3–20 Zeichen, nur Buchstaben, Zahlen, . _ -' }, 400);
        if (String(password).length < 6) return json({ error: 'Passwort braucht mindestens 6 Zeichen' }, 400);
        if (await env.DATEN.get('user:' + name)) return json({ error: 'Diesen Namen gibt es schon' }, 409);
        const salt = randomHex(16);
        await env.DATEN.put('user:' + name, JSON.stringify({
          display, salt, hash: await hashPassword(String(password), salt), created: Date.now(),
        }));
        return newSession(env, name, display);
      }

      // ---------- Anmelden ----------
      if (route === 'login' && req.method === 'POST') {
        const { name: raw = '', password = '' } = await readJSON(req);
        const name = String(raw).trim().toLowerCase();
        const failKey = 'fail:' + name;
        const fails = +(await env.DATEN.get(failKey) || 0);
        if (fails >= 10) return json({ error: 'Zu viele Versuche – warte 15 Minuten' }, 429);
        const user = NAME.test(name) && await env.DATEN.get('user:' + name, { type: 'json' });
        const ok = user && sameText(await hashPassword(String(password), user.salt), user.hash);
        if (!ok) {
          await env.DATEN.put(failKey, String(fails + 1), { expirationTtl: 900 });
          return json({ error: 'Name oder Passwort falsch' }, 401);
        }
        return newSession(env, name, user.display);
      }

      // ---------- ab hier nur angemeldet ----------
      const name = await userFromRequest(req, env);
      if (!name) return json({ error: 'Bitte neu anmelden' }, 401);

      if (route === 'logout' && req.method === 'POST') {
        const token = (req.headers.get('authorization') || '').slice(7);
        await env.DATEN.delete('session:' + token);
        return json({ ok: true });
      }

      if (route === 'data') {
        const key = 'data:' + name;
        const stored = (await env.DATEN.get(key, { type: 'json' })) || { records: [], profile: {} };
        if (req.method === 'GET') return json(stored);
        if (req.method === 'PUT') {
          const body = await readJSON(req);
          const merged = {
            records: mergeRecords(stored.records, Array.isArray(body.records) ? body.records : []),
            profile: Object.assign({}, stored.profile, body.profile || {}),
            saved: Date.now(),
          };
          await env.DATEN.put(key, JSON.stringify(merged));
          return json(merged);
        }
      }

      return json({ error: 'Unbekannt' }, 404);
    } catch (e) {
      return json({ error: 'Fehler: ' + (e.message || 'unbekannt') }, 400);
    }
  },
};
