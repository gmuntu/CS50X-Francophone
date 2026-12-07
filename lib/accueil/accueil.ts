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
  // la phrase reste affichée au moins 2 s, puis jusqu'à ce que l'élève touche l'écran, clique ou appuie sur une touche
  salutation: 6.3, fin: 8.3,
  // filet de sécurité : si la voix du système ne signale jamais sa fin, on la considère finie après ce délai
  paroleMax: 15,
};

/** Fin de l'accueil : la phrase n'est jamais coupée, et on n'entre sur le site qu'après un geste de l'élève.
 *  - voix autorisée : elle est dite ; ensuite « Touchez l'écran pour commencer » ; le geste fait entrer ;
 *  - voix bloquée par Chrome (aucun clic depuis le lancement) : le premier geste la lance, on entre à la fin de la phrase ;
 *  - un geste pendant la phrase ne la coupe pas : on entre quand elle se termine.
 *  Les gestes faits avant la salutation ne comptent pas. « Passer » et Échap restent une sortie immédiate. */
export type EtatAccueil = { parole: 'avant' | 'enCours' | 'bloquee' | 'finie'; minimum: boolean; geste: boolean };
export type EvenementAccueil = 'debutParole' | 'bloquee' | 'finParole' | 'minimum' | 'geste';
export const ACCUEIL_DEPART: EtatAccueil = { parole: 'avant', minimum: false, geste: false };

export function suiteAccueil(e: EtatAccueil, ev: EvenementAccueil): { etat: EtatAccueil; parler: boolean; fermer: boolean } {
  let etat = e;
  let parler = false;
  if (ev === 'debutParole') etat = { ...e, parole: 'enCours' };
  else if (ev === 'bloquee') etat = { ...e, parole: 'bloquee' };
  else if (ev === 'finParole') etat = { ...e, parole: 'finie' };
  else if (ev === 'minimum') etat = { ...e, minimum: true };
  else if (ev === 'geste' && e.parole === 'bloquee') { etat = { ...e, parole: 'enCours', geste: true }; parler = true; }
  else if (ev === 'geste' && e.parole !== 'avant') etat = { ...e, geste: true };
  return { etat, parler, fermer: etat.parole === 'finie' && etat.minimum && etat.geste };
}

/** « Touchez l'écran pour commencer » : voix bloquée (le toucher la lancera), ou phrase finie et pas encore de geste. */
export const indiceAccueil = (e: EtatAccueil) => e.parole === 'bloquee' || (e.parole === 'finie' && e.minimum && !e.geste);
export const TEXTE_INDICE = "Touchez l'écran pour commencer";
