// ============================================================
//  training.js – Trainingsspiele
//  Wie bei game.js wird alles aus der Liste der Würfe berechnet.
//  visits = Aufnahmen, jede Aufnahme = Liste von bis zu 3 Darts.
// ============================================================

const Training = (() => {
  const KEY = 'oche.training';
  const NUMS = [...Array(20)].map((_, i) => i + 1);

  const MODES = {
    atc: {
      name: 'Around the Clock',
      desc: 'Triff 1 bis 20 und zum Schluss das Bull – der Reihe nach.',
      unit: 'Darts', better: 'low',
    },
    doubles: {
      name: 'Doppel-Runde',
      desc: 'D1 bis D20 und Bull, je 3 Darts. Wie viele Doppel triffst du?',
      unit: '%', better: 'high',
    },
    bobs27: {
      name: "Bob's 27",
      desc: 'Start mit 27 Punkten. Doppel triffst du = Punkte dazu, keins = Punkte weg.',
      unit: 'Punkte', better: 'high',
    },
    checkout: {
      name: 'Checkout-Training',
      desc: '10 zufällige Finishes zwischen 41 und 100 – je 3 Darts, Double-Out.',
      unit: 'von 10', better: 'high',
    },
    scoring: {
      name: 'Scoring',
      desc: '10 Aufnahmen auf die Triple-20. Dein 3-Dart-Durchschnitt zählt.',
      unit: 'Ø', better: 'high',
    },
  };

  let s = null, undoStack = [];

  function save() { try { localStorage.setItem(KEY, JSON.stringify({ s, undo: undoStack.slice(-60) })); } catch (e) {} }
  function load() {
    try { const o = JSON.parse(localStorage.getItem(KEY)); if (o && o.s) { s = o.s; undoStack = o.undo || []; return true; } } catch (e) {}
    return false;
  }
  function clear() { s = null; undoStack = []; localStorage.removeItem(KEY); }
  function snap() { undoStack.push(JSON.stringify(s)); if (undoStack.length > 300) undoStack.shift(); }

  function start(mode) {
    s = { id: 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
          mode, seed: (Math.random() * 2 ** 31) | 0, visits: [[]], started: Date.now() };
    undoStack = [];
    save();
  }

  // gleicher Zufall bei gleichem "seed" -> Rückgängig ändert die Aufgaben nicht
  function rng(seed) {
    return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  }
  const pct = (a, b) => b ? Math.round(a / b * 100) + '%' : '–';
  const dLabel = b => b === 25 ? 'Bull' : 'D' + b;

  // ---------- Herzstück: Zustand aus den Würfen berechnen ----------
  function calc() {
    const V = s.visits, cur = V[V.length - 1], all = V.flat(), vi = V.length - 1;
    const m = s.mode;

    if (m === 'atc') {
      const T = [...NUMS, 25];
      let idx = 0, hits = 0, visitHits = 0;
      V.forEach((v, i) => v.forEach(d => {
        if (idx < T.length && d.mult > 0 && d.base === T[idx]) { idx++; hits++; if (i === vi) visitHits++; }
      }));
      const done = idx === T.length;
      return {
        done, visitComplete: done || cur.length >= 3,
        big: done ? '✓' : (T[idx] === 25 ? 'Bull' : String(T[idx])), bigNote: 'Ziel',
        progress: [idx, T.length],
        chips: [['Darts', all.length], ['Trefferquote', pct(hits, all.length)]],
        hl: done ? null : { base: T[idx], ring: 'all' },
        visitText: visitHits ? `+${visitHits}` : '0',
        result: done ? { value: all.length, text: `${all.length} Darts` } : null,
      };
    }

    if (m === 'doubles' || m === 'bobs27') {
      const T = [...NUMS, 25];
      let score = 27, hits = 0, lost = false, rounds = 0;
      for (let i = 0; i < V.length; i++) {
        if (V[i].length < 3) break;
        const b = T[i], val = b === 25 ? 50 : 2 * b;
        const h = V[i].filter(d => d.mult === 2 && d.base === b).length;
        hits += h; rounds++;
        score += h ? h * val : -val;
        if (m === 'bobs27' && score < 0) { lost = true; break; }
        if (rounds === T.length) break;
      }
      const done = lost || rounds === T.length;
      const b = T[Math.min(vi, T.length - 1)];
      const curHits = cur.filter(d => d.mult === 2 && d.base === b).length;
      const base = {
        done, visitComplete: cur.length >= 3,
        big: dLabel(b), bigNote: `Runde ${Math.min(vi + 1, T.length)} von ${T.length}`,
        progress: [rounds, T.length], hl: done ? null : { base: b, ring: 'double' },
        visitText: `${curHits} Treffer`,
      };
      if (m === 'doubles') {
        const darts = rounds * 3;
        return { ...base, chips: [['Treffer', hits], ['Quote', pct(hits, darts)]],
          result: done ? { value: Math.round(hits / 63 * 100), text: `${hits} von 63 Doppeln (${pct(hits, 63)})` } : null };
      }
      return { ...base, chips: [['Punkte', score], ['Treffer', hits]],
        result: done ? { value: score, text: lost ? `Ausgeschieden in Runde ${rounds} (${score})` : `${score} Punkte` } : null };
    }

    if (m === 'checkout') {
      const r = rng(s.seed), T = [];
      while (T.length < 10) { const n = 41 + Math.floor(r() * 60); if (Checkout.suggest(n, 3)) T.push(n); }
      let ok = 0, rounds = 0, live = T[0], visitDone = false;
      V.forEach((v, i) => {
        let rem = T[i], end = false, success = false;
        for (const d of v) {
          rem -= d.value;
          if (rem === 0 && d.mult === 2) { success = true; end = true; break; }
          if (rem <= 1) { end = true; break; } // überworfen
        }
        if (v.length >= 3) end = true;
        if (end) { rounds++; if (success) ok++; }
        if (i === vi) { live = Math.max(rem, 0); visitDone = end; if (rem < 0 || rem === 1 || (rem === 0 && !success)) live = 'Bust'; }
      });
      const done = rounds === T.length;
      const target = T[Math.min(vi, 9)];
      const left = 3 - cur.length;
      const sugg = !visitDone && typeof live === 'number' ? Checkout.suggest(live, left) : null;
      return {
        done, visitComplete: visitDone,
        big: String(live), bigNote: `Checkout ${target} · ${Math.min(vi + 1, 10)} von 10`,
        hint: sugg ? sugg.join(' · ') : '',
        progress: [rounds, 10], chips: [['Geschafft', `${ok} / ${rounds}`]], hl: null,
        visitText: live === 0 ? 'Check!' : live === 'Bust' ? 'Bust' : '',
        result: done ? { value: ok, text: `${ok} von 10 Finishes` } : null,
      };
    }

    // scoring
    let pts = 0, rounds = 0;
    V.forEach(v => { if (v.length >= 3 && rounds < 10) { rounds++; pts += v.reduce((a, d) => a + d.value, 0); } });
    const done = rounds === 10;
    const darts = all.length;
    return {
      done, visitComplete: cur.length >= 3,
      big: darts ? (all.reduce((a, d) => a + d.value, 0) / darts * 3).toFixed(1) : '0', bigNote: `Ø · Aufnahme ${Math.min(vi + 1, 10)} von 10`,
      progress: [rounds, 10], chips: [['Punkte', all.reduce((a, d) => a + d.value, 0)], ['Darts', darts]],
      hl: { base: 20, ring: 'triple' },
      visitText: String(cur.reduce((a, d) => a + d.value, 0)),
      result: done ? { value: +(pts / 30 * 3).toFixed(1), text: `Ø ${(pts / 30 * 3).toFixed(1)} (${pts} Punkte)` } : null,
    };
  }

  // ---------- Bedienung ----------
  function addDart(d) {
    if (!s) return false;
    const c = calc();
    if (c.done || c.visitComplete) return false;
    snap();
    s.visits[s.visits.length - 1].push(d);
    save();
    return true;
  }
  function replaceDart(i, d) {
    if (!s) return false;
    const v = s.visits[s.visits.length - 1];
    if (i >= v.length) return addDart(d);
    snap();
    const darts = [...v];
    darts[i] = d;
    v.length = 0;
    for (const x of darts) { v.push(x); if (calc().visitComplete) break; }
    save();
    return true;
  }
  function next() {
    if (!s) return false;
    const c = calc();
    if (!c.visitComplete || c.done) return false;
    snap();
    s.visits.push([]);
    save();
    return true;
  }
  function undo() {
    if (!undoStack.length) return false;
    s = JSON.parse(undoStack.pop());
    save();
    return true;
  }

  function view() {
    if (!s) return null;
    const c = calc();
    return { ...c, id: s.id, mode: s.mode, info: MODES[s.mode], darts: s.visits[s.visits.length - 1], canUndo: undoStack.length > 0 };
  }
  function record() {
    const v = view();
    if (!v || !v.done) return null;
    return { id: s.id, type: 'training', mode: s.mode, date: Date.now(), value: v.result.value, text: v.result.text,
             darts: s.visits.flat().length };
  }

  return { MODES, start, load, clear, addDart, replaceDart, next, undo, view, record, has: () => !!s, mode: () => s && s.mode };
})();
