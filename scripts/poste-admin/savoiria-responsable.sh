#!/usr/bin/env bash
# =====================================================================
#  SavoirIA — compte du RESPONSABLE INFORMATIQUE de cet ordinateur d'école
#
#      sudo savoiria-responsable
#
#  Crée (ou met à jour) un compte administrateur LOCAL, et son code PIN pour les commandes vocales
#  (mise à jour par clé USB, synchronisation, retour en arrière). Mot de passe et PIN sont tapés en caché :
#  rien ne s'affiche à l'écran. Le compte reste sur cet ordinateur (ni sur le site en ligne, ni synchronisé).
#  Le PIN est gardé haché (scrypt) dans /var/lib/savoiria-action/pins.json.
# =====================================================================
set -euo pipefail
SITE=/opt/savoiria/site
[[ $EUID -eq 0 ]] || { echo "Lancez :  sudo savoiria-responsable"; exit 1; }
[ -f "$SITE/.env" ] || { echo "SavoirIA n'est pas installé ici."; exit 1; }

read -rp "Adresse e-mail du responsable (pour se connecter à SavoirIA) : " EMAIL
[[ "$EMAIL" =~ ^[^@[:space:]]+@[^@[:space:]]+$ ]] || { echo "Adresse invalide."; exit 1; }
read -rp "Nom affiché (ex. Responsable informatique) : " NOM
read -rsp "Mot de passe (8 caractères au moins, rien ne s'affiche) : " MDP; echo
read -rsp "Retapez le mot de passe : " MDP2; echo
[ "$MDP" = "$MDP2" ] || { echo "Les deux mots de passe sont différents."; exit 1; }
[ ${#MDP} -ge 8 ] || { echo "Mot de passe trop court."; exit 1; }
read -rsp "Code PIN des commandes vocales (4 à 8 chiffres, rien ne s'affiche) : " PIN; echo
read -rsp "Retapez le code PIN : " PIN2; echo
[ "$PIN" = "$PIN2" ] || { echo "Les deux codes PIN sont différents."; exit 1; }
[[ "$PIN" =~ ^[0-9]{4,8}$ ]] || { echo "Le PIN doit avoir 4 à 8 chiffres."; exit 1; }

install -d -m 750 -o root -g savoiria /var/lib/savoiria-action
# Les secrets passent par l'entrée standard (jamais sur la ligne de commande, visible par « ps »).
RESULTAT=$(printf '%s\n%s\n%s\n%s\n' "$EMAIL" "${NOM:-Responsable informatique}" "$MDP" "$PIN" \
  | sudo -u savoiria bash -c "cd '$SITE' && node --env-file=.env scripts/poste-admin/creer-responsable.mjs")
unset MDP MDP2 PIN PIN2
ID=$(printf '%s' "$RESULTAT" | sed -n 's/^ID=//p')
EMPREINTE=$(printf '%s' "$RESULTAT" | sed -n 's/^PIN=//p')
[ -n "$ID" ] && [ -n "$EMPREINTE" ] || { echo "Le compte n'a pas pu être créé."; exit 1; }

FICHIER=/var/lib/savoiria-action/pins.json
T=$(mktemp)
node -e '
  const fs = require("fs");
  const [fichier, id, empreinte, sortie] = process.argv.slice(1);
  let pins = {};
  try { pins = JSON.parse(fs.readFileSync(fichier, "utf8")); } catch {}
  pins[id] = empreinte;
  fs.writeFileSync(sortie, JSON.stringify(pins));
' "$FICHIER" "$ID" "$EMPREINTE" "$T"
install -m 640 -o root -g savoiria "$T" "$FICHIER"; rm -f "$T"
echo "[OK] Compte du responsable prêt ($EMAIL). Connectez-vous à SavoirIA avec ce compte."
echo "     Dites ensuite à Socrate, par exemple : « vérifie la clé USB » ou « tout fonctionne-t-il ? »."
