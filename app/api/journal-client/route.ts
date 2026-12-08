export const dynamic = 'force-dynamic';

import { createHash } from 'node:crypto';
import { auth } from '@/auth';
import { lireJsonBorne } from '@/lib/tuteur-consigne';

// Ordinateur SavoirIA seulement : écrit dans le journal du site (journalctl -u savoiria-site) la cause
// d'une panne de Socrate vue dans le navigateur (lib/journal-client.ts). Élève connecté, message court,
// caractères de contrôle retirés (une ligne de journal ne peut pas en imiter une autre), 20 par minute au plus.
const LIMITE_PAR_MINUTE = 20;
const recents = new Map<string, number[]>();

// Caractères de contrôle, séparateurs de ligne Unicode et caractères qui inversent le sens de lecture : retirés.
const propre = (v: unknown, max: number) =>
  String(v ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029\u200e\u200f\u202a-\u202e\u2066-\u2069]+/g, ' ').slice(0, max);
// Données d'élève : un court code au lieu de l'identifiant, et la page sans ses numéros (leçon, attestation…).
const codeEleve = (id: string) => createHash('sha256').update(`journal-client:${id}`).digest('hex').slice(0, 8);
const pageSansNumeros = (p: unknown) => propre(p, 120).split('?')[0].replace(/\/(?:\d+|(?=[^/]*\d)[^/]{6,})(?=\/|$)/g, '/…');

export async function POST(req: Request) {
  if (process.env.SAVOIRIA_LOCAL !== '1') return new Response('Introuvable', { status: 404 });
  const session = await auth();
  const id = String((session?.user as { id?: string } | undefined)?.id ?? '');
  if (!id) return new Response('Non authentifié', { status: 401 });

  const maintenant = Date.now();
  // Les élèves sans message dans la dernière minute sont oubliés : la liste ne grossit pas.
  for (const [cle, temps] of recents) if (temps.every((t) => maintenant - t >= 60_000)) recents.delete(cle);
  const liste = (recents.get(id) ?? []).filter((t) => maintenant - t < 60_000);
  if (liste.length >= LIMITE_PAR_MINUTE) return new Response(null, { status: 429 });
  liste.push(maintenant);
  recents.set(id, liste);

  const d = await lireJsonBorne(req, 4000);
  if (!d || typeof d !== 'object') return new Response('Demande invalide', { status: 400 });
  const o = d as Record<string, unknown>;
  console.error(
    `[navigateur] Socrate en échec — élève ${codeEleve(id)} · étape ${propre(o.etape, 40)} · mode ${propre(o.mode, 10)}`
    + ` · dernier moteur ${propre(o.moteur, 40)} · Gemma Chrome ${propre(o.gemma, 300)} · Internet ${o.enLigne === true ? 'oui' : 'non'}`
    + ` · page ${pageSansNumeros(o.page)} · erreur « ${propre(o.erreur, 1200).replace(/[«»]/g, '"')} »`,
  );
  return new Response(null, { status: 204 });
}
