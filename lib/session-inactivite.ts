// Fermeture automatique de session sur un appareil partagé (ordinateur SavoirIA d'école, Chromebook en kiosque).
// Un élève qui part sans se déconnecter ne doit pas laisser son compte ouvert à l'élève suivant.
// Sur les appareils personnels (téléphone, ordinateur à la maison), rien ne change.

export const DELAI_INACTIVITE_MS = 15 * 60 * 1000; // session fermée après 15 minutes sans activité
export const AVERTISSEMENT_MS = 60 * 1000; // « Êtes-vous toujours là ? » une minute avant

const CLE_ACTIVITE = 'savoiria-derniere-activite'; // partagée entre les onglets
const CLE_KIOSQUE = 'savoiria-kiosque';
const ORDINATEUR_LOCAL = process.env.NEXT_PUBLIC_SAVOIRIA_LOCAL === '1';

export type EtatInactivite = 'actif' | 'avertir' | 'fermer';

/** Où en est la session, selon le temps écoulé depuis la dernière activité. */
export function etatInactivite(derniere: number, maintenant: number): EtatInactivite {
  const ecoule = maintenant - derniere;
  if (ecoule >= DELAI_INACTIVITE_MS) return 'fermer';
  if (ecoule >= DELAI_INACTIVITE_MS - AVERTISSEMENT_MS) return 'avertir';
  return 'actif';
}

/**
 * Chromebook en kiosque : l'adresse de démarrage réglée dans la console Google Admin contient « ?kiosque=1 ».
 * Le réglage est retenu par la FENÊTRE (sessionStorage), pas par l'appareil :
 * - le kiosque rouvre cette adresse à chaque lancement, et la fenêtre garde le réglage même quand la page de
 *   connexion perd l'adresse d'origine ;
 * - un lien piégé « ?kiosque=1 » envoyé à un camarade ne dure que le temps de son onglet.
 * Aucun moyen de l'annuler depuis une adresse : un élève ne peut pas désactiver la protection du kiosque.
 */
export function retenirKiosque(recherche: string): void {
  // Ancien réglage retenu par l'appareil (version précédente) : effacé, il ne doit plus durer.
  try { localStorage.removeItem(CLE_KIOSQUE); } catch {}
  try {
    if (new URLSearchParams(recherche).get('kiosque') === '1') sessionStorage.setItem(CLE_KIOSQUE, '1');
  } catch {}
}

/** Chromebook en kiosque : réglé par l'adresse de démarrage (?kiosque=1), retenu par la fenêtre. */
export function estKiosque(): boolean {
  try { return sessionStorage.getItem(CLE_KIOSQUE) === '1'; } catch { return false; }
}

/** Appareil partagé : ordinateur SavoirIA d'école ou Chromebook en kiosque. */
export function appareilPartage(): boolean {
  return ORDINATEUR_LOCAL || estKiosque();
}

type Activite = { id: string; t: number };

export function lireActivite(): Activite | null {
  try {
    const a = JSON.parse(localStorage.getItem(CLE_ACTIVITE) || 'null');
    return a && typeof a.id === 'string' && typeof a.t === 'number' ? a : null;
  } catch { return null; }
}

let eleveActuel: string | null = null;
let derniereEcriture = 0;

/** Note que l'élève est actif (au plus une écriture toutes les 5 s). */
export function signalerActivite(force = false): void {
  if (!eleveActuel) return;
  const maintenant = Date.now();
  if (!force && maintenant - derniereEcriture < 5000) return;
  derniereEcriture = maintenant;
  try { localStorage.setItem(CLE_ACTIVITE, JSON.stringify({ id: eleveActuel, t: maintenant })); } catch {}
}

/**
 * Début du suivi pour un élève. Renvoie true si sa session doit être fermée tout de suite : il était déjà
 * connecté sur cet appareil et n'a rien fait depuis plus de 15 minutes (appareil éteint puis rallumé).
 * Un élève qui vient de se connecter repart de zéro, même si le précédent avait laissé une vieille date.
 */
export function commencerSuivi(id: string, maintenant: number): boolean {
  eleveActuel = id;
  const a = lireActivite();
  if (a && a.id === id && etatInactivite(a.t, maintenant) === 'fermer') return true;
  if (!a || a.id !== id) signalerActivite(true);
  return false;
}

export function arreterSuivi(): void {
  eleveActuel = null;
}

/** Délai entre deux prolongations de la session auprès du serveur, tant que l'élève est actif. */
export const PROLONGATION_MS = 2 * 60 * 1000;

/**
 * Message d'un lecteur YouTube intégré : renvoie la position de la vidéo (elle n'avance que pendant la
 * lecture), ou null si le message ne vient pas de YouTube ou n'en contient pas.
 */
export function positionYoutube(origine: string, donnees: unknown): number | null {
  try {
    const hote = new URL(origine).hostname;
    const youtube = ['youtube.com', 'youtube-nocookie.com'].some((d) => hote === d || hote.endsWith(`.${d}`));
    if (!youtube) return null;
    const d = typeof donnees === 'string' ? JSON.parse(donnees) : donnees;
    const t = (d as { info?: { currentTime?: unknown } } | null)?.info?.currentTime;
    return typeof t === 'number' ? t : null;
  } catch { return null; }
}

/** Un son joue (podcast, vidéo) ou Socrate parle : l'élève écoute, ce n'est pas de l'inactivité. */
export function ecouteEnCours(): boolean {
  try {
    if (typeof speechSynthesis !== 'undefined' && speechSynthesis.speaking) return true;
    return Array.from(document.querySelectorAll('audio, video')).some((m) => {
      const media = m as HTMLMediaElement;
      return !media.paused && !media.ended;
    });
  } catch { return false; }
}
