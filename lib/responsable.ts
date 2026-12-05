// Commandes du RESPONSABLE INFORMATIQUE d'un ordinateur d'école (serveur seulement).
// - Questions sans risque (version, état, élèves du jour) : rôle ADMIN, sans PIN, lues par le site lui-même.
// - Actions (vérifier / installer la clé USB, synchroniser, revenir en arrière) : rôle ADMIN + PIN.
//   Le site lance seulement « sudo -n savoiria-action <une des 4 actions> » : liste fermée, aucun argument
//   libre (règle sudoers savoiria-actions). Le travail se fait à part ; son avancement est lu dans etat.json.
// Aucune commande ne supprime de données d'élèves, ne change de mot de passe ni n'affiche de clé.
import { execFile } from 'node:child_process';
import { readFile, readdir, stat, statfs } from 'node:fs/promises';
import { scryptSync, timingSafeEqual } from 'node:crypto';
import { prisma } from '@/lib/prisma';
import { depasse } from '@/lib/quota';

export const ACTIONS_RESPONSABLE = {
  verifier_cle: 'verifier-cle',
  installer_cle: 'installer-cle',
  synchroniser: 'synchroniser',
  revenir: 'revenir',
} as const;
export type ActionResponsable = keyof typeof ACTIONS_RESPONSABLE;
export const estActionResponsable = (a: unknown): a is ActionResponsable =>
  typeof a === 'string' && Object.prototype.hasOwnProperty.call(ACTIONS_RESPONSABLE, a);

export const INFOS_RESPONSABLE = ['version', 'etat', 'eleves'] as const;
export type InfoResponsable = (typeof INFOS_RESPONSABLE)[number];

const DOSSIER = () => process.env.SAVOIRIA_ACTION_DIR || '/var/lib/savoiria-action';
const PROGRAMME = '/usr/local/lib/savoiria/savoiria-action';
const SITE = () => process.env.SAVOIRIA_SITE_DIR || process.cwd();
export const PIN_ESSAIS_MAX = 3;
export const PIN_BLOCAGE_MS = 15 * 60_000;

// ---------- PIN ----------

/** Le PIN de ce responsable est-il bon ? (empreinte scrypt écrite par savoiria-responsable) */
export async function pinValide(userId: string, pin: unknown): Promise<boolean> {
  if (typeof pin !== 'string' || !/^\d{4,8}$/.test(pin)) return false;
  let pins: Record<string, string> = {};
  try { pins = JSON.parse(await readFile(`${DOSSIER()}/pins.json`, 'utf8')); } catch { return false; }
  const m = /^scrypt\$([A-Za-z0-9+/=]+)\$([A-Za-z0-9+/=]+)$/.exec(String(pins?.[userId] ?? ''));
  if (!m) return false;
  const attendu = Buffer.from(m[2], 'base64');
  const calcule = scryptSync(pin, Buffer.from(m[1], 'base64'), attendu.length);
  return attendu.length === calcule.length && timingSafeEqual(attendu, calcule);
}

const clePin = (userId: string) => `pin-echec:${userId}`;

/** 3 PIN faux : actions bloquées 15 minutes. */
export async function pinBloque(userId: string): Promise<boolean> {
  const c = await prisma.compteur.findUnique({ where: { cle: clePin(userId) } }).catch(() => null);
  return !!c && c.nombre >= PIN_ESSAIS_MAX && c.expireLe.getTime() > Date.now();
}
export async function noterPinFaux(userId: string) {
  const c = await prisma.compteur.findUnique({ where: { cle: clePin(userId) } }).catch(() => null);
  if (c && c.expireLe.getTime() <= Date.now()) await prisma.compteur.delete({ where: { cle: clePin(userId) } }).catch(() => {});
  await depasse(clePin(userId), PIN_ESSAIS_MAX, PIN_BLOCAGE_MS);
}
export async function oublierPinFaux(userId: string) {
  await prisma.compteur.deleteMany({ where: { cle: clePin(userId) } }).catch(() => {});
}

// ---------- Actions (root, via sudo) ----------

/** Lance une des 4 actions. Le programme rend la main tout de suite ; le travail continue à part. */
export function lancerAction(action: ActionResponsable): Promise<{ ok: boolean; message: string }> {
  return new Promise((ok) => {
    execFile('sudo', ['-n', PROGRAMME, ACTIONS_RESPONSABLE[action]], { timeout: 20_000 }, (err) => {
      if (!err) return ok({ ok: true, message: 'lancée' });
      const code = (err as any)?.code;
      if (code === 3) return ok({ ok: false, message: 'Une action est déjà en cours. Attendez qu’elle se termine.' });
      ok({ ok: false, message: "Les actions du responsable ne sont pas installées sur cet ordinateur. Lancez la mise à jour depuis la clé USB dans un Terminal (sudo bash …/installer-hors-ligne.sh)." });
    });
  });
}

export type EtatAction = { action: string; debut: string; maj: string; etapes: string[]; progression: number | null; fini: boolean; ok: boolean | null; message: string };

/** Avancement de la dernière action (écrit par savoiria-action). */
export async function etatAction(): Promise<EtatAction | null> {
  try {
    const e = JSON.parse(await readFile(`${DOSSIER()}/etat.json`, 'utf8'));
    return {
      action: String(e.action ?? ''), debut: String(e.debut ?? ''), maj: String(e.maj ?? ''),
      etapes: Array.isArray(e.etapes) ? e.etapes.map(String).slice(0, 50) : [],
      progression: Number.isFinite(e.progression) ? Math.max(0, Math.min(100, Math.round(e.progression))) : null,
      fini: e.fini === true, ok: e.ok === true ? true : e.ok === false ? false : null, message: String(e.message ?? ''),
    };
  } catch {
    return null;
  }
}

