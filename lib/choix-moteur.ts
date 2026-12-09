// Choix du « cerveau » de Socrate, côté navigateur : Auto (défaut), Gemini, ou Gemma local.
// Réglé dans l'administration (/admin/moteur-ia), dans le profil (Réglages avancés) et, sur l'ordinateur
// SavoirIA, en cliquant le badge près de Socrate. Toutes les questions écrites et vocales à Socrate passent par
// envoyerTuteur() : la même conversation est envoyée quel que soit le moteur.

import {
  CLE_MODELE_GEMMA, ENTETE_GEMMA_NAVIGATEUR, EVENEMENT_MOTEUR, LIBELLES_MODELE_GEMMA, lireModeleGemma, type ModeleGemma,
} from '@/lib/gemma-navigateur-config';
import { suivreEchange } from '@/lib/carnet-remarque-client';

export { EVENEMENT_MOTEUR, LIBELLES_MODELE_GEMMA, lireModeleGemma, type ModeleGemma };

export type ModeMoteur = 'auto' | 'gemini' | 'gemma';

/** Clé du navigateur. Elle ne commence pas par « socrate- » : le réglage survit à l'effacement des données hors ligne (lib/offline.ts). */
export const CLE_MOTEUR = 'savoiria-moteur-ia';

/** Gemma n'existe que sur l'ordinateur SavoirIA (installation de l'école). */
export const GEMMA_POSSIBLE = process.env.NEXT_PUBLIC_SAVOIRIA_LOCAL === '1';

const MODES: readonly ModeMoteur[] = ['auto', 'gemini', 'gemma'];

export function lireMode(): ModeMoteur {
  let m: string | null = null;
  try { m = localStorage.getItem(CLE_MOTEUR); } catch {}
  if (!m || !(MODES as readonly string[]).includes(m)) return 'auto';
  if (m === 'gemma' && !GEMMA_POSSIBLE) return 'auto';
  return m as ModeMoteur;
}

export function ecrireMode(m: ModeMoteur) {
  if (m === 'gemma' && !GEMMA_POSSIBLE) return;
  try { localStorage.setItem(CLE_MOTEUR, m); } catch {}
  signaler();
}

/**
 * « Gemma rapide » (E2B, défaut) ou « Gemma précis » (E4B) dans Chrome. Si un modèle est déjà chargé,
 * Chrome le remplace par le modèle choisi (après la réponse en cours).
 */
export function ecrireModeleGemma(m: ModeleGemma) {
  if (!GEMMA_POSSIBLE || lireModeleGemma() === m) return;
  try { localStorage.setItem(CLE_MODELE_GEMMA, m); } catch {}
  signaler();
  import('@/lib/gemma-navigateur').then((g) => g.changerModeleGemmaNavigateur()).catch(() => {});
}

let dernierMoteur: string | null = null;
/** Moteur qui a vraiment répondu au dernier tour ('gemini', 'gemma4:e2b', 'gemini-live'…), ou null. */
export const lireDernierMoteur = () => dernierMoteur;

function signaler() {
  try { window.dispatchEvent(new CustomEvent(EVENEMENT_MOTEUR, { detail: { mode: lireMode(), moteur: dernierMoteur } })); } catch {}
}

/** Note le moteur réellement utilisé (ex. Gemini Live dans le tuteur vocal) et prévient le badge. */
export function noterMoteur(moteur: string | null) {
  dernierMoteur = moteur;
  signaler();
}

/** Abonnement aux changements (pour useSyncExternalStore) : même onglet et autres onglets. */
export function abonnerMoteur(rappel: () => void): () => void {
  window.addEventListener(EVENEMENT_MOTEUR, rappel);
  window.addEventListener('storage', rappel);
  return () => { window.removeEventListener(EVENEMENT_MOTEUR, rappel); window.removeEventListener('storage', rappel); };
}

/** Nom court affiché, toujours avec l'endroit où Gemma tourne :
 *  'gemma4:e4b (Chrome)' -> 'Gemma e4b (Chrome)' ; 'gemma4:e2b' (réponse du serveur) -> 'Gemma e2b (Ollama)'. */
