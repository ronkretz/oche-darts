// ============================================================
//  vision.js – Darts mit der Kamera erkennen
//
//  Idee (ohne KI, nur Bildvergleich):
//  1. Kalibrieren: Du klickst 4 Punkte am Doppelring an (20, 6, 3, 11).
//     Daraus berechnen wir eine "Homographie": eine Formel, die jeden
//     Kamerapixel in eine Position auf dem Board (in mm) umrechnet.
//  2. Wir merken uns ein Referenzbild ("so sah das Board vorher aus").
//  3. Wenn sich das Bild verändert und danach wieder ruhig ist, wurde
//     wahrscheinlich ein Dart geworfen. Die veränderten Pixel bilden den Dart.
//  4. Das Ende des Darts, das zur Kamera zeigt, ist die Spitze.
//     Die Spitze rechnen wir in Board-Koordinaten um -> Punktzahl.
// ============================================================

const Vision = (() => {
  const PW = 480;                 // Breite des Arbeitsbildes in Pixeln
  const STILL_N = 4;              // so viele ruhige Bilder = "Dart steckt"
  const CAL_KEY = 'oche.calib', SET_KEY = 'oche.vision';
  const TARGETS = [[0, 170], [170, 0], [0, -170], [-170, 0]]; // 20, 6, 3, 11 am äusseren Doppelring
  const TARGET_NAMES = ['20', '6', '3', '11'];
  // Wo steht die Kamera? (Punkt auf der Board-Ebene, in mm)
  const FOOT = { unten: [0, -2000], oben: [0, 2000], links: [-2000, 0], rechts: [2000, 0], frontal: [0, 0] };

  const loadJSON = k => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } };

  let video, overlay, octx, proc, pctx, dbg, dctx;
  let PH = 270, stream = null, timer = null;
  let pts = loadJSON(CAL_KEY);    // 4 Punkte, normiert (0..1)
  let H = null, Hinv = null;
  let region = null, boardArea = 1;
  let prev = null, stableRef = null, turnStartRef = null;
  let still = 0, phase = 'throw', phaseSince = 0, sawMotion = false, dartsAtEnd = 0;
  let calibrating = false, drag = -1;
  let lastHit = null, lastStatus = '';
  const settings = Object.assign({ sens: 5, camPos: 'unten', debug: false, deviceId: '' }, loadJSON(SET_KEY) || {});
  const cb = { dart: () => {}, pull: () => {}, status: () => {}, calib: () => {} };

  // ---------- Mathe: Homographie aus 4 Punktpaaren ----------
  function gauss(A, b) {
    const n = b.length;
    const M = A.map((row, i) => [...row, b[i]]);
    for (let c = 0; c < n; c++) {
      let piv = c;
      for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
      if (Math.abs(M[piv][c]) < 1e-12) return null;
      [M[c], M[piv]] = [M[piv], M[c]];
      for (let r = 0; r < n; r++) {
        if (r === c) continue;
        const f = M[r][c] / M[c][c];
        for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
      }
    }
    return M.map((row, i) => row[n] / row[i]);
  }
  function solveH(src, dst) {
    const A = [], b = [];
    for (let i = 0; i < 4; i++) {
      const [x, y] = src[i], [X, Y] = dst[i];
      A.push([x, y, 1, 0, 0, 0, -x * X, -y * X]); b.push(X);
      A.push([0, 0, 0, x, y, 1, -x * Y, -y * Y]); b.push(Y);
    }
    const h = gauss(A, b);
    return h ? [...h, 1] : null;
  }
  function applyH(h, x, y) {
    const w = h[6] * x + h[7] * y + h[8];
    return [(h[0] * x + h[1] * y + h[2]) / w, (h[3] * x + h[4] * y + h[5]) / w, w];
  }

  function computeH() {
    H = Hinv = null; region = null;
    if (!pts || pts.length !== 4) return;
    H = solveH(pts, TARGETS);
    Hinv = solveH(TARGETS, pts);
    resetRefs();
  }
  function resetRefs() { prev = null; stableRef = null; turnStartRef = null; still = 0; }

  // Welche Pixel gehören zum Board (plus Rand für die Flights)?
  function buildRegion() {
    const idx = [];
    boardArea = 0;
    for (let y = 0; y < PH; y++) for (let x = 0; x < PW; x++) {
      const [bx, by, w] = applyH(H, (x + 0.5) / PW, (y + 0.5) / PH);
      if (w <= 0) continue;
      const r = Math.hypot(bx, by);
      if (r < 260) idx.push(y * PW + x);
      if (r < 170) boardArea++;
    }
    region = Int32Array.from(idx);
    boardArea = Math.max(boardArea, 1);
  }

  // ---------- Bild holen (grau + leicht weichgezeichnet) ----------
  function grab() {
    pctx.drawImage(video, 0, 0, PW, PH);
    const d = pctx.getImageData(0, 0, PW, PH).data;
    const N = PW * PH, g = new Uint8Array(N), t = new Uint8Array(N);
    for (let i = 0; i < N; i++) g[i] = (d[4 * i] * 77 + d[4 * i + 1] * 150 + d[4 * i + 2] * 29) >> 8;
    for (let y = 0; y < PH; y++) {          // horizontal weichzeichnen
      const o = y * PW;
      t[o] = g[o]; t[o + PW - 1] = g[o + PW - 1];
      for (let x = 1; x < PW - 1; x++) t[o + x] = (g[o + x - 1] + 2 * g[o + x] + g[o + x + 1]) >> 2;
    }
    for (let y = 1; y < PH - 1; y++) {      // vertikal weichzeichnen
      const o = y * PW;
      for (let x = 0; x < PW; x++) g[o + x] = (t[o + x - PW] + 2 * t[o + x] + t[o + x + PW]) >> 2;
    }
    return g;
  }

  function thresholds() {
    const s = settings.sens;
    const minDart = Math.max(25, boardArea * (0.0035 - s * 0.00028));
    return {
      T: 42 - s * 2.5,                // ab wann ein Pixel als "verändert" gilt
      minDart,                        // so viele Pixel muss ein Dart mindestens haben
      maxDart: boardArea * 0.4,       // mehr = Hand/Kamera bewegt
      motion: Math.max(10, minDart * 0.25),
    };
  }

  function countDiff(a, b, T) {
    let n = 0;
    for (let k = 0; k < region.length; k++) {
      const i = region[k];
      if (Math.abs(a[i] - b[i]) > T) n++;
    }
    return n;
  }

  // ---------- Dart im Differenzbild finden ----------
  function analyze(cur, ref, th) {
    const N = PW * PH;
    const m = new Uint8Array(N), dl = new Uint8Array(N);
    // Für die Form reicht ein schwächerer Unterschied: so wird auch ein silberner
    // Schaft auf hellem Feld noch erkannt (er hängt ja am Rest des Darts).
    const Tlow = th.T * 0.5;
    for (let k = 0; k < region.length; k++) {
      const i = region[k];
      if (Math.abs(cur[i] - ref[i]) > Tlow) m[i] = 1;
    }
    // "Aufblasen", damit Lücken zwischen Schaft und Flight verschwinden
    for (let k = 0; k < region.length; k++) {
      const i = region[k];
      if (!m[i]) continue;
      const x = i % PW, y = (i / PW) | 0;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const xx = x + dx, yy = y + dy;
        if (xx >= 0 && yy >= 0 && xx < PW && yy < PH) dl[yy * PW + xx] = 1;
      }
    }
    // Grösste zusammenhängende Fläche suchen
    const lab = new Int32Array(N), stack = new Int32Array(N);
    let nextLab = 1, best = 0, bestCount = 0;
    for (let k = 0; k < region.length; k++) {
      const seed = region[k];
      if (!dl[seed] || lab[seed]) continue;
      const L = nextLab++;
      let sp = 0, count = 0;
      stack[sp++] = seed; lab[seed] = L;
      while (sp) {
        const i = stack[--sp];
        if (m[i]) count++;
        const x = i % PW, y = (i / PW) | 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx, yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= PW || yy >= PH) continue;
          const j = yy * PW + xx;
          if (dl[j] && !lab[j]) { lab[j] = L; stack[sp++] = j; }
        }
      }
      if (count > bestCount) { bestCount = count; best = L; }
    }
    if (bestCount < th.minDart * 0.5) return null;

    // Hauptachse des Darts bestimmen (wie eine Linie durch die Pixelwolke)
    const xs = [], ys = [];
    for (let k = 0; k < region.length; k++) {
      const i = region[k];
      if (m[i] && lab[i] === best) { xs.push(i % PW); ys.push((i / PW) | 0); }
    }
    const n = xs.length;
    let mx = 0, my = 0;
    for (let i = 0; i < n; i++) { mx += xs[i]; my += ys[i]; }
    mx /= n; my /= n;
    let sxx = 0, syy = 0, sxy = 0;
    for (let i = 0; i < n; i++) {
      const dx = xs[i] - mx, dy = ys[i] - my;
      sxx += dx * dx; syy += dy * dy; sxy += dx * dy;
    }
    const theta = 0.5 * Math.atan2(2 * sxy, sxx - syy);
    const ex = Math.cos(theta), ey = Math.sin(theta);
    let tmin = Infinity, tmax = -Infinity;
    const t = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      t[i] = (xs[i] - mx) * ex + (ys[i] - my) * ey;
      if (t[i] < tmin) tmin = t[i];
      if (t[i] > tmax) tmax = t[i];
    }
    const band = 0.05 * (tmax - tmin) + 1;
    const endAt = (fromMin) => {
      let sx = 0, sy = 0, c = 0;
      for (let i = 0; i < n; i++) {
        if (fromMin ? t[i] <= tmin + band : t[i] >= tmax - band) { sx += xs[i]; sy += ys[i]; c++; }
      }
      return [sx / c, sy / c];
    };
    const ends = [endAt(true), endAt(false)].map(([x, y]) => {
      const nx = (x + 0.5) / PW, ny = (y + 0.5) / PH;
      const [bx, by] = applyH(H, nx, ny);
      return { nx, ny, bx, by };
    });
    // Die Spitze ist das Ende, das näher bei der Kamera liegt
    const foot = FOOT[settings.camPos] || FOOT.unten;
    const dist = e => Math.hypot(e.bx - foot[0], e.by - foot[1]);
    const tip = dist(ends[0]) <= dist(ends[1]) ? ends[0] : ends[1];
    return { dart: scoreAt(tip.bx, tip.by), boardPt: [tip.bx, tip.by], imgPt: [tip.nx, tip.ny], pixels: n };
  }

  // ---------- Hauptschleife (ca. 15× pro Sekunde) ----------
  function status(text, kind = '') {
    if (text === lastStatus) return;
    lastStatus = text;
    cb.status(text, kind);
  }

  function tick() {
    if (!video || video.readyState < 2) return;
    ensureSize();
    if (!H) { status(calibrating ? 'Kalibrieren …' : 'Bitte kalibrieren', 'warn'); drawOverlay(); return; }
    if (!region) buildRegion();
    const cur = grab();
    if (!prev || prev.length !== cur.length) {
      prev = cur; stableRef = cur; turnStartRef = cur; still = 0;
      drawOverlay(); return;
    }
    const th = thresholds();
    const motion = countDiff(cur, prev, th.T);
    prev = cur;
    if (settings.debug) debugDraw(cur, th);

    if (motion > th.motion) {
      still = 0;
      if (phase === 'pull') sawMotion = true;
      status('Bewegung …', 'busy');
      drawOverlay();
      return;
    }
    still++;
    if (still < STILL_N) { drawOverlay(); return; }

    if (phase === 'off') { stableRef = cur; status('Pausiert'); }
    else if (phase === 'pull') handlePull(cur, th);
    else {
      const change = countDiff(cur, stableRef, th.T);
      if (change < th.minDart) {
        if (still % 30 === 0) stableRef = cur; // langsame Lichtänderungen schlucken
        status('Bereit – wirf!', 'ok');
      } else if (change > th.maxDart) {
        stableRef = cur;
        status('Grosse Veränderung – Kamera bewegt?', 'warn');
      } else {
        const res = analyze(cur, stableRef, th);
        stableRef = cur;
        if (res) {
          lastHit = { nx: res.imgPt[0], ny: res.imgPt[1], label: dartLabel(res.dart), t: performance.now() };
          cb.dart(res);
        }
      }
    }
    drawOverlay();
  }

  // Nach der Aufnahme: warten, bis die Darts wieder aus dem Board sind
  function handlePull(cur, th) {
    const dEmpty = countDiff(cur, turnStartRef || cur, th.T);
    const elapsed = performance.now() - phaseSince;
    const nothingToPull = dartsAtEnd < th.minDart * 1.2;
    const cleared = sawMotion && dEmpty < Math.max(th.minDart, dartsAtEnd * 0.35) && still >= STILL_N + 3;
    if ((nothingToPull && elapsed > 1800) || cleared) {
      stableRef = cur; turnStartRef = cur; phase = 'throw';
      status('Board frei', 'ok');
      cb.pull();
    } else if (sawMotion && still > 45) {
      status('Darts gezogen? Drück «Weiter»', 'warn');
    } else {
      status('Darts ziehen …', 'busy');
    }
  }

  function setPhase(p) {
    if (p === phase) return;
    if (p === 'pull') {
      dartsAtEnd = (stableRef && turnStartRef && region) ? countDiff(stableRef, turnStartRef, thresholds().T) : 0;
      sawMotion = false;
      phaseSince = performance.now();
    }
    phase = p;
  }
  // Neue Aufnahme beginnt: aktuelles Bild = "leeres Board"
  function newTurn() { if (stableRef) turnStartRef = stableRef; }

  // ---------- Anzeige über dem Video ----------
  function ensureSize() {
    if (video.videoWidth) {
      const ph = Math.round(PW * video.videoHeight / video.videoWidth);
      if (ph !== PH || proc.height !== ph) {
        PH = ph; proc.width = PW; proc.height = PH;
        dbg.width = PW; dbg.height = PH;
        region = null; resetRefs();
      }
    }
    const w = overlay.clientWidth, h = overlay.clientHeight, dpr = window.devicePixelRatio || 1;
    if (overlay.width !== Math.round(w * dpr) || overlay.height !== Math.round(h * dpr)) {
      overlay.width = Math.round(w * dpr); overlay.height = Math.round(h * dpr);
    }
  }

  function drawOverlay() {
    if (!overlay) return;
    const dpr = window.devicePixelRatio || 1;
    const w = overlay.width / dpr, h = overlay.height / dpr;
    octx.setTransform(dpr, 0, 0, dpr, 0, 0);
    octx.clearRect(0, 0, w, h);
    const toScreen = (bx, by) => { const [nx, ny] = applyH(Hinv, bx, by); return [nx * w, ny * h]; };
    if (Hinv) {
      octx.strokeStyle = 'rgba(120,255,180,.75)';
      octx.lineWidth = 1;
      const R = BOARD.R;
      [R.bull, R.outerBull, R.tripleIn, R.tripleOut, R.doubleIn, R.doubleOut].forEach(r => {
        octx.beginPath();
        for (let a = 0; a <= 72; a++) {
          const ang = a / 72 * Math.PI * 2;
          const [x, y] = toScreen(r * Math.sin(ang), r * Math.cos(ang));
          a ? octx.lineTo(x, y) : octx.moveTo(x, y);
        }
        octx.stroke();
      });
      for (let i = 0; i < 20; i++) {
        const ang = (i * 18 + 9) * Math.PI / 180;
        const [x1, y1] = toScreen(R.outerBull * Math.sin(ang), R.outerBull * Math.cos(ang));
        const [x2, y2] = toScreen(R.doubleOut * Math.sin(ang), R.doubleOut * Math.cos(ang));
        octx.beginPath(); octx.moveTo(x1, y1); octx.lineTo(x2, y2); octx.stroke();
      }
    }
    (pts || []).forEach((p, i) => {
      const x = p[0] * w, y = p[1] * h;
      octx.fillStyle = 'rgba(226,54,63,.9)';
      octx.beginPath(); octx.arc(x, y, 9, 0, Math.PI * 2); octx.fill();
      octx.fillStyle = '#fff'; octx.font = '600 10px system-ui'; octx.textAlign = 'center'; octx.textBaseline = 'middle';
      octx.fillText(TARGET_NAMES[i], x, y);
    });
    if (lastHit && performance.now() - lastHit.t < 4000) {
      const x = lastHit.nx * w, y = lastHit.ny * h;
      octx.strokeStyle = '#ffd34d'; octx.lineWidth = 2;
      octx.beginPath(); octx.moveTo(x - 10, y); octx.lineTo(x + 10, y); octx.moveTo(x, y - 10); octx.lineTo(x, y + 10); octx.stroke();
      octx.fillStyle = '#ffd34d'; octx.font = '700 14px system-ui'; octx.textAlign = 'left';
      octx.fillText(lastHit.label, x + 12, y - 12);
    }
  }

  function debugDraw(cur, th) {
    if (!stableRef || !region) return;
    const img = dctx.createImageData(PW, PH), d = img.data;
    for (let i = 0; i < PW * PH; i++) { const v = cur[i] >> 2; d[4 * i] = d[4 * i + 1] = d[4 * i + 2] = v; d[4 * i + 3] = 255; }
    for (let k = 0; k < region.length; k++) {
      const i = region[k];
      if (Math.abs(cur[i] - stableRef[i]) > th.T) { d[4 * i] = 255; d[4 * i + 1] = 60; d[4 * i + 2] = 60; }
      else d[4 * i + 1] += 25;
    }
    dctx.putImageData(img, 0, 0);
  }

  // ---------- Kalibrieren mit der Maus ----------
  const HINTS = [
    'Klick auf den äusseren Rand des Doppelrings – genau in der Mitte der <b>20</b> (oben).',
    'Jetzt die Mitte der <b>6</b> (rechts), äusserer Rand des Doppelrings.',
    'Jetzt die Mitte der <b>3</b> (unten).',
    'Zuletzt die Mitte der <b>11</b> (links).',
  ];
  function startCalibration() {
    calibrating = true; pts = []; H = Hinv = null; region = null;
    cb.calib(HINTS[0]);
    drawOverlay();
  }
  function evtPos(e) {
    const r = overlay.getBoundingClientRect();
    return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height];
  }
  function onPointerDown(e) {
    const p = evtPos(e);
    if (calibrating) {
      pts.push(p);
      if (pts.length < 4) { cb.calib(HINTS[pts.length]); }
      else {
        calibrating = false;
        computeH();
        localStorage.setItem(CAL_KEY, JSON.stringify(pts));
        cb.calib('Fertig! Liegt das grüne Raster auf dem Board? Sonst die roten Punkte verschieben.', true);
      }
      drawOverlay();
      return;
    }
    if (!pts) return;
    const r = overlay.getBoundingClientRect();
    drag = pts.findIndex(q => Math.hypot((q[0] - p[0]) * r.width, (q[1] - p[1]) * r.height) < 16);
    if (drag >= 0) overlay.setPointerCapture(e.pointerId);
  }
  function onPointerMove(e) {
    if (drag < 0) return;
    pts[drag] = evtPos(e);
    H = solveH(pts, TARGETS); Hinv = solveH(TARGETS, pts);
    drawOverlay();
  }
  function onPointerUp() {
    if (drag < 0) return;
    drag = -1;
    computeH();
    localStorage.setItem(CAL_KEY, JSON.stringify(pts));
  }

  // ---------- Automatisch kalibrieren (siehe autocal.js) ----------
  function autoCalibrate() {
    if (!video || !video.videoWidth) return { ok: false, error: 'Die Kamera läuft noch nicht.' };
    const W = 640, Hh = Math.round(W * video.videoHeight / video.videoWidth);
    const c = document.createElement('canvas');
    c.width = W; c.height = Hh;
    const cx = c.getContext('2d', { willReadFrequently: true });
    cx.drawImage(video, 0, 0, W, Hh);
    const res = AutoCal.run(cx.getImageData(0, 0, W, Hh).data, W, Hh);
    if (res.ok) {
      calibrating = false;
      pts = res.pts;
      computeH();
      localStorage.setItem(CAL_KEY, JSON.stringify(pts));
      drawOverlay();
    }
    return res;
  }
  function resetCalibration() {
    pts = null; H = Hinv = null; region = null; calibrating = false;
    localStorage.removeItem(CAL_KEY);
    resetRefs();
    if (overlay) drawOverlay();
  }

  // ---------- Kamera ----------
  function init(els) {
    ({ video, overlay } = els);
    dbg = els.debugCanvas;
    octx = overlay.getContext('2d');
    proc = document.createElement('canvas');
    pctx = proc.getContext('2d', { willReadFrequently: true });
    dctx = dbg.getContext('2d');
    overlay.addEventListener('pointerdown', onPointerDown);
    overlay.addEventListener('pointermove', onPointerMove);
    overlay.addEventListener('pointerup', onPointerUp);
    window.addEventListener('resize', () => { if (stream) { ensureSize(); drawOverlay(); } });
    computeH();
  }

  async function start(deviceId) {
    stop();
    const video_ = deviceId
      ? { deviceId: { exact: deviceId }, width: { ideal: 1280 }, height: { ideal: 720 } }
      : { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } };
    stream = await navigator.mediaDevices.getUserMedia({ video: video_, audio: false });
    video.srcObject = stream;
    await video.play();
    settings.deviceId = deviceId || '';
    saveSettings();
    resetRefs();
    timer = setInterval(tick, 66);
  }
  function stop() {
    if (timer) clearInterval(timer);
    timer = null;
    if (stream) stream.getTracks().forEach(t => t.stop());
    stream = null;
    if (video) video.srcObject = null;
    lastStatus = '';
  }
  async function listCameras() {
    const devs = await navigator.mediaDevices.enumerateDevices();
    return devs.filter(d => d.kind === 'videoinput');
  }
  function saveSettings() { localStorage.setItem(SET_KEY, JSON.stringify(settings)); }

  return {
    init, start, stop, listCameras, startCalibration, autoCalibrate, resetCalibration, setPhase, newTurn,
    isActive: () => !!stream,
    isCalibrated: () => !!H,
    settings, saveSettings,
    rereference: () => { resetRefs(); status('Board neu aufgenommen', 'ok'); },
    on: (name, fn) => { cb[name] = fn; },
    _test: { solveH, applyH },
  };
})();
