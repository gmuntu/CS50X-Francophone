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

/** Moments de la séquence (secondes depuis le début). */
export const T = {
  etoiles: 0.45, pasEtoile: 0.045,
  crochets: 1.55, eclat: 2.1,
  finCgg: 2.65,
  savoiria: 3.0, courant: 3.25,
  livre: 4.95, halo: 5.4,
  salutation: 5.45, fin: 6.6, finMax: 10,
};
