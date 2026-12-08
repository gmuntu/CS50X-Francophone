export const dynamic = 'force-dynamic';

import { auth } from '@/auth';
import { lireJsonBorne } from '@/lib/tuteur-consigne';

// Ordinateur SavoirIA seulement : écrit dans le journal du site (journalctl -u savoiria-site) la cause
// d'une panne de Socrate vue dans le navigateur (lib/journal-client.ts). Élève connecté, message court,
// caractères de contrôle retirés (une ligne de journal ne peut pas en imiter une autre), 20 par minute au plus.
const LIMITE_PAR_MINUTE = 20;
const recents = new Map<string, number[]>();

const propre = (v: unknown, max: number) => String(v ?? '').replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ').slice(0, max);

export async function POST(req: Request) {
  if (process.env.SAVOIRIA_LOCAL !== '1') return new Response('Introuvable', { status: 404 });
  const session = await auth();
  const id = String((session?.user as { id?: string } | undefined)?.id ?? '');
  if (!id) return new Response('Non authentifié', { status: 401 });

  const maintenant = Date.now();
  const liste = (recents.get(id) ?? []).filter((t) => maintenant - t < 60_000);
  if (liste.length >= LIMITE_PAR_MINUTE) return new Response(null, { status: 429 });
  liste.push(maintenant);
  recents.set(id, liste);

  const d = await lireJsonBorne(req, 4000);
  if (!d || typeof d !== 'object') return new Response('Demande invalide', { status: 400 });
  const o = d as Record<string, unknown>;
  console.error(
    `[navigateur] Socrate en échec — élève ${propre(id, 40)} · étape ${propre(o.etape, 40)} · mode ${propre(o.mode, 10)}`
    + ` · dernier moteur ${propre(o.moteur, 40)} · Gemma Chrome ${propre(o.gemma, 300)} · Internet ${o.enLigne === true ? 'oui' : 'non'}`
    + ` · page ${propre(o.page, 120)} · ${propre(o.erreur, 1200)}`,
  );
  return new Response(null, { status: 204 });
}
