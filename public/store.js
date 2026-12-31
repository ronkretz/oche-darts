// ============================================================
//  store.js – speichert deinen Fortschritt
//  Ohne Konto: nur auf diesem Gerät (localStorage).
//  Mit Konto: zusätzlich auf dem Server, damit jedes Gerät alles hat.
// ============================================================

const Store = (() => {
  const DATA = 'oche.data', AUTH = 'oche.auth';
  const read = k => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } };
  const listeners = new Set();

  let data = read(DATA) || { records: [], profile: {} };
  let auth = read(AUTH);                 // { token, name, display }
  let sync = { status: 'idle', error: '', last: data.lastSync || 0 };
  let running = null, again = false;

  const save = () => localStorage.setItem(DATA, JSON.stringify(data));
  const emit = () => listeners.forEach(f => { try { f(); } catch (e) {} });

  // Neuer Eintrag (Match oder Training). Gleiche id = ersetzen.
  function addRecord(r) {
    if (!r) return;
    if (!r.id) r.id = 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    r.updated = Date.now();
    const i = data.records.findIndex(x => x.id === r.id);
    if (i >= 0) data.records[i] = r; else data.records.push(r);
    save(); emit(); syncNow();
  }

  async function api(path, method = 'GET', body) {
    const res = await fetch('/api/' + path, {
      method,
      headers: { 'content-type': 'application/json', ...(auth ? { authorization: 'Bearer ' + auth.token } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    let j = {};
    try { j = await res.json(); } catch (e) {}
    if (!res.ok) { const err = new Error(j.error || `Server nicht erreichbar (${res.status})`); err.status = res.status; throw err; }
    return j;
  }

  function setAuth(r) {
    auth = { token: r.token, name: r.name, display: r.display };
    localStorage.setItem(AUTH, JSON.stringify(auth));
    data.profile = Object.assign({}, data.profile, { display: r.display });
    save();
  }

  async function register(name, password) { setAuth(await api('register', 'POST', { name, password })); emit(); await syncNow(); }
  async function login(name, password) { setAuth(await api('login', 'POST', { name, password })); emit(); await syncNow(); }
  async function logout() {
    try { await api('logout', 'POST'); } catch (e) {}
    auth = null;
    localStorage.removeItem(AUTH);
    data = { records: [], profile: {} };   // Daten bleiben sicher auf dem Server
    save();
    sync = { status: 'idle', error: '', last: 0 };
    emit();
  }

  // Hochladen + Herunterladen in einem Schritt (der Server vereint beides)
  function syncNow() {
    if (!auth) return Promise.resolve();
    if (running) { again = true; return running; }
    sync = { ...sync, status: 'busy' };
    emit();
    running = api('data', 'PUT', { records: data.records, profile: data.profile })
      .then(r => {
        data.records = r.records || [];
        data.profile = r.profile || {};
        data.lastSync = Date.now();
        save();
        sync = { status: 'ok', error: '', last: data.lastSync };
      })
      .catch(e => {
        sync = { ...sync, status: 'error', error: e.message };
        if (e.status === 401) { auth = null; localStorage.removeItem(AUTH); }
      })
      .finally(() => {
        running = null;
        emit();
        if (again) { again = false; syncNow(); }
      });
    return running;
  }

  window.addEventListener('online', () => syncNow());
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') syncNow(); });

  return {
    records: () => data.records,
    profile: () => data.profile || {},
    addRecord, register, login, logout, syncNow,
    auth: () => auth,
    syncState: () => sync,
    on: f => listeners.add(f),
  };
})();
