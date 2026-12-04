#!/usr/bin/env bash
# SavoirIA — installe (root) les actions du responsable informatique depuis un dossier SÛR :
# la clé USB signée (installer-hors-ligne.sh) ou un téléchargement GitHub (savoiria-local.sh).
# Jamais depuis le dossier du site, que le compte du site peut modifier.
#   sudo bash installer-actions.sh <dossier contenant savoiria-action, sudoers-savoiria-actions, cle-publique.pem, savoiria-responsable.sh>
set -euo pipefail
SRC="${1:?dossier source}"
[[ $EUID -eq 0 ]] || { echo "À lancer avec sudo."; exit 1; }
install -d -m 755 /usr/local/lib/savoiria
install -m 755 -o root -g root "$SRC/savoiria-action" /usr/local/lib/savoiria/savoiria-action
install -m 644 -o root -g root "$SRC/cle-publique.pem" /usr/local/lib/savoiria/cle-publique.pem
[ -f "$SRC/savoiria-responsable.sh" ] && install -m 755 -o root -g root "$SRC/savoiria-responsable.sh" /usr/local/sbin/savoiria-responsable
T=$(mktemp); cp "$SRC/sudoers-savoiria-actions" "$T"
visudo -cf "$T" >/dev/null || { rm -f "$T"; echo "Règle sudoers invalide : non installée."; exit 1; }
install -m 440 -o root -g root "$T" /etc/sudoers.d/savoiria-actions; rm -f "$T"
install -d -m 750 -o root -g savoiria /var/lib/savoiria-action
echo "   [OK] actions du responsable informatique installées"
