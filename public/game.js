// ============================================================
//  game.js – Spielregeln X01 mit Legs und Sets
//  Der Punktestand wird nie "gespeichert", sondern immer aus den
//  Würfen neu berechnet. Darum sind Korrekturen und Rückgängig einfach.
// ============================================================

const Game = (() => {
  const KEY = 'oche.match';
  let s = null;        // kompletter Spielzustand
  let undoStack = [];  // frühere Zustände (als JSON-Text)

  const zeros = n => Array(n).fill(0);

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify({ s, undo: undoStack.slice(-60) })); } catch (e) {}
  }
  function load() {
    try {
      const o = JSON.parse(localStorage.getItem(KEY));
      if (o && o.s) { s = o.s; undoStack = o.undo || []; return true; }
    } catch (e) {}
    return false;
  }
  function clear() { s = null; undoStack = []; localStorage.removeItem(KEY); }
  function snap() {
    undoStack.push(JSON.stringify(s));
    if (undoStack.length > 300) undoStack.shift();
  }

  function newLeg(starter) {
    return { starter, turns: [{ player: starter, darts: [] }] };
  }

  // cfg: { players:[namen], start:501, doubleOut, doubleIn, setsToWin, legsToWin }
  function newMatch(cfg) {
    const n = cfg.players.length;
    s = { id: 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
          cfg, sets: zeros(n), legs: zeros(n), setStarter: 0, legStarter: 0,
          leg: newLeg(0), done: [], winner: null };
    undoStack = [];
    save();
  }

  // Wertet eine Aufnahme (max. 3 Darts) aus.
  function evalTurn(rem, opened, darts) {
    const cfg = s.cfg;
    let r = rem, op = opened;
    for (let i = 0; i < darts.length; i++) {
      const d = darts[i];
      let v = d.value;
      if (!op) { if (d.mult === 2) op = true; else v = 0; } // Double-In
      r -= v;
      const bust = r < 0 || (cfg.doubleOut && r === 1) || (r === 0 && cfg.doubleOut && d.mult !== 2);
      if (bust) return { bust: true, checkout: false, end: i, rem, opened, scored: 0 };
      if (r === 0) return { bust: false, checkout: true, end: i, rem: 0, opened: op, scored: rem };
    }
    return { bust: false, checkout: false, end: darts.length - 1, rem: r, opened: op, scored: rem - r };
  }

  // Spielt ein ganzes Leg von vorne durch.
  function replay(leg) {
    const n = s.cfg.players.length;
    const rem = Array(n).fill(s.cfg.start);
    const op = Array(n).fill(!s.cfg.doubleIn);
    const infos = leg.turns.map(t => {
      const info = evalTurn(rem[t.player], op[t.player], t.darts);
      info.before = rem[t.player];
      rem[t.player] = info.rem;
      op[t.player] = info.opened;
      return info;
    });
    return { rem, op, infos };
  }

  const curTurn = () => s.leg.turns[s.leg.turns.length - 1];
  const isComplete = (info, t) => info.bust || info.checkout || t.darts.length >= 3;
  function curInfo() { const r = replay(s.leg); return r.infos[r.infos.length - 1]; }

  function addDart(d) {
    if (!s || s.winner !== null) return false;
    const t = curTurn();
    if (isComplete(curInfo(), t)) return false;
    snap();
    t.darts.push(d);
    save();
    return true;
  }

  function replaceDart(i, d) {
    if (!s || s.winner !== null) return false;
    const t = curTurn();
    if (i >= t.darts.length) return addDart(d);
    snap();
    t.darts[i] = d;
    // Darts nach einem Checkout/Bust fallen weg
    t.darts = t.darts.slice(0, curInfo().end + 1);
    save();
    return true;
  }

  // Nächste Aufnahme bzw. nächstes Leg. Gibt 'turn' | 'leg' | 'set' | 'match' zurück.
  function next() {
    if (!s || s.winner !== null) return null;
    const t = curTurn();
    const info = curInfo();
    if (!isComplete(info, t)) return null;
    snap();
    const n = s.cfg.players.length;
    if (info.checkout) {
      const p = t.player;
      s.done.push({ starter: s.leg.starter, turns: s.leg.turns, winner: p });
      s.legs[p]++;
      let result = 'leg';
      if (s.legs[p] >= s.cfg.legsToWin) {
        s.sets[p]++;
        result = 'set';
        if (s.sets[p] >= s.cfg.setsToWin) { s.winner = p; save(); return 'match'; }
        s.legs = zeros(n);
        s.setStarter = (s.setStarter + 1) % n;
        s.legStarter = s.setStarter;
      } else {
        s.legStarter = (s.legStarter + 1) % n;
      }
      s.leg = newLeg(s.legStarter);
      save();
      return result;
    }
    s.leg.turns.push({ player: (t.player + 1) % n, darts: [] });
    save();
    return 'turn';
  }

  function undo() {
    if (!undoStack.length) return false;
    s = JSON.parse(undoStack.pop());
    save();
    return true;
  }

  // Statistik eines Spielers über das ganze Match
  // Checkout-Versuch = ein Dart, bei dem man mit einem Doppel hätte fertig sein können.
  const oneDartFinish = r => r === 50 || (r <= 40 && r >= 2 && r % 2 === 0);
  function stats(p) {
    let pts = 0, darts = 0, n180 = 0, n140 = 0, n100 = 0, hiCo = 0, legDarts = 0, coAtt = 0, coHit = 0, bestLeg = 0;
    const legs = s.winner === null ? [...s.done, s.leg] : s.done;
    legs.forEach(leg => {
      const r = replay(leg);
      let dartsThisLeg = 0;
      leg.turns.forEach((t, i) => {
        if (t.player !== p) return;
        const inf = r.infos[i];
        darts += t.darts.length;
        dartsThisLeg += t.darts.length;
        pts += inf.bust ? 0 : inf.scored;
        if (inf.scored === 180) n180++;
        else if (inf.scored >= 140) n140++;
        else if (inf.scored >= 100) n100++;
        if (inf.checkout) hiCo = Math.max(hiCo, inf.scored);
        if (leg === s.leg) legDarts += t.darts.length;
        if (s.cfg.doubleOut) {
          let rem = inf.before;
          t.darts.forEach((d, k) => {
            if (oneDartFinish(rem)) { coAtt++; if (inf.checkout && k === inf.end) coHit++; }
            rem -= d.value;
          });
        }
      });
      if (leg.winner === p && (!bestLeg || dartsThisLeg < bestLeg)) bestLeg = dartsThisLeg;
    });
    return { avg: darts ? (pts / darts * 3).toFixed(1) : '–', avgNum: darts ? pts / darts * 3 : 0,
             pts, darts, n180, n140, n100, hiCo, legDarts, coAtt, coHit, bestLeg };
  }

  // Zusammenfassung eines fertigen Matches zum Speichern im Fortschritt
  function record() {
    if (!s || s.winner === null) return null;
    return {
      id: s.id, type: 'match', date: Date.now(), start: s.cfg.start,
      mode: `${s.cfg.start}${s.cfg.doubleOut ? ' DO' : ''}`,
      sets: s.cfg.setsToWin, legs: s.cfg.legsToWin, winner: s.winner, me: 0,
      players: s.cfg.players.map((name, p) => {
        const st = stats(p);
        return { name, avg: +st.avgNum.toFixed(2), pts: st.pts, darts: st.darts, n180: st.n180, n140: st.n140,
                 n100: st.n100, hiCo: st.hiCo, coAtt: st.coAtt, coHit: st.coHit, bestLeg: st.bestLeg,
                 legs: s.done.filter(l => l.winner === p).length, sets: s.sets[p] };
      }),
    };
  }

  // Alles, was die Oberfläche anzeigen muss
  function view() {
    if (!s) return null;
    const r = replay(s.leg);
    const t = curTurn();
    const info = r.infos[r.infos.length - 1];
    const complete = isComplete(info, t);
    const players = s.cfg.players.map((name, p) => {
      const st = stats(p);
      // letzte abgeschlossene Aufnahme in diesem Leg
      let last = null;
      for (let i = s.leg.turns.length - 1; i >= 0; i--) {
        const tt = s.leg.turns[i];
        if (tt.player !== p || (tt === t && !complete)) continue;
        last = r.infos[i].bust ? 'Bust' : r.infos[i].scored;
        break;
      }
      const rem = r.rem[p];
      let checkout = null;
      if (s.cfg.doubleOut && r.op[p] && s.winner === null) {
        const left = p === t.player && !complete ? 3 - t.darts.length : 3;
        checkout = Checkout.suggest(rem, left);
      }
      return { name, rem, sets: s.sets[p], legs: s.legs[p], last, checkout, ...st };
    });
    return {
      cfg: s.cfg, players, winner: s.winner, starter: s.leg.starter,
      legNo: s.done.length + 1, canUndo: undoStack.length > 0,
      turn: { player: t.player, darts: t.darts, info, complete, total: info.bust ? 0 : info.scored },
    };
  }

  return { newMatch, load, clear, addDart, replaceDart, next, undo, view, record, has: () => !!s };
})();


