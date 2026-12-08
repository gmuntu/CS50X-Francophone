import { envoyerTuteur, lireMode, messageErreurTuteur, prechargerGemmaNavigateur } from '@/lib/choix-moteur';
import { executerCommande, reconnaitreIci, type ResultatCommande } from '@/lib/commandes-navigateur';

// Socrate hors ligne : dialogue avec le petit serveur installé sur les ordinateurs SavoirIA
// (savoiria-voix.sh). Whisper (oreilles) -> Gemma (cerveau) -> Piper (voix), sans Internet.

export const SOCRATE_LOCAL = 'http://127.0.0.1:8765';

export type ModeSocrate = 'en-ligne' | 'local' | 'pause';

/** Vrai quand SavoirIA tourne sur l'ordinateur lui-même (installation hors ligne avec Gemma). */
export const ORDINATEUR_LOCAL = process.env.NEXT_PUBLIC_SAVOIRIA_LOCAL === '1';

/** Vrai si l'ordinateur a un Socrate local qui répond. */
export async function socrateLocalDisponible(delaiMs = 1500): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), delaiMs);
  try {
    const r = await fetch(`${SOCRATE_LOCAL}/sante`, { signal: ctrl.signal, cache: 'no-store' });
    return r.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(t);
  }
}

/** Choisit le bon « cerveau » : Internet -> Gemini ; sinon Socrate local s'il existe ; sinon pause. */
export async function detecterMode(): Promise<ModeSocrate> {
  // Sur l'ordinateur SavoirIA, le serveur du site parle déjà à Gemma : le chemin normal fonctionne.
  if (ORDINATEUR_LOCAL) return 'en-ligne';
  if (typeof navigator !== 'undefined' && navigator.onLine) return 'en-ligne';
  return (await socrateLocalDisponible()) ? 'local' : 'pause';
}

/** Ajoute un en-tête WAV à du PCM 16 bits mono (base64) -> WAV base64 pour Whisper. */
export function pcm16VersWav(pcmB64: string, taux = 16000): string {
  const pcm = Uint8Array.from(atob(pcmB64), (c) => c.charCodeAt(0));
  const buf = new ArrayBuffer(44 + pcm.length);
  const v = new DataView(buf);
  const ecrire = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  ecrire(0, 'RIFF'); v.setUint32(4, 36 + pcm.length, true); ecrire(8, 'WAVE'); ecrire(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, taux, true); v.setUint32(28, taux * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  ecrire(36, 'data'); v.setUint32(40, pcm.length, true);
  new Uint8Array(buf, 44).set(pcm);
  let bin = '';
  const o = new Uint8Array(buf);
  for (let i = 0; i < o.length; i += 0x8000) bin += String.fromCharCode(...o.subarray(i, i + 0x8000));
  return btoa(bin);
}

/**
 * Ordinateur d'école : Gemma lit le contexte du tuteur en arrière-plan dès l'ouverture de la page,
 * pour que la première question soit rapide. Ne fait rien en ligne.
 */
export function prechaufferTuteur(corps: { moduleId?: number; course?: string; week?: number; voix?: boolean; bureau?: boolean }): () => void {
  // Gemini forcé : Gemma ne servira pas, on ne le fait pas travailler pour rien.
  if (!ORDINATEUR_LOCAL || lireMode() === 'gemini') return () => {};
  // Petit délai : un élève qui ne fait que passer sur la page ne lance rien.
  const t = setTimeout(() => {
    prechargerGemmaNavigateur(); // déjà chargé pendant l'accueil : ne fait rien
    fetch('/api/tutor/prechauffer', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps) }).catch(() => {});
  }, 1500);
  return () => clearTimeout(t);
}

/** Voix de Socrate pour une phrase (/api/speech), ou '' si elle ne répond pas. */
async function voixDe(texte: string): Promise<string> {
  try {
    const s = await fetch('/api/speech', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: texte }) });
    return String((await s.json().catch(() => ({})))?.audioContent ?? '');
  } catch {
    return '';
  }
}

/**
 * Sur l'ordinateur SavoirIA, le site a déjà Whisper, Gemma et la voix de Socrate :
 * on passe par ses routes (micro -> /api/stt, réponse -> /api/tutor, voix -> /api/speech).
 * Marche aussi depuis un autre appareil relié au poste par le Wi-Fi.
 */
