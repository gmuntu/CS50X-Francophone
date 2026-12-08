// Exécution des commandes vocales de Socrate, dans le navigateur de l'élève.
// Chaque action est écrite ici, en clair : ouvrir une page du cours, lancer ou mettre en pause la vidéo,
// lire la page, dire la progression, répéter. Rien ne supprime, ne modifie ni n'affiche de donnée secrète.
import { CS50_MODULES, numeroModule } from '@/config/course-modules';
import { CLE_SUIVI } from '@/lib/suivi-action';
import { naviguer } from '@/lib/navigation';
import { NOMS_ACTIONS, reconnaitreCommande, reponseConfirmation, type ActionResponsable, type Commande } from '@/lib/commandes-vocales';

export type ResultatCommande = {
  /** À faire une fois la phrase de Socrate dite (changer de page, lancer la vidéo). */
  apres?: () => void;
  /** La conversation s'arrête (vidéo lancée, « tais-toi ») : Socrate n'écoute plus. */
  finir?: boolean;
  /** Changement de page demandé : il a lieu même si la phrase de confirmation est coupée
   *  (l'écho de la voix de Socrate dans le micro peut passer pour une interruption). */
  changerDePage?: boolean;
};

type Outils = {
  /** Socrate dit cette phrase (elle s'ajoute à la file des phrases à dire). */
  dire: (texte: string) => void;
  /** Rejoue la dernière réponse ; faux s'il n'y en a pas. */
  rejouer: () => boolean;
};

const IA = 'ia-essentiels';
/** Formation de la page ouverte : « L'essentiel de l'IA » ou, partout ailleurs, CS50x. */
const coursCourant = () => (window.location.pathname.startsWith(`/formations/${IA}`) ? IA : window.location.pathname.startsWith('/formations/') && !/^\/formations\/?$/.test(window.location.pathname) ? 'autre' : 'cs50x');
const semaineParlee = (n: string) => (n === 'bonus' ? 'bonus' : n.replace('½', ' et demie'));
const aller = (adresse: string) => () => naviguer(adresse); // sans recharger : Gemma reste chargé dans Chrome
const page = (adresse: string): ResultatCommande => ({ apres: aller(adresse), changerDePage: true });

/** La vidéo de la page : lecteur enregistré sur l'ordinateur, lecteur YouTube, ou bouton « Lancer la vidéo ». */
function video(): { lancer: () => void; pause: () => void } | null {
  const v = document.querySelector('video');
  if (v) return { lancer: () => { v.play().catch(() => {}); }, pause: () => v.pause() };
  const f = document.querySelector<HTMLIFrameElement>('iframe[src*="youtube"]');
  const ordre = (func: string) => () => { try { f?.contentWindow?.postMessage(JSON.stringify({ event: 'command', func, args: [] }), '*'); } catch {} };
  if (f) return { lancer: ordre('playVideo'), pause: ordre('pauseVideo') };
  const bouton = document.querySelector<HTMLButtonElement>('[data-commande="lancer-video"]');
  if (bouton) return { lancer: () => bouton.click(), pause: () => {} };
  return null;
}

const BLOCS = 'h1,h2,h3,h4,p,li,blockquote,figcaption,dt,dd,td,th';

/** Texte visible de la page, dans l'ordre (sans menus, boutons, code, ni la conversation avec Socrate). */
export function texteDeLaPage(racine: ParentNode = document.querySelector('main') ?? document.body): string {
  const morceaux: string[] = [];
  racine.querySelectorAll<HTMLElement>(BLOCS).forEach((b) => {
    if (b.closest('[data-pas-lu],nav,header,footer,button,pre,select,[aria-hidden="true"]')) return;
    if (b.querySelector(BLOCS)) return; // le bloc intérieur sera lu à son tour
    if (!b.getClientRects().length) return; // caché (onglet fermé, menu replié)
    const t = (b.innerText || b.textContent || '').replace(/\s+/g, ' ').trim();
    if (t) morceaux.push(/[.!?…:]$/.test(t) ? t : `${t}.`);
  });
  return morceaux.join(' ');
}

const LECTURE_MAX = 5000; // ~5 minutes de lecture ; l'élève peut interrompre à tout moment

