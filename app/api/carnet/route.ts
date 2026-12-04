export const dynamic = 'force-dynamic';

import { auth } from '@/auth';
import { ajouterNote, oublierDerniere, oublierTout, phraseCarnet, resumeCarnet } from '@/lib/carnet';

/**
 * Carnet de Socrate de l'élève connecté (le sien seulement, jamais celui d'un autre).
 * GET : ce que Socrate sait de lui (phrase à dire, et résumé court pour la consigne de Gemini Live).
 * POST : { action: 'ajouter', texte } | { action: 'oublier' } | { action: 'oublier_tout' }.
 * Seules ses notes peuvent être effacées : quiz, progression et compte ne sont jamais touchés.
 */
export async function GET() {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) return Response.json({ erreur: 'Connecte-toi pour que je me souvienne de toi.' }, { status: 401 });
  const [phrase, resume] = await Promise.all([phraseCarnet(userId), resumeCarnet(userId)]);
  return Response.json({ phrase, resume }, { headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(request: Request) {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) return Response.json({ erreur: 'Connecte-toi pour que je me souvienne de toi.' }, { status: 401 });
  const corps = await request.json().catch(() => null) as { action?: unknown; texte?: unknown } | null;
  switch (corps?.action) {
    case 'ajouter': {
      const note = await ajouterNote(userId, corps.texte);
      return note
        ? Response.json({ phrase: `C'est noté : ${note.texte}.` })
        : Response.json({ erreur: "Je n'ai rien entendu à retenir." }, { status: 400 });
    }
    case 'oublier': {
      const note = await oublierDerniere(userId);
      return Response.json({ phrase: note ? `J'ai oublié ta dernière note : ${note.texte}.` : "Tu ne m'as encore rien demandé de retenir." });
    }
    case 'oublier_tout': {
      const n = await oublierTout(userId);
      return Response.json({ phrase: n ? `C'est fait : j'ai oublié tes ${n > 1 ? `${n} notes` : 'note'}. Tes quiz et ta progression ne changent pas.` : "Ton carnet était déjà vide." });
    }
    default:
      return Response.json({ erreur: 'Action inconnue.' }, { status: 400 });
  }
}
