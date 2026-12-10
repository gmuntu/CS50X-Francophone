// Chromebook en kiosque (formule A) : SavoirIA en plein écran, sans barre d'adresse ni bouton Retour.
// Un élève qui sortirait de SavoirIA par un lien resterait coincé sur l'autre site.

/** Ce qu'on fait d'un clic sur un lien, en kiosque. */
export type DecisionLien = 'laisser' | 'meme-fenetre' | 'bloquer';

/**
 * - Page de SavoirIA dans la même fenêtre : rien à faire.
 * - Page de SavoirIA prévue dans une nouvelle fenêtre (Conditions, attestation) : même fenêtre
 *   (le kiosque n'ouvre pas de nouvelle fenêtre).
 * - Autre site (WhatsApp, Harvard, liens dans les réponses de Socrate…), mailto:, tel: : bloqué.
 * - Lien de téléchargement (attribut download) : laissé, le fichier se télécharge sans quitter la page.
 */
export function decisionLien(
  href: string, origineSite: string, nouvelleFenetre: boolean, telechargement = false,
): DecisionLien {
  // Téléchargement d'un fichier (MP3 de Socrate…) : on ne quitte pas SavoirIA.
  if (telechargement) return 'laisser';
  let url: URL;
  try { url = new URL(href, origineSite); } catch { return 'laisser'; }
  if (url.protocol === 'javascript:') return 'laisser';
  if (url.origin !== new URL(origineSite).origin) return 'bloquer';
  return nouvelleFenetre ? 'meme-fenetre' : 'laisser';
}

export const MESSAGE_LIEN_BLOQUE =
  'Ce lien mène hors de SavoirIA. Sur cet ordinateur en kiosque, seuls les cours SavoirIA sont accessibles.';
