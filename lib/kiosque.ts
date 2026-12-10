// Chromebook en kiosque (formule A) : SavoirIA en plein écran, sans barre d'adresse ni bouton Retour.
// Un élève qui sortirait de SavoirIA par un lien resterait coincé sur l'autre site.

/** Ce qu'on fait d'un clic sur un lien, en kiosque. */
export type DecisionLien = 'laisser' | 'meme-fenetre' | 'bloquer';

/**
 * - Page de SavoirIA dans la même fenêtre : rien à faire.
 * - Page de SavoirIA prévue dans une nouvelle fenêtre (Conditions, attestation) : même fenêtre
 *   (le kiosque n'ouvre pas de nouvelle fenêtre).
 * - Autre site (WhatsApp, Harvard, liens dans les réponses de Socrate…), mailto:, tel: : bloqué.
 * - Lien de téléchargement (attribut download) : laissé s'il reste sur SavoirIA (fichier du site ou préparé
 *   dans la page) ; vers un autre site, bloqué comme les autres liens.
 */
export function decisionLien(
  href: string, origineSite: string, nouvelleFenetre: boolean, telechargement = false,
): DecisionLien {
  let url: URL;
  try { url = new URL(href, origineSite); } catch { return 'laisser'; }
  if (url.protocol === 'javascript:') return 'laisser';
  // Fichier préparé dans la page (paquet de la semaine) : téléchargé sans quitter SavoirIA. Un fichier d'un
  // autre site, lui, serait ouvert au lieu d'être téléchargé (Chrome ignore alors « download ») : bloqué.
  if (telechargement && (url.protocol === 'blob:' || url.protocol === 'data:')) return 'laisser';
  if (url.origin !== new URL(origineSite).origin) return 'bloquer';
  if (telechargement) return 'laisser'; // fichier de SavoirIA : téléchargé sur place
  return nouvelleFenetre ? 'meme-fenetre' : 'laisser';
}

export const MESSAGE_LIEN_BLOQUE =
  'Ce lien mène hors de SavoirIA. Sur cet ordinateur en kiosque, seuls les cours SavoirIA sont accessibles.';
