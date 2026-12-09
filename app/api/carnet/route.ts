export const dynamic = 'force-dynamic';

import { auth } from '@/auth';
import { ajouterNote, ajouterRemarque, donneeSensible, lireNotes, noterRetour, progressionCarnet, retourDuJour, supprimerNote, nettoyerNote, oublierDerniere, oublierTout, phraseCarnet, REFUS_SENSIBLE, resumeCarnet } from '@/lib/carnet';
import { lireJsonBorne } from '@/lib/tuteur-consigne';
import { preparerRemarque, remarquerSurServeur, REMARQUES_PAR_JOUR } from '@/lib/carnet-remarque';
import { depasse } from '@/lib/quota';
import { accesFormation } from '@/lib/acces-formation';

const LOCAL = () => process.env.SAVOIRIA_LOCAL === '1';

/** Remarques de Socrate (appel au modèle) : seulement pour un élève inscrit à une formation, comme le tuteur. */
const inscrit = async (userId: string) =>
  (await accesFormation(userId, 'cs50x')) === 'ok' || (await accesFormation(userId, 'ia-essentiels')) === 'ok';

/**
 * Carnet de Socrate de l'élève connecté (le sien seulement, jamais celui d'un autre).
 * GET : ce que Socrate sait de lui (phrase à dire, résumé court pour la consigne de Gemini Live, et retour :
 *   vrai si Socrate n'a pas encore fait son rappel du jour ; { action: 'retour_vu' } le note comme fait).
 *   GET ?detail=1 (page « Mon carnet ») : aussi la progression et la liste des notes et remarques.
 * POST { action: 'supprimer', date, texte } : efface UNE note ou remarque (page « Mon carnet »).
 * POST : { action: 'ajouter', texte } | { action: 'oublier' } | { action: 'oublier_tout' }
 *   | { action: 'remarquer', messages, navigateur? } : fin d'un échange, Socrate note au plus une phrase utile
 *     (sur l'ordinateur d'école avec Gemma dans Chrome : renvoie la consigne, et Chrome répond par
 *   | { action: 'remarque_gemma', texte }).
 * Seules ses notes peuvent être effacées : quiz, progression et compte ne sont jamais touchés.
 */
export async function GET(request?: Request) {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) return Response.json({ erreur: 'Connectez-vous pour que je me souvienne de vous.' }, { status: 401 });
  const [phrase, resume, retour] = await Promise.all([phraseCarnet(userId), resumeCarnet(userId), retourDuJour(userId)]);
  const detail = request ? new URL(request.url).searchParams.get('detail') === '1' : false;
  const plus = detail ? { progression: await progressionCarnet(userId), notes: await lireNotes(userId) } : {};
  return Response.json({ phrase, resume, retour: !!resume && retour, ...plus }, { headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(request: Request) {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) return Response.json({ erreur: 'Connectez-vous pour que je me souvienne de vous.' }, { status: 401 });
  // Corps borné (une conversation peut être jointe) : au-delà de 500 000 octets, refusé.
  const lu = await lireJsonBorne(request);
  if (lu === null) return Response.json({ erreur: 'Demande trop grande.' }, { status: 413 });
  const corps = (lu ?? null) as { action?: unknown; texte?: unknown; date?: unknown; messages?: unknown; navigateur?: unknown } | null;
  switch (corps?.action) {
    case 'ajouter': {
      // Santé, religion, politique, famille, argent, coordonnées… : Socrate refuse poliment de le retenir.
      if (donneeSensible(nettoyerNote(corps.texte))) return Response.json({ phrase: REFUS_SENSIBLE, refuse: true });
      const note = await ajouterNote(userId, corps.texte);
      return note
        ? Response.json({ phrase: `C'est noté : ${note.texte}.` })
        : Response.json({ erreur: "Je n'ai rien entendu à retenir." }, { status: 400 });
    }
    case 'oublier': {
      const note = await oublierDerniere(userId);
      return Response.json({ phrase: note ? `J'ai oublié votre dernière note : ${note.texte}.` : "Vous ne m'avez encore rien demandé de retenir." });
    }
    case 'oublier_tout': {
      const n = await oublierTout(userId);
      return Response.json({ phrase: n ? `C'est fait : j'ai oublié ${n > 1 ? `vos ${n} notes` : 'votre note'}. Vos quiz et votre progression ne changent pas.` : "Votre carnet était déjà vide." });
    }
    case 'supprimer': {
      const ok = await supprimerNote(userId, corps.date, corps.texte);
      return ok ? Response.json({ phrase: "C'est effacé." }) : Response.json({ erreur: 'Cette note n’existe plus.' }, { status: 404 });
    }
    case 'retour_vu': {
      await noterRetour(userId);
      return Response.json({ ok: true });
    }
    case 'remarquer': {
      if (!(await inscrit(userId))) return Response.json({ remarque: null });
      const p = await preparerRemarque(userId, corps.messages);
      if (!p) return Response.json({ remarque: null });
      // Gemma chargé dans Chrome (ordinateur d'école seulement) : Chrome écrit la remarque lui-même.
      if (LOCAL() && corps.navigateur === true) return Response.json({ preparation: p });
      const note = await remarquerSurServeur(userId, p);
      return Response.json({ remarque: note?.texte ?? null });
    }
    case 'remarque_gemma': {
      if (!LOCAL()) return Response.json({ erreur: 'Action inconnue.' }, { status: 400 });
      if (!(await inscrit(userId))) return Response.json({ remarque: null });
      if (await depasse(`carnet-remarque-gemma:${userId}:${new Date().toISOString().slice(0, 10)}`, REMARQUES_PAR_JOUR, 24 * 3600_000)) return Response.json({ remarque: null });
      const note = await ajouterRemarque(userId, corps.texte);
      return Response.json({ remarque: note?.texte ?? null });
    }
    default:
      return Response.json({ erreur: 'Action inconnue.' }, { status: 400 });
  }
}
