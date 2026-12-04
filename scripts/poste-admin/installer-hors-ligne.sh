#!/usr/bin/env bash
# =====================================================================
#  SavoirIA — mise à jour HORS LIGNE depuis la clé USB
#
#  Pour un ordinateur Ubuntu où SavoirIA est DÉJÀ installé (savoiria-local.sh).
#  Apporte sans Internet : l'application (déjà construite), les 52 vidéos,
#  Gemma e2b et les données des voix (Javert/Estelle, Piper, Whisper).
#
#  Utilisation :   sudo bash /media/$USER/SAVOIRIA/installer-hors-ligne.sh
#  (ou à la voix, par le responsable informatique : « installe la mise à jour depuis la clé USB » ;
#   la signature de la clé est alors vérifiée avant, par /usr/local/lib/savoiria/savoiria-action)
#
#  Garde : la base de données, les comptes, le fichier .env et la clé de poste.
#  L'ancienne application est mise de côté dans /opt/savoiria/site.avant-<date>.
# =====================================================================
set -euo pipefail

# Lancé par savoiria-action : la clé et la liste d'empreintes déjà vérifiée (signée) sont données.
CLE="${SAVOIRIA_CLE:-$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)}"
SOMMES="${SAVOIRIA_SOMMES:-$CLE/SHA256SUMS}"
DOSSIER=/opt/savoiria
SITE="$DOSSIER/site"
MODELES=/usr/share/ollama/.ollama/models
etape() { echo; echo "==> $*"; }

[[ $EUID -eq 0 ]] || { echo "Lancez ce script avec sudo :  sudo bash $0"; exit 1; }
[ -f "$SITE/.env" ] || { echo "SavoirIA n'est pas installé ici (il manque $SITE/.env). Installez-le d'abord une fois avec Internet."; exit 1; }
id savoiria >/dev/null 2>&1 || { echo "Le compte « savoiria » manque : installation SavoirIA incomplète."; exit 1; }
command -v ollama >/dev/null || { echo "Ollama manque : installation SavoirIA incomplète."; exit 1; }
NODE=$(node -v 2>/dev/null | cut -d. -f1 | tr -d v); [ "${NODE:-0}" -ge 20 ] || { echo "Node.js 20 ou plus est nécessaire."; exit 1; }

etape "1/7  Vérification de la clé (fichiers abîmés ?)"
( cd "$CLE" && sha256sum --quiet -c "$SOMMES" ) || { echo "Un fichier de la clé est abîmé : recopiez la clé."; exit 1; }
echo "   [OK] tous les fichiers sont intacts"

etape "2/7  Application"
systemctl stop savoiria-site 2>/dev/null || true
AVANT="$SITE.avant-$(date +%Y%m%d-%H%M)"
# Décompressée à côté d'abord : si quelque chose échoue, l'ancienne application reste en place.
NEUF="$DOSSIER/.site-neuf"; rm -rf "$NEUF"; mkdir -p "$NEUF"
tar -C "$NEUF" -xzf "$CLE/site.tar.gz"
mv "$SITE" "$AVANT"
mv "$NEUF/site" "$SITE"; rmdir "$NEUF"
# Jamais à travers un lien : l'ancien dossier appartenait au compte du site.
[ -f "$AVANT/.env" ] && [ ! -L "$AVANT/.env" ] || { echo "Le fichier .env de l'ancienne version est invalide."; mv "$SITE" "$NEUF.rate"; mv "$AVANT" "$SITE"; exit 1; }
cp --remove-destination -p "$AVANT/.env" "$SITE/.env"
# Podcasts déjà téléchargés sur cet ordinateur : gardés
[ -d "$AVANT/public/hors-ligne-audio" ] && cp -rn "$AVANT/public/hors-ligne-audio/." "$SITE/public/hors-ligne-audio/" 2>/dev/null || true
chown -R savoiria:savoiria "$SITE"; chmod 600 "$SITE/.env"; chmod 750 "$SITE"
sed -i 's/^MODELE=.*/MODELE=gemma4:e2b/' "$SITE/.env"
grep -q '^MODELE=' "$SITE/.env" || echo 'MODELE=gemma4:e2b' >> "$SITE/.env"
echo "   Ancienne version gardée dans $AVANT"

etape "3/7  Base de données (mise à jour du schéma, données gardées)"
sudo -u savoiria bash -c "cd '$SITE' && npx --no-install prisma db push --skip-generate" | tail -1

