#!/usr/bin/env bash
# =====================================================================
#  SavoirIA — prépare le contenu de la clé USB de mise à jour hors ligne, et le SIGNE.
#
#      bash scripts/poste-admin/preparer-cle.sh [dossier]      (défaut : ~/SAVOIRIA-cle)
#
#  À lancer sur un ordinateur SavoirIA à jour (application construite dans /opt/savoiria/site).
#  Signature : clé privée Ed25519 dans ~/.savoiria-signature/cle-privee.pem (jamais dans le dépôt).
#  Les ordinateurs d'école refusent une clé dont la liste d'empreintes n'est pas signée par elle.
#  Copier ensuite TOUT le dossier sur la clé SAVOIRIA (exFAT ou FAT32 : aucun fichier de plus de 3,9 Go).
# =====================================================================
set -euo pipefail
DEST="${1:-$HOME/SAVOIRIA-cle}"
PRIVEE="$HOME/.savoiria-signature/cle-privee.pem"
SITE=/opt/savoiria/site
MODELES=/usr/share/ollama/.ollama/models
# Modèles de Gemma dans Chrome (.litertlm), là où le site les sert (/api/gemma-navigateur).
DOSSIER_MODELES_CHROME=/opt/savoiria/modeles
[ -f "$PRIVEE" ] || { echo "Clé de signature absente ($PRIVEE)."; exit 1; }
mkdir -p "$DEST/videos"

echo "==> Application (avec son historique git, sans .env ni cache)"
sudo tar -C /opt/savoiria -czf "$DEST/site.tar.gz" --exclude='site/.env' --exclude='site/.env.*' --exclude='site/.next/cache' site
sudo chown "$USER" "$DEST/site.tar.gz"
[ "$(tar -tzf "$DEST/site.tar.gz" | grep -c '\.env$')" = 0 ] || { echo "ERREUR : un fichier .env est dans l'archive."; exit 1; }
VERSION="$(sudo -u savoiria git -C "$SITE" describe --tags --always 2>/dev/null || echo inconnue) ($(sudo -u savoiria git -C "$SITE" log -1 --format=%cs 2>/dev/null))"

