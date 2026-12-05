import { NextResponse } from 'next/server';
import { auth } from '@/auth';
import { quotaIA } from '@/lib/quota';
import { prisma } from '@/lib/prisma';
import { geminiJson } from '@/lib/gemini-json';
import { defenseOuverte, projectText, STATUTS_DEFENSE_OUVERTE } from '@/lib/courses/final-project';
import { formationDuCours, refusSiPasInscrit } from '@/lib/acces-formation';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// Fin de la défense orale : on enregistre la TRANSCRIPTION (texte seulement) et Socrate propose une note.
export async function POST(req: Request) {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) return NextResponse.json({ error: 'Non connecté' }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const course = String(body?.course || '');
  // Réservé aux élèves inscrits à cette formation ; vérifié avant de compter dans le plafond du jour.
  { const refus = await refusSiPasInscrit(userId, formationDuCours(course)); if (refus) return refus; }
  { const bloque = await quotaIA(session!.user as any, 'defense'); if (bloque) return bloque; }
  const transcript = (Array.isArray(body?.transcript) ? body.transcript : [])
    .filter((l: any) => (l?.who === 'eleve' || l?.who === 'socrate') && typeof l?.text === 'string')
    .map((l: any) => ({ who: l.who, text: String(l.text).slice(0, 4000), ...(l?.commande === true ? { commande: true } : {}) }))
    .slice(0, 200);
  // Commandes vocales (« combien de temps ? », « parle plus lentement »…) et réponses de Socrate à ces
  // commandes : gardées dans la transcription (marquées), mais jamais évaluées.
  const evaluee = transcript.filter((l: any) => !l.commande);
  const studentWords = evaluee.filter((l: any) => l.who === 'eleve').map((l: any) => l.text).join(' ').trim();
  if (studentWords.split(/\s+/).length < 30) {
    return NextResponse.json({ error: 'La défense est trop courte : répondez aux questions de Socrate avant de terminer.' }, { status: 400 });
  }

  const project = await prisma.finalProject.findUnique({ where: { userId_courseSlug: { userId, courseSlug: course } } });
  if (!project) return NextResponse.json({ error: 'Déposez d’abord votre projet.' }, { status: 404 });
  // Une seule défense : déjà envoyée ou projet validé → refusée (seul le formateur peut demander « Refaire »).
  if (!defenseOuverte(project.status)) return NextResponse.json({ error: 'Votre défense orale est déjà envoyée.' }, { status: 409 });

  let evalResult = { score: 0, feedback: '' };
  try {
    evalResult = await geminiJson<{ score: number; feedback: string }>(
      `Tu évalues la défense orale d'un projet final (formation SavoirIA). Réponds en JSON {"score": entier 0-5, "feedback": "3 à 5 phrases en français pour le formateur"}.
Barème : l'élève montre-t-il qu'il a réellement fait CE projet (détails concrets, cohérence avec le projet écrit, explication de ses choix et vérifications) ? 5 = maîtrise évidente ; 3 = correct mais vague ; 0-1 = semble ne pas connaître son projet. Signale toute incohérence entre l'oral et l'écrit.`,
      `${projectText(project, course)}\n\n--- TRANSCRIPTION DE LA DÉFENSE ---\n${evaluee.map((l: any) => `${l.who === 'eleve' ? 'ÉLÈVE' : 'SOCRATE'} : ${l.text}`).join('\n')}`,
    );
  } catch (e) {
    console.error('Évaluation défense', e);
  }
  const score = Math.max(0, Math.min(5, Math.round(Number(evalResult.score) || 0)));

  // Enregistrement seulement si la défense est toujours ouverte (deux envois en même temps : un seul passe).
  const r = await prisma.finalProject.updateMany({
    where: { id: project.id, status: { in: STATUTS_DEFENSE_OUVERTE } },
    data: { defenseTranscript: transcript, defenseScore: score, defenseFeedback: String(evalResult.feedback || '').slice(0, 4000), defenseCount: { increment: 1 }, status: 'DEFENDED' },
  });
  if (r.count !== 1) return NextResponse.json({ error: 'Votre défense orale est déjà envoyée.' }, { status: 409 });
  return NextResponse.json({ ok: true });
}
