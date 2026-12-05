// Partie 5 (« CGG+ Live ») : commandes vocales pendant la défense orale.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { evals, sauve } = vi.hoisted(() => ({ evals: [] as string[], sauve: [] as any[] }));
vi.mock('@/auth', () => ({ auth: async () => ({ user: { id: 'eleve-1', role: 'STUDENT' } }) }));
vi.mock('@/lib/quota', () => ({ quotaIA: async () => null }));
vi.mock('@/lib/acces-formation', () => ({ formationDuCours: () => 'ia', refusSiPasInscrit: async () => null }));
vi.mock('@/lib/courses/final-project', () => ({ projectText: () => 'PROJET ÉCRIT' }));
vi.mock('@/lib/gemini-json', () => ({ geminiJson: async (_c: string, texte: string) => { evals.push(texte); return { score: 4, feedback: 'ok' }; } }));
vi.mock('@/lib/prisma', () => ({
  prisma: {
    finalProject: {
      findUnique: async () => ({ id: 'p1' }),
      update: async ({ data }: any) => { sauve.push(data); return {}; },
    },
  },
}));

import { commandeExamen, oublierAttenteExamen, reconnaitreExamen } from '@/lib/commandes-examen';
import { POST } from '@/app/api/formations/projet/defense/route';

describe('Défense orale : commandes reconnues', () => {
  it('commandes permises', () => {
    expect(reconnaitreExamen('Tais-toi')).toBe('silence');
    expect(reconnaitreExamen('Stop.')).toBe('silence');
    expect(reconnaitreExamen('Répète la question, s’il te plaît')).toBe('repeter');
    expect(reconnaitreExamen('Peux-tu parler plus lentement ?')).toBe('lentement');
    expect(reconnaitreExamen('Moins vite')).toBe('lentement');
    expect(reconnaitreExamen('Combien de temps ?')).toBe('temps');
    expect(reconnaitreExamen('Ça fait combien de temps ?')).toBe('temps');
    expect(reconnaitreExamen('Socrate, termine la défense.')).toBe('terminer');
    expect(reconnaitreExamen("J'ai fini")).toBe('terminer');
    expect(reconnaitreExamen('Fin de la soutenance')).toBe('terminer');
  });
  it('navigation, carnet, responsable : refusés pendant l’examen', () => {
    for (const t of ['Ouvre la semaine 2', 'Va à la Salle d’étude', 'Lance la vidéo', "Qu'est-ce que tu sais de moi ?", 'Oublie tout', 'Lis-moi cette page', 'Vérifie la clé USB', 'Quelle version est installée ?'])
      expect(reconnaitreExamen(t), t).toBe('interdite');
  });
  it('les réponses de la défense restent des réponses (elles comptent dans la note)', () => {
    for (const t of ['Oui', 'Non', 'Note que mon modèle utilise des données ouvertes', "J'ai fini le projet en mars avec deux camarades",
      'Mon projet vérifie les sources avant de les citer', 'Le temps de réponse était trop long, alors j’ai réduit le prompt', "J'ai terminé par une phase de test"])
      expect(reconnaitreExamen(t), t).toBeNull();
  });
});

describe('Défense orale : exécution', () => {
  let envoyes: string[]; let termine: number;
  const outils = () => ({ envoyerTexte: (t: string) => { envoyes.push(t); return true; }, terminer: () => { termine++; }, secondes: () => 185 });
  beforeEach(() => { envoyes = []; termine = 0; oublierAttenteExamen(); });

  it('« termine la défense » demande « oui » ; « oui » termine, « non » continue', () => {
    expect(commandeExamen('Termine la défense', outils())).toBe(true);
    expect(envoyes.at(-1)).toMatch(/Dis « oui » pour terminer/);
    expect(termine).toBe(0);
    expect(commandeExamen('Non, pas maintenant', outils())).toBe(true);
    expect(envoyes.at(-1)).toMatch(/on continue/);
    expect(commandeExamen('Oui', outils())).toBe(false); // plus rien en attente : « oui » est une réponse
    expect(commandeExamen("J'ai fini", outils())).toBe(true);
    expect(commandeExamen('Oui, termine', outils())).toBe(true);
    expect(termine).toBe(1);
  });
  it('temps écoulé, parler lentement, interdites ; « répète » laissé à Socrate', () => {
    commandeExamen('Combien de temps ?', outils());
    expect(envoyes.at(-1)).toMatch(/La défense dure depuis 3 minutes et 5 secondes/);
    commandeExamen('Parle plus lentement', outils());
    expect(envoyes.at(-1)).toMatch(/parle plus lentement/);
    expect(commandeExamen('Ouvre la semaine 3', outils())).toBe(true);
    expect(envoyes.at(-1)).toMatch(/Pendant la défense orale, je ne peux pas faire cela/);
    expect(commandeExamen('Répète la question', outils())).toBe(false);
    expect(commandeExamen('Mon projet aide les élèves à réviser', outils())).toBe(false);
    expect(termine).toBe(0);
  });
});

describe('Défense orale : les commandes ne comptent pas dans la note', () => {
  it('les lignes marquées « commande » sont gardées, mais ni évaluées ni comptées', async () => {
    evals.length = 0; sauve.length = 0;
    const reponse = 'Mon projet compare trois sources et vérifie chaque citation avec le texte original, puis je teste les réponses avec mes camarades de classe pendant deux semaines complètes pour corriger les erreurs.';
    const transcript = [
      { who: 'socrate', text: 'Présente ton projet.' },
      { who: 'eleve', text: reponse },
      { who: 'eleve', text: 'Combien de temps ?', commande: true },
      { who: 'socrate', text: 'La défense dure depuis 3 minutes.', commande: true },
    ];
    const r = await POST(new Request('http://x', { method: 'POST', body: JSON.stringify({ course: 'ia', transcript }) }));
    expect(r.status).toBe(200);
    expect(evals[0]).toContain(reponse);
    expect(evals[0]).not.toContain('Combien de temps');
    expect(evals[0]).not.toContain('La défense dure depuis');
    expect(sauve[0].defenseTranscript).toHaveLength(4);
    expect(sauve[0].defenseTranscript[2]).toEqual({ who: 'eleve', text: 'Combien de temps ?', commande: true });
  });
  it('une défense faite seulement de commandes est trop courte', async () => {
    const transcript = Array.from({ length: 10 }, () => ({ who: 'eleve', text: 'Combien de temps reste-t-il encore pour moi aujourd’hui ?', commande: true }));
    const r = await POST(new Request('http://x', { method: 'POST', body: JSON.stringify({ course: 'ia', transcript }) }));
    expect(r.status).toBe(400);
  });
});