export function libelleMoteur(moteur: string | null | undefined): string {
  if (!moteur) return '';
  if (moteur === 'gemini') return 'Gemini';
  if (moteur === 'gemini-live') return 'Gemini Live';
  const chrome = /\s*\(Chrome\)$/.test(moteur);
  const g = moteur.replace(/\s*\(Chrome\)$/, '').match(/^gemma\d*:?(.*)$/i);
  if (g) return `${g[1] ? `Gemma ${g[1]}` : 'Gemma'} (${chrome ? 'Chrome' : 'Ollama'})`;
  return moteur.slice(0, 30);
}

export const LIBELLES_MODE: Record<ModeMoteur, string> = { auto: 'Auto', gemini: 'Gemini', gemma: 'Gemma local' };

/**
 * Lance tout de suite le chargement de Gemma dans Chrome (une seule fois par onglet), sans attendre la
 * première question : pendant l'animation d'accueil, ou en arrivant sur une page de Socrate.
 * Rien si Gemini est choisi ou hors de l'ordinateur SavoirIA.
 */
export function prechargerGemmaNavigateur(): void {
  if (!GEMMA_POSSIBLE || typeof window === 'undefined' || lireMode() === 'gemini') return;
  import('@/lib/gemma-navigateur').then((g) => g.chargerGemmaNavigateur()).catch(() => {});
}

/**
 * Pose la question à Socrate (/api/tutor) avec le moteur choisi. Lit dans la réponse le moteur qui a
 * vraiment répondu (en-tête X-Savoiria-Moteur), le garde en mémoire et prévient le badge.
 * Sur l'ordinateur SavoirIA, si Gemma est chargé dans Chrome (lib/gemma-navigateur.ts), le serveur renvoie
 * la consigne préparée et Chrome répond lui-même ; en cas d'échec, la question repart vers Ollama.
 * La réponse a toujours le même format, quel que soit le moteur.
 */
export async function envoyerTuteur(corps: Record<string, unknown>, signal?: AbortSignal): Promise<Response> {
  // Fin de l'échange (90 s sans question) : Socrate notera au plus une phrase utile dans le carnet.
  suivreEchange(corps.messages);
  const horsLigne = typeof navigator !== 'undefined' && navigator.onLine === false;
  const mode = lireMode();
  const gn = GEMMA_POSSIBLE && mode !== 'gemini' ? await import('@/lib/gemma-navigateur') : null;
  // Gemma répondra (« Gemma local », ou « Auto » sans Internet) : on attend que Chrome finisse de le charger
  // (20 s au plus) plutôt que de passer à Ollama. « Auto » avec Internet n'attend pas : Gemini répond.
  const attendre = mode === 'gemma' || (mode === 'auto' && horsLigne);
  const navigateur = gn ? await gn.gemmaNavigateurPret(attendre ? 20_000 : 0) : false;
  const demander = (avecNavigateur: boolean) => fetch('/api/tutor', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...corps, moteur: mode, horsLigne, ...(avecNavigateur ? { navigateur: true } : {}) }),
    signal,
  });
  let r = await demander(navigateur);
  if (gn && r.ok && r.headers.get(ENTETE_GEMMA_NAVIGATEUR) === '1') {
    const fait = await gn.repondreGemmaNavigateur(await r.json(), signal);
    if (fait) {
      noterMoteur(fait.moteur);
      return fait.reponse;
    }
    if (signal?.aborted) throw new DOMException('Réponse interrompue', 'AbortError');
    r = await demander(false); // Gemma de Chrome en échec : Ollama répond
  }
  const moteur = r.headers.get('X-Savoiria-Moteur');
  if (r.ok && moteur) noterMoteur(moteur);
  return r;
}

/** Message d'erreur lisible renvoyé par /api/tutor (ex. « Gemini indisponible : … »), ou null. */
export async function messageErreurTuteur(r: Response): Promise<string | null> {
  const d = await r.clone().json().catch(() => null);
  return typeof d?.error === 'string' ? d.error : null;
}