/** Découpe un long texte en morceaux d'environ 280 caractères, coupés entre deux phrases. */
export function enMorceaux(texte: string, taille = 280): string[] {
  const phrases = texte.match(/[^.!?…]+[.!?…]+|\S[^.!?…]*$/g) ?? [];
  const out: string[] = [];
  let cur = '';
  for (const p of phrases.map((x) => x.trim()).filter(Boolean)) {
    if (cur && cur.length + p.length + 1 > taille) { out.push(cur); cur = ''; }
    cur = cur ? `${cur} ${p}` : p;
    while (cur.length > taille * 2) { out.push(cur.slice(0, taille)); cur = cur.slice(taille); }
  }
  if (cur) out.push(cur);
  return out;
}

/** Carnet de Socrate (lib/carnet.ts, /api/carnet) : renvoie la phrase à dire. */
async function carnet(corps?: Record<string, unknown>): Promise<string> {
  try {
    const r = await fetch('/api/carnet', corps
      ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps), signal: AbortSignal.timeout(10_000) }
      : { cache: 'no-store', signal: AbortSignal.timeout(10_000) });
    const d = await r.json().catch(() => ({}));
    return String(d?.phrase ?? d?.erreur ?? "Je n'arrive pas à ouvrir votre carnet pour le moment.");
  } catch {
    return "Je n'arrive pas à ouvrir votre carnet pour le moment.";
  }
}

// « Oublie tout » et les actions du responsable attendent un « oui » dans les 30 secondes ;
// sans cela, « oui » reste une réponse à Socrate. Le PIN tapé n'est gardé qu'en mémoire, jusqu'au « oui ».
const CONFIRMATION_MS = 30_000;
// Responsable : le temps de taper le PIN, d'écouter Socrate puis de répondre.
const CONFIRMATION_RESPONSABLE_MS = 120_000;
let confirmationJusqua = 0;
let enAttente: { type: 'oublier_tout' } | { type: 'responsable'; quoi: ActionResponsable; pin: string } | null = null;
const attendre = (a: NonNullable<typeof enAttente>) => {
  enAttente = a;
  confirmationJusqua = Date.now() + (a.type === 'responsable' ? CONFIRMATION_RESPONSABLE_MS : CONFIRMATION_MS);
};
const oublierAttente = () => { enAttente = null; confirmationJusqua = 0; };

/** Responsable informatique : appel à /api/responsable (rôle ADMIN vérifié par le serveur). */
async function responsable(init?: RequestInit, info?: string): Promise<{ ok: boolean; phrase: string }> {
  try {
    const r = await fetch(info ? `/api/responsable?info=${info}` : '/api/responsable', { cache: 'no-store', signal: AbortSignal.timeout(20_000), ...init });
    const d = await r.json().catch(() => ({}));
    return { ok: r.ok, phrase: String(d?.phrase ?? d?.erreur ?? 'Je ne peux pas faire cela pour le moment.') };
  } catch {
    return { ok: false, phrase: 'Je ne peux pas faire cela pour le moment.' };
  }
}

/**
 * Demande le PIN au clavier (fenêtre DemandePin, jamais à voix haute). Renvoie null si annulé.
 * Sans fenêtre disponible (site en ligne), renvoie null au bout d'une seconde.
 */
function demanderPin(titre: string): Promise<string | null> {
  return new Promise((ok) => {
    let fini = false;
    const fin = (v: string | null) => { if (!fini) { fini = true; ok(v); } };
    const ev = new CustomEvent('savoiria:demander-pin', { detail: { titre, repondre: fin } });
    window.dispatchEvent(ev);
    if (!(ev as any).__pris) setTimeout(() => fin(null), 1000);
    setTimeout(() => fin(null), 120_000);
  });
}

/** Annonce à voix haute de l'avancement d'une action (composant SuiviAction, qui survit au redémarrage du site). */
function suivreAction() {
  try { localStorage.setItem(CLE_SUIVI, JSON.stringify({ depuis: Date.now(), dites: 0 })); } catch {}
  window.dispatchEvent(new Event('savoiria:suivi-action'));
}

/**
 * Reconnaît une commande dans la phrase de l'élève. « Oui » n'est une commande que juste après
 * « oublie tout » : le reste du temps, c'est une réponse normale à Socrate.
 */
