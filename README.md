# Oche – Dart Auto-Scoring

Online: https://oche-darts.ron-kretz.workers.dev

- **Spielen:** X01 (301/501/701) mit Legs und Sets, Double-Out/-In, Checkout-Vorschläge
- **Training:** Around the Clock, Doppel-Runde, Bob's 27, Checkout-Training, Scoring
- **Fortschritt:** Durchschnitt, Checkout-Quote, 180er, Rekorde, Verlauf als Kurve
- **Konto:** alle Spiele und Trainings auf jedem Gerät (Cloudflare KV)
- **Kamera:** erkennt das Board automatisch (rote/grüne Ringe) und zählt die Darts

## Lokal starten
Doppelklick auf `start.command` (oder `node dev-server.mjs`) → http://localhost:8765
Der lokale Server speichert Konten in `.dev-daten.json` (nicht auf GitHub).

## Dateien
- `worker.js` – Server: Konten (Passwort als PBKDF2-Hash), Daten speichern/zusammenführen
- `public/board.js` – Board-Geometrie, Punkte berechnen, SVG-Board
- `public/game.js` – X01-Regeln, Legs, Sets, Statistik
- `public/training.js` – Trainingsspiele
- `public/store.js` – Speicher + Synchronisierung mit dem Konto
- `public/autocal.js` – automatische Kalibrierung
- `public/vision.js` – Dart-Erkennung per Bildvergleich
- `public/app.js` – Oberfläche
