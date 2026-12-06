export const dynamic = 'force-dynamic';

import { auth } from '@/auth';
import { roleActuel } from '@/lib/securite';
import {
  estActionResponsable, etatAction, journalActions, lancerAction, NOMS_ACTIONS, noterPinFaux, oublierPinFaux,
  phraseEleves, phraseEtat, phraseVersion, pinBloque, pinValide, PIN_ESSAIS_MAX,
} from '@/lib/responsable';
import { prisma } from '@/lib/prisma';

/**
 * Responsable informatique d'un ordinateur d'école (jamais sur le site en ligne).
 * GET ?info=version|etat|eleves : phrase à dire (rôle ADMIN, sans PIN).
 * GET ?info=suivi : avancement de l'action en cours ; ?info=journal : journal des actions.
 * POST { action, pin } : une des 4 actions (rôle ADMIN + PIN ; 3 PIN faux = 15 minutes de blocage).
 */
const LOCAL = () => process.env.SAVOIRIA_LOCAL === '1';
const refus = (erreur: string, status: number) => Response.json({ erreur, phrase: erreur }, { status, headers: { 'Cache-Control': 'no-store' } });

async function responsable(): Promise<string | Response> {
  if (!LOCAL()) return refus('Ces commandes n’existent que sur un ordinateur d’école SavoirIA.', 404);
  const session = await auth();
  const id = session?.user?.id;
  if (!id) return refus('Connectez-vous d’abord.', 401);
  if ((await roleActuel()) !== 'ADMIN') return refus('Cette commande est réservée au responsable informatique.', 403);
  return id;
}

export async function GET(request: Request) {
  const id = await responsable();
  if (id instanceof Response) return id;
  const info = new URL(request.url).searchParams.get('info');
  const json = (d: unknown) => Response.json(d, { headers: { 'Cache-Control': 'no-store' } });
  switch (info) {
    case 'version': return json({ phrase: await phraseVersion() });
    case 'etat': return json({ phrase: await phraseEtat() });
    case 'eleves': return json({ phrase: await phraseEleves() });
    case 'suivi': return json({ etat: await etatAction() });
    case 'journal': return json({ journal: await journalActions() });
    default: return refus('Information inconnue.', 400);
  }
}

export async function POST(request: Request) {
  const id = await responsable();
  if (id instanceof Response) return id;
  const corps = await request.json().catch(() => null) as { action?: unknown; pin?: unknown } | null;
  if (!estActionResponsable(corps?.action)) return refus('Action inconnue.', 400);
  // Journal du site (journalctl -u savoiria-site) : qui a demandé quoi. Jamais le PIN.
  const noter = (resultat: string) => console.info(`[responsable] ${corps.action} demandé par ${id} : ${resultat}`);
  if (await pinBloque(id)) { noter('bloqué (PIN)'); return refus('Trop de codes PIN faux : les actions sont bloquées pendant 15 minutes.', 429); }
  if (!(await pinValide(id, corps?.pin))) {
    await noterPinFaux(id);
    noter('PIN faux');
    const c = await prisma.compteur.findUnique({ where: { cle: `pin-echec:${id}` } }).catch(() => null);
    const reste = Math.max(0, PIN_ESSAIS_MAX - (c?.nombre ?? 0));
    return refus(reste > 0 ? `Code PIN incorrect. Encore ${reste} essai${reste > 1 ? 's' : ''}.` : 'Code PIN incorrect. Les actions sont bloquées pendant 15 minutes.', 403);
  }
  await oublierPinFaux(id);
  const r = await lancerAction(corps.action);
  noter(r.ok ? 'lancé' : `refusé : ${r.message}`);
  if (!r.ok) return refus(r.message, 409);
  return Response.json({ phrase: `C'est parti : je vais ${NOMS_ACTIONS[corps.action]}. Je vous dirai chaque étape.` });
}
