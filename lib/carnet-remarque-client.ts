// Ce que Socrate retient seul, côté navigateur. Chaque question écrite passe par envoyerTuteur
// (lib/choix-moteur.ts), qui appelle suivreEchange. Quand l'élève ne pose plus de question depuis 90 s, ou
// quitte l'onglet, l'échange est envoyé à /api/carnet (action « remarquer ») : Socrate note au plus une phrase.
// La conversation vocale en direct (Gemini Live) appelle remarquerMaintenant à la fin de la conversation.
// Jamais pendant la défense orale : elle ne passe ni par envoyerTuteur ni par le tuteur vocal.
import { QUESTIONS_MIN } from '@/lib/carnet-texte';

type Message = { role: 'user' | 'assistant'; content: string };

/** Silence après lequel l'échange est considéré comme fini. */
export const ATTENTE_MS = 90_000;

let minuteur: ReturnType<typeof setTimeout> | null = null;
let enAttente: Message[] | null = null;
// Nombre de questions de l'élève lors de la dernière remarque (pour ne pas relire deux fois le même échange).
let questionsVues = 0;

const questions = (m: Message[]) => m.filter((x) => x.role === 'user').length;

function propres(liste: unknown): Message[] {
  return (Array.isArray(liste) ? liste : [])
    .map((m: any) => ({ role: (m?.role === 'assistant' || m?.role === 'model' ? 'assistant' : 'user') as Message['role'], content: String(m?.content ?? '') }))
    .filter((m) => m.content.trim());
}

/** Texte complet d'une réponse en flux (`data: {choices:[{delta:{content}}]}`). */
async function lireFlux(r: Response): Promise<string> {
  const brut = await r.text();
  let texte = '';
  for (const l of brut.split('\n')) {
    if (!l.startsWith('data: ') || l === 'data: [DONE]') continue;
    try { texte += JSON.parse(l.slice(6))?.choices?.[0]?.delta?.content ?? ''; } catch {}
  }
  return texte;
}

const poster = (corps: Record<string, unknown>) => fetch('/api/carnet', {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps),
}).then((r) => (r.ok ? r.json() : null)).catch(() => null);

/** Envoie l'échange pour une remarque. Sur l'ordinateur d'école, Gemma dans Chrome l'écrit s'il est chargé. */
async function envoyer(messages: Message[]) {
  const local = process.env.NEXT_PUBLIC_SAVOIRIA_LOCAL === '1';
  const gn = local ? await import('@/lib/gemma-navigateur').catch(() => null) : null;
  const navigateur = gn ? await gn.gemmaNavigateurPret(0) : false;
  const d = await poster({ action: 'remarquer', messages: messages.slice(-30), ...(navigateur ? { navigateur: true } : {}) });
  const p = d?.preparation;
  if (!gn || !p || typeof p.systeme !== 'string' || typeof p.texte !== 'string') return;
  const fait = await gn.repondreGemmaNavigateur({ systeme: p.systeme, messages: [{ role: 'user', content: p.texte }], maxTokens: 64 });
  if (!fait) return;
  const texte = await lireFlux(fait.reponse).catch(() => '');
  if (texte.trim()) await poster({ action: 'remarque_gemma', texte });
}

/** Lance la remarque tout de suite si l'échange contient assez de nouvelles questions. */
export function remarquerMaintenant(liste?: unknown) {
  if (minuteur) { clearTimeout(minuteur); minuteur = null; }
  const messages = liste === undefined ? enAttente : propres(liste);
  enAttente = null;
  if (!messages) return;
  const n = questions(messages);
  if (n < questionsVues) questionsVues = 0; // nouvelle conversation
  if (n - questionsVues < QUESTIONS_MIN) return;
  questionsVues = n;
  envoyer(messages).catch(() => {});
}

let ecoute = false;
/** À chaque question envoyée à Socrate : la remarque attendra 90 s de silence (ou que l'élève quitte l'onglet). */
export function suivreEchange(liste: unknown) {
  if (typeof window === 'undefined' || !Array.isArray(liste)) return;
  enAttente = propres(liste);
  if (minuteur) clearTimeout(minuteur);
  minuteur = setTimeout(() => remarquerMaintenant(), ATTENTE_MS);
  if (!ecoute && typeof document !== 'undefined') {
    ecoute = true;
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && enAttente) remarquerMaintenant(); });
  }
}

/** Pour les tests. */
export function reinitialiserRemarques() {
  if (minuteur) clearTimeout(minuteur);
  minuteur = null; enAttente = null; questionsVues = 0;
}