echo "==> Vidéos"
for F in /opt/savoiria/videos/*; do B=$(basename -- "$F"); [ -f "$DEST/videos/$B" ] && [ "$(stat -c %s -- "$F")" = "$(stat -c %s -- "$DEST/videos/$B")" ] || cp -- "$F" "$DEST/videos/$B"; done

echo "==> Gemma pour Chrome (E2B et E4B, chacun moins de 3,9 Go)"
# Les deux, toujours (les mêmes noms que lib/gemma-navigateur-config.ts et installer-hors-ligne.sh).
mkdir -p "$DEST/gemma-chrome"
for B in gemma-4-E2B-it-web.litertlm gemma-4-E4B-it-web.litertlm; do
  F="$DOSSIER_MODELES_CHROME/$B"
  [ -f "$F" ] && [ ! -L "$F" ] || { echo "ERREUR : $F manque (Gemma pour Chrome)."; exit 1; }
  [ -f "$DEST/gemma-chrome/$B" ] && [ "$(stat -c %s -- "$F")" = "$(stat -c %s -- "$DEST/gemma-chrome/$B")" ] || cp -- "$F" "$DEST/gemma-chrome/$B"
done

echo "==> Gemma e2b (en morceaux de 3,9 Go)"
if ! ls "$DEST"/gemma4-e2b.tar.part* >/dev/null 2>&1; then
  M="manifests/registry.ollama.ai/library/gemma4/e2b"
  BLOBS=$(sudo cat "$MODELES/$M" | grep -o 'sha256:[0-9a-f]\{64\}' | sort -u | sed 's/:/-/; s/^/blobs\//')
  sudo tar -C "$MODELES" -cf - "$M" $BLOBS | split -b 3900M -d -a 2 - "$DEST/gemma4-e2b.tar.part"
fi

echo "==> Voix et Whisper"
[ -f "$DEST/voix.tar.gz" ] || sudo tar -C /opt/savoiria -czf "$DEST/voix.tar.gz" voix pocket-modeles whisper/models/ggml-base.bin
sudo chown -R "$USER" "$DEST"

echo "==> Programmes des voix (Python 3.12 autonome et paquets, pour installer sans Internet)"
if [ ! -f "$DEST/voix-programmes.tar.gz" ]; then
  V=$(mktemp -d); R="$SITE/scripts/poste-voix"
  PYTAR="cpython-3.12.16+20261201-x86_64-unknown-linux-gnu-install_only_stripped.tar.gz"
  curl -fsSL -o "$V/python.tar.gz" "https://github.com/astral-sh/python-build-standalone/releases/download/20261201/${PYTAR/+/%2B}"
  echo "9c494efad4224aa6f6ed2e0083ff26abd2a743c6698451fd99758974b453a617  $V/python.tar.gz" | sha256sum -c --quiet
  tar -C "$V" -xzf "$V/python.tar.gz" && mv "$V/python" "$V/python3.12" && rm "$V/python.tar.gz"
  sudo cat "$R/requirements-pocket.txt" > "$V/requirements-pocket.txt"
  sudo cat "$R/requirements-piper.txt" > "$V/requirements-piper.txt"
  sudo cat "$R/serveur_pocket.py" > "$V/serveur_pocket.py"
  "$V/python3.12/bin/python3" -m pip download --quiet --require-hashes --no-deps --only-binary=:all: -r "$V/requirements-pocket.txt" -d "$V/wheels-pocket" \
    --index-url https://download.pytorch.org/whl/cpu --extra-index-url https://pypi.org/simple
  "$V/python3.12/bin/python3" -m pip download --quiet --require-hashes --no-deps --only-binary=:all: -r "$V/requirements-piper.txt" -d "$V/wheels-piper"
  tar -C "$V" -czf "$DEST/voix-programmes.tar.gz" python3.12 wheels-pocket wheels-piper requirements-pocket.txt requirements-piper.txt serveur_pocket.py
  rm -rf "$V"
fi

echo "==> Programmes d'installation et actions du responsable informatique"
for F in installer-hors-ligne.sh installer-actions.sh savoiria-action sudoers-savoiria-actions cle-publique.pem savoiria-responsable.sh; do
  sudo cat "$SITE/scripts/poste-admin/$F" > "$DEST/$F"
done
chmod 755 "$DEST"/*.sh "$DEST/savoiria-action"
printf '%s\n' "$VERSION" > "$DEST/VERSION"
cat > "$DEST/LISEZMOI.txt" <<'TXT'
SavoirIA — clé de mise à jour HORS LIGNE (signée)

Pour un ordinateur Ubuntu ou Chromebook où SavoirIA est déjà installé. Aucune connexion Internet nécessaire.

À la voix (responsable informatique connecté) : « installe la mise à jour depuis la clé USB ».
Ou dans un Terminal :   sudo bash /media/$USER/SAVOIRIA/installer-hors-ligne.sh

Contenu : application SavoirIA, vidéos des cours, Gemma e2b (Ollama), Gemma E2B et E4B pour Chrome, voix complètes (programme, Python 3.12
et paquets), Whisper.
Gardé sur l'ordinateur : base de données, comptes, configuration (.env), clé de poste.
Aucune clé secrète ni aucun mot de passe sur cette clé.
TXT

echo "==> Empreintes et signature"
( cd "$DEST" && find . -type f ! -name SHA256SUMS ! -name SHA256SUMS.sig -printf '%P\n' | LC_ALL=C sort | xargs -d '\n' sha256sum > SHA256SUMS )
openssl pkeyutl -sign -inkey "$PRIVEE" -rawin -in "$DEST/SHA256SUMS" -out "$DEST/SHA256SUMS.sig"
openssl pkeyutl -verify -pubin -inkey "$DEST/cle-publique.pem" -rawin -in "$DEST/SHA256SUMS" -sigfile "$DEST/SHA256SUMS.sig" >/dev/null
echo "Clé prête et signée : $DEST ($(wc -l < "$DEST/SHA256SUMS") fichiers, $(du -sh "$DEST" | cut -f1)) — version $VERSION"
