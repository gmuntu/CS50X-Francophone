// Ce que Socrate retient seul : à la fin d'un échange (l'élève ne pose plus de question depuis 90 s), le
// navigateur envoie la conversation à /api/carnet (action « remarquer »). Le modèle écrit au plus une phrase
// sur la façon d'apprendre de l'élève ; elle est filtrée (rien de sensible, pas de doublon) puis enregistrée.
// - Site en ligne : Gemini.
// - Ordinateur d'école : Gemma (Ollama, via lib/local-ai.ts), ou Gemma dans Chrome (le serveur renvoie alors la
//   consigne et Chrome écrit la remarque lui-même).
// La conversation n'est jamais gardée : seule la remarque l'est.
import { ajouterRemarque, CONSIGNE_REMARQUE, lireNotes, texteRemarque, type Note } from '@/lib/carnet';
import { QUESTIONS_MIN } from '@/lib/carnet-texte';
import { depasse } from '@/lib/quota';
import { bornerMessages } from '@/lib/tuteur-consigne';

/** Remarques demandées au modèle par élève et par jour (garde-fou coût). */
export const REMARQUES_PAR_JOUR = 20;

const LOCAL = () => process.env.SAVOIRIA_LOCAL === '1';
const interceptionLocale = () => (globalThis as any).__savoiriaLocal === true;

export type PreparationRemarque = { systeme: string; texte: string };

/**
 * Prépare la demande de remarque : null si l'échange est trop court ou si la limite du jour est atteinte.
 * Le compteur du jour n'avance que pour un échange assez long.
 */
export async function preparerRemarque(userId: string, messagesBruts: unknown): Promise<PreparationRemarque | null> {
  const messages = bornerMessages(messagesBruts);
  if (messages.filter((m) => m.role === 'user').length < QUESTIONS_MIN) return null;
  if (await depasse(`carnet-remarque:${userId}:${new Date().toISOString().slice(0, 10)}`, REMARQUES_PAR_JOUR, 24 * 3600_000)) return null;
  const deja = (await lireNotes(userId)).filter((n) => n.origine === 'socrate').map((n) => n.texte);
  return { systeme: CONSIGNE_REMARQUE, texte: texteRemarque(messages, deja) };
}

/** Demande la remarque au modèle du serveur (Gemini en ligne, Gemma via Ollama sur l'ordinateur d'école). */
async function demanderAuModele(p: PreparationRemarque): Promise<string | null> {
  // Ordinateur d'école sans l'interception locale : on n'envoie RIEN chez Google.
  if (LOCAL() && !interceptionLocale()) return null;
  const cle = LOCAL() ? 'local' : process.env.GEMINI_API_KEY || process.env.EMINI_API_KEY;
  if (!cle) return null;
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-3.6-flash:generateContent?key=${cle}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: p.systeme }] },
      contents: [{ role: 'user', parts: [{ text: p.texte }] }],
      generationConfig: { temperature: 0.2, maxOutputTokens: 512 },
    }),
  }).catch(() => null);
  if (!r?.ok) return null;
  const d = await r.json().catch(() => null);
  return (d?.candidates?.[0]?.content?.parts ?? []).filter((x: any) => !x?.thought).map((x: any) => x?.text ?? '').join('') || null;
}

/** Écrit la remarque avec le modèle du serveur et l'enregistre. Renvoie la remarque gardée, ou null. */
export async function remarquerSurServeur(userId: string, p: PreparationRemarque): Promise<Note | null> {
  const sortie = await demanderAuModele(p).catch(() => null);
  return sortie ? ajouterRemarque(userId, sortie) : null;
}
