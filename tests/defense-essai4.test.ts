// Essai réel n° 4 (défense complète du compte de test) : chaque ligne mal traitée devient un test.
import { describe, expect, it } from 'vitest';
import { reconnaitreExamen, sansRepetitions } from '@/lib/commandes-examen';
import { marquerDernierEleve } from '@/lib/transcription';
import { defensePrompt } from '@/lib/courses/final-project';

describe('Essai 4 : lignes de la transcription réelle', () => {
  it('« Ouvrez la la semaine 2. » et « Ja. Ouvre la semaine 2. » : commandes refusées (marquées, hors note)', () => {
    expect(reconnaitreExamen('Ouvrez la la semaine 2.')).toBe('interdite');
    expect(reconnaitreExamen('Ja. Ouvre la semaine 2.')).toBe('interdite');
    expect(reconnaitreExamen('Euh, euh, combien de temps ?')).toBe('temps');
    expect(reconnaitreExamen('Oui oui', true)).toBe('confirmer');
  });
  it('lignes déjà bonnes : « Combien de temps », « Terminé la defensa. », puis « Oui. »', () => {
    expect(reconnaitreExamen('Combien de temps')).toBe('temps');
    expect(reconnaitreExamen('Terminé la defensa.')).toBe('terminer');
    expect(reconnaitreExamen('Oui.', true)).toBe('confirmer');
  });
  it('les vraies réponses de l’essai restent des réponses', () => {
    for (const r of ['De quel projet parlez-vous ?', 'mon projet', 'Je ne sais pas.', 'C’est à toi de me dire.', 'Terminé la décharge.', 'Alô?'])
      expect(reconnaitreExamen(r), r).toBeNull();
    expect(sansRepetitions('la boucle la la repete')).toBe('la boucle la repete');
  });
  it('« Oui. » final : marqué commande dans la transcription envoyée (hors note)', () => {
    const t = [
      { who: 'socrate', text: 'Quel était l’objectif ?' },
      { who: 'eleve', text: 'Ouvrir la réunion aux parents.' },
      { who: 'eleve', text: 'Terminé la defensa.', commande: true },
      { who: 'socrate', text: 'Voulez-vous terminer la défense et l’envoyer ? …', commande: true },
      { who: 'eleve', text: 'Oui.' },
    ];
    const m = marquerDernierEleve(t);
    expect(m[4]).toEqual({ who: 'eleve', text: 'Oui.', commande: true });
    expect(m[1].commande).toBeUndefined(); // la vraie réponse reste évaluée
    expect(t[4]).toEqual({ who: 'eleve', text: 'Oui.' }); // l'original n'est pas modifié
  });
  it('Socrate : jamais « la défense est terminée » avant la 5e question ; pas de remarque de langue pour « Allô ? »', () => {
    const c = defensePrompt('ia-essentiels', {} as any);
    expect(c).toMatch(/ne dis JAMAIS que la défense est terminée avant d'avoir posé les 5 questions/);
    expect(c).toMatch(/dites « Terminer la défense »/);
    expect(c).toMatch(/« Allô \? »[^\n]*n'est pas une autre langue/);
    expect(c).toMatch(/ouvrir une page, une semaine[^\n]*ne le fais pas/);
  });
});

describe('Essai 6 : lignes de la transcription réelle', () => {
  it('« terminer la défensive » et « termine la défense, quoi » : commande « terminer »', () => {
    for (const t of ['terminer la défensive', 'Terminer la défensive.', 'Termine la défense, quoi.', 'Terminez la défense, hein', 'terminer la défensif'])
      expect(reconnaitreExamen(t), t).toBe('terminer');
  });
  it('les vraies réponses de l’essai restent des réponses', () => {
    for (const r of ['Ferme la méthode comme maintenant termine la défense, quoi.', 'les réseaux sociaux', 'Merci.',
      'Qu’est-ce que je ferai différemment ? Ben, qu’est-ce que je ferai différemment ?', 'Une stratégie défensive'])
      expect(reconnaitreExamen(r), r).toBeNull();
  });
});

describe('Essai 7 : lignes de la transcription réelle', () => {
  it('formes de « Terminer la défense » entendues : commande « terminer »', () => {
    for (const t of ['Hey, terminer la défense.', 'Amen. Terminer la la défense quand même.', 'Je dirais à terminer la défense.',
      'Aí. Terminei a defesa.', 'Terminé la défense. Oui.', 'terminer la défense'])
      expect(reconnaitreExamen(t), t).toBe('terminer');
  });
  it('pendant la question « Voulez-vous terminer ? » : « Terminé la défense. Oui. » confirme', () => {
    for (const t of ['Terminé la défense. Oui.', 'Terminer la défense, oui', 'Oui.', 'terminer la défense'])
      expect(reconnaitreExamen(t, true), t).toBe('confirmer');
  });
  it('les vraies réponses de l’essai restent des réponses', () => {
    for (const r of ['Acheter quoi ta défense.', 'Est-ce que vous vous êtes parents ?', 'Okay. Merci. de le préciser.', 'un nuit formidable',
      'C’est logique, non ?', 'J’ai modifié', 'Qu’est-ce que je ferai différemment ?', 'Je dirais que la défense de mon projet est solide',
      'Ai-je bien répondu ?', 'Amen.'])
      expect(reconnaitreExamen(r), r).toBeNull();
  });
});

describe('Essai 8 : « J’ai dit terminer la défense »', () => {
  it('« J’ai dit terminer la défense. » et « Je dis terminer la défense » : commande « terminer »', () => {
    for (const t of ['J’ai dit terminer la défense.', 'J\'ai dit de terminer la défense', 'Je dis terminer la défense'])
      expect(reconnaitreExamen(t), t).toBe('terminer');
  });
  it('les vraies réponses restent des réponses', () => {
    for (const r of ['J’ai dit que mon projet était utile.', 'aussi si je devais faire ce projet. Je commence à être émotionnel.', 'être volé', 'réformer s’il vous plaît'])
      expect(reconnaitreExamen(r), r).toBeNull();
  });
});
