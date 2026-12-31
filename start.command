#!/bin/zsh
# Doppelklick startet Oche lokal (mit Konto-Funktion): Server + Browser
cd "$(dirname "$0")"
(sleep 1; open "http://localhost:8765") &
node dev-server.mjs
