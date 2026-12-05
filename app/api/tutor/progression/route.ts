export const dynamic = 'force-dynamic';

import { auth } from '@/auth';
import { prisma } from '@/lib/prisma';
import { CS50_PROGRAMME, numeroModule } from '@/config/course-modules';
import { IA_SLUG, IA_WEEKS } from '@/lib/courses/ia-essentiels';
import { passedWeeks } from '@/lib/courses/progress';

/**
 * Commandes vocales « Où j'en suis ? » et « Reprends » : progression de l'élève connecté, en une phrase
 * à dire à voix haute, et l'adresse de la prochaine leçon. Lecture seule.
 */
export async function GET(request: Request) {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) return Response.json({ erreur: 'Connectez-vous pour suivre votre progression.' }, { status: 401 });
  const cours = new URL(request.url).searchParams.get('cours') === IA_SLUG ? IA_SLUG : 'cs50x';

  if (cours === IA_SLUG) {
    const reussies = await passedWeeks(userId, IA_SLUG);
    const semaines = IA_WEEKS.filter((w) => w.ready);
    const faites = semaines.filter((w) => reussies.has(w.n)).length;
    const suivante = semaines.find((w) => !reussies.has(w.n));
    return Response.json({
      phrase: suivante
        ? `Vous avez réussi ${faites} semaine${faites > 1 ? 's' : ''} sur ${semaines.length} de L'essentiel de l'IA. La prochaine est la semaine ${suivante.n} : ${suivante.title}.`
        : `Bravo : vous avez réussi toutes les semaines de L'essentiel de l'IA !`,
      adresse: `/formations/${IA_SLUG}/semaine/${(suivante ?? semaines[semaines.length - 1])?.n ?? 1}`,
    });
  }

  const lignes = await prisma.progress.findMany({ where: { userId }, select: { lessonId: true, status: true } }).catch(() => []);
  const terminees = new Set(lignes.filter((l) => l.status === 'COMPLETED').map((l) => l.lessonId));
  const faites = CS50_PROGRAMME.filter((m) => terminees.has(m.id)).length;
  const suivante = CS50_PROGRAMME.find((m) => !terminees.has(m.id));
  const titre = (m: (typeof CS50_PROGRAMME)[number]) => m.title.replace(/^Semaine [^:]+:\s*/, '');
  return Response.json({
    phrase: suivante
      ? `Vous avez terminé ${faites} semaine${faites > 1 ? 's' : ''} sur ${CS50_PROGRAMME.length} de CS50. La prochaine est la semaine ${numeroModule(suivante)?.replace('½', ' et demie')} : ${titre(suivante)}.`
      : `Bravo : vous avez terminé toutes les semaines de CS50 ! Il vous reste le projet final.`,
    adresse: `/courses/cs50x/lessons/${(suivante ?? CS50_PROGRAMME[CS50_PROGRAMME.length - 1]).id}`,
  });
}
