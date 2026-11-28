#!/bin/bash
# Lanceur de Tableau.app (copié dans Tableau.app/Contents/MacOS/Tableau par make-app.sh).
# Démarre le petit serveur local si besoin, puis ouvre l'application dans sa propre fenêtre.

APP_DIR="$(cd "$(dirname "$0")/../.." && pwd)"
PROJECT="$(cd "$APP_DIR/.." && pwd)"
# Si l'app a été déplacée hors du projet, on utilise l'emplacement d'origine
[ -f "$PROJECT/scripts/serve.mjs" ] || PROJECT="__PROJECT__"

PORT=5199
URL="http://localhost:$PORT"
LOG="$HOME/Library/Logs/Tableau.log"

alert() {
  osascript -e "display alert \"Tableau\" message \"$1\"" >/dev/null 2>&1
}

# Node.js (les apps lancées depuis le Finder n'ont pas le PATH du terminal)
NODE=""
for c in "__NODE__" /opt/homebrew/bin/node /usr/local/bin/node "$HOME/.volta/bin/node"; do
  if [ -x "$c" ]; then NODE="$c"; break; fi
done
[ -z "$NODE" ] && NODE="$(ls -d "$HOME"/.nvm/versions/node/*/bin/node 2>/dev/null | tail -1)"
if [ -z "$NODE" ]; then
  alert "Node.js est introuvable. Installez-le depuis nodejs.org puis relancez Tableau."
  exit 1
fi
export PATH="$(dirname "$NODE"):$PATH"

if [ ! -f "$PROJECT/scripts/serve.mjs" ]; then
  alert "Le dossier du projet est introuvable ($PROJECT)."
  exit 1
fi
cd "$PROJECT" || exit 1

# Recompile si le code a changé depuis la dernière fois
if [ ! -f dist/index.html ] || [ -n "$(find src index.html public -newer dist/index.html -print -quit 2>/dev/null)" ]; then
  { [ -d node_modules ] || npm install; } >>"$LOG" 2>&1
  if ! npm run build >>"$LOG" 2>&1; then
    alert "La compilation a échoué. Détails : ~/Library/Logs/Tableau.log"
    exit 1
  fi
fi

# Démarre le serveur s'il ne tourne pas déjà
if ! curl -fs -o /dev/null "$URL/__tableau/ping"; then
  nohup "$NODE" scripts/serve.mjs --idle-exit >>"$LOG" 2>&1 &
  for _ in $(seq 1 50); do
    curl -fs -o /dev/null "$URL/__tableau/ping" && break
    sleep 0.1
  done
fi

# Ouvre dans une fenêtre dédiée (Chrome), sinon dans le navigateur par défaut
if [ -d "/Applications/Google Chrome.app" ] || [ -d "$HOME/Applications/Google Chrome.app" ]; then
  open -na "Google Chrome" --args --app="$URL"
else
  open "$URL"
fi
