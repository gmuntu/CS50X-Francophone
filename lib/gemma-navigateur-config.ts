// Gemma dans Chrome (LiteRT-LM Web, WebGPU), toujours en FP32 (FP16 = charabia sur la puce Intel du Chromebook).
// Par défaut « Gemma rapide » (E2B : 12-15 mots/s sur le Chromebook) ; « Gemma précis » (E4B : 6-8 mots/s)
// se choisit dans le sélecteur du moteur. Si E4B ne se charge pas : E2B ; puis Ollama sur l'ordinateur (lib/local-ai.ts).
export type ModeleGemma = 'e2b' | 'e4b';

export const MODELES_NAVIGATEUR = {
  e2b: { nom: 'gemma4:e2b', fichier: 'gemma-4-E2B-it-web.litertlm' },
  e4b: { nom: 'gemma4:e4b', fichier: 'gemma-4-E4B-it-web.litertlm' },
} as const;

export const MODELE_GEMMA_DEFAUT: ModeleGemma = 'e2b';
export const LIBELLES_MODELE_GEMMA: Record<ModeleGemma, string> = { e2b: 'Gemma rapide', e4b: 'Gemma précis' };

/** Modèles essayés dans l'ordre, selon le choix : précis -> E4B puis E2B ; rapide -> E2B seul. */
export const ordreModeles = (choix: ModeleGemma) =>
  choix === 'e4b' ? [MODELES_NAVIGATEUR.e4b, MODELES_NAVIGATEUR.e2b] : [MODELES_NAVIGATEUR.e2b];

export const FICHIERS_MODELES: readonly string[] = Object.values(MODELES_NAVIGATEUR).map((m) => m.fichier);

/** Clé du navigateur pour le choix rapide / précis (hors « socrate- » : survit à l'effacement des données hors ligne). */
export const CLE_MODELE_GEMMA = 'savoiria-gemma-modele';

/** Choix rapide (E2B, défaut) ou précis (E4B), gardé dans ce navigateur. */
export function lireModeleGemma(): ModeleGemma {
  let m: string | null = null;
  try { m = localStorage.getItem(CLE_MODELE_GEMMA); } catch {}
  return m === 'e4b' ? 'e4b' : MODELE_GEMMA_DEFAUT;
}

/** Adresse (sur cet ordinateur) des modèles et du moteur wasm. */
export const BASE_GEMMA_NAVIGATEUR = '/api/gemma-navigateur';

/** Taille de conversation : comme Ollama sur le poste (4096 jetons). */
export const CONTEXTE_GEMMA_NAVIGATEUR = 4096;

/** Événement émis quand le mode change, qu'une réponse arrive ou que Gemma de Chrome change d'état (badge, sélecteur). */
export const EVENEMENT_MOTEUR = 'savoiria-moteur-ia';

/** En-tête de /api/tutor : « 1 » = la réponse contient la consigne préparée, Chrome doit répondre lui-même. */
export const ENTETE_GEMMA_NAVIGATEUR = 'X-Savoiria-Gemma-Navigateur';
