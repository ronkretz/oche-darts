# Oche – Dart Auto-Scoring

X01 (301/501/701) mit Legs und Sets. Die Kamera zählt automatisch, du kannst aber jederzeit von Hand eintragen oder korrigieren.

## Starten
Doppelklick auf `start.command` → der Browser öffnet http://localhost:8765
(Die Kamera funktioniert nur über `localhost` oder `https`, nicht wenn du index.html direkt öffnest.)

## Kamera einrichten
1. Kamera seitlich unter (oder über) dem Board montieren, schräg aufs Board gerichtet, 30–60 cm entfernt. Gutes, gleichmässiges Licht (LED-Ring ist ideal).
2. iPhone als Kamera: Mac und iPhone mit derselben Apple-ID → in der Kamera-Liste erscheint das iPhone (Continuity-Kamera).
3. «Kamera starten» → «Kalibrieren»: der Reihe nach auf den äusseren Rand des Doppelrings in der Mitte von 20, 6, 3 und 11 klicken.
4. Unter «Einstellungen» angeben, wo die Kamera steht (unten/oben/links/rechts).
5. Werfen! Nach 3 Darts die Darts ziehen → geht automatisch zum nächsten Spieler.

## Wenn etwas falsch erkannt wird
- Dart-Feld (1–3) antippen, dann aufs Board tippen → korrigiert.
- «Rückgängig» (⌫) geht beliebig weit zurück.
- «Differenzbild anzeigen» zeigt rot, was die Kamera als Veränderung sieht. Zu viel Rot → Empfindlichkeit runter.

## Dateien
- `public/board.js` – Board-Geometrie, Punkte berechnen, SVG-Board
- `public/game.js` – Regeln: Bust, Double-Out, Legs, Sets, Checkout-Vorschläge
- `public/vision.js` – Kamera: Kalibrierung (Homographie) + Dart-Erkennung (Bildvergleich)
- `public/app.js` – Oberfläche