// ============================================================
//  Checkout-Vorschläge (z. B. 121 -> T20 · 11 · Bull)
// ============================================================
const Checkout = (() => {
  const setup = [];
  [20, 19, 18, 17, 16, 15].forEach((b, i) => setup.push({ d: makeDart(3, b), rank: i }));
  setup.push({ d: makeDart(1, 25), rank: 7 });
  for (let b = 20; b >= 1; b--) setup.push({ d: makeDart(1, b), rank: 8 + (20 - b) * 0.3 });
  for (let b = 14; b >= 1; b--) setup.push({ d: makeDart(3, b), rank: 12 + (14 - b) });
  setup.push({ d: makeDart(2, 25), rank: 14 });
  for (let b = 20; b >= 1; b--) setup.push({ d: makeDart(2, b), rank: 20 + (20 - b) });

  const fins = [20, 16, 18, 10, 8, 12, 14, 6, 4, 2, 19, 17, 15, 13, 11, 9, 7, 5, 3, 1]
    .map((b, i) => ({ d: makeDart(2, b), rank: i }));
  fins.push({ d: makeDart(2, 25), rank: 6 });

  const cache = new Map();

  function suggest(rem, left) {
    if (rem > 170 || rem < 2 || left < 1) return null;
    const key = rem + '/' + left;
    if (cache.has(key)) return cache.get(key);
    let best = null;
    for (let k = 1; k <= left && !best; k++) {
      let bestScore = Infinity;
      if (k === 1) {
        fins.forEach(f => { if (f.d.value === rem && f.rank < bestScore) { bestScore = f.rank; best = [f]; } });
      } else if (k === 2) {
        setup.forEach(a => fins.forEach(f => {
          const sc = a.rank + 2 * f.rank;
          if (a.d.value + f.d.value === rem && sc < bestScore) { bestScore = sc; best = [a, f]; }
        }));
      } else {
        setup.forEach(a => setup.forEach(b => {
          const restVal = rem - a.d.value - b.d.value;
          if (restVal < 2) return;
          fins.forEach(f => {
            const sc = a.rank + b.rank + 2 * f.rank;
            if (f.d.value === restVal && sc < bestScore) { bestScore = sc; best = [a, b, f]; }
          });
        }));
      }
    }
    const out = best ? best.map(x => dartLabel(x.d)) : null;
    cache.set(key, out);
    return out;
  }
  return { suggest };
})();
