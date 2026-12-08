#!/usr/bin/env bash
# =====================================================================
#  SavoirIA — mise à jour HORS LIGNE depuis la clé USB
#
#  Pour un ordinateur Ubuntu ou Chromebook où SavoirIA est DÉJÀ installé (savoiria-local.sh).
#  Apporte sans Internet : l'application (déjà construite), les 52 vidéos, Gemma e2b (Ollama),
#  Gemma E2B et E4B pour Chrome (dans /opt/savoiria/modeles),
#  les voix complètes (Javert/Estelle, Piper, Whisper) avec leur programme : Python 3.12 et ses paquets.
#
#  Utilisation :   sudo bash /media/$USER/SAVOIRIA/installer-hors-ligne.sh
#  (ou à la voix, par le responsable informatique : « installe la mise à jour depuis la clé USB » ;
#   la signature de la clé est alors vérifiée avant, par /usr/local/lib/savoiria/savoiria-action)
#
#  Garde : la base de données, les comptes, le fichier .env et la clé de poste.
#  L'ancienne application est mise de côté dans /opt/savoiria/site.avant-<date>.
# =====================================================================
set -euo pipefail
# Lancé en arrière-plan (commande vocale), sans variable HOME : certains programmes (ollama) en ont besoin.
export HOME="${HOME:-/root}"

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

etape "1/7  Vérification de la clé"
# Lancé à la voix : savoiria-action vient de vérifier la signature et chaque fichier (inutile de relire 12 Go).
if [ "${SAVOIRIA_DEJA_VERIFIE:-}" = 1 ]; then
  echo "   [OK] clé déjà vérifiée (signature et fichiers)"
else
  ( cd "$CLE" && sha256sum --quiet -c "$SOMMES" ) || { echo "   [ERREUR] Un fichier de la clé est abîmé : recopiez la clé."; exit 1; }
  echo "   [OK] tous les fichiers sont intacts"
fi
# Quoi qu'il arrive ensuite (erreur, clé débranchée, ordinateur en veille…), le site redémarre.
trap 'systemctl is-active --quiet savoiria-site || systemctl start savoiria-site 2>/dev/null || true' EXIT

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

etape "5/7  Gemma (cerveau de Socrate) : Ollama, puis Chrome"
install -d "$MODELES"
# Déjà le même Gemma sur l'ordinateur (même fiche, tous les fichiers présents, de la bonne taille) : rien à recopier.
# La fiche est le premier fichier de l'archive : quelques Mo de la clé suffisent pour la lire.
FICHE="manifests/registry.ollama.ai/library/gemma4/e2b"
FICHE_CLE=$(head -c 4000000 "$CLE/gemma4-e2b.tar.part00" | tar -xOf - "$FICHE" 2>/dev/null || true)
gemma_identique() {
  [ -n "$FICHE_CLE" ] && [ -f "$MODELES/$FICHE" ] && [ "$FICHE_CLE" = "$(cat "$MODELES/$FICHE")" ] || return 1
  printf '%s' "$FICHE_CLE" | node -e '
    const fs = require("fs"); const m = JSON.parse(fs.readFileSync(0, "utf8"));
    const ok = [m.config, ...(m.layers || [])].every((c) => {
      try { return fs.statSync(process.argv[1] + "/blobs/" + c.digest.replace(":", "-")).size === c.size; } catch { return false; } });
    process.exit(ok ? 0 : 1);' "$MODELES"
}
if gemma_identique; then
  echo "   [OK] Gemma e2b déjà à jour sur cet ordinateur"
else
  # Gemma est coupé en morceaux de 3,9 Go (clés FAT32) : recollés à la volée
  cat "$CLE"/gemma4-e2b.tar.part* | tar -C "$MODELES" --no-same-owner -xf - \
    || { echo "   [ERREUR] Lecture de Gemma sur la clé interrompue (clé débranchée ou ordinateur en veille ?)"; exit 1; }
