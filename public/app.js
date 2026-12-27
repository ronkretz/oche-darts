// ============================================================
//  app.js – verbindet Spiel, Board und Kamera mit der Oberfläche
// ============================================================
(() => {
  const $ = (sel, el = document) => el.querySelector(sel);
  const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const loadJSON = k => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } };

  const ui = { sel: null, sound: localStorage.getItem('oche.sound') !== '0', advanceTimer: null, toastTimer: null };

  // ================= Setup =================
  const SETUP_KEY = 'oche.setup';
  const setup = Object.assign(
    { players: ['Spieler 1', 'Spieler 2'], start: 501, out: 'double', in: 'straight', sets: 1, legs: 3 },
    loadJSON(SETUP_KEY) || {});
  const saveSetup = () => localStorage.setItem(SETUP_KEY, JSON.stringify(setup));

  function summary(c) {
    const legs = c.legs === 1 ? '1 Leg' : `${c.legs} Legs`;
    return c.sets > 1 ? `First to ${c.sets} Sets, jedes Set First to ${legs}` : `First to ${legs}`;
  }

  function renderSetup() {
    const list = $('#playerList');
    list.innerHTML = '';
    setup.players.forEach((name, i) => {
      const row = document.createElement('div');
      row.className = 'player-row';
      row.innerHTML = `<span class="p-dot p${i}"></span><input maxlength="16" aria-label="Name Spieler ${i + 1}">` +
        `<button class="icon" title="Entfernen" ${setup.players.length <= 1 ? 'disabled' : ''}>✕</button>`;
      const inp = $('input', row);
      inp.value = name;
      inp.oninput = () => { setup.players[i] = inp.value; saveSetup(); };
      $('button', row).onclick = () => { setup.players.splice(i, 1); saveSetup(); renderSetup(); };
      list.appendChild(row);
    });
    $('#addPlayer').disabled = setup.players.length >= 4;
    $$('.seg').forEach(seg => $$('button', seg).forEach(b =>
      b.classList.toggle('on', String(setup[seg.dataset.name]) === b.dataset.v)));
    $$('.stepper').forEach(st => { $('output', st).textContent = setup[st.dataset.name]; });
    $('#setupSummary').textContent = summary(setup) + ' · ' + setup.start + (setup.out === 'double' ? ' Double-Out' : ' Single-Out');
  }

  $('#addPlayer').onclick = () => { setup.players.push(`Spieler ${setup.players.length + 1}`); saveSetup(); renderSetup(); };
  $$('.seg').forEach(seg => $$('button', seg).forEach(b => b.onclick = () => {
    const v = b.dataset.v;
    setup[seg.dataset.name] = isNaN(+v) ? v : +v;
    saveSetup(); renderSetup();
  }));
  $$('.stepper').forEach(st => $$('button', st).forEach(b => b.onclick = () => {
    const k = st.dataset.name;
    setup[k] = Math.min(+st.dataset.max, Math.max(+st.dataset.min, setup[k] + +b.dataset.d));
    saveSetup(); renderSetup();
  }));

  function startMatch() {
    const names = setup.players.map((n, i) => n.trim() || `Spieler ${i + 1}`);
    Game.newMatch({
      players: names, start: setup.start,
      doubleOut: setup.out === 'double', doubleIn: setup.in === 'double',
      setsToWin: setup.sets, legsToWin: setup.legs,
    });
    ui.sel = null;
    Vision.newTurn();
    showGame();
  }
  $('#btnStart').onclick = startMatch;

  function showSetup() {
    clearAdvance();
    Vision.setPhase('off');
    $('#game').hidden = true;
    $('#setup').hidden = false;
    $('#matchInfo').textContent = '';
    $('#btnUndo').hidden = true;
    $('#btnNew').hidden = true;
    releaseWake();
    renderSetup();
  }
  function showGame() {
    $('#setup').hidden = true;
    $('#game').hidden = false;
    $('#btnUndo').hidden = false;
    $('#btnNew').hidden = false;
    requestWake();
    render();
  }

  // ================= Spiel anzeigen =================
  function render() {
    const v = Game.view();
    if (!v) return;
    const c = v.cfg;
    $('#matchInfo').textContent =
      `${c.start} · ${c.doubleOut ? 'Double-Out' : 'Single-Out'}${c.doubleIn ? ' · Double-In' : ''} · ` +
      summary({ sets: c.setsToWin, legs: c.legsToWin }) + ` · Leg ${v.legNo}`;
    $('#btnUndo').disabled = !v.canUndo;

    // Spielerkarten
    $('#players').dataset.count = v.players.length;
    $('#players').innerHTML = v.players.map((p, i) => `
      <article class="pcard ${i === v.turn.player && v.winner === null ? 'active' : ''}" style="--pc: var(--p${i})">
        <header><span class="p-dot p${i}"></span><h3>${esc(p.name)}</h3>${i === v.starter ? '<span class="starter">beginnt</span>' : ''}</header>
        <div class="rem">${p.rem}</div>
        <div class="badges">
          ${c.setsToWin > 1 ? `<span>Sets<b>${p.sets}</b></span>` : ''}
          <span>Legs<b>${p.legs}</b></span>
          ${p.n180 ? `<span>180er<b>${p.n180}</b></span>` : ''}
        </div>
        <dl class="stats">
          <div><dt>Ø 3 Darts</dt><dd>${p.avg}</dd></div>
          <div><dt>Letzte</dt><dd>${p.last ?? '–'}</dd></div>
          <div><dt>Darts</dt><dd>${p.legDarts}</dd></div>
        </dl>
        <div class="checkout">${p.checkout ? '🎯 ' + p.checkout.join(' · ') : ''}</div>
      </article>`).join('');

    // Aktuelle Aufnahme
    const t = v.turn, cur = v.players[t.player];
    $('#turnPlayer').innerHTML = `<span class="p-dot p${t.player}" style="display:inline-block;margin-right:8px"></span>${esc(cur.name)}`;
    $('#turnTotal').textContent = t.info.bust ? 'Bust' : t.total;
    $$('#dartSlots button').forEach((b, i) => {
      const d = t.darts[i];
      b.textContent = d ? dartLabel(d) : '–';
      b.className = [d ? '' : 'empty', !d && i === t.darts.length && !t.complete ? 'next' : '',
        ui.sel === i ? 'sel' : '', d && d.src === 'cam' ? 'cam' : ''].join(' ');
      b.disabled = !d && i !== t.darts.length;
    });

    const msg = $('#turnMsg');
    msg.className = 'turn-msg';
    if (ui.sel !== null) msg.textContent = `Korrektur: Tippe aufs Board für Dart ${ui.sel + 1} (Esc = abbrechen).`;
    else if (t.info.bust) { msg.textContent = 'Überworfen – diese Aufnahme zählt 0 Punkte.'; msg.classList.add('bust'); }
    else if (t.info.checkout) { msg.textContent = `Game shot! ${cur.name} checkt ${t.total} aus.`; msg.classList.add('win'); }
    else if (t.complete) msg.textContent = Vision.isActive() ? 'Darts ziehen – geht danach automatisch weiter.' : 'Gleich geht’s weiter …';
    else msg.textContent = Vision.isActive() ? 'Die Kamera zählt mit. Falsch erkannt? Dart antippen und korrigieren.' : 'Tippe aufs Board, wo der Dart steckt.';
    $('#btnNext').disabled = !t.complete || v.winner !== null;
    $('#btnMiss').disabled = (t.complete && ui.sel === null) || v.winner !== null;

    // Markierungen auf dem Board
    $('#boardMarks').innerHTML = t.darts.map((d, i) => d.pt
      ? `<circle class="mark" cx="${d.pt[0].toFixed(1)}" cy="${(-d.pt[1]).toFixed(1)}" r="6"/>` +
        `<text class="mark-num" x="${d.pt[0].toFixed(1)}" y="${(-d.pt[1]).toFixed(1)}" text-anchor="middle" dominant-baseline="central">${i + 1}</text>`
      : '').join('');

    Vision.setPhase(v.winner !== null ? 'off' : t.complete ? 'pull' : 'throw');
  }

  // ================= Aktionen =================
  function clearAdvance() { clearTimeout(ui.advanceTimer); ui.advanceTimer = null; }

  function enterDart(d, pt, src) {
    const before = Game.view();
    if (!before || before.winner !== null) return;
    clearAdvance();
    const dart = { ...d, pt: pt || null, src };
    if (ui.sel !== null) {
      Game.replaceDart(ui.sel, dart);
      ui.sel = null;
    } else if (!Game.addDart(dart)) {
      toast('Erst «Weiter»', 900);
      return;
    }
    render();
    const v = Game.view();
    if (v.turn.complete && !before.turn.complete) onTurnComplete(v);
  }

  function onTurnComplete(v) {
    const t = v.turn;
    if (t.info.bust) { speak('Überworfen'); toast('Bust'); }
    else if (t.info.checkout) { speak('Game shot'); }
    else {
      speak(String(t.total));
      if (t.total === 180) toast('180!', 2200);
    }
    // Ohne Kamera nach kurzer Pause automatisch weiter (ausser beim Leg-Gewinn)
    if (!Vision.isActive() && !t.info.checkout) {
      ui.advanceTimer = setTimeout(() => { if (ui.sel === null) next(); }, 1600);
    }
  }

  function next() {
    clearAdvance();
    ui.sel = null;
    const v0 = Game.view();
    const r = Game.next();
    if (!r) return;
    Vision.newTurn();
    render();
    const v = Game.view();
    if (r === 'leg' || r === 'set') {
      const w = v0.players[v0.turn.player].name;
      toast(r === 'set' ? `Set ${w}!` : `Leg ${w}!`, 1800);
    }
    if (r === 'match') showWinner(v);
    else if (r === 'leg' || r === 'set') speak(`${v.players[v.turn.player].name} beginnt`);
  }

  function undo() {
    clearAdvance();
    ui.sel = null;
    if (Game.undo()) { render(); $('#winDialog').open && $('#winDialog').close(); }
  }

  function showWinner(v) {
    const w = v.players[v.winner];
    speak(`Game shot and the match, ${w.name}`);
    $('#winName').textContent = w.name;
    $('#winStats').innerHTML = v.players.map(p =>
      `<div><span>${esc(p.name)}</span><span>${v.cfg.setsToWin > 1 ? p.sets + ' Sets · ' : ''}Ø ${p.avg}${p.hiCo ? ' · High-Finish ' + p.hiCo : ''}${p.n180 ? ' · ' + p.n180 + '×180' : ''}</span></div>`).join('');
    $('#winDialog').showModal();
  }

  $('#btnNext').onclick = next;
  $('#btnMiss').onclick = () => enterDart(makeDart(0, 0), null, 'hand');
  $('#btnUndo').onclick = undo;
  $('#btnNew').onclick = () => {
    if (Game.has() && Game.view().winner === null && !confirm('Laufendes Spiel beenden?')) return;
    Game.clear(); showSetup();
  };
  $('#btnRematch').onclick = () => { $('#winDialog').close(); startMatch(); };
  $('#btnWinNew').onclick = () => { $('#winDialog').close(); Game.clear(); showSetup(); };

  $$('#dartSlots button').forEach(b => b.onclick = () => {
    const i = +b.dataset.i;
    clearAdvance();
    ui.sel = ui.sel === i ? null : i;
    render();
  });

  // Ton
  function updateSoundBtn() { $('#btnSound').textContent = ui.sound ? '🔊' : '🔇'; }
  $('#btnSound').onclick = () => {
    ui.sound = !ui.sound;
    localStorage.setItem('oche.sound', ui.sound ? '1' : '0');
    updateSoundBtn();
  };
  function speak(text) {
    if (!ui.sound || !('speechSynthesis' in window)) return;
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'de-DE'; u.rate = 1.05;
    const voice = speechSynthesis.getVoices().find(v => v.lang.startsWith('de'));
    if (voice) u.voice = voice;
    speechSynthesis.speak(u);
  }
  function toast(text, ms = 1400) {
    const el = $('#toast');
    el.textContent = text;
    el.hidden = false;
    el.style.animation = 'none'; void el.offsetWidth; el.style.animation = '';
    clearTimeout(ui.toastTimer);
    ui.toastTimer = setTimeout(() => { el.hidden = true; }, ms);
  }

  // ================= Handy: Ansicht umschalten =================
  function setTab(tab) {
    $('#game').dataset.tab = tab;
    $$('.tabbar button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
    window.scrollTo(0, 0);
    window.dispatchEvent(new Event('resize')); // Kamera-Overlay neu ausmessen
  }
  $$('.tabbar button').forEach(b => b.onclick = () => setTab(b.dataset.tab));
  setTab('board');

  // ================= Bildschirm bleibt an =================
  let wakeLock = null;
  async function requestWake() {
    try { if ('wakeLock' in navigator && !wakeLock) { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => { wakeLock = null; }); } } catch (e) {}
  }
  function releaseWake() { if (wakeLock) wakeLock.release(); wakeLock = null; }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && !$('#game').hidden) requestWake();
  });

  // Tastatur
  document.addEventListener('keydown', e => {
    if ($('#game').hidden || e.target.matches('input, select, textarea')) return;
    if (e.key === 'Enter') { e.preventDefault(); next(); }
    else if (e.key === 'Backspace' || (e.key === 'z' && (e.metaKey || e.ctrlKey))) { e.preventDefault(); undo(); }
    else if (e.key === 'm' || e.key === 'M') $('#btnMiss').click();
    else if (e.key === 'Escape') { ui.sel = null; render(); }
    else if (['1', '2', '3'].includes(e.key)) $$('#dartSlots button')[+e.key - 1].click();
  });

  // ================= Board (Eingabe per Klick) =================
  const svg = $('#board');
  buildBoardSVG(svg);
  function svgPoint(e) {
    const p = svg.createSVGPoint();
    p.x = e.clientX; p.y = e.clientY;
    const q = p.matrixTransform(svg.getScreenCTM().inverse());
    return [q.x, -q.y]; // y nach oben
  }
  svg.addEventListener('pointermove', e => {
    const [x, y] = svgPoint(e);
    $('#boardHover').setAttribute('d', segmentPathAt(x, y));
    const d = scoreAt(x, y);
    $('#hoverLabel').textContent = d.mult ? `${dartLabel(d)} · ${d.value} Punkte` : 'daneben (Miss)';
  });
  svg.addEventListener('pointerleave', () => {
    $('#boardHover').setAttribute('d', '');
    $('#hoverLabel').textContent = 'Tippe aufs Board, um einen Wurf einzutragen';
  });
  svg.addEventListener('click', e => {
    const [x, y] = svgPoint(e);
    enterDart(scoreAt(x, y), Math.hypot(x, y) <= 170 ? [x, y] : null, 'hand');
  });

  // ================= Kamera =================
  Vision.init({ video: $('#video'), overlay: $('#overlay'), debugCanvas: $('#debugCanvas') });

  Vision.on('dart', res => {
    const v = Game.view();
    if (!v || $('#game').hidden || v.winner !== null || (v.turn.complete && ui.sel === null)) return;
    enterDart(res.dart, res.boardPt, 'cam');
  });
  Vision.on('pull', () => {
    const v = Game.view();
    if (ui.sel !== null || !v || !v.turn.complete) return;
    next();
  });
  Vision.on('status', (text, kind) => {
    const el = $('#camStatus');
    el.textContent = text;
    el.className = 'pill ' + kind;
  });
  Vision.on('calib', (html, done) => {
    const el = $('#calibHint');
    el.hidden = false;
    el.innerHTML = html;
    el.classList.toggle('done', !!done);
    if (done) setTimeout(() => { el.hidden = true; }, 9000);
  });

  async function fillCameras() {
    try {
      const cams = await Vision.listCameras();
      const sel = $('#camSelect');
      const keep = Vision.settings.deviceId;
      sel.innerHTML = '<option value="">Standard-Kamera</option>' +
        cams.map((c, i) => `<option value="${esc(c.deviceId)}">${esc(c.label || 'Kamera ' + (i + 1))}</option>`).join('');
      if (keep && cams.some(c => c.deviceId === keep)) sel.value = keep;
    } catch (e) {}
  }

  async function startCam() {
    const btn = $('#btnCam');
    btn.disabled = true;
    try {
      await Vision.start($('#camSelect').value);
      $('#camEmpty').hidden = true;
      btn.textContent = 'Kamera stoppen';
      btn.classList.remove('primary');
      await fillCameras();
      $('#tabCamDot').hidden = false;
      if (!Vision.isCalibrated()) { setTab('cam'); Vision.startCalibration(); }
      clearAdvance();
      render();
    } catch (e) {
      const msg = e && e.name === 'NotAllowedError' ? 'Kamera-Zugriff wurde nicht erlaubt.'
        : !window.isSecureContext ? 'Kamera geht nur über localhost oder https (siehe README).'
        : 'Kamera konnte nicht gestartet werden.';
      Vision.stop();
      $('#camStatus').textContent = 'Fehler';
      $('#camStatus').className = 'pill warn';
      alert(msg);
    }
    btn.disabled = false;
  }
  function stopCam() {
    Vision.stop();
    $('#camEmpty').hidden = false;
    $('#btnCam').textContent = 'Kamera starten';
    $('#btnCam').classList.add('primary');
    $('#tabCamDot').hidden = true;
    $('#camStatus').textContent = 'aus';
    $('#camStatus').className = 'pill';
    render();
  }
  $('#btnCam').onclick = () => (Vision.isActive() ? stopCam() : startCam());
  $('#camSelect').onchange = () => { if (Vision.isActive()) startCam(); };
  $('#btnCalib').onclick = () => {
    if (!Vision.isActive()) { alert('Starte zuerst die Kamera.'); return; }
    Vision.startCalibration();
  };
  $('#btnReref').onclick = () => Vision.rereference();

  const st = Vision.settings;
  $('#camPos').value = st.camPos;
  $('#sens').value = st.sens;
  $('#debug').checked = st.debug;
  $('#debugCanvas').hidden = !st.debug;
  $('#camPos').onchange = e => { st.camPos = e.target.value; Vision.saveSettings(); };
  $('#sens').oninput = e => { st.sens = +e.target.value; Vision.saveSettings(); };
  $('#debug').onchange = e => { st.debug = e.target.checked; $('#debugCanvas').hidden = !st.debug; Vision.saveSettings(); };

  // ================= Start =================
  updateSoundBtn();
  fillCameras();
  if (Game.load()) {
    showGame();
    const v = Game.view();
    if (v && v.winner !== null) showWinner(v);
  } else showSetup();
})();
