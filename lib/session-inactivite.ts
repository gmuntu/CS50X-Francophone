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
 * L'appareil le retient (la page de connexion perd l'adresse d'origine) ; « ?kiosque=0 » l'oublie.
 */
export function retenirKiosque(recherche: string): void {
  try {
    const v = new URLSearchParams(recherche).get('kiosque');
    if (v === '1') localStorage.setItem(CLE_KIOSQUE, '1');
    else if (v === '0') localStorage.removeItem(CLE_KIOSQUE);
  } catch {}
}

/** Appareil partagé : ordinateur SavoirIA d'école ou Chromebook en kiosque. */
export function appareilPartage(): boolean {
  if (ORDINATEUR_LOCAL) return true;
  try { return localStorage.getItem(CLE_KIOSQUE) === '1'; } catch { return false; }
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
