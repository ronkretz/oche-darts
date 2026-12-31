// ============================================================
//  caller.js – der Ansager (englisch, wie bei einem Dart-Turnier)
//  Nutzt die Sprachausgabe des Geräts (Web Speech API).
//  Tempo und Tonhöhe werden pro Satzteil angepasst, damit es
//  wie ein Caller klingt: «One hundred and eightyyy!»
// ============================================================

const Caller = (() => {
  const VOICE_KEY = 'oche.voice';
  // Britische Männerstimmen klingen am meisten nach Caller
  const PREFER = ['Daniel', 'Arthur', 'Google UK English Male', 'Microsoft Ryan', 'Microsoft George',
                  'Oliver', 'Malcolm', 'Fred', 'Microsoft Guy', 'Google US English'];
  let enabled = localStorage.getItem('oche.sound') !== '0';
  let voiceURI = localStorage.getItem(VOICE_KEY) || '';
  const ok = 'speechSynthesis' in window;

  // ---------- Zahlen in Worten ----------
  const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve',
                'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
  const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
  function words(n) {
    if (n < 20) return ONES[n];
    if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? '-' + ONES[n % 10] : '');
    const h = Math.floor(n / 100), r = n % 100;
    return ONES[h] + ' hundred' + (r ? ' and ' + words(r) : '');
  }
  const ORD = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth', 'eleventh',
               'twelfth', 'thirteenth', 'fourteenth', 'fifteenth', 'sixteenth', 'seventeenth', 'eighteenth', 'nineteenth', 'twentieth', 'twenty-first'];
  const cap = s => s[0].toUpperCase() + s.slice(1);

  // ---------- Stimmen ----------
  function voices() {
    return ok ? speechSynthesis.getVoices().filter(v => /^en(-|_|$)/i.test(v.lang)) : [];
  }
  function voice() {
    const vs = voices();
    if (!vs.length) return null;
    const chosen = vs.find(v => v.voiceURI === voiceURI);
    if (chosen) return chosen;
    for (const p of PREFER) { const v = vs.find(x => x.name.includes(p)); if (v) return v; }
    return vs.find(v => /en.GB/i.test(v.lang)) || vs[0];
  }

  // parts: [[Text, Tempo, Tonhöhe], …] – werden nacheinander gesprochen
  function say(parts) {
    if (!enabled || !ok) return;
    const v = voice();
    for (const [text, rate = 0.95, pitch = 0.9] of parts) {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = v ? v.lang : 'en-GB';
      if (v) u.voice = v;
      u.rate = rate; u.pitch = pitch; u.volume = 1;
      speechSynthesis.speak(u);
    }
  }
  const stop = () => { if (ok) speechSynthesis.cancel(); };

  // ---------- Ansagen ----------
  function score(n) {
    if (n === 180) return say([['One hundred and', 0.9, 0.95], ['eighty!', 0.45, 0.8]]);
    if (n === 0) return noScore();
    if (n >= 100) return say([[cap(words(n)) + '!', 0.82, 0.92]]);
    say([[cap(words(n)), 0.95, 0.9]]);
  }
  const noScore = () => say([['No score!', 0.85, 0.85]]);
  function gameShot(kind, legNo) {
    const what = kind === 'match' ? 'the match!' : kind === 'set' ? 'the set!' : `the ${ORD[legNo - 1] || ''} leg!`;
    say([['Game shot,', 0.85, 0.95], ['and ' + what, kind === 'match' ? 0.6 : 0.8, 0.85]]);
  }
  const require = (name, n) => say([[`${name}, you require`, 0.95, 0.9], [words(n) + '.', 0.85, 0.85]]);
  const gameOn = name => say([[`${name} to throw first.`, 0.95, 0.9], ['Game on!', 0.75, 0.85]]);
  const phrase = text => say([[text, 0.9, 0.9]]);

  return {
    score, noScore, gameShot, require, gameOn, phrase, stop, voices, words,
    current: () => voice(),
    setVoice: uri => { voiceURI = uri; localStorage.setItem(VOICE_KEY, uri); },
    setEnabled: on => { enabled = on; if (!on) stop(); },
    test: () => { stop(); say([['Game on!', 0.75, 0.85]]); score(180); },
  };
})();
