export const dynamic = 'force-dynamic';

import { exigerAdmin } from '@/lib/admin-garde';
import { etatDemo, reinitialiserDemo } from '@/lib/demo';

/** Mode démo (administrateurs seulement) : état de l'élève fictif Moseka. */
export async function GET() {
  const garde = await exigerAdmin();
  if (!garde.ok) return Response.json({ error: garde.error }, { status: garde.status });
  return Response.json(await etatDemo(), { headers: { 'Cache-Control': 'no-store' } });
}

/**
 * Crée Moseka ou le remet dans son état de départ. Le nouveau mot de passe est renvoyé UNE fois, à
 * l'administrateur seulement (seule son empreinte est gardée en base).
 */
export async function POST() {
  const garde = await exigerAdmin();
  if (!garde.ok) return Response.json({ error: garde.error }, { status: garde.status });
  try {
    const acces = await reinitialiserDemo();
    return Response.json(acces, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    console.error('[demo] remise à zéro impossible :', e);
    return Response.json({ error: "La remise à zéro de Moseka n'a pas pu se faire. Réessayez dans un instant." }, { status: 500 });
  }
}
