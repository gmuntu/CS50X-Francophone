// Animation d'accueil au lancement de SavoirIA (CGG+ Live, puis le logo SavoirIA qui s'allume, puis la salutation).
// Une fois par session du navigateur ; jamais sur les pages publiques de vérification ni les attestations.

export const CLE_SESSION = 'savoiria-accueil-vu';
export const CLASSE_ACCUEIL = 'accueil';

/** Pages où l'accueil n'est jamais montré (vérification publique d'un diplôme, attestation imprimable). */
export const SANS_ACCUEIL = /^\/(verifier|attestation|api)(\/|$)/;

/**
 * Petit script lancé AVANT le premier affichage (dans <head>) : s'il faut montrer l'accueil, il pose la classe
 * « accueil » sur <html> (un voile sombre couvre la page, sans éclair de la page derrière) et précharge le fond.
 */
export const SCRIPT_ACCUEIL = `try{if(!sessionStorage.getItem(${JSON.stringify(CLE_SESSION)})&&!${SANS_ACCUEIL.toString()}.test(location.pathname)){document.documentElement.classList.add(${JSON.stringify(CLASSE_ACCUEIL)});var l=document.createElement('link');l.rel='preload';l.as='image';l.href='/brand/cgg-live-fond.svg';document.head.appendChild(l)}}catch(e){}`;

/** Salutation écrite et dite. Prénom = premier mot du nom du compte ; sans compte : salutation générale. */
export function salutation(nom?: string | null): { ecrit: string; dit: string } {
  const prenom = (nom ?? '').trim().split(/\s+/)[0]?.replace(/[^\p{L}\p{M}'’-]/gu, '').slice(0, 40) ?? '';
  return prenom
    ? { ecrit: `Bonjour ${prenom}, bienvenue sur SavoirIA.`, dit: `Bonjour ${prenom}, bienvenue sur Savoir I A.` }
    : { ecrit: 'Bienvenue sur SavoirIA.', dit: 'Bienvenue sur Savoir I A.' };
}

/** Moments de la séquence (secondes depuis le début), environ 7 s :
 *  SavoirIA s'allume → il se réduit → « Propulsé par la technologie » → CGG+ Live (étoiles, « + ») → CGG+ Live
 *  s'efface → SavoirIA revient au centre, déjà allumé, avec un seul éclat → salutation. */
export const T = {
  courant: 0.3, livre: 1.95, halo: 2.35,
  reduit: 2.85, texte: 3.2, cgg: 3.5,
  etoiles: 3.75, pasEtoile: 0.04,
  crochets: 4.8, eclat: 5.35,
  finCgg: 5.85, retour: 6.05, eclatFinal: 6.45,
  // la phrase reste affichée au moins 2 s ; voix bloquée sans geste : on l'attend 2,5 s au plus avant de fermer
  salutation: 6.3, fin: 8.3, attenteGeste: 2.5, finMax: 10.5,
};