etape "4/7  Vidéos des cours"
install -d -o savoiria -g savoiria -m 755 "$DOSSIER/videos"
N=0; for F in "$CLE"/videos/*; do B=$(basename -- "$F"); if [ ! -f "$DOSSIER/videos/$B" ] || [ "$(stat -c %s -- "$F")" != "$(stat -c %s -- "$DOSSIER/videos/$B")" ]; then cp --remove-destination -- "$F" "$DOSSIER/videos/$B"; N=$((N+1)); fi; done
chown -R savoiria:savoiria "$DOSSIER/videos"; chmod -R a+rX "$DOSSIER/videos"
echo "   $N fichier(s) copié(s), $(ls "$DOSSIER"/videos/*.mp4 | wc -l) vidéos sur l'ordinateur"

etape "5/7  Gemma e2b (cerveau de Socrate)"
install -d "$MODELES"
# Gemma est coupé en morceaux de 3,9 Go (clés FAT32) : recollés à la volée
cat "$CLE"/gemma4-e2b.tar.part* | tar -C "$MODELES" --no-same-owner -xf -
chown -R ollama:ollama "$MODELES" 2>/dev/null || true
# Gemma gardé en mémoire, un seul modèle à la fois
install -d /etc/systemd/system/ollama.service.d
CONF=/etc/systemd/system/ollama.service.d/savoiria.conf
[ -s "$CONF" ] || echo '[Service]' > "$CONF"
grep -q '^\[Service\]' "$CONF" || sed -i '1i [Service]' "$CONF"
sed -i '/OLLAMA_KEEP_ALIVE/d;/OLLAMA_MAX_LOADED_MODELS/d' "$CONF"
printf 'Environment="OLLAMA_KEEP_ALIVE=-1"\nEnvironment="OLLAMA_MAX_LOADED_MODELS=1"\n' >> "$CONF"
systemctl daemon-reload; systemctl restart ollama; sleep 3
ollama list | grep -q 'gemma4:e2b' && echo "   [OK] gemma4:e2b" || { echo "   [ERREUR] Gemma n'apparaît pas dans Ollama"; exit 1; }

etape "6/7  Voix (Javert, Estelle, Piper) et oreilles (Whisper)"
TMP=$(mktemp -d); tar -C "$TMP" -xzf "$CLE/voix.tar.gz"
install -d "$DOSSIER/voix" "$DOSSIER/whisper/models"
cp -rn "$TMP/voix/." "$DOSSIER/voix/"
[ -d "$DOSSIER/pocket-modeles" ] && cp -rn "$TMP/pocket-modeles/." "$DOSSIER/pocket-modeles/" || cp -r "$TMP/pocket-modeles" "$DOSSIER/"
cp -n "$TMP/whisper/models/ggml-base.bin" "$DOSSIER/whisper/models/"
rm -rf "$TMP"; chmod -R a+rX "$DOSSIER/voix" "$DOSSIER/pocket-modeles" "$DOSSIER/whisper/models"
# Voix naturelle : 4 fils de calcul au plus (plus rapide sur les petits processeurs)
[ -f "$DOSSIER/serveur_pocket.py" ] && sed -i 's/^FILS = .*/FILS = int(os.environ.get("VOIX_THREADS") or min(4, torch.get_num_threads()))/' "$DOSSIER/serveur_pocket.py" && systemctl restart savoiria-voix 2>/dev/null || true

# Actions du responsable informatique (commandes vocales) : programme root, règle sudoers, clé publique.
[ -f "$CLE/installer-actions.sh" ] && bash "$CLE/installer-actions.sh" "$CLE" || true

etape "7/7  Démarrage et vérifications"
# Cette version n'a pas encore d'étiquette « poste-v* » : sans cela, la mise à jour automatique
# la remplacerait par l'ancienne version dès qu'Internet revient. Elle est donc mise en pause.
systemctl disable --now savoiria-maj.timer 2>/dev/null || true
systemctl restart savoiria-site
for i in $(seq 1 60); do curl -fs -o /dev/null http://localhost:3000 && break; sleep 2; done
curl -fs -o /dev/null http://localhost:3000 && echo "   [OK] SavoirIA : http://localhost:3000" || echo "   [ERREUR] le site ne répond pas (journalctl -u savoiria-site)"
V=$(ls "$DOSSIER"/videos/*.mp4 | head -1 | xargs -n1 basename)
[ "$(curl -s -o /dev/null -w '%{http_code}' -H 'Range: bytes=0-99' "http://localhost:3000/api/videos/$V")" = 206 ] && echo "   [OK] vidéos lues depuis l'ordinateur" || echo "   [ERREUR] vidéos"
systemctl is-active --quiet ollama && echo "   [OK] Gemma (cerveau)" || echo "   [ERREUR] Ollama"
curl -fs -o /dev/null http://127.0.0.1:8766/sante && echo "   [OK] Voix Javert" || echo "   (voix naturelle absente : Piper sera utilisé)"
echo
echo "Terminé. Mise à jour automatique en pause : réactivez-la après la publication de poste-v8"
echo "   (sudo systemctl enable --now savoiria-maj.timer)."
echo "Pour revenir en arrière : sudo systemctl stop savoiria-site; sudo rm -rf $SITE; sudo mv $AVANT $SITE; sudo systemctl start savoiria-site"