fi
chown -R ollama:ollama "$MODELES" 2>/dev/null || true
# Gemma gardé en mémoire, un seul modèle à la fois
install -d /etc/systemd/system/ollama.service.d
CONF=/etc/systemd/system/ollama.service.d/savoiria.conf
[ -s "$CONF" ] || echo '[Service]' > "$CONF"
grep -q '^\[Service\]' "$CONF" || sed -i '1i [Service]' "$CONF"
sed -i '/OLLAMA_KEEP_ALIVE/d;/OLLAMA_MAX_LOADED_MODELS/d' "$CONF"
printf 'Environment="OLLAMA_KEEP_ALIVE=-1"\nEnvironment="OLLAMA_MAX_LOADED_MODELS=1"\n' >> "$CONF"
systemctl daemon-reload; systemctl restart ollama; sleep 3
# Ollama peut mettre quelques secondes à redémarrer : on lui demande la liste des modèles jusqu'à 60 s.
OK_GEMMA=0
for _ in $(seq 1 30); do curl -fs http://127.0.0.1:11434/api/tags 2>/dev/null | grep -q '"gemma4:e2b"' && { OK_GEMMA=1; break; }; sleep 2; done
[ "$OK_GEMMA" = 1 ] && echo "   [OK] gemma4:e2b" || { echo "   [ERREUR] Gemma n'apparaît pas dans Ollama"; exit 1; }
# Gemma dans Chrome (carte graphique) : E2B et E4B, servis au navigateur par le site depuis $DOSSIER/modeles.
# Déjà présents à la bonne taille : rien à recopier. Clé ancienne sans ces modèles : Ollama répond seul, comme avant.
# Sécurité : seulement les deux noms connus (lib/gemma-navigateur-config.ts), seulement s'ils sont dans la liste
# d'empreintes vérifiée (un fichier ajouté sur la clé n'y est pas), jamais un lien (il pourrait viser un secret).
GEMMA_CHROME="gemma-4-E2B-it-web.litertlm gemma-4-E4B-it-web.litertlm"
dans_liste() { awk -v p="gemma-chrome/$1" '$2 == p { t = 1 } END { exit !t }' "$SOMMES"; }
MC="$DOSSIER/modeles"
COPIES=""
# Dossier qui n'appartenait pas à root (créé à la main ?) : on ne se fie pas à ce qu'il contient, tout est recopié.
SUR=1
if [ -L "$MC" ] || { [ -e "$MC" ] && [ ! -d "$MC" ]; }; then SUR=0; rm -f -- "$MC"
# Pas à root, ou d'autres comptes peuvent y écrire (groupe ou tout le monde) : pas sûr.
elif [ -d "$MC" ] && { [ "$(stat -c %u -- "$MC")" != 0 ] || [ $(( 0$(stat -c %a -- "$MC") & 022 )) != 0 ]; }; then SUR=0; fi
for B in $GEMMA_CHROME; do
  F="$CLE/gemma-chrome/$B"
  [ -e "$F" ] || [ -L "$F" ] || continue
  { [ -f "$F" ] && [ ! -L "$F" ] && dans_liste "$B"; } \
    || { echo "   [ERREUR] gemma-chrome/$B n'est pas un fichier signé de la clé : clé refusée."; exit 1; }
  # Le dossier appartient toujours à root : le compte du site ne peut rien y déposer.
  install -d "$MC"; chown root:root "$MC"; chmod 755 "$MC"
  if [ "$SUR" = 0 ] || [ -L "$MC/$B" ] || [ ! -f "$MC/$B" ] || [ "$(stat -c %s -- "$F")" != "$(stat -c %s -- "$MC/$B")" ]; then
    rm -f -- "$MC/$B.neuf"
    cp -- "$F" "$MC/$B.neuf" && mv -fT -- "$MC/$B.neuf" "$MC/$B" \
      || { rm -f -- "$MC/$B.neuf"; echo "   [ERREUR] Copie de $B interrompue (clé débranchée ou ordinateur en veille ?)"; exit 1; }
  fi
  [ -f "$MC/$B" ] && [ ! -L "$MC/$B" ] && chown root:root -- "$MC/$B" && chmod 644 -- "$MC/$B"
  COPIES="$COPIES $B"
done
if [ -n "$COPIES" ]; then echo "   [OK] Gemma pour Chrome :$COPIES"; fi

