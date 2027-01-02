// ============================================================
//  app.js – verbindet alles mit der Oberfläche
//  Bereiche: Spielen · Training · Fortschritt · Konto · laufende Session
// ============================================================
(() => {
  const $ = (sel, el = document) => el.querySelector(sel);
  const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const readJSON = k => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } };
  const fmtDate = t => new Date(t).toLocaleDateString('de-CH', { day: '2-digit', month: '2-digit', year: '2-digit' });
  const chevron = '<svg class="chev" viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg>';

  const ui = {
    view: 'play', kind: null, sel: null, advanceTimer: null, toastTimer: null, statMode: 'atc', authMode: 'login',
    sound: localStorage.getItem('oche.sound') !== '0',
  };

  // ================= Hauptbereiche =================
  function showView(name) {
    ui.view = name;
    $$('.view').forEach(v => { v.hidden = v.id !== 'v-' + name; });
    $$('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.view === name));
    if (name === 'play') renderSetup();
    if (name === 'train') renderTrainList();
    if (name === 'stats') renderStats();
    if (name === 'account') renderAccount();
    window.scrollTo(0, 0);
  }
  $$('#tabs button').forEach(b => b.onclick = () => showView(b.dataset.view));

  // ================= Spielen: Einstellungen =================
  const SETUP_KEY = 'oche.setup';
  const setup = Object.assign(
    { players: ['Player 1', 'Gast'], start: 501, out: 'double', in: 'straight', sets: 1, legs: 3 },
    readJSON(SETUP_KEY) || {});
  const saveSetup = () => localStorage.setItem(SETUP_KEY, JSON.stringify(setup));

  function summary(c) {
    const legs = c.legs === 1 ? '1 Leg' : `${c.legs} Legs`;
    return c.sets > 1 ? `First to ${c.sets} Sets à ${legs}` : `First to ${legs}`;
  }

  function renderSetup() {
    const me = Store.auth();
    if (me && (!setup.players[0] || setup.players[0] === 'Du' || setup.players[0] === 'Spieler 1' || setup.players[0] === 'Player 1')) setup.players[0] = me.display;
    const list = $('#playerList');
    list.innerHTML = '';
    setup.players.forEach((name, i) => {
      const row = document.createElement('div');
      row.className = 'player-row';
      row.innerHTML = `<span class="dot p${i}"></span><input type="text" maxlength="16" aria-label="Name Spieler ${i + 1}">` +
        (i === 0 ? '<span class="chip" title="Deine Statistik wird gespeichert">Du</span>' : '') +
        (setup.players.length > 1 && i > 0 ? '<button class="rm" aria-label="Entfernen">✕</button>' : '');
      const inp = $('input', row);
      inp.value = name;
      inp.oninput = () => { setup.players[i] = inp.value; saveSetup(); };
      const rm = $('.rm', row);
      if (rm) rm.onclick = () => { setup.players.splice(i, 1); saveSetup(); renderSetup(); };
      list.appendChild(row);
    });
    $('#addPlayer').hidden = setup.players.length >= 4;
    $$('#v-play .seg').forEach(seg => $$('button', seg).forEach(b =>
      b.classList.toggle('on', String(setup[seg.dataset.name]) === b.dataset.v)));
    $$('#v-play .stepper').forEach(st => { $('output', st).textContent = setup[st.dataset.name]; });
    $('#setupSummary').textContent = `${setup.start} ${setup.out === 'double' ? 'Double-Out' : 'Single-Out'} · ${summary(setup)}`;

    const running = Game.has() && Game.view().winner === null;
    $('#resumeMatch').hidden = !running;
    if (running) {
      const v = Game.view();
      $('#resumeMatchText').textContent = v.players.map(p => `${p.name} ${p.rem}`).join(' · ');
    }
  }
  $('#addPlayer').onclick = () => { setup.players.push(`Gast ${setup.players.length}`); saveSetup(); renderSetup(); };
  $$('#v-play .seg').forEach(seg => $$('button', seg).forEach(b => b.onclick = () => {
    const v = b.dataset.v;
    setup[seg.dataset.name] = isNaN(+v) ? v : +v;
    saveSetup(); renderSetup();
  }));
  $$('#v-play .stepper').forEach(st => $$('button', st).forEach(b => b.onclick = () => {
    const k = st.dataset.name;
    setup[k] = Math.min(+st.dataset.max, Math.max(+st.dataset.min, setup[k] + +b.dataset.d));
    saveSetup(); renderSetup();
  }));

  function startMatch() {
    if (Game.has() && Game.view().winner === null && !confirm('Das laufende Spiel wird beendet. Neues Spiel starten?')) return;
    const names = setup.players.map((n, i) => n.trim() || (i ? `Gast ${i}` : 'Player 1'));
    Game.newMatch({
      players: names, start: setup.start,
      doubleOut: setup.out === 'double', doubleIn: setup.in === 'double',
      setsToWin: setup.sets, legsToWin: setup.legs,
    });
    openSession('x01');
    Caller.gameOn(names[0]);
  }
  $('#btnStart').onclick = startMatch;
  $('#btnResumeMatch').onclick = () => openSession('x01');

  // ================= Training: Liste =================
  function bestOf(mode, excludeId) {
    const info = Training.MODES[mode];
    const vals = Store.records().filter(r => r.type === 'training' && r.mode === mode && r.id !== excludeId).map(r => r.value);
    if (!vals.length) return null;
    return info.better === 'low' ? Math.min(...vals) : Math.max(...vals);
  }
  const fmtVal = (mode, v) => mode === 'doubles' ? v + '%' : String(v);

  function renderTrainList() {
    let lastGroup = '';
    $('#trainList').innerHTML = Object.entries(Training.MODES).map(([key, m]) => {
      const best = bestOf(key);
      const head = m.group !== lastGroup ? `<h2 class="group-title">${esc(lastGroup = m.group)}</h2>` : '';
      return head + `<button class="list-item" data-mode="${key}">
        <div class="li-main"><b>${esc(m.name)}</b><span class="li-desc">${esc(m.desc)}</span></div>
        <div class="li-best">${best !== null ? `<b>${fmtVal(key, best)}</b><span>Rekord${m.unit !== '%' ? ' · ' + m.unit : ''}</span>` : '<span>neu</span>'}</div>
        ${chevron}</button>`;
    }).join('');
    $$('#trainList .list-item').forEach(b => b.onclick = () => startTraining(b.dataset.mode));
    const v = Training.view();
    const running = v && !v.done;
    $('#resumeTrain').hidden = !running;
    if (running) $('#resumeTrainText').textContent = v.info.name;
  }
  function startTraining(mode) {
    const v = Training.view();
    if (v && !v.done && !confirm(`Das laufende Training (${v.info.name}) wird beendet. Neu starten?`)) return;
    Training.start(mode);
    openSession('train');
  }
  $('#btnResumeTrain').onclick = () => openSession('train');

  // ================= Fortschritt =================
  function lineChart(vals, fmt = v => v) {
    if (!vals.length) return '';
    const w = 600, h = 190, L = 38, R = 12, T = 12, B = 20;
    let min = Math.min(...vals), max = Math.max(...vals);
    if (min === max) { min -= 1; max += 1; }
    const pad = (max - min) * 0.12;
    min -= pad; max += pad;
    const x = i => vals.length === 1 ? (L + w - R) / 2 : L + i * (w - L - R) / (vals.length - 1);
    const y = v => T + (1 - (v - min) / (max - min)) * (h - T - B);
    let g = '';
    for (let k = 0; k <= 3; k++) {
      const v = min + (max - min) * k / 3;
      g += `<line class="grid" x1="${L}" x2="${w - R}" y1="${y(v)}" y2="${y(v)}"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${fmt(Math.round(v))}</text>`;
    }
    const pts = vals.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`);
    const area = `M${x(0)},${h - B} L${pts.join(' L')} L${x(vals.length - 1)},${h - B} Z`;
    const dots = vals.length <= 40 ? vals.map((v, i) => `<circle class="pt" cx="${x(i)}" cy="${y(v)}" r="3.5"/>`).join('') : '';
    return `<svg class="chart" viewBox="0 0 ${w} ${h}" role="img" aria-label="Verlauf">${g}<path class="area" d="${area}"/><polyline class="line" points="${pts.join(' ')}"/>${dots}</svg>`;
  }

  function renderStats() {
    const recs = Store.records();
    const body = $('#statsBody');
    if (!recs.length) {
      body.innerHTML = `<div class="card empty">Noch keine Daten.<br>Spiel ein Match oder mach ein Training – danach siehst du hier deinen Fortschritt.</div>`;
      return;
    }
    const matches = recs.filter(r => r.type === 'match').map(r => {
      const me = r.me ?? 0, p = r.players[me];
      return { ...p, date: r.date, mode: r.mode, won: r.winner === me, solo: r.players.length === 1,
               opp: r.players.filter((_, i) => i !== me).map(o => o.name) };
    }).filter(m => m.darts > 0);
    const sum = (arr, k) => arr.reduce((a, m) => a + (m[k] || 0), 0);
    const last10 = matches.slice(-10);
    const avg10 = sum(last10, 'darts') ? (sum(last10, 'pts') / sum(last10, 'darts') * 3).toFixed(1) : '–';
    const best = matches.length ? Math.max(...matches.map(m => m.avg)).toFixed(1) : '–';
    const versus = matches.filter(m => !m.solo);
    const coAtt = sum(matches, 'coAtt'), coHit = sum(matches, 'coHit');
    const hiCo = matches.length ? Math.max(0, ...matches.map(m => m.hiCo)) : 0;

    let html = `<div class="kpis">
      <div class="kpi"><span>Ø letzte 10</span><b>${avg10}</b></div>
      <div class="kpi"><span>Bester Ø</span><b>${best}</b></div>
      <div class="kpi"><span>Spiele</span><b>${matches.length}</b>${versus.length ? `<small>${versus.filter(m => m.won).length} Siege</small>` : ''}</div>
      <div class="kpi"><span>Checkout-Quote</span><b>${coAtt ? Math.round(coHit / coAtt * 100) + '%' : '–'}</b></div>
      <div class="kpi"><span>180er</span><b>${sum(matches, 'n180')}</b></div>
      <div class="kpi"><span>Höchstes Finish</span><b>${hiCo || '–'}</b></div>
    </div>`;

    if (matches.length) {
      html += `<h2>Durchschnitt pro Spiel</h2><div class="card">${lineChart(matches.slice(-30).map(m => +m.avg.toFixed(1)))}
        <p class="muted small" style="margin:8px 0 0">${matches.length === 1 ? 'Dein erstes Spiel – ab dem zweiten siehst du eine Kurve' : `Die letzten ${Math.min(30, matches.length)} Spiele`}</p></div>`;
    }

    // Training
    const modes = Object.keys(Training.MODES);
    const tr = recs.filter(r => r.type === 'training');
    if (tr.length) {
      if (!tr.some(r => r.mode === ui.statMode)) ui.statMode = tr[tr.length - 1].mode;
      const m = Training.MODES[ui.statMode];
      const mine = tr.filter(r => r.mode === ui.statMode);
      const b = bestOf(ui.statMode);
      html += `<h2>Training</h2><div class="chips" id="statModes">${modes.filter(k => tr.some(r => r.mode === k))
        .map(k => `<button data-mode="${k}" class="${k === ui.statMode ? 'on' : ''}">${esc(Training.MODES[k].name)}</button>`).join('')}</div>
        <div class="card">
          <div class="kpis" style="margin-bottom:10px">
            <div class="kpi" style="background:var(--s2)"><span>Rekord</span><b>${fmtVal(ui.statMode, b)}</b></div>
            <div class="kpi" style="background:var(--s2)"><span>Zuletzt</span><b>${fmtVal(ui.statMode, mine[mine.length - 1].value)}</b></div>
            <div class="kpi" style="background:var(--s2)"><span>Anzahl</span><b>${mine.length}</b></div>
          </div>
          ${lineChart(mine.slice(-30).map(r => r.value), v => ui.statMode === 'doubles' ? v + '%' : v)}
          <p class="muted small" style="margin:8px 0 0">${m.better === 'low' ? 'Weniger ist besser' : 'Mehr ist besser'} · ${esc(m.unit)}</p>
        </div>`;
    }

    // Verlauf
    html += `<h2>Verlauf</h2><div class="card history">${recs.slice(-15).reverse().map(r => {
      if (r.type === 'match') {
        const me = r.me ?? 0, p = r.players[me];
        const opp = r.players.filter((_, i) => i !== me).map(o => o.name).join(', ');
        const res = r.players.length > 1 ? (r.winner === me ? '<span class="win">Sieg</span>' : 'Niederlage') : 'Solo';
        return `<div class="h-row"><span>${esc(r.mode)}${opp ? ' gegen ' + esc(opp) : ''} · ${res}</span><span>Ø ${p.avg.toFixed(1)} · ${fmtDate(r.date)}</span></div>`;
      }
      const m = Training.MODES[r.mode];
      return `<div class="h-row"><span>${esc(m ? m.name : r.mode)}</span><span>${esc(r.text)} · ${fmtDate(r.date)}</span></div>`;
    }).join('')}</div>`;

    body.innerHTML = html;
    $$('#statModes button').forEach(b => b.onclick = () => { ui.statMode = b.dataset.mode; renderStats(); });
  }

  // ================= Konto =================
  function syncText() {
    const s = Store.syncState();
    if (s.status === 'busy') return 'Wird gespeichert …';
    if (s.status === 'error') return 'Nicht gespeichert: ' + s.error;
    if (s.last) {
      const min = Math.round((Date.now() - s.last) / 60000);
      return 'Alles gespeichert · ' + (min < 1 ? 'gerade eben' : min < 60 ? `vor ${min} Min.` : fmtDate(s.last));
    }
    return 'Noch nicht synchronisiert';
  }

  function renderAccount() {
    const me = Store.auth();
    const body = $('#accountBody');
    if (me) {
      const n = Store.records().length;
      body.innerHTML = `<div class="card">
        <div class="profile"><div class="avatar">${esc(me.display[0].toUpperCase())}</div>
          <div><b>${esc(me.display)}</b><div class="muted small" id="syncText">${esc(syncText())}</div></div></div>
        <p class="muted small" style="margin:0 0 14px">${n} gespeicherte Spiele und Trainings – auf jedem Gerät, auf dem du angemeldet bist.</p>
        <div class="row2 tight"><button id="btnSync" class="btn">Jetzt speichern</button><button id="btnLogout" class="btn danger">Abmelden</button></div>
      </div>`;
      $('#btnSync').onclick = () => Store.syncNow();
      $('#btnLogout').onclick = async () => {
        if (!confirm('Abmelden? Deine Daten bleiben in deinem Konto gespeichert.')) return;
        await Store.logout();
        renderAccount();
      };
      return;
    }
    const reg = ui.authMode === 'register';
    body.innerHTML = `<div class="card">
      <div class="seg" id="authSeg"><button data-m="login" class="${reg ? '' : 'on'}">Anmelden</button><button data-m="register" class="${reg ? 'on' : ''}">Konto erstellen</button></div>
      <form id="authForm" style="margin-top:18px" novalidate>
        <div class="field"><label class="label" for="authName">Name</label>
          <input type="text" id="authName" autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="20"></div>
        <div class="field"><label class="label" for="authPw">Passwort${reg ? ' (mind. 6 Zeichen)' : ''}</label>
          <input type="password" id="authPw" autocomplete="${reg ? 'new-password' : 'current-password'}"></div>
        <p class="form-error" id="authErr"></p>
        <button class="btn primary block lg" id="authBtn">${reg ? 'Konto erstellen' : 'Anmelden'}</button>
      </form>
    </div>
    <p class="muted small" style="margin-top:14px">Ohne Konto speichert Oche alles nur auf diesem Gerät. Mit Konto sind deine Spiele und Trainings auf jedem Gerät da.${Store.records().length ? ' Was du schon gespielt hast, wird ins Konto übernommen.' : ''}</p>`;
    $$('#authSeg button').forEach(b => b.onclick = () => { ui.authMode = b.dataset.m; renderAccount(); });
    $('#authForm').onsubmit = async e => {
      e.preventDefault();
      const name = $('#authName').value.trim(), pw = $('#authPw').value;
      const err = $('#authErr'), btn = $('#authBtn');
      if (!name || !pw) { err.textContent = 'Bitte Name und Passwort eingeben.'; return; }
      btn.disabled = true; err.textContent = '';
      try {
        if (reg) await Store.register(name, pw); else await Store.login(name, pw);
        toast(reg ? 'Willkommen!' : 'Angemeldet', 1200);
        renderAccount();
      } catch (ex) {
        err.textContent = ex.message;
      }
      btn.disabled = false;
    };
  }

  Store.on(() => {
    if (ui.view === 'account' && !ui.kind) {
      const t = $('#syncText');
      if (t) t.textContent = syncText(); else renderAccount();
    }
    if (ui.view === 'stats' && !ui.kind) renderStats();
  });

  // Einstellungen
  $('#optSound').checked = ui.sound;
  $('#optSound').onchange = e => setSound(e.target.checked);
  $('#btnResetCal').onclick = () => { Vision.resetCalibration(); toast('Zurückgesetzt', 900); };

  // ================= Session (Spiel oder Training läuft) =================
  const S = {
    view: () => ui.kind === 'x01' ? Game.view() : Training.view(),
    add: d => ui.kind === 'x01' ? Game.addDart(d) : Training.addDart(d),
    replace: (i, d) => ui.kind === 'x01' ? Game.replaceDart(i, d) : Training.replaceDart(i, d),
    undo: () => ui.kind === 'x01' ? Game.undo() : Training.undo(),
    state(v) {
      if (ui.kind === 'x01') return { darts: v.turn.darts, complete: v.turn.complete, finished: v.winner !== null };
      return { darts: v.darts, complete: v.visitComplete, finished: v.done };
    },
  };

  function openSession(kind) {
    ui.kind = kind;
    ui.sel = null;
    $('#v-session').hidden = false;
    document.body.style.overflow = 'hidden';
    setTab('board');
    Vision.newTurn();
    requestWake();
    renderSession();
  }
  function closeSession() {
    clearAdvance();
    if (Vision.isActive()) stopCam();
    Vision.setPhase('off');
    ui.kind = null;
    ui.sel = null;
    $('#v-session').hidden = true;
    document.body.style.overflow = '';
    releaseWake();
    showView(ui.view);
  }
  $('#sClose').onclick = closeSession;

  function renderSession() {
    const v = S.view();
    if (!v) return;
    const st = S.state(v);
    if (ui.kind === 'x01') renderX01(v); else renderTraining(v);

    $$('#dartSlots button').forEach((b, i) => {
      const d = st.darts[i];
      b.textContent = d ? dartLabel(d) : '–';
      b.className = [d ? '' : 'empty', !d && i === st.darts.length && !st.complete ? 'next' : '',
        ui.sel === i ? 'sel' : '', d && d.src === 'cam' ? 'cam' : ''].join(' ');
      b.disabled = !d && i !== st.darts.length;
    });
    $('#btnNext').disabled = !st.complete || st.finished;
    $('#btnMiss').disabled = st.finished || (st.complete && ui.sel === null);
    $('#btnUndo').disabled = !v.canUndo;
    if (ui.sel !== null) {
      const m = $('#turnMsg');
      m.className = 'turn-msg warn';
      m.textContent = `Dart ${ui.sel + 1} korrigieren: tippe aufs Board (Esc = abbrechen)`;
    }
    $('#boardMarks').innerHTML = st.darts.map((d, i) => d.pt
      ? `<circle class="mark" cx="${d.pt[0].toFixed(1)}" cy="${(-d.pt[1]).toFixed(1)}" r="6"/>` +
        `<text class="mark-num" x="${d.pt[0].toFixed(1)}" y="${(-d.pt[1]).toFixed(1)}" text-anchor="middle" dominant-baseline="central">${i + 1}</text>`
      : '').join('');
    $('#boardTarget').setAttribute('d', ui.kind === 'train' && !st.finished ? targetPath(v.hl) : '');
    Vision.setPhase(st.finished ? 'off' : st.complete ? 'pull' : 'throw');
  }

  function renderX01(v) {
    const c = v.cfg;
    $('#sTitle').textContent = `${c.start} ${c.doubleOut ? 'Double-Out' : 'Single-Out'}`;
    $('#sSub').textContent = `${summary({ sets: c.setsToWin, legs: c.legsToWin })} · Leg ${v.legNo}`;
    $('#scoreArea').innerHTML = `<div class="scores" data-count="${v.players.length}">${v.players.map((p, i) => `
      <div class="pc ${i === v.turn.player && v.winner === null ? 'active' : ''}" style="--pc: var(--p${i})">
        <div class="pc-name"><span class="dot p${i}"></span>${esc(p.name)}
          <span class="lg">${c.setsToWin > 1 ? `S ${p.sets} · ` : ''}L ${p.legs}</span></div>
        <div class="pc-rem">${p.rem}</div>
        <div class="pc-meta">Ø ${p.avg} · Letzte ${p.last ?? '–'}</div>
        <div class="pc-co">${p.checkout ? p.checkout.join(' · ') : ''}</div>
      </div>`).join('')}</div>`;
    const t = v.turn, cur = v.players[t.player];
    $('#turnPlayer').innerHTML = `<span class="dot p${t.player}"></span>${esc(cur.name)}`;
    $('#turnTotal').textContent = t.info.bust ? 'Bust' : t.total;
    const msg = $('#turnMsg');
    msg.className = 'turn-msg info';
    if (t.info.bust) { msg.textContent = 'Überworfen – 0 Punkte'; msg.classList.replace('info', 'bad'); }
    else if (t.info.checkout) { msg.textContent = `Game shot! ${cur.name} checkt ${t.total} aus.`; msg.classList.replace('info', 'good'); }
    else if (t.complete) msg.textContent = Vision.isActive() ? 'Darts ziehen – geht dann automatisch weiter' : 'Gleich geht’s weiter …';
    else msg.textContent = Vision.isActive() ? 'Kamera zählt mit. Falsch? Dart antippen und korrigieren.' : 'Tippe aufs Board, wo der Dart steckt.';
  }

  function renderTraining(v) {
    $('#sTitle').textContent = v.info.name;
    $('#sSub').textContent = 'Training';
    const [a, b] = v.progress;
    $('#scoreArea').innerHTML = `<div class="card target">
      <div class="target-note">${esc(v.bigNote)}</div>
      <div class="target-big">${esc(v.big)}</div>
      <div class="target-hint">${esc(v.hint || '')}</div>
      <div class="progress"><i style="width:${Math.round(a / b * 100)}%"></i></div>
      <div class="chips-row">${v.chips.map(([k, val]) => `<span>${esc(k)}<b>${esc(val)}</b></span>`).join('')}</div>
    </div>`;
    $('#turnPlayer').textContent = 'Aufnahme';
    $('#turnTotal').textContent = v.visitText;
    const msg = $('#turnMsg');
    msg.className = 'turn-msg info';
    if (v.done) { msg.textContent = 'Geschafft!'; msg.classList.replace('info', 'good'); }
    else if (v.visitComplete) msg.textContent = Vision.isActive() ? 'Darts ziehen – geht dann automatisch weiter' : 'Gleich geht’s weiter …';
    else msg.textContent = v.info.desc;
  }

  // ---------- Würfe eintragen ----------
  function clearAdvance() { clearTimeout(ui.advanceTimer); ui.advanceTimer = null; }

  function enterDart(d, pt, src) {
    const before = S.view();
    if (!before || S.state(before).finished) return;
    clearAdvance();
    const dart = { ...d, pt: pt || null, src };
    if (ui.sel !== null) { S.replace(ui.sel, dart); ui.sel = null; }
    else if (!S.add(dart)) { toast('Erst «Weiter»', 900); return; }
    renderSession();
    const v = S.view(), st = S.state(v);
    if (ui.kind === 'train' && st.finished) { finishTraining(); return; }
    if (st.complete && !S.state(before).complete) onVisitComplete(v);
  }

  function onVisitComplete(v) {
    let wait = true;
    if (ui.kind === 'x01') {
      const t = v.turn;
      if (t.info.bust) { Caller.noScore(); toast('Bust'); }
      else if (t.info.checkout) { Caller.gameShot(shotKind(v), v.legNo); wait = false; }
      else { Caller.score(t.total); if (t.total === 180) toast('180!', 2200); }
    } else if (['scoring', 't180', 'highscore'].includes(v.mode)) {
      Caller.score(+v.visitText);
      if (+v.visitText === 180) toast('180!', 2200);
    } else if (['checkout', 'c121'].includes(v.mode) && v.visitText === 'Check!') { Caller.phrase('Check out!'); toast('Check!', 1000); }
    if (wait && !Vision.isActive()) {
      ui.advanceTimer = setTimeout(() => { if (ui.sel === null) next(); }, 1400);
    }
  }

  // Was gewinnt dieser Checkout: das Leg, das Set oder das ganze Match?
  function shotKind(v) {
    const p = v.players[v.turn.player], c = v.cfg;
    if (p.legs + 1 < c.legsToWin) return 'leg';
    return p.sets + 1 < c.setsToWin ? 'set' : 'match';
  }

  function next() {
    clearAdvance();
    ui.sel = null;
    if (ui.kind === 'x01') {
      const v0 = Game.view();
      const r = Game.next();
      if (!r) return;
      Vision.newTurn();
      renderSession();
      const v = Game.view();
      if (r === 'leg' || r === 'set') {
        toast(`${r === 'set' ? 'Set' : 'Leg'} ${v0.players[v0.turn.player].name}`, 1800);
        Caller.gameOn(v.players[v.turn.player].name);
      } else if (r === 'turn' && v.cfg.doubleOut) {
        const p = v.players[v.turn.player];
        if (p.checkout) Caller.require(p.name, p.rem);   // «Ron, you require 32»
      }
      if (r === 'match') finishMatch();
    } else {
      if (!Training.next()) return;
      Vision.newTurn();
      renderSession();
    }
  }

  function undo() {
    clearAdvance();
    ui.sel = null;
    if (S.undo()) {
      renderSession();
      if ($('#resultDialog').open) $('#resultDialog').close();
    }
  }

  // ---------- Ende: speichern + Ergebnis zeigen ----------
  function finishMatch() {
    const rec = Game.record();
    Store.addRecord(rec);
    const v = Game.view(), w = v.players[v.winner];
    $('#resKicker').textContent = 'Game shot and the match';
    $('#resTitle').textContent = w.name;
    $('#resBody').innerHTML = rec.players.map((p, i) =>
      `<div class="h-row"><span><span class="dot p${i}"></span> ${esc(p.name)}</span><span>Ø ${p.avg.toFixed(1)}${p.hiCo ? ' · Finish ' + p.hiCo : ''}${p.n180 ? ' · ' + p.n180 + '×180' : ''}</span></div>`).join('');
    ui.again = () => { Game.clear(); startMatch(); };
    ui.done = () => { Game.clear(); closeSession(); showView('stats'); };
    $('#resultDialog').showModal();
  }

  function finishTraining() {
    const rec = Training.record();
    const v = Training.view();
    const prev = bestOf(rec.mode, rec.id);
    const better = prev === null ? false : v.info.better === 'low' ? rec.value < prev : rec.value > prev;
    Store.addRecord(rec);
    Caller.phrase(better ? 'New personal best!' : 'Well done!');
    $('#resKicker').textContent = v.info.name;
    $('#resTitle').textContent = v.result.text;
    $('#resBody').innerHTML = (better ? '<p class="new-best">Neuer Rekord!</p>' : '') +
      `<div class="h-row"><span>Bisheriger Rekord</span><span>${prev === null ? '–' : fmtVal(rec.mode, prev)}</span></div>` +
      `<div class="h-row"><span>Darts geworfen</span><span>${rec.darts}</span></div>`;
    const mode = rec.mode;
    ui.again = () => { Training.start(mode); openSession('train'); };
    ui.done = () => { Training.clear(); closeSession(); showView('train'); };
    $('#resultDialog').showModal();
  }
  $('#resAgain').onclick = () => { $('#resultDialog').close(); ui.again && ui.again(); };
  $('#resDone').onclick = () => { $('#resultDialog').close(); ui.done && ui.done(); };

  $('#btnNext').onclick = next;
  $('#btnMiss').onclick = () => enterDart(makeDart(0, 0), null, 'hand');
  $('#btnUndo').onclick = undo;
  $$('#dartSlots button').forEach(b => b.onclick = () => {
    const i = +b.dataset.i;
    clearAdvance();
    ui.sel = ui.sel === i ? null : i;
    renderSession();
  });

  // Tastatur (am Computer)
  document.addEventListener('keydown', e => {
    if (!ui.kind || e.target.matches('input, select, textarea') || $('#resultDialog').open) return;
    if (e.key === 'Enter') { e.preventDefault(); next(); }
    else if (e.key === 'Backspace' || (e.key === 'z' && (e.metaKey || e.ctrlKey))) { e.preventDefault(); undo(); }
    else if (e.key === 'm' || e.key === 'M') $('#btnMiss').click();
    else if (e.key === 'Escape') { ui.sel = null; renderSession(); }
    else if (['1', '2', '3'].includes(e.key)) $$('#dartSlots button')[+e.key - 1].click();
  });

  // ---------- Board antippen ----------
  const svg = $('#board');
  buildBoardSVG(svg);
  function svgPoint(e) {
    const p = svg.createSVGPoint();
    p.x = e.clientX; p.y = e.clientY;
    const q = p.matrixTransform(svg.getScreenCTM().inverse());
    return [q.x, -q.y];
  }
  svg.addEventListener('pointermove', e => {
    if (e.pointerType !== 'mouse') return;
    const [x, y] = svgPoint(e);
    $('#boardHover').setAttribute('d', segmentPathAt(x, y));
    const d = scoreAt(x, y);
    $('#hoverLabel').textContent = d.mult ? `${dartLabel(d)} · ${d.value} Punkte` : 'daneben';
  });
  svg.addEventListener('pointerleave', () => {
    $('#boardHover').setAttribute('d', '');
    $('#hoverLabel').textContent = 'Tippe aufs Board, wo der Dart steckt';
  });
  svg.addEventListener('click', e => {
    const [x, y] = svgPoint(e);
    enterDart(scoreAt(x, y), Math.hypot(x, y) <= 170 ? [x, y] : null, 'hand');
  });

  // ---------- Handy: Board / Kamera umschalten ----------
  function setTab(tab) {
    $('#v-session').dataset.tab = tab;
    $$('.s-tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
    window.dispatchEvent(new Event('resize'));
  }
  $$('.s-tabs button').forEach(b => b.onclick = () => setTab(b.dataset.tab));

  // ================= Kamera =================
  Vision.init({ video: $('#video'), overlay: $('#overlay'), debugCanvas: $('#debugCanvas') });
  Vision.on('dart', res => {
    if (!ui.kind) return;
    const v = S.view(), st = S.state(v);
    if (st.finished || (st.complete && ui.sel === null)) return;
    enterDart(res.dart, res.boardPt, 'cam');
  });
  Vision.on('pull', () => {
    if (!ui.kind || ui.sel !== null) return;
    const st = S.state(S.view());
    if (st.complete && !st.finished) next();
  });
  Vision.on('status', (text, kind) => {
    const el = $('#camStatus');
    el.textContent = text;
    el.className = 'pill ' + kind;
  });
  function calibHint(html, kind) {
    const el = $('#calibHint');
    el.hidden = !html;
    el.innerHTML = html || '';
    el.className = 'calib-hint ' + (kind || '');
    clearTimeout(ui.hintTimer);
    if (kind === 'done') ui.hintTimer = setTimeout(() => { el.hidden = true; }, 8000);
  }
  Vision.on('calib', (html, done) => calibHint(html, done ? 'done' : ''));

  async function autoCalibrate(tries = 3) {
    calibHint('Suche das Board …');
    for (let i = 0; i < tries; i++) {
      await new Promise(r => setTimeout(r, i ? 700 : 300));
      const res = Vision.autoCalibrate();
      if (res.ok) {
        calibHint(`Board gefunden ✓ (Genauigkeit ${res.rms.toFixed(1)} mm). Passt das grüne Raster? Sonst rote Punkte verschieben.`, 'done');
        return true;
      }
      if (i === tries - 1) calibHint(`${esc(res.error)}<br>Tippe auf «Von Hand», um selbst zu kalibrieren.`, 'bad');
    }
    return false;
  }

  async function fillCameras() {
    try {
      const cams = await Vision.listCameras();
      const sel = $('#camSelect'), keep = Vision.settings.deviceId;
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
      $('#tabCamDot').hidden = false;
      await fillCameras();
      clearAdvance();
      renderSession();
      if (!Vision.isCalibrated()) { setTab('cam'); await new Promise(r => setTimeout(r, 900)); await autoCalibrate(); }
    } catch (e) {
      Vision.stop();
      const msg = e && e.name === 'NotAllowedError' ? 'Kamera-Zugriff wurde nicht erlaubt. In den Browser-Einstellungen freigeben.'
        : !window.isSecureContext ? 'Die Kamera geht nur über https oder localhost.' : 'Kamera konnte nicht gestartet werden.';
      calibHint(msg, 'bad');
      $('#camStatus').textContent = 'Fehler';
      $('#camStatus').className = 'pill warn';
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
    calibHint('');
    if (ui.kind) renderSession();
  }
  $('#btnCam').onclick = () => (Vision.isActive() ? stopCam() : startCam());
  $('#camSelect').onchange = () => { if (Vision.isActive()) startCam(); };
  $('#btnAutoCal').onclick = () => { if (!Vision.isActive()) calibHint('Starte zuerst die Kamera.', 'bad'); else autoCalibrate(); };
  $('#btnCalib').onclick = () => { if (!Vision.isActive()) calibHint('Starte zuerst die Kamera.', 'bad'); else Vision.startCalibration(); };
  $('#btnReref').onclick = () => Vision.rereference();

  const vs = Vision.settings;
  $('#camPos').value = vs.camPos;
  $('#sens').value = vs.sens;
  $('#debug').checked = vs.debug;
  $('#debugCanvas').hidden = !vs.debug;
  $('#camPos').onchange = e => { vs.camPos = e.target.value; Vision.saveSettings(); };
  $('#sens').oninput = e => { vs.sens = +e.target.value; Vision.saveSettings(); };
  $('#debug').onchange = e => { vs.debug = e.target.checked; $('#debugCanvas').hidden = !vs.debug; Vision.saveSettings(); };

  // ================= Ton, Hinweise, Bildschirm =================
  const ICON_ON = '<svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9H4zM16 9a4 4 0 010 6M18.5 6.5a8 8 0 010 11"/></svg>';
  const ICON_OFF = '<svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9H4zM17 9l5 6M22 9l-5 6"/></svg>';
  function setSound(on) {
    ui.sound = on;
    localStorage.setItem('oche.sound', on ? '1' : '0');
    $('#btnSound').innerHTML = on ? ICON_ON : ICON_OFF;
    $('#optSound').checked = on;
    Caller.setEnabled(on);
  }
  $('#btnSound').onclick = () => setSound(!ui.sound);
  setSound(ui.sound);

  // iPhone: Sprache erst nach dem ersten Antippen erlaubt -> einmal leise "freischalten"
  document.addEventListener('pointerdown', function unlock() {
    document.removeEventListener('pointerdown', unlock);
    if ('speechSynthesis' in window) { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; speechSynthesis.speak(u); }
  });

  // Stimme wählen (Konto → Einstellungen)
  function fillVoices() {
    const sel = $('#optVoice'), vs = Caller.voices(), cur = Caller.current();
    if (!vs.length) { sel.innerHTML = '<option>Keine englische Stimme gefunden</option>'; sel.disabled = true; return; }
    sel.disabled = false;
    sel.innerHTML = vs.map(v => `<option value="${esc(v.voiceURI)}">${esc(v.name)} (${esc(v.lang)})</option>`).join('');
    if (cur) sel.value = cur.voiceURI;
  }
  $('#optVoice').onchange = e => { Caller.setVoice(e.target.value); Caller.test(); };
  $('#btnVoiceTest').onclick = () => Caller.test();
  if ('speechSynthesis' in window) speechSynthesis.addEventListener('voiceschanged', fillVoices);
  fillVoices();

  function toast(text, ms = 1400) {
    const el = $('#toast');
    el.textContent = text;
    el.hidden = false;
    el.style.animation = 'none'; void el.offsetWidth; el.style.animation = '';
    clearTimeout(ui.toastTimer);
    ui.toastTimer = setTimeout(() => { el.hidden = true; }, ms);
  }

  let wakeLock = null;
  async function requestWake() {
    try { if ('wakeLock' in navigator && !wakeLock) { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => { wakeLock = null; }); } } catch (e) {}
  }
  function releaseWake() { if (wakeLock) wakeLock.release(); wakeLock = null; }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && ui.kind) requestWake(); });

  // ================= Start =================
  fillCameras();
  Game.load();
  Training.load();
  showView('play');
  Store.syncNow();
})();