export function reconnaitreIci(texte: string): Commande | null {
  // Une confirmation oubliée depuis plus d'une minute après le délai n'est plus attendue.
  if (enAttente && Date.now() > confirmationJusqua + 60_000) oublierAttente();
  if (enAttente) {
    const r = reponseConfirmation(texte);
    if (r === 'oui') return { action: 'confirmer' };
    if (r === 'non') return { action: 'refuser' };
  }
  const c = reconnaitreCommande(texte);
  // Sans confirmation attendue, « oui » / « non » restent des réponses à Socrate.
  if ((c?.action === 'confirmer' || c?.action === 'refuser') && !enAttente) return null;
  if (c && c.action !== 'confirmer' && c.action !== 'refuser' && c.action !== 'carnet_oublier_tout' && c.action !== 'responsable_action') oublierAttente();
  return c;
}

async function progression(): Promise<{ phrase: string; adresse?: string } | null> {
  try {
    const r = await fetch(`/api/tutor/progression?cours=${coursCourant() === IA ? IA : 'cs50x'}`, { cache: 'no-store', signal: AbortSignal.timeout(10_000) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) return { phrase: String(d?.erreur ?? 'Je ne trouve pas votre progression pour le moment.') };
    return { phrase: String(d?.phrase ?? ''), adresse: typeof d?.adresse === 'string' && /^\/(?![/\\])/.test(d.adresse) ? d.adresse : undefined };
  } catch {
    return null;
  }
}

export async function executerCommande(c: Commande, { dire, rejouer }: Outils): Promise<ResultatCommande> {
  switch (c.action) {
    case 'silence':
      return { finir: true };

    case 'repeter':
      if (!rejouer()) dire("Je n'ai encore rien dit. Posez-moi votre question.");
      return {};

    case 'ouvrir_semaine': {
      const cours = coursCourant();
      if (cours === 'autre') { dire('Je ne sais pas encore ouvrir les semaines de cette formation par la voix. Utilise le menu.'); return {}; }
      if (cours === IA) {
        const n = Number(c.semaine);
        if (!Number.isInteger(n) || n < 1 || n > 12) { dire("Cette semaine n'existe pas dans L'essentiel de l'IA."); return {}; }
        dire(`J'ouvre la semaine ${n}.`);
        return page(`/formations/${IA}/semaine/${n}`);
      }
      const m = CS50_MODULES.find((x) => (c.semaine === 'bonus' ? x.bonus : numeroModule(x) === c.semaine));
      if (!m) { dire("Cette semaine n'existe pas dans CS50. Les semaines vont de 0 à 10, avec la semaine 7 et demie et le bonus."); return {}; }
      dire(`J'ouvre ${c.semaine === 'bonus' ? 'le bonus' : `la semaine ${semaineParlee(c.semaine)}`} : ${m.title.replace(/^(Semaine [^:]+|Bonus)\s*:\s*/, '')}.`);
      return page(`/courses/cs50x/lessons/${m.id}`);
    }

    case 'salle_etude': {
      if (coursCourant() !== 'cs50x') { dire("La Salle d'étude accompagne le cours CS50. Pour cette formation, utilise la Salle de cours."); return {}; }
      const lecon = /^\/courses\/cs50x\/lessons\/(\d+)/.exec(window.location.pathname)?.[1];
      dire("J'ouvre la Salle d'étude.");
      return page(lecon ? `/salle-etude?semaine=${lecon}` : '/salle-etude');
    }

    case 'lancer_video': {
      const v = video();
      if (!v) { dire("Il n'y a pas de vidéo sur cette page. Dites « ouvrez la semaine » suivi de son numéro."); return {}; }
      dire('Je lance la vidéo.');
      return { apres: v.lancer, finir: true };
    }

    case 'pause_video': {
      const v = video();
      if (!v) { dire("Il n'y a pas de vidéo sur cette page."); return {}; }
      v.pause();
      dire('Vidéo en pause.');
      return {};
    }

    case 'ou_j_en_suis': {
      const p = await progression();
      dire(p?.phrase || 'Je ne trouve pas votre progression pour le moment.');
      return {};
    }

    case 'reprendre': {
      const p = await progression();
      if (!p?.adresse) { dire(p?.phrase || 'Je ne trouve pas votre progression pour le moment.'); return {}; }
      if (p.adresse === window.location.pathname) { dire(`Vous y êtes déjà. ${p.phrase}`); return {}; }
      dire(`On reprend. ${p.phrase}`);
      return page(p.adresse);
    }

    case 'carnet_lire':
      dire(await carnet());
      return {};

    case 'carnet_noter':
      dire(await carnet({ action: 'ajouter', texte: c.texte }));
      return {};

    case 'carnet_oublier':
      dire(await carnet({ action: 'oublier' }));
      return {};

    case 'carnet_ouvrir':
      dire("J'ouvre votre carnet : vous y voyez tout ce que je sais de vous, et vous pouvez l'effacer.");
      return page('/mon-carnet');

    case 'carnet_oublier_tout':
      attendre({ type: 'oublier_tout' });
      dire("Voulez-vous vraiment que j'oublie toutes vos notes ? Vos quiz et votre progression ne changent pas. Dites « oui » pour confirmer.");
      return {};

    case 'confirmer': {
      const a = enAttente;
      const encore = Date.now() <= confirmationJusqua;
      oublierAttente();
      if (!a) return {};
      if (!encore) { dire("C'était trop long : je n'ai rien fait. Redites la commande si vous voulez recommencer."); return {}; }
      if (a.type === 'oublier_tout') { dire(await carnet({ action: 'oublier_tout' })); return {}; }
      const r = await responsable({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: a.quoi, pin: a.pin }) });
      dire(r.phrase);
      if (r.ok) suivreAction();
      return {};
    }

    case 'refuser':
      if (enAttente) { oublierAttente(); dire("D'accord, je n'ai rien fait."); }
      return {};

    case 'responsable_info':
      dire((await responsable(undefined, c.info)).phrase);
      return {};

    case 'responsable_action': {
      // Rôle vérifié d'abord (sinon, inutile de demander un PIN), puis PIN au clavier, puis « oui » à voix haute.
      const droit = await responsable(undefined, 'suivi');
      if (!droit.ok) { dire(droit.phrase); return {}; }
      dire(`Pour ${NOMS_ACTIONS[c.quoi]}, tapez votre code PIN à l'écran.`);
      const pin = await demanderPin(`Code PIN pour ${NOMS_ACTIONS[c.quoi]}`);
      if (!pin) { dire("D'accord, je n'ai rien fait."); return {}; }
      attendre({ type: 'responsable', quoi: c.quoi, pin });
      dire(`Je vais ${NOMS_ACTIONS[c.quoi]}. Dites « oui » pour commencer.`);
      return {};
    }

    case 'lire_page': {
      const texte = texteDeLaPage();
      if (!texte) { dire('Je ne trouve pas de texte à lire sur cette page.'); return {}; }
      const morceaux = enMorceaux(texte.slice(0, LECTURE_MAX));
      morceaux.forEach(dire);
      if (texte.length > LECTURE_MAX) dire("J'ai lu le début de la page. La suite est à l'écran.");
      return {};
    }
  }
}

