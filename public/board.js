// ============================================================
//  board.js – Geometrie der Dartscheibe + klickbares SVG-Board
// ============================================================

// Reihenfolge der Felder im Uhrzeigersinn, oben angefangen (20).
const BOARD = {
  order: [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5],
  // Radien in Millimetern (offizielle Masse einer Steeldart-Scheibe)
  R: { bull: 6.35, outerBull: 15.9, tripleIn: 99, tripleOut: 107, doubleIn: 162, doubleOut: 170 },
};

// Ein Wurf: mult = 0 (Miss), 1 (Single), 2 (Double), 3 (Triple); base = 1–20 oder 25
function makeDart(mult, base) {
  return { mult, base, value: mult * base };
}

// Punkt auf dem Board (x nach rechts, y nach oben, in mm) -> Wurf
function scoreAt(x, y) {
  const R = BOARD.R;
  const r = Math.hypot(x, y);
  if (r <= R.bull) return makeDart(2, 25);       // Bullseye = 50
  if (r <= R.outerBull) return makeDart(1, 25);  // Single Bull = 25
  if (r > R.doubleOut) return makeDart(0, 0);    // daneben
  // Winkel: 0° = oben, im Uhrzeigersinn
  const angle = Math.atan2(x, y) * 180 / Math.PI;
  const idx = Math.floor((((angle + 9) % 360) + 360) % 360 / 18);
  const base = BOARD.order[idx];
  let mult = 1;
  if (r >= R.tripleIn && r <= R.tripleOut) mult = 3;
  else if (r >= R.doubleIn) mult = 2;
  return makeDart(mult, base);
}

function dartLabel(d) {
  if (!d || d.mult === 0) return 'Miss';
  if (d.base === 25) return d.mult === 2 ? 'Bull' : '25';
  return (d.mult === 3 ? 'T' : d.mult === 2 ? 'D' : '') + d.base;
}

// ---------- SVG-Zeichnung ----------
function polar(r, deg) {
  const a = deg * Math.PI / 180;
  return [r * Math.sin(a), -r * Math.cos(a)]; // SVG: y zeigt nach unten
}
function f2(n) { return n.toFixed(2); }
function wedgePath(r1, r2, a1, a2) {
  const [x1, y1] = polar(r2, a1), [x2, y2] = polar(r2, a2);
  const [x3, y3] = polar(r1, a2), [x4, y4] = polar(r1, a1);
  return `M${f2(x1)},${f2(y1)} A${r2},${r2} 0 0 1 ${f2(x2)},${f2(y2)} ` +
         `L${f2(x3)},${f2(y3)} A${r1},${r1} 0 0 0 ${f2(x4)},${f2(y4)} Z`;
}

function buildBoardSVG(svg) {
  const R = BOARD.R;
  svg.setAttribute('viewBox', '-205 -205 410 410');
  let html = '<circle r="203" class="b-surround"/>';
  BOARD.order.forEach((n, i) => {
    const a1 = i * 18 - 9, a2 = i * 18 + 9;
    const dark = i % 2 === 0;
    const single = dark ? 'b-dark' : 'b-light';
    const ring = dark ? 'b-red' : 'b-green';
    html += `<path d="${wedgePath(R.outerBull, R.tripleIn, a1, a2)}" class="${single}"/>`;
    html += `<path d="${wedgePath(R.tripleIn, R.tripleOut, a1, a2)}" class="${ring}"/>`;
    html += `<path d="${wedgePath(R.tripleOut, R.doubleIn, a1, a2)}" class="${single}"/>`;
    html += `<path d="${wedgePath(R.doubleIn, R.doubleOut, a1, a2)}" class="${ring}"/>`;
    const [tx, ty] = polar(187, i * 18);
    html += `<text x="${f2(tx)}" y="${f2(ty)}" class="b-num" text-anchor="middle" dominant-baseline="central">${n}</text>`;
  });
  html += `<circle r="${R.outerBull}" class="b-green"/><circle r="${R.bull}" class="b-red"/>`;
  html += '<path id="boardTarget" class="b-target" d=""/><path id="boardHover" class="b-hover" d=""/><g id="boardMarks"></g>';
  svg.innerHTML = html;
}

// Fläche des Feldes unter einem Punkt (für den Hover-Effekt)
function segmentPathAt(x, y) {
  const R = BOARD.R;
  const r = Math.hypot(x, y);
  if (r > R.doubleOut) return '';
  if (r <= R.bull) return `M0,${-R.bull} A${R.bull},${R.bull} 0 1 1 0,${R.bull} A${R.bull},${R.bull} 0 1 1 0,${-R.bull} Z`;
  if (r <= R.outerBull) return wedgePath(R.bull, R.outerBull, 0, 179.99) + wedgePath(R.bull, R.outerBull, 180, 359.99);
  const angle = Math.atan2(x, y) * 180 / Math.PI;
  const idx = Math.floor((((angle + 9) % 360) + 360) % 360 / 18);
  const a1 = idx * 18 - 9, a2 = idx * 18 + 9;
  const rings = [[R.outerBull, R.tripleIn], [R.tripleIn, R.tripleOut], [R.tripleOut, R.doubleIn], [R.doubleIn, R.doubleOut]];
  const [r1, r2] = rings.find(([a, b]) => r >= a && r <= b) || rings[0];
  return wedgePath(r1, r2, a1, a2);
}

// Zielfeld fürs Training hervorheben: { base: 1–20 | 25, ring: 'all' | 'double' | 'triple' }
function targetPath(spec) {
  if (!spec) return '';
  if (Array.isArray(spec)) return spec.map(targetPath).join(' ');
  const R = BOARD.R;
  const circle = r => `M0,${-r} A${r},${r} 0 1 1 0,${r} A${r},${r} 0 1 1 0,${-r} Z`;
  if (spec.base === 25) return circle(spec.ring === 'double' ? R.bull : R.outerBull);
  const i = BOARD.order.indexOf(spec.base);
  const a1 = i * 18 - 9, a2 = i * 18 + 9;
  if (spec.ring === 'double') return wedgePath(R.doubleIn, R.doubleOut, a1, a2);
  if (spec.ring === 'triple') return wedgePath(R.tripleIn, R.tripleOut, a1, a2);
  return wedgePath(R.outerBull, R.doubleOut, a1, a2);
}
