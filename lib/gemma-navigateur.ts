// Gemma dans Chrome (LiteRT-LM Web, sur la carte graphique via WebGPU), seulement sur l'ordinateur SavoirIA.
// Le modèle est chargé UNE fois par onglet et reste en mémoire quand l'élève change de page (ce module vit
// tant que l'onglet est ouvert : la navigation du site ne recharge pas la page). Par défaut E2B (« Gemma
// rapide ») ; « Gemma précis » charge E4B, puis E2B s'il ne passe pas. Si aucun ne se charge (pas de WebGPU,
// mémoire insuffisante), /api/tutor répond avec Ollama comme avant.
// Calcul forcé en FP32 : en FP16, la puce Intel du Chromebook produit du charabia (essais des 2026-12-06 et 07).

import type { Engine } from '@litert-lm/core';
import type { PreparationGemma } from '@/lib/gemini-tuteur';
import {
  BASE_GEMMA_NAVIGATEUR, CONTEXTE_GEMMA_NAVIGATEUR, EVENEMENT_MOTEUR, lireModeleGemma, ordreModeles,
} from '@/lib/gemma-navigateur-config';

export type EtatGemmaNavigateur = 'inactif' | 'chargement' | 'pret' | 'indisponible';

let etat: EtatGemmaNavigateur = 'inactif';
let moteur: Engine | null = null;
let modele: string | null = null;
let chargement: Promise<boolean> | null = null;
// Pourquoi le modèle choisi n'est pas utilisé (pas de carte graphique, mémoire…) : affiché dans le sélecteur près de Socrate.
let raison = '';
// Une seule réponse à la fois sur la carte graphique.
let file: Promise<void> = Promise.resolve();

export const etatGemmaNavigateur = () => etat;
export const modeleGemmaNavigateur = () => modele;
export const raisonGemmaNavigateur = () => raison;

/** Change l'état et prévient le badge et le sélecteur. */
function changer(e: EtatGemmaNavigateur, r = raison) {
  etat = e;
  raison = r;
  try { window.dispatchEvent(new CustomEvent(EVENEMENT_MOTEUR)); } catch {}
}
const message = (e: unknown) => String((e as Error)?.message ?? e).slice(0, 160);

/** Nom affiché par le badge : 'gemma4:e4b' -> « Gemma e4b (Chrome) » (voir libelleMoteur). */
export const nomMoteurNavigateur = (m: string) => `${m} (Chrome)`;

/** WebGPU avec une vraie carte graphique (pas l'émulation logicielle, beaucoup trop lente). Renvoie '' si oui, sinon la raison. */
async function carteGraphique(): Promise<string> {
  try {
    const gpu = (navigator as any).gpu;
    if (!gpu) return 'WebGPU absent de ce navigateur';
    const a = await gpu.requestAdapter({ powerPreference: 'high-performance' });
    if (!a) return 'aucune carte graphique disponible pour WebGPU';
    return a.info?.isFallbackAdapter === true ? 'carte graphique logicielle seulement (trop lente)' : '';
  } catch (e) {
    return `WebGPU en erreur : ${message(e)}`;
  }
}

// Le moteur wasm n'est chargé qu'une fois, même si l'élève change de modèle.
let wasm: Promise<typeof import('@litert-lm/core')> | null = null;
const moteurWasm = () => (wasm ??= import('@litert-lm/core').then(async (lib) => {
  await lib.loadLiteRtLm(`${BASE_GEMMA_NAVIGATEUR}/wasm/`);
  return lib;
}).catch((e) => { wasm = null; throw e; }));

/** Charge le modèle choisi (rapide = E2B, précis = E4B puis E2B). Résout true si un modèle est prêt. */
async function charger(): Promise<boolean> {
  if (typeof window === 'undefined') { etat = 'indisponible'; return false; }
  const sansCarte = await carteGraphique();
  if (sansCarte) { changer('indisponible', sansCarte); console.warn(`[SavoirIA] Gemma dans Chrome : ${sansCarte}`); return false; }
  changer('chargement', '');
  const echecs: string[] = [];
  try {
    const lib = await moteurWasm();
    for (const m of ordreModeles(lireModeleGemma())) {
      try {
        moteur = await lib.Engine.create({
          model: `${BASE_GEMMA_NAVIGATEUR}/modeles/${m.fichier}`,
          activationDataType: lib.ActivationDataType.FLOAT32,
          mainExecutorSettings: { maxNumTokens: CONTEXTE_GEMMA_NAVIGATEUR },
        });
        modele = m.nom;
        changer('pret', echecs.join(' ; '));
        return true;
      } catch (e) {
        echecs.push(`${m.nom} ne se charge pas : ${message(e)}`);
        console.warn(`[SavoirIA] Gemma ${m.nom} ne se charge pas dans Chrome :`, e);
      }
    }
  } catch (e) {
    echecs.push(`moteur de Chrome en erreur : ${message(e)}`);
    console.warn('[SavoirIA] Moteur Gemma de Chrome indisponible :', e);
  }
  changer('indisponible', echecs.join(' ; '));
  return false;
}

/** Lance le chargement (une seule fois par onglet). Résout true si un modèle est prêt. */
export function chargerGemmaNavigateur(): Promise<boolean> {
  return (chargement ??= charger());
}

