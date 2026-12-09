#!/usr/bin/env bash
# =====================================================================
#  SavoirIA en un clic sur un Chromebook (Linux de ChromeOS).
#
#  ChromeOS ne démarre jamais Linux tout seul à l'ouverture de session (choix de sécurité de Google).
#  Cette icône « Démarrer SavoirIA », épinglée dans la barre du bas, fait tout en un clic :
#    1. cliquer sur une application Linux démarre Linux, et le site (service savoiria-site) avec lui ;
#    2. SavoirIA s'ouvre aussitôt dans le Chrome de ChromeOS. Tant que le site n'est pas prêt, la page
#       « SavoirIA démarre… » (public/demarrage.html) patiente et l'ouvre toute seule.
#
#  Installer l'icône (une fois, dans le Terminal Linux) :
#      bash scripts/poste-admin/lanceur-chromebook.sh installer
#  Puis, dans le lanceur ChromeOS : clic droit sur « Démarrer SavoirIA » > Épingler.
#  (Le nom la distingue de l'application installée « SavoirIA — CS50x en français », qu'elle ouvre.)
# =====================================================================
set -euo pipefail
ADRESSE="http://localhost:3000/dashboard"

if [ "${1:-}" = "installer" ]; then
  ICI="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
  RACINE="$(cd "$ICI/../.." && pwd)"
  sudo install -m 755 "$ICI/lanceur-chromebook.sh" /usr/local/bin/savoiria-lanceur
  mkdir -p "$HOME/.local/share/applications" "$HOME/.local/share/icons/hicolor/512x512/apps"
  install -m 644 "$RACINE/public/icons/icon-512.png" "$HOME/.local/share/icons/hicolor/512x512/apps/savoiria.png"
  cat > "$HOME/.local/share/applications/savoiria.desktop" <<'DESKTOP'
[Desktop Entry]
Type=Application
Name=Démarrer SavoirIA
Comment=Ouvrir SavoirIA et Socrate (démarre Linux et le site)
Exec=/usr/local/bin/savoiria-lanceur
Icon=savoiria
Terminal=false
Categories=Education;
DESKTOP
  echo "Icône « Démarrer SavoirIA » installée. Dans le lanceur ChromeOS : clic droit sur Démarrer SavoirIA > Épingler."
  exit 0
fi

# Le site démarre avec Linux. S'il a été arrêté (rare), on le relance.
systemctl is-active --quiet savoiria-site 2>/dev/null || sudo -n systemctl start savoiria-site 2>/dev/null || true
# Ouvre SavoirIA dans le Chrome de ChromeOS (en français, avec la puce graphique pour Gemma), jamais dans un
# navigateur installé dans Linux : xdg-open prendrait le navigateur par défaut de Linux (Chromium, s'il est
# installé). garcon-url-handler est fourni par ChromeOS pour transmettre une adresse à son Chrome.
exec /usr/bin/garcon-url-handler "$ADRESSE"