export type LigneJournal = { date: string; action: string; resultat: string; message: string };

/** Journal des actions (50 dernières), du plus récent au plus ancien. */
export async function journalActions(): Promise<LigneJournal[]> {
  try {
    const lignes = (await readFile(`${DOSSIER()}/journal.log`, 'utf8')).trim().split('\n').filter(Boolean);
    return lignes.slice(-50).reverse().map((l) => {
      const [date, action, resultat, message] = l.split('\t');
      return { date: date ?? '', action: action ?? '', resultat: resultat ?? '', message: message ?? '' };
    });
  } catch {
    return [];
  }
}

// ---------- Questions sans risque ----------

function git(args: string[]): Promise<string> {
  return new Promise((ok) => execFile('git', ['-C', SITE(), ...args], { timeout: 5000 }, (e, out) => ok(e ? '' : String(out).trim())));
}

const DATE_LONGUE = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
};

export async function phraseVersion(): Promise<string> {
  const [etiquette, date, court] = await Promise.all([
    git(['describe', '--tags', '--abbrev=0', '--match', 'poste-v*']),
    git(['log', '-1', '--format=%cI']),
    git(['rev-parse', '--short', 'HEAD']),
  ]);
  if (!court) return "Je ne trouve pas le numéro de version de cette installation.";
  const apres = etiquette ? Number(await git(['rev-list', '--count', `${etiquette}..HEAD`])) : 0;
  const nom = etiquette ? (apres > 0 ? `${etiquette.replace('poste-v', 'version ')} plus ${apres} changement${apres > 1 ? 's' : ''}` : etiquette.replace('poste-v', 'version ')) : `version ${court}`;
  return `C'est la ${nom}, du ${DATE_LONGUE(date)}.`;
}

async function repond(url: string, ms = 3000): Promise<Response | null> {
  try { return await fetch(url, { signal: AbortSignal.timeout(ms), cache: 'no-store' }); } catch { return null; }
}

export async function phraseEtat(): Promise<string> {
  const ok: string[] = [], ko: string[] = [];
  const base = await prisma.$queryRaw`SELECT 1`.then(() => true).catch(() => false);
  (base ? ok : ko).push('la base de données');
  const ollama = await repond('http://127.0.0.1:11434/api/tags');
  const tags = ollama?.ok ? await ollama.json().catch(() => null) : null;
  const gemma = Array.isArray(tags?.models) && tags.models.some((m: any) => String(m?.name ?? '').startsWith('gemma4:e2b'));
  (gemma ? ok : ko).push('Gemma');
  const voix = await repond('http://127.0.0.1:8766/sante');
  (voix?.ok ? ok : ko).push('la voix Javert');
  const whisper = await stat('/opt/savoiria/whisper/models/ggml-base.bin').then((x) => x.size > 0, () => false);
  (whisper ? ok : ko).push('Whisper');
  const videos = await readdir('/opt/savoiria/videos').then((l) => l.filter((f) => f.endsWith('.mp4')).length).catch(() => 0);
  (videos > 0 ? ok : ko).push(`les vidéos${videos ? ` (${videos})` : ''}`);
  const disque = await statfs('/').then((s) => (s.bavail * s.bsize) / 1e9).catch(() => null);
  const libre = disque === null ? '' : ` Espace libre : ${Math.round(disque)} gigaoctets${disque < 10 ? ', c\'est peu' : ''}.`;
  if (!ko.length) return `Tout fonctionne : le site, ${ok.join(', ')}.${libre}`;
  return `Attention : ${ko.join(', ')} ne ${ko.length > 1 ? 'répondent' : 'répond'} pas. Le reste fonctionne.${libre}`;
}

/** Élèves qui ont travaillé aujourd'hui sur cet ordinateur (Socrate, quiz, leçons, carnet). */
export async function phraseEleves(): Promise<string> {
  const debut = new Date(); debut.setHours(0, 0, 0, 0);
  const jour = new Date().toISOString().slice(0, 10);
  const [compteurs, quiz, lecons, carnets] = await Promise.all([
    prisma.compteur.findMany({ where: { cle: { startsWith: 'ia:', endsWith: `:${jour}` } }, select: { cle: true } }).catch(() => []),
    prisma.quizAttempt.findMany({ where: { createdAt: { gte: debut }, userId: { not: null } }, select: { userId: true } }).catch(() => []),
    prisma.progress.findMany({ where: { updatedAt: { gte: debut } }, select: { userId: true } }).catch(() => []),
    prisma.carnetEleve.findMany({ where: { modifieLe: { gte: debut } }, select: { userId: true } }).catch(() => []),
  ]);
  const ids = new Set<string>();
  for (const c of compteurs) { const id = c.cle.split(':')[2]; if (id) ids.add(id); }
  for (const x of [...quiz, ...lecons, ...carnets]) if (x.userId) ids.add(x.userId);
  const eleves = ids.size ? await prisma.user.count({ where: { id: { in: [...ids] }, role: 'STUDENT' } }).catch(() => 0) : 0;
  return eleves === 0 ? "Aucun élève n'a encore travaillé sur cet ordinateur aujourd'hui."
    : `Aujourd'hui, ${eleves} élève${eleves > 1 ? 's ont' : ' a'} travaillé sur cet ordinateur.`;
}

export { NOMS_ACTIONS } from '@/lib/commandes-vocales';
