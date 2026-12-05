// Données sensibles (visage, voix) : supprimées 6 mois après la VALIDATION du projet final.
// - Médias d'examen du projet validé : voix de référence, voix de la défense, photos de l'examen.
// - Empreinte SavoirIA (3 photos + voix) : quand TOUS les projets de l'élève sont validés depuis plus de 6 mois
//   (elle sert à toutes ses formations : un projet en cours la garde).
// La transcription écrite, la note et l'attestation restent (formateur, attestation).
// Une référence n'est retirée de la base que si son fichier est bien supprimé : sinon, nouvel essai le lendemain.
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { deleteBlob } from '@/lib/blob';
import { faceList } from '@/lib/identity';

export const DUREE_CONSERVATION_MOIS = 6;

export function dateLimite(maintenant = new Date()): Date {
  const d = new Date(maintenant);
  d.setUTCMonth(d.getUTCMonth() - DUREE_CONSERVATION_MOIS); // temps universel : pas de décalage à l'heure d'été
  return d;
}

async function supprimerTous(urls: (string | null | undefined)[]): Promise<boolean> {
  let ok = true;
  for (const u of urls) if (u && !(await deleteBlob(u))) ok = false;
  return ok;
}

export type BilanPurge = { projets: number; empreintes: number; echecs: number };

export async function purgerMediasExpires(maintenant = new Date()): Promise<BilanPurge> {
  const limite = dateLimite(maintenant);
  const bilan: BilanPurge = { projets: 0, empreintes: 0, echecs: 0 };

  // 1. Médias d'examen des projets validés depuis plus de 6 mois
  const projets = await prisma.finalProject.findMany({
    where: {
      status: 'VALIDATED', reviewedAt: { lte: limite },
      OR: [{ voiceRefUrl: { not: null } }, { voiceDefenseUrl: { not: null } }, { examFaceUrls: { not: Prisma.DbNull } }],
    },
    select: { id: true, voiceRefUrl: true, voiceDefenseUrl: true, examFaceUrls: true },
  });
  for (const p of projets) {
    if (await supprimerTous([p.voiceRefUrl, p.voiceDefenseUrl, ...faceList(p.examFaceUrls)])) {
      await prisma.finalProject.update({ where: { id: p.id }, data: { voiceRefUrl: null, voiceDefenseUrl: null, examFaceUrls: Prisma.DbNull } });
      bilan.projets++;
    } else bilan.echecs++;
  }

  // 2. Empreintes : élève dont tous les projets sont validés depuis plus de 6 mois
  const anciens = await prisma.finalProject.findMany({ where: { status: 'VALIDATED', reviewedAt: { lte: limite } }, select: { userId: true } });
  const candidats = [...new Set(anciens.map((p) => p.userId))];
  if (candidats.length) {
    const encore = await prisma.finalProject.findMany({
      where: { userId: { in: candidats }, OR: [{ status: { not: 'VALIDATED' } }, { reviewedAt: null }, { reviewedAt: { gt: limite } }] },
      select: { userId: true },
    });
    const gardes = new Set(encore.map((p) => p.userId));
    const empreintes = await prisma.identityProfile.findMany({ where: { userId: { in: candidats.filter((u) => !gardes.has(u)) } } });
    for (const e of empreintes) {
      if (await supprimerTous([...faceList(e.faceUrls), e.voiceUrl])) {
        await prisma.identityProfile.delete({ where: { id: e.id } });
        bilan.empreintes++;
      } else bilan.echecs++;
    }
  }
  return bilan;
}

/** Suppression d'un compte élève : son empreinte, ses médias d'examen et ses projets finaux partent avec lui. */
export async function supprimerDonneesSensibles(userId: string): Promise<boolean> {
  let ok = true;
  const empreinte = await prisma.identityProfile.findUnique({ where: { userId } });
  if (empreinte) {
    if (await supprimerTous([...faceList(empreinte.faceUrls), empreinte.voiceUrl])) await prisma.identityProfile.delete({ where: { id: empreinte.id } });
    else ok = false;
  }
  for (const p of await prisma.finalProject.findMany({ where: { userId } })) {
    if (await supprimerTous([p.voiceRefUrl, p.voiceDefenseUrl, ...faceList(p.examFaceUrls)])) await prisma.finalProject.delete({ where: { id: p.id } });
    else ok = false;
  }
  return ok;
}
