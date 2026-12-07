// Gemma dans Chrome (LiteRT-LM Web, WebGPU) : modèles essayés dans l'ordre, le premier qui se charge répond.
// Ensuite, en secours : Ollama sur l'ordinateur (lib/local-ai.ts).
export const MODELES_NAVIGATEUR = [
  { nom: 'gemma4:e4b', fichier: 'gemma-4-E4B-it-web.litertlm' },
  { nom: 'gemma4:e2b', fichier: 'gemma-4-E2B-it-web.litertlm' },
] as const;

export const FICHIERS_MODELES: readonly string[] = MODELES_NAVIGATEUR.map((m) => m.fichier);

/** Adresse (sur cet ordinateur) des modèles et du moteur wasm. */
export const BASE_GEMMA_NAVIGATEUR = '/api/gemma-navigateur';

/** Taille de conversation : comme Ollama sur le poste (4096 jetons). */
export const CONTEXTE_GEMMA_NAVIGATEUR = 4096;

/** Événement émis quand le mode change, qu'une réponse arrive ou que Gemma de Chrome change d'état (badge, sélecteur). */
export const EVENEMENT_MOTEUR = 'savoiria-moteur-ia';

/** En-tête de /api/tutor : « 1 » = la réponse contient la consigne préparée, Chrome doit répondre lui-même. */
export const ENTETE_GEMMA_NAVIGATEUR = 'X-Savoiria-Gemma-Navigateur';