/**
 * Gemini Live (en ligne) : même liste fermée de commandes, reconnue sur la transcription de l'élève.
 * Changer de page ou lancer la vidéo : la conversation s'arrête et l'action a lieu tout de suite.
 * Une phrase à dire (progression, semaine inconnue) : Gemini la dit. « Répète » et « lis-moi cette page »
 * restent à Gemini, qui sait le faire lui-même. Renvoie vrai si la phrase était une commande prise en charge.
 */
export function commandeGeminiLive(texteEleve: string, live: { arreter: () => void; envoyerTexte: (t: string) => boolean }): boolean {
  const c = reconnaitreIci(texteEleve);
  if (!c || c.action === 'repeter' || c.action === 'lire_page') return false;
  void (async () => {
    const phrases: string[] = [];
    const direTout = (t: string) => live.envoyerTexte(`[COMMANDE] Dis à l'élève, mot pour mot et sans rien ajouter : « ${t} »`);
    const immediat = c.action === 'responsable_action' || c.action === 'responsable_info' || c.action === 'confirmer' || c.action === 'refuser';
    const r = await executerCommande(c, { dire: (t) => (immediat ? direTout(t) : phrases.push(t)), rejouer: () => false });
    if (r.apres || r.finir) { live.arreter(); try { r.apres?.(); } catch {} return; }
    if (phrases.length && c.action !== 'pause_video') {
      live.envoyerTexte(`[COMMANDE] Dis à l'élève, mot pour mot et sans rien ajouter : « ${phrases.join(' ')} »`);
    }
  })();
  return true;
}
