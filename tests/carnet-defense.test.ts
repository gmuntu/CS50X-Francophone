// Carnet : désactivé pendant la défense orale, supprimé avec le compte (sur le site ET sur l'ordinateur d'école).
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { defensePrompt } from '@/lib/courses/final-project';
import { reconnaitreExamen } from '@/lib/commandes-examen';

const lire = (f: string) => readFileSync(f, 'utf8');
const fichiers = (dossier: string): string[] => readdirSync(dossier).flatMap((n) => {
  const p = path.join(dossier, n);
  return statSync(p).isDirectory() ? fichiers(p) : [p];
});
// Tout ce qui sert au carnet : lecture, consigne, remarques, notes.
const CARNET = /carnet|remarquerMaintenant|suivreEchange|envoyerTuteur|VoiceTutor|voice-tutor/i;

describe('Défense orale : le carnet n’y entre jamais', () => {
  it('ni la page, ni la consigne, ni les routes de la défense ne lisent ou n’écrivent le carnet', () => {
    for (const f of [
      'components/formations/ia/oral-defense.tsx', 'components/formations/ia/final-project.tsx', 'lib/courses/final-project.ts',
      ...fichiers('app/api/formations/projet'), ...fichiers('app/api/live-token'), ...fichiers('app/api/poste/live-token'),
    ]) expect(lire(f), f).not.toMatch(CARNET);
  });

  it('la conversation de la défense démarre sans contexte (donc sans carnet)', () => {
    expect(lire('components/formations/ia/oral-defense.tsx')).toMatch(/useGeminiLive\('', systemPrompt,/);
    expect(defensePrompt('ia-essentiels', {} as any)).not.toMatch(/CARNET/i);
  });

  it('les commandes du carnet sont refusées ; « retenez que… » est une simple réponse, jamais enregistrée', () => {
    for (const t of ["qu'est-ce que vous savez de moi", 'oubliez ça', 'oubliez tout', 'ouvrez mon carnet', 'lisez mon carnet'])
      expect(reconnaitreExamen(t), t).toBe('interdite');
    expect(reconnaitreExamen('retenez que ma fonction trie la liste')).toBeNull();
    expect(lire('lib/commandes-examen.ts')).toMatch(/case 'confirmer': case 'refuser': case 'carnet_noter': return null;/);
  });
});

describe('Compte supprimé : le carnet aussi', () => {
  it('sur le site : le carnet est effacé avec le compte (suppression en cascade)', () => {
    const modele = /model CarnetEleve \{[\s\S]*?\n\}/.exec(lire('prisma/schema.prisma'))?.[0] ?? '';
    expect(modele).toMatch(/user\s+User\s+@relation\(fields: \[userId\], references: \[id\], onDelete: Cascade\)/);
  });

  it("sur l'ordinateur d'école : le carnet d'un élève qui n'est plus envoyé par le site est effacé", () => {
    const s = lire('scripts/synchro-ecole.ts');
    expect(s).toMatch(/prisma\.user\.findMany\(\{ where: \{ institutionId: inst\.id, role: 'STUDENT', id: \{ notIn: \[\.\.\.recus\] \} \}/);
    expect(s).toMatch(/prisma\.carnetEleve\.deleteMany\(\{ where: \{ userId: \{ in: partis\.map/);
    // L'envoi au site a lieu avant la réception : rien de ce qui a été fait sur le poste ne se perd.
    expect(s.indexOf('await envoyer(etat)')).toBeLessThan(s.indexOf('await recevoir()'));
  });

  it("la synchronisation de l'ordinateur d'école garde l'origine des notes et applique les mêmes règles que le site", () => {
    const s = lire('scripts/synchro-ecole.ts');
    expect(s).toContain("import { notesValides } from '../lib/carnet-texte';");
    expect(s).toContain('const notes = notesValides(c.notes);');
  });
});