/** Fin d'un tour de parole : une commande vocale (« ouvre la semaine 3 ») peut demander une action après la voix. */
export type ResultatTour = ResultatCommande & { commande?: boolean };

// Dernière réponse de Socrate (texte et voix), pour la commande « répète » : rejouée sans rien recalculer.
let derniereReponse: { texte: string; audio: string }[] = [];

export async function demanderSocrateSite(
  corps: {
    audio: string; contexte?: string; moduleId?: number;
    /** « Demande au prof » : même Socrate qu'en ligne sur /agora, avec la mémoire de la conversation. */
    bureau?: boolean;
    /** Salle d'étude : explication ouverte (pas de méthode socratique) ; « expliquer » = l'élève explique. */
    salleEtude?: { mode?: 'expliquer' };
    historique?: { role: 'user' | 'assistant'; content: string }[];
    signal?: AbortSignal;
  },
  surQuestion: (texte: string) => void,
  surPhrase: (texte: string, audioB64: string) => void,
): Promise<ResultatTour | void> {
  const stt = await fetch('/api/stt', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ audio: corps.audio, format: 'pcm16' }),
    signal: corps.signal,
  });
  const reponseStt = await stt.json().catch(() => ({}));
  const question = String(reponseStt?.transcript ?? '').trim();
  if (!stt.ok) throw new Error(`Reconnaissance vocale indisponible (/api/stt HTTP ${stt.status} : ${String(reponseStt?.error ?? '').slice(0, 120)})`);
  surQuestion(question);
  if (!question) { surPhrase("Je n'ai pas bien entendu. Réessaie en parlant un peu plus près du micro.", ''); return; }

  // Chaque phrase complète est dite dès qu'elle est prête, dans l'ordre. La voix travaille à côté :
  // on continue de lire la réponse de Gemma sans l'attendre (sinon les deux se freinent).
  const dites: { texte: string; audio: string }[] = [];
  let suite = Promise.resolve();
  const direPhrase = async (phrase: string) => {
    const texte = phrase.replace(/[*_#`>]/g, '').trim();
    if (!texte || corps.signal?.aborted) return;
    const audio = await voixDe(texte);
    dites.push({ texte, audio });
    surPhrase(texte, audio);
  };
  const dire = (phrase: string) => { suite = suite.then(() => direPhrase(phrase)); };

  // Commandes vocales (« ouvre la semaine 3 », « lis-moi cette page », « répète »…) : liste fermée,
  // exécutée par le site. Toute autre phrase est une question pour Socrate.
  const commande = reconnaitreIci(question);
  if (commande) {
    const resultat = await executerCommande(commande, {
      dire,
      rejouer: () => {
        if (!derniereReponse.length) return false;
        for (const p of derniereReponse) surPhrase(p.texte, p.audio);
        return true;
      },
    });
    await suite;
    if (commande.action !== 'repeter' && dites.length) derniereReponse = dites;
    return { ...resultat, commande: true };
  }

  // Court : la route ajoute déjà le résumé de la semaine (attente plus courte sur le poste).
  const contexte = (corps.contexte ?? '').slice(0, 800);
  // Même conversation quel que soit le moteur choisi (Auto / Gemini / Gemma) : voir lib/choix-moteur.ts.
  const r = await envoyerTuteur(corps.salleEtude ? {
      // Le document (court) part comme donnée « approfondir » : le serveur applique la consigne d'explication.
      moduleId: corps.moduleId,
      voix: true,
      approfondir: { contexte: contexte || '(pas de document)', ...(corps.salleEtude.mode ? { mode: corps.salleEtude.mode } : {}) },
      messages: [...(corps.historique ?? []), { role: 'user', content: `(Question posée à voix haute : réponds en 2 ou 3 phrases courtes, sans code ni liste.)\n${question}` }],
    } : corps.bureau ? {
      // La consigne et le contenu de la leçon sont ajoutés par le serveur ; ici, seulement la conversation.
      moduleId: corps.moduleId,
      voix: true,
      bureau: true,
      messages: [...(corps.historique ?? []), { role: 'user', content: question }],
    } : {
      moduleId: corps.moduleId,
      voix: true, // contexte court sur le poste : réponse orale de 2 ou 3 phrases
      messages: [{ role: 'user', content: contexte
        ? `(Question posée à voix haute : réponds en 2 ou 3 phrases courtes, sans code ni liste.)\nContexte : ${contexte}\n\nQuestion : ${question}`
        : `(Question posée à voix haute : réponds en 2 ou 3 phrases courtes, sans code ni liste.)\n${question}` }],
    }, corps.signal);
  let msg: string | null = null;
  if (!r.ok) {
    // Mode « Gemini » forcé sans Gemini : Socrate le dit à voix haute plutôt que de changer de moteur.
    msg = await messageErreurTuteur(r);
    if (msg?.startsWith('Gemini indisponible')) { surPhrase(msg, await voixDe(msg)); return; }
  }
  if (!r.ok || !r.body) throw new Error(`Socrate indisponible (/api/tutor HTTP ${r.status}${msg ? ` : ${msg.slice(0, 120)}` : ''})`);

  const lecteur = r.body.getReader();
  const dec = new TextDecoder();
  let reste = '';
  let texte = '';
  let premier = true;
  for (;;) {
    const { value, done } = await lecteur.read();
    if (done) break;
    reste += dec.decode(value, { stream: true });
    const lignes = reste.split('\n');
    reste = lignes.pop() ?? '';
    for (const l of lignes) {
      if (!l.startsWith('data: ') || l.includes('[DONE]')) continue;
      try { texte += JSON.parse(l.slice(6))?.choices?.[0]?.delta?.content ?? ''; } catch {}
    }
    let fin = texte.search(/[.!?…](\s|$)(?![\s\S]*[.!?…](\s|$))/);
    // Première prise de parole : sans attendre la fin de la phrase, on dit déjà le premier morceau
    // (jusqu'à une virgule, après 30 caractères au moins). La voix démarre ~2 s plus tôt.
    if (fin < 0 && premier) { const m = /^[\s\S]{30,}?[,;:](?=\s)/.exec(texte); if (m) fin = m[0].length - 1; }
    if (fin >= 0) { premier = false; const phrases = texte.slice(0, fin + 1); texte = texte.slice(fin + 1); dire(phrases); }
  }
  dire(texte);
  await suite;
  if (dites.length) derniereReponse = dites;
}

/**
 * Pose une question au Socrate local. La réponse arrive phrase par phrase,
 * chacune avec son audio (voix de Socrate) prêt à jouer.
 */
export async function demanderSocrateLocal(
  corps: { texte?: string; audio?: string; contexte?: string },
  surQuestion: (texte: string) => void,
  surPhrase: (texte: string, audioB64: string) => void,
): Promise<void> {
  const r = await fetch(`${SOCRATE_LOCAL}/demander-flux`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(corps),
  });
  if (!r.ok || !r.body) throw new Error('Socrate local indisponible');
  const lecteur = r.body.getReader();
  const dec = new TextDecoder();
  let reste = '';
  while (true) {
    const { value, done } = await lecteur.read();
    if (done) break;
    reste += dec.decode(value, { stream: true });
    const lignes = reste.split('\n');
    reste = lignes.pop() ?? '';
    for (const l of lignes) {
      if (!l.trim()) continue;
      const e = JSON.parse(l);
      if (e.type === 'question') surQuestion(e.texte ?? '');
      if (e.type === 'phrase') surPhrase(e.texte ?? '', e.audio ?? '');
    }
  }
}

// Questions notées sans Internet ni Socrate local : on les garde pour plus tard.
const CLE = 'socrate-questions-en-attente';
export function noterQuestion(question: string, module: string) {
  try {
    const liste = JSON.parse(localStorage.getItem(CLE) || '[]');
    liste.push({ question, module, date: new Date().toISOString() });
    localStorage.setItem(CLE, JSON.stringify(liste));
  } catch {}
}
export function questionsEnAttente(): { question: string; module: string }[] {
  try { return JSON.parse(localStorage.getItem(CLE) || '[]'); } catch { return []; }
}
export function viderQuestionsEnAttente() {
  try { localStorage.removeItem(CLE); } catch {}
}
