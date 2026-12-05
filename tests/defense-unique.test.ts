// Un élève ne peut pas recommencer ni remplacer sa défense orale une fois envoyée (seul le formateur
// peut demander « Refaire », statut REDO). Vérifié côté SERVEUR : contourner la page ne sert à rien.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { etat } = vi.hoisted(() => ({ etat: { statut: 'SUBMITTED' as string, enregistre: 0, identite: true } }));
vi.mock('@/auth', () => ({ auth: async () => ({ user: { id: 'eleve-1', role: 'STUDENT' } }) }));
vi.mock('@/lib/quota', () => ({ quotaIA: async () => null }));
vi.mock('@/lib/acces-formation', () => ({ formationDuCours: () => 'ia', refusSiPasInscrit: async () => null }));
vi.mock('@/lib/courses/progress', () => ({ passedWeeks: async () => [1, 2, 3, 4], isWeekOpen: () => true }));
vi.mock('@/lib/gemini-json', () => ({ geminiJson: async () => ({ score: 4, feedback: 'ok' }) }));
vi.mock('@/lib/blob', () => ({ uploadBlob: async () => 'local://medias/voix/x.webm', deleteBlob: async () => {} }));
vi.mock('@/lib/prisma', () => ({
  prisma: {
    finalProject: {
      findUnique: async () => ({ id: 'p1', status: etat.statut, prompt: 'p', aiResponse: 'r', verification: 'v', finalVersion: 'f' }),
      findMany: async () => [],
      // updateMany ne touche le projet que si son statut est dans la liste demandée (comme la vraie base).
      updateMany: async ({ where }: any) => {
        const ok = !where?.status?.in || where.status.in.includes(etat.statut);
        if (ok) { etat.enregistre++; etat.statut = 'DEFENDED'; }
        return { count: ok ? 1 : 0 };
      },
      update: async () => { etat.enregistre++; return {}; },
      upsert: async ({ update }: any) => { etat.enregistre++; etat.statut = update.status; return { status: update.status }; },
    },
    identityProfile: { findUnique: async () => (etat.identite ? { userId: 'eleve-1' } : null) },
  },
}));

import { POST as defense } from '@/app/api/formations/projet/defense/route';
import { POST as projet } from '@/app/api/formations/projet/route';
import { POST as voix } from '@/app/api/formations/projet/voix/route';
import { defenseOuverte, projetModifiable } from '@/lib/courses/final-project';

const mots = Array.from({ length: 40 }, (_, i) => `mot${i}`).join(' ');
const envoyerDefense = () => defense(new Request('http://x', { method: 'POST', body: JSON.stringify({ course: 'ia-essentiels', transcript: [{ who: 'eleve', text: mots }] }) }));
const longTexte = 'Une partie du projet assez longue pour être acceptée.';
const renvoyerProjet = () => projet(new Request('http://x', { method: 'POST', body: JSON.stringify({ course: 'ia-essentiels', prompt: longTexte, aiResponse: longTexte, verification: longTexte, finalVersion: longTexte }) }));
const envoyerVoix = () => {
  const fd = new FormData(); fd.append('course', 'ia-essentiels'); fd.append('kind', 'defense');
  fd.append('audio', new Blob([new Uint8Array(5000)], { type: 'audio/webm' }), 'v.webm');
  return voix(new Request('http://x', { method: 'POST', body: fd }));
};

beforeEach(() => { etat.statut = 'SUBMITTED'; etat.enregistre = 0; etat.identite = true; });

describe('Une seule défense orale par élève', () => {
  it('projet déposé : la défense est acceptée, puis une 2e défense est refusée', async () => {
    expect((await envoyerDefense()).status).toBe(200);
    expect(etat.statut).toBe('DEFENDED');
    const r = await envoyerDefense();
    expect(r.status).toBe(409);
    expect((await r.json()).error).toMatch(/déjà envoyée/);
    expect(etat.enregistre).toBe(1);
  });
  it.each(['DEFENDED', 'VALIDATED'])('statut %s : défense refusée, rien n’est remplacé', async (s) => {
    etat.statut = s;
    expect((await envoyerDefense()).status).toBe(409);
    expect([400, 409]).toContain((await envoyerVoix()).status); // VALIDATED : « Projet déjà validé » (400)
    expect(etat.enregistre).toBe(0);
    expect(etat.statut).toBe(s); // un projet validé ne repasse jamais « À valider »
  });
  it('« Refaire » demandé par le formateur (REDO) : une nouvelle défense est acceptée', async () => {
    etat.statut = 'REDO';
    expect((await envoyerDefense()).status).toBe(200);
    expect(etat.statut).toBe('DEFENDED');
  });
  it('défense envoyée : renvoyer le projet écrit est refusé (il ne rouvre pas la défense)', async () => {
    etat.statut = 'DEFENDED';
    const r = await renvoyerProjet();
    expect(r.status).toBe(409);
    expect((await r.json()).error).toMatch(/ne peut plus être modifié/);
    expect(etat.statut).toBe('DEFENDED');
    etat.statut = 'REDO';
    expect((await renvoyerProjet()).status).toBe(409);
  });
  it('avant la défense, le projet peut encore être modifié', async () => {
    expect((await renvoyerProjet()).status).toBe(200);
    expect(etat.statut).toBe('SUBMITTED');
  });
  it('règles', () => {
    expect(['SUBMITTED', 'REDO', 'DEFENDED', 'VALIDATED', null].map(defenseOuverte)).toEqual([true, true, false, false, false]);
    expect(['SUBMITTED', 'REDO', 'DEFENDED', 'VALIDATED', null].map(projetModifiable)).toEqual([true, false, false, false, true]);
  });
});