etape "6/7  Voix (Javert, Estelle, Piper) et oreilles (Whisper)"
TMP=$(mktemp -d); tar -C "$TMP" -xzf "$CLE/voix.tar.gz"
install -d "$DOSSIER/voix" "$DOSSIER/whisper/models"
cp -rn "$TMP/voix/." "$DOSSIER/voix/"
[ -d "$DOSSIER/pocket-modeles" ] && cp -rn "$TMP/pocket-modeles/." "$DOSSIER/pocket-modeles/" || cp -r "$TMP/pocket-modeles" "$DOSSIER/"
cp -n "$TMP/whisper/models/ggml-base.bin" "$DOSSIER/whisper/models/"
rm -rf "$TMP"; chmod -R a+rX "$DOSSIER/voix" "$DOSSIER/pocket-modeles" "$DOSSIER/whisper/models"
# Programmes des voix SANS Internet : Python 3.12 autonome (le même sur Ubuntu et Chromebook) et tous
# les paquets, chacun vérifié par son empreinte. Installés à côté, essayés, puis mis en place ;
# si quelque chose échoue, les voix déjà installées restent.
if [ -f "$CLE/voix-programmes.tar.gz" ]; then
  P=$(mktemp -d); tar -C "$P" --no-same-owner -xzf "$CLE/voix-programmes.tar.gz"
  PY="$DOSSIER/python3.12"
  rm -rf "$PY.neuf"; mv "$P/python3.12" "$PY.neuf"; chmod -R a+rX "$PY.neuf"
  [ -d "$PY" ] && { rm -rf "$PY.avant"; mv "$PY" "$PY.avant"; }; mv "$PY.neuf" "$PY"
  neuf_venv() { # nom roues exigences
    rm -rf "$DOSSIER/$1.neuf"
    "$PY/bin/python3" -m venv "$DOSSIER/$1.neuf" \
      && "$DOSSIER/$1.neuf/bin/pip" install --quiet --no-index --find-links "$P/$2" --require-hashes --no-deps -r "$P/$3"
  }
  # La voix naturelle (Pocket) : essayée hors ligne avec les modèles de la clé avant d'être mise en place.
  ESSAI="from pocket_tts import TTSModel; m = TTSModel.load_model(language='french'); m.get_state_for_audio_prompt('javert')"
  if neuf_venv pocket-venv wheels-pocket requirements-pocket.txt \
     && sudo -u savoiria env HF_HOME="$DOSSIER/pocket-modeles" HF_HUB_OFFLINE=1 "$DOSSIER/pocket-venv.neuf/bin/python" -c "$ESSAI" >/dev/null 2>&1; then
    systemctl stop savoiria-voix 2>/dev/null || true
    rm -rf "$DOSSIER/pocket-venv.avant"; [ -d "$DOSSIER/pocket-venv" ] && mv "$DOSSIER/pocket-venv" "$DOSSIER/pocket-venv.avant"
    mv "$DOSSIER/pocket-venv.neuf" "$DOSSIER/pocket-venv"; echo "   [OK] voix naturelle (Python 3.12)"
  else
    rm -rf "$DOSSIER/pocket-venv.neuf"; echo "   [ATTENTION] voix naturelle non mise à jour : l'ancienne est gardée"
  fi
  # Piper (voix de secours, jamais muet)
  if neuf_venv piper-venv wheels-piper requirements-piper.txt \
     && echo "Bonjour." | "$DOSSIER/piper-venv.neuf/bin/piper" --model "$DOSSIER/voix/socrate.onnx" --output_file "$P/essai.wav" >/dev/null 2>&1; then
    rm -rf "$DOSSIER/piper-venv.avant"; [ -d "$DOSSIER/piper-venv" ] && mv "$DOSSIER/piper-venv" "$DOSSIER/piper-venv.avant"
    mv "$DOSSIER/piper-venv.neuf" "$DOSSIER/piper-venv"; echo "   [OK] Piper (Python 3.12)"
  else
    rm -rf "$DOSSIER/piper-venv.neuf"; echo "   [ATTENTION] Piper non mis à jour : l'ancien est gardé"
  fi
  install -m 644 "$P/serveur_pocket.py" "$DOSSIER/serveur_pocket.py"
  rm -rf "$P"
  # Le service de la voix (isolé : aucun accès réseau hors de cet ordinateur, rien d'autre à écrire que son cache)
  [ -L /var/cache/savoiria-voix ] && rm -f /var/cache/savoiria-voix
  install -d -o savoiria -g savoiria -m 700 /var/cache/savoiria-voix
  cat > /etc/systemd/system/savoiria-voix.service <<UNITE
[Unit]
Description=SavoirIA voix naturelle (Pocket TTS, hors ligne)
After=network.target

[Service]
User=savoiria
Environment=HF_HOME=$DOSSIER/pocket-modeles
Environment=HF_HUB_OFFLINE=1
Environment=PORT=8766
Environment=VOIX_CACHE=/var/cache/savoiria-voix
ExecStart=$DOSSIER/pocket-venv/bin/python $DOSSIER/serveur_pocket.py
Restart=always
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
ReadWritePaths=/var/cache/savoiria-voix
IPAddressDeny=any
IPAddressAllow=localhost
MemoryMax=2500M
Nice=5

[Install]
WantedBy=multi-user.target
UNITE
  systemctl daemon-reload; systemctl enable savoiria-voix >/dev/null 2>&1 || true
fi
# Voix naturelle : 4 fils de calcul au plus (plus rapide sur les petits processeurs)
[ -f "$DOSSIER/serveur_pocket.py" ] && sed -i 's/^FILS = .*/FILS = int(os.environ.get("VOIX_THREADS") or min(4, torch.get_num_threads()))/' "$DOSSIER/serveur_pocket.py"
systemctl restart savoiria-voix 2>/dev/null || true

# Actions du responsable informatique (commandes vocales) : programme root, règle sudoers, clé publique.
[ -f "$CLE/installer-actions.sh" ] && bash "$CLE/installer-actions.sh" "$CLE" || true

# Chromium : micro et son autorisés pour SavoirIA sur cet ordinateur (voix de l'accueil dès le lancement)
for D in /etc/chromium-browser/policies/managed /etc/chromium/policies/managed; do
  mkdir -p "$D"
  echo '{ "AudioCaptureAllowedUrls": ["http://localhost:3000", "http://127.0.0.1:3000"], "AutoplayAllowlist": ["http://localhost:3000", "http://127.0.0.1:3000"] }' > "$D/savoiria-local.json"
done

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