/**
 * L'élève a choisi « Gemma rapide » ou « Gemma précis » : si un modèle est déjà chargé (ou en cours),
 * on attend la fin de la réponse en cours, on libère la mémoire, puis on charge le modèle choisi.
 * Rien à faire si rien n'est encore chargé : le prochain chargement prendra le bon modèle.
 */
export function changerModeleGemmaNavigateur(): Promise<boolean> {
  const avant = chargement;
  if (!avant) return Promise.resolve(false);
  chargement = (async () => {
    await avant.catch(() => false);
    if (etat === 'pret' && modele === ordreModeles(lireModeleGemma())[0].nom) return true;
    changer('chargement', '');
    // Attendre la réponse en cours : on prend notre tour dans la file de la carte graphique.
    const precedent = file;
    let liberer!: () => void;
    file = new Promise<void>((ok) => { liberer = ok; });
    await precedent;
    const ancien = moteur;
    moteur = null;
    modele = null;
    await ancien?.delete().catch(() => {});
    liberer();
    return charger();
  })();
  return chargement;
}

/** Vrai si Gemma est prêt dans Chrome ; attend au plus `attenteMs` un chargement en cours. */
export async function gemmaNavigateurPret(attenteMs = 20_000): Promise<boolean> {
  if (etat === 'pret') return true;
  if (etat === 'indisponible') return false;
  if (attenteMs <= 0) { void chargerGemmaNavigateur(); return false; }
  let t: ReturnType<typeof setTimeout> | undefined;
  const delai = new Promise<boolean>((ok) => { t = setTimeout(() => ok(false), attenteMs); });
  const pret = await Promise.race([chargerGemmaNavigateur(), delai]);
  clearTimeout(t);
  return pret;
}

/** Abandon : Gemma ne servira plus dans cet onglet (Ollama prend le relais), et la mémoire est libérée. */
function abandonner(pourquoi = 'réponse impossible dans Chrome') {
  changer('indisponible', pourquoi);
  const m = moteur;
  moteur = null;
  m?.delete().catch(() => {});
}

const enc = new TextEncoder();
/** Texte d'un morceau de réponse LiteRT-LM (le dernier morceau n'en a pas : il dit seulement comment le tour finit). */
const textePartie = (m: any): string => (typeof m?.content === 'string' ? m.content
  : (Array.isArray(m?.content) ? m.content : []).map((c: any) => (c?.type === 'text' ? c.text ?? '' : '')).join(''));
const ligne = (contenu: string) => enc.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: contenu } }] })}\n\n`);

/**
 * Fait répondre Gemma dans Chrome. Renvoie une Response au même format que /api/tutor (flux
 * `data: {choices:[{delta:{content}}]}` puis `data: [DONE]`), ou null si Gemma échoue avant son
 * premier mot (l'appelant demande alors à Ollama).
 */
export async function repondreGemmaNavigateur(p: PreparationGemma, signal?: AbortSignal): Promise<{ reponse: Response; moteur: string } | null> {
  if (etat !== 'pret' || !moteur || !modele) return null;
  const avant = file;
  let liberer!: () => void;
  file = new Promise<void>((ok) => { liberer = ok; });
  await avant;
  if (signal?.aborted || !moteur) { liberer(); return null; }

  let conv: Awaited<ReturnType<Engine['createConversation']>> | null = null;
  let lecteur: ReadableStreamDefaultReader<any> | null = null;
  let fini = false;
  const terminer = () => {
    if (fini) return;
    fini = true;
    lecteur?.cancel().catch(() => {});
    conv?.delete().catch(() => {});
    liberer();
  };

  try {
    const historique = p.messages.slice(0, -1);
    const derniere = p.messages[p.messages.length - 1];
    conv = await moteur.createConversation({
      preface: { messages: [{ role: 'system', content: p.systeme }, ...historique] },
      sessionConfig: { maxOutputTokens: p.maxTokens },
    });
    lecteur = conv.sendMessageStreaming(derniere?.content ?? '').getReader();
    // Le premier morceau de texte : avant lui, un échec renvoie vers Ollama sans que l'élève le voie.
    let premier = '';
    while (!premier) {
      const { done, value } = await lecteur.read();
      if (done) break;
      premier = textePartie(value);
    }
    if (!premier) throw new Error('réponse vide');

    const flux = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(ligne(premier));
        signal?.addEventListener('abort', () => {
          try { controller.error(new DOMException('Réponse interrompue', 'AbortError')); } catch {}
          terminer();
        }, { once: true });
      },
      async pull(controller) {
        try {
          // Lire jusqu'au prochain texte : un morceau sans texte (fin de tour) ne doit pas bloquer le flux.
          for (;;) {
            const { done, value } = await lecteur!.read();
            if (done) {
              controller.enqueue(enc.encode('data: [DONE]\n\n'));
              controller.close();
              terminer();
              return;
            }
            const texte = textePartie(value);
            if (texte) { controller.enqueue(ligne(texte)); return; }
          }
        } catch (e) {
          try { controller.error(e); } catch {}
          terminer();
        }
      },
      cancel() { terminer(); },
    });
    return {
      reponse: new Response(flux, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } }),
      moteur: nomMoteurNavigateur(modele),
    };
  } catch (e) {
    terminer();
    if (signal?.aborted) return null;
    console.warn('[SavoirIA] Gemma dans Chrome a échoué, Ollama prend le relais :', e);
    abandonner(`réponse impossible dans Chrome : ${message(e)}`);
    return null;
  }
}
