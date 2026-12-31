// ============================================================
//  autocal.js – findet das Dartboard automatisch im Kamerabild
//
//  1. Alle roten und grünen Pixel suchen.
//  2. Der Doppelring ist die grösste rot/grüne "Ring-Form" (mit Loch).
//  3. Rundherum der Farbe des Rings folgen: rot, grün, rot, grün …
//     Das ergibt die 20 Felder. Das rote Feld ganz oben ist die 20.
//  4. Aus ca. 40 bekannten Punkten (Feldmitten + Feldgrenzen) rechnen wir
//     dieselbe Homographie wie bei der Kalibrierung von Hand.
// ============================================================

const AutoCal = (() => {
  const RING_R = 166;                       // Mitte des Doppelrings in mm
  const TARGETS = [[0, 170], [170, 0], [0, -170], [-170, 0]];
  const SAMPLES = 720;                       // Strahlen rundherum (alle 0,5°)

  // 0 = nichts, 1 = rot, 2 = grün
  function classify(rgba, N) {
    const t = new Uint8Array(N);
    for (let i = 0; i < N; i++) {
      const r = rgba[4 * i], g = rgba[4 * i + 1], b = rgba[4 * i + 2];
      const max = Math.max(r, g, b), min = Math.min(r, g, b);
      const v = max / 255, s = max ? (max - min) / max : 0;
      // dunkles Bildrauschen hat zufällige Farben, aber nur wenig Farbunterschied
      if (s < 0.3 || v < 0.1 || max - min < 28) continue;
      let h;
      const d = max - min;
      if (max === r) h = ((g - b) / d) % 6;
      else if (max === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h = (h * 60 + 360) % 360;
      if ((h <= 20 || h >= 330) && s >= 0.4 && v >= 0.18) t[i] = 1;
      else if (h >= 70 && h <= 175) t[i] = 2;
    }
    return t;
  }

  // Zusammenhängende Flächen (nach leichtem "Aufblasen")
  // Lücken bis 2·GAP Pixel (z. B. Drähte zwischen den Feldern) werden überbrückt
  const GAP = 2;
  function components(t, W, H) {
    const N = W * H, dl = new Uint8Array(N);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (!t[y * W + x]) continue;
      for (let dy = -GAP; dy <= GAP; dy++) for (let dx = -GAP; dx <= GAP; dx++) {
        const xx = x + dx, yy = y + dy;
        if (xx >= 0 && yy >= 0 && xx < W && yy < H) dl[yy * W + xx] = 1;
      }
    }
    const lab = new Int32Array(N), stack = new Int32Array(N), comps = [null];
    for (let s = 0; s < N; s++) {
      if (!dl[s] || lab[s]) continue;
      const L = comps.length;
      const c = { L, n: 0, sx: 0, sy: 0, x0: W, y0: H, x1: 0, y1: 0 };
      let sp = 0;
      stack[sp++] = s; lab[s] = L;
      while (sp) {
        const i = stack[--sp], x = i % W, y = (i / W) | 0;
        if (t[i]) {
          c.n++; c.sx += x; c.sy += y;
          if (x < c.x0) c.x0 = x; if (x > c.x1) c.x1 = x;
          if (y < c.y0) c.y0 = y; if (y > c.y1) c.y1 = y;
        }
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx, yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
          const j = yy * W + xx;
          if (dl[j] && !lab[j]) { lab[j] = L; stack[sp++] = j; }
        }
      }
      comps.push(c);
    }
    return { lab, comps };
  }

  // Lineares Gleichungssystem lösen
  function gauss(A, b) {
    const n = b.length, M = A.map((row, i) => [...row, b[i]]);
    for (let c = 0; c < n; c++) {
      let p = c;
      for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
      if (Math.abs(M[p][c]) < 1e-12) return null;
      [M[c], M[p]] = [M[p], M[c]];
      for (let r = 0; r < n; r++) {
        if (r === c) continue;
        const f = M[r][c] / M[c][c];
        for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
      }
    }
    return M.map((row, i) => row[n] / row[i]);
  }
  // Homographie aus vielen Punktpaaren (kleinste Quadrate)
  function fitH(src, dst) {
    const AtA = Array.from({ length: 8 }, () => Array(8).fill(0)), Atb = Array(8).fill(0);
    const add = (row, v) => {
      for (let i = 0; i < 8; i++) { Atb[i] += row[i] * v; for (let j = 0; j < 8; j++) AtA[i][j] += row[i] * row[j]; }
    };
    src.forEach(([x, y], i) => {
      const [X, Y] = dst[i];
      add([x, y, 1, 0, 0, 0, -x * X, -y * X], X);
      add([0, 0, 0, x, y, 1, -x * Y, -y * Y], Y);
    });
    const h = gauss(AtA, Atb);
    return h ? [...h, 1] : null;
  }
  const apply = (h, x, y) => {
    const w = h[6] * x + h[7] * y + h[8];
    return [(h[0] * x + h[1] * y + h[2]) / w, (h[3] * x + h[4] * y + h[5]) / w];
  };

  function run(rgba, W, H) {
    const t = classify(rgba, W * H);
    const { lab, comps } = components(t, W, H);

    // --- 1. Doppelring finden: grösste Fläche, die in der Mitte ein Loch hat ---
    let ring = null;
    for (const c of comps) {
      if (!c || c.n < 150) continue;
      const bw = c.x1 - c.x0, bh = c.y1 - c.y0;
      if (bw < 40 || bh < 25) continue;
      const cx = Math.round(c.sx / c.n), cy = Math.round(c.sy / c.n);
      const fill = c.n / (bw * bh);
      if (lab[cy * W + cx] === c.L && t[cy * W + cx]) continue; // kein Loch
      if (fill > 0.45) continue;
      if (!ring || bw * bh > (ring.x1 - ring.x0) * (ring.y1 - ring.y0)) ring = c;
    }
    if (!ring) return { ok: false, error: 'Kein Board gefunden. Sind die roten und grünen Ringe gut sichtbar?' };

    // --- 2. Rundherum Farbe und Position des Rings messen ---
    const cx = ring.sx / ring.n, cy = ring.sy / ring.n;
    const maxR = Math.hypot(ring.x1 - ring.x0, ring.y1 - ring.y0);
    const col = new Int8Array(SAMPLES).fill(-1);
    const pos = new Array(SAMPLES).fill(null);
    for (let k = 0; k < SAMPLES; k++) {
      const a = k / SAMPLES * Math.PI * 2, dx = Math.cos(a), dy = Math.sin(a);
      let run = null, cur = null, gap = 0;
      for (let r = 0; r < maxR; r += 0.5) {
        const x = Math.round(cx + dx * r), y = Math.round(cy + dy * r);
        if (x < 0 || y < 0 || x >= W || y >= H) break;
        const i = y * W + x;
        if (lab[i] === ring.L && t[i]) {
          if (!cur) cur = { sx: 0, sy: 0, n: 0, red: 0, green: 0 };
          cur.sx += x; cur.sy += y; cur.n++;
          if (t[i] === 1) cur.red++; else cur.green++;
          gap = 0;
        } else if (cur && ++gap > 3) { run = cur; cur = null; }
      }
      if (cur) run = cur;          // äusserster Abschnitt zählt
      if (!run) continue;
      col[k] = run.red >= run.green ? 1 : 2;
      pos[k] = [run.sx / run.n, run.sy / run.n];
    }
    const found = col.filter(c => c > 0).length;
    if (found < SAMPLES * 0.7) return { ok: false, error: 'Ring nur teilweise sichtbar. Kamera so drehen, dass das ganze Board im Bild ist.' };

    // Lücken füllen + glätten
    let last = col.find(c => c > 0);
    for (let k = 0; k < SAMPLES; k++) { if (col[k] > 0) last = col[k]; else col[k] = last; }
    const sm = new Int8Array(SAMPLES);
    for (let k = 0; k < SAMPLES; k++) {
      let red = 0;
      for (let j = -3; j <= 3; j++) if (col[(k + j + SAMPLES) % SAMPLES] === 1) red++;
      sm[k] = red >= 4 ? 1 : 2;
    }

    // --- 3. In Felder (Abschnitte gleicher Farbe) aufteilen ---
    let start = 0;
    while (start < SAMPLES && sm[start] === sm[(start - 1 + SAMPLES) % SAMPLES]) start++;
    if (start === SAMPLES) return { ok: false, error: 'Keine Felder erkannt (nur eine Farbe).' };
    let runs = [];
    for (let k = 0; k < SAMPLES; k++) {
      const idx = (start + k) % SAMPLES;
      if (!runs.length || runs[runs.length - 1].color !== sm[idx]) runs.push({ color: sm[idx], start: idx, len: 0 });
      runs[runs.length - 1].len++;
    }
    // ganz kurze Abschnitte sind Störungen
    let changed = true;
    while (changed && runs.length > 2) {
      changed = false;
      const i = runs.findIndex(r => r.len < 6);
      if (i >= 0) {
        const prev = runs[(i - 1 + runs.length) % runs.length];
        prev.len += runs[i].len;
        runs.splice(i, 1);
        // gleiche Farben nebeneinander zusammenlegen
        for (let j = 0; j < runs.length && runs.length > 1; j++) {
          const a = runs[j], b = runs[(j + 1) % runs.length];
          if (a !== b && a.color === b.color) {
            a.len += b.len;
            runs.splice((j + 1) % runs.length, 1);
            j--;
          }
        }
        changed = true;
      }
    }
    if (runs.length !== 20) return { ok: false, error: `Statt 20 Feldern wurden ${runs.length} erkannt. Licht verbessern oder von Hand kalibrieren.` };

    // --- 4. Welches Feld ist die 20? Das rote, das am weitesten oben liegt ---
    const centerOf = r => (r.start + r.len / 2) % SAMPLES;
    const up = SAMPLES * 0.75;               // 270° = oben im Bild
    const angDist = (a, b) => { const d = Math.abs(a - b) % SAMPLES; return Math.min(d, SAMPLES - d); };
    let i20 = -1;
    runs.forEach((r, i) => { if (r.color === 1 && (i20 < 0 || angDist(centerOf(r), up) < angDist(centerOf(runs[i20]), up))) i20 = i; });
    runs = [...runs.slice(i20), ...runs.slice(0, i20)];
    if (runs.some((r, j) => r.color !== (j % 2 === 0 ? 1 : 2))) return { ok: false, error: 'Farbmuster passt nicht zu einem Dartboard.' };

    // --- 5. Punktpaare sammeln ---
    const posAt = k => {
      for (let d = 0; d < 6; d++) {
        const p = pos[(Math.round(k) + d) % SAMPLES] || pos[(Math.round(k) - d + SAMPLES) % SAMPLES];
        if (p) return p;
      }
      return null;
    };
    const img = [], brd = [];
    runs.forEach((r, j) => {
      const pairs = [[centerOf(r), j * 18], [r.start, j * 18 - 9]];
      for (const [k, deg] of pairs) {
        const p = posAt(k);
        if (!p) continue;
        const a = deg * Math.PI / 180;
        img.push([p[0] / W, p[1] / H]);
        brd.push([RING_R * Math.sin(a) / 170, RING_R * Math.cos(a) / 170]);
      }
    });
    if (img.length < 12) return { ok: false, error: 'Zu wenige Punkte am Ring gefunden.' };

    // --- 6. Homographie berechnen, Ausreisser entfernen, nochmals rechnen ---
    let Hm = fitH(img, brd);
    if (!Hm) return { ok: false, error: 'Berechnung fehlgeschlagen.' };
    const errs = img.map((p, i) => { const q = apply(Hm, p[0], p[1]); return Math.hypot(q[0] - brd[i][0], q[1] - brd[i][1]) * 170; });
    const sorted = [...errs].sort((a, b) => a - b);
    const limit = Math.max(4, sorted[Math.floor(sorted.length / 2)] * 3);
    const keep = errs.map((e, i) => e <= limit ? i : -1).filter(i => i >= 0);
    Hm = fitH(keep.map(i => img[i]), keep.map(i => brd[i]));
    const Hinv = Hm && fitH(keep.map(i => brd[i]), keep.map(i => img[i]));
    if (!Hinv) return { ok: false, error: 'Berechnung fehlgeschlagen.' };
    const rms = Math.sqrt(keep.reduce((s, i) => {
      const q = apply(Hm, img[i][0], img[i][1]);
      return s + ((q[0] - brd[i][0]) ** 2 + (q[1] - brd[i][1]) ** 2) * 170 * 170;
    }, 0) / keep.length);
    if (rms > 6) return { ok: false, error: `Ungenau (Fehler ${rms.toFixed(1)} mm). Bitte von Hand kalibrieren.` };

    const pts = TARGETS.map(([x, y]) => apply(Hinv, x / 170, y / 170));
    return { ok: true, pts, rms, points: keep.length };
  }

  return { run, classify, components };
})();
