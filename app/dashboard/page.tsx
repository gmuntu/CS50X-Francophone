import { auth } from '@/auth';
import { redirect } from 'next/navigation';
import { prisma } from '@/lib/prisma';
import DashboardClient from './_components/dashboard-client';
import { accesFormation } from '@/lib/acces-formation';
import { FORMATIONS_OUVERTES } from '@/lib/formations';

export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ [cle: string]: string | string[] | undefined }> }) {
  const session = await auth();
  if (!session?.user?.id) {
    // Chromebook en kiosque : il démarre sur /dashboard?kiosque=1 sans élève connecté. L'indication doit
    // arriver jusqu'à la page de connexion, sinon le mode kiosque ne s'active jamais.
    const { kiosque } = await searchParams;
    redirect(kiosque === '1' ? '/auth/login?kiosque=1' : '/auth/login');
  }

  let dbUser = null;
  try {
    dbUser = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: {
        id: true,
        name: true,
        firstName: true,
        lastName: true,
        email: true,
        image: true,
        dossierNumber: true,
        studentType: true,
        university: true,
        role: true,
      },
    });
  } catch (e) {
    console.error('[Dashboard] Erreur récupération utilisateur DB:', e);
  }

  const mergedUser = {
    ...session.user,
    ...(dbUser || {}),
  };

  // Formations ouvertes pour l'élève (inscription validée) : le tableau de bord s'adapte.
  const formations: { id: string; titre: string }[] = [];
  for (const f of FORMATIONS_OUVERTES) {
    if ((await accesFormation(session.user.id, f.id)) === 'ok') formations.push({ id: f.id, titre: f.titre });
  }

  return <DashboardClient user={mergedUser} formations={formations} />;
}
