// Partie 5 (« CGG+ Live ») : commandes vocales pendant la défense orale.
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

const { evals, sauve } = vi.hoisted(() => ({ evals: [] as string[], sauve: [] as any[] }));
vi.mock('@/auth', () => ({ auth: async () => ({ user: { id: 'eleve-1', role: 'STUDENT' } }) }));
vi.mock('@/lib/quota', () => ({ quotaIA: async () => null }));
vi.mock('@/lib/acces-formation', () => ({ formationDuCours: () => 'ia', refusSiPasInscrit: async () => null }));
vi.mock('@/lib/courses/final-project', async (orig) => ({ ...(await orig<any>()), projectText: () => 'PROJET ÉCRIT' }));
vi.mock('@/lib/gemini-json', () => ({ geminiJson: async (_c: string, texte: string) => { evals.push(texte); return { score: 4, feedback: 'ok' }; } }));
vi.mock('@/lib/prisma', () => ({
  prisma: {
    finalProject: {
      findUnique: async () => ({ id: 'p1', status: 'SUBMITTED' }),
      updateMany: async ({ data }: any) => { sauve.push(data); return { count: 1 }; },
    },
  },
}));

import { commandeExamen, confirmationEnAttente, oublierAttenteExamen, PHRASES_EXAMEN, reconnaitreExamen, socrateAFiniDeParler, socrateParle } from '@/lib/commandes-examen';
import { joindreTexte } from '@/lib/transcription';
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

describe('Précaution 1 : une commande est une phrase courte qui ne contient que la commande', () => {
  it('une réponse qui contient un mot de commande reste une réponse', () => {
    for (const t of [
      'La boucle répète les instructions tant que la condition est vraie',
      'La boucle répète',
      "Le programme s'arrête quand la liste est vide",
      'Je répète que mon modèle ne garde aucune donnée',
      'Il faut parler plus lentement aux utilisateurs âgés',
      'Combien de temps faut-il pour entraîner un modèle ?',
      'Stop, ce n’est pas ce que je voulais dire',
      'Mon outil termine la défense du serveur contre les attaques',
      'Répète la question à la fin de chaque étape du programme',
    ]) expect(reconnaitreExamen(t), t).toBeNull();
  });
  it('au-delà de 8 mots, ce n’est jamais une commande', () => {
    expect(reconnaitreExamen('Termine la défense, s’il te plaît')).toBe('terminer');
    expect(reconnaitreExamen('Socrate, est-ce que tu peux s’il te plaît répéter la question ?')).toBeNull();
  });
});

describe('Précaution 2 : « oui » accepté seulement dans les 10 s après la question', () => {
  let envoyes: string[]; let termine: number; let t0: number;
  const outils = () => ({ dire: (t: string) => { envoyes.push(t); }, noter: () => {}, terminer: () => { termine++; }, secondes: () => 0 });
  const attendre = (ms: number) => vi.spyOn(Date, 'now').mockReturnValue((t0 += ms));
  const demander = () => { commandeExamen('Termine la défense', outils()); attendre(100); socrateParle(); attendre(4000); socrateAFiniDeParler(); };
  beforeEach(() => { envoyes = []; termine = 0; t0 = 1_000_000; attendre(0); oublierAttenteExamen(); });

  it('« oui » dans les 10 s : la défense est envoyée', () => {
    demander(); attendre(9_000);
    expect(commandeExamen('Oui', outils())).toBe(true);
    expect(termine).toBe(1);
  });
  it('silence de plus de 10 s : annulé, « oui » redevient une réponse', () => {
    demander(); attendre(10_500);
    expect(commandeExamen('Oui', outils())).toBe(false);
    expect(termine).toBe(0);
  });
  it('une autre phrase : annulé, puis « oui » ne termine plus', () => {
    demander(); attendre(2_000);
    expect(commandeExamen('Mon projet compare trois sources', outils())).toBe(false);
    attendre(1_000);
    expect(commandeExamen('Oui', outils())).toBe(false);
    expect(termine).toBe(0);
  });
  it('les 10 s partent quand Socrate a fini de poser la question (pas au moment où la commande le coupe)', () => {
    commandeExamen('Termine la défense', outils());
    socrateAFiniDeParler(); // Socrate coupé par la commande : ne compte pas
    attendre(3_000); socrateParle(); attendre(6_000); socrateAFiniDeParler();
    attendre(8_000);
    expect(commandeExamen('Oui, termine', outils())).toBe(true);
    expect(termine).toBe(1);
  });
  it('question jamais finie : annulé au bout de 30 s', () => {
    commandeExamen('Termine la défense', outils());
    attendre(31_000);
    expect(commandeExamen('Oui', outils())).toBe(false);
    expect(termine).toBe(0);
  });
  // ---- Essai 2, défaut 1 (grave) : « Terminer la défense » puis « Oui. » n'avait pas terminé ----
  it('essai 2 : « oui » sous toutes ses formes, après « Terminer la défense » (infinitif)', () => {
    for (const oui of ['oui', 'Oui.', 'oui oui', 'Oui, je veux terminer.', 'Oui, terminez.', 'Terminer.', 'Je veux terminer', 'Ouais', 'D’accord.', 'Oui, s’il vous plaît.', 'Oui merci']) {
      oublierAttenteExamen(); termine = 0;
      expect(reconnaitreExamen('Terminer la défense'), 'infinitif').toBe('terminer');
      commandeExamen('Terminer la défense', outils()); attendre(100); socrateParle(); attendre(8_000); socrateAFiniDeParler();
      attendre(3_000);
      expect(commandeExamen(oui, outils()), oui).toBe(true);
      expect(termine, oui).toBe(1);
    }
  });
  it('essai 5 : « oui » entendu PENDANT la question = écho possible → ignoré, rien n’est envoyé', () => {
    commandeExamen('Terminer la défense', outils()); attendre(100); socrateParle(); attendre(3_000);
    expect(commandeExamen('Oui pour terminer', outils())).toBe(true); // marqué hors note, sans effet
    expect(commandeExamen('Oui.', outils())).toBe(true);
    expect(termine).toBe(0);
    attendre(3_000); socrateAFiniDeParler();
    attendre(1_000);
    expect(commandeExamen('Oui.', outils())).toBe(true); // le vrai « oui », après la question
    expect(termine).toBe(1);
  });
  it('essai 5 : phrase commencée pendant la question mais transcrite après → ignorée', () => {
    commandeExamen('Terminer la défense', outils()); attendre(100); socrateParle(); const pendant = t0 + 2_000;
    attendre(6_000); socrateAFiniDeParler(); attendre(500);
    expect(commandeExamen('Oui', outils(), pendant)).toBe(true);
    expect(termine).toBe(0);
    attendre(500);
    expect(commandeExamen('Oui', outils())).toBe(true);
    expect(termine).toBe(1);
  });
  it('essai 5 : écho transcrit en retard juste après la question (« dites oui pour terminer ») → ignoré', () => {
    demander(); attendre(800);
    expect(commandeExamen('Dites oui pour terminer', outils())).toBe(true);
    expect(commandeExamen('oui pour terminer ou non', outils())).toBe(true);
    expect(termine).toBe(0);
    attendre(1_000);
    expect(commandeExamen('Oui', outils())).toBe(true);
    expect(termine).toBe(1);
  });
  it('essai 5 : après le refus, « Terminez la défense » dit par l’élève (après l’écho) est bien une commande', () => {
    commandeExamen('Ouvrez la semaine 2', outils()); socrateParle(); attendre(5_000); socrateAFiniDeParler();
    attendre(4_000);
    commandeExamen('Terminez la défense', outils());
    expect(envoyes.at(-1)).toBe(PHRASES_EXAMEN.terminer);
  });
  it('essai 2 : « oui » dit à 9 s mais transcrit à 13 s (retard de Gemini) : accepté ; dit à 11 s : refusé', () => {
    demander(); const fin = t0;
    attendre(13_000);
    expect(commandeExamen('Oui.', outils(), fin + 9_000)).toBe(true);
    expect(termine).toBe(1);
    oublierAttenteExamen(); termine = 0;
    demander(); const fin2 = t0;
    attendre(12_000);
    expect(commandeExamen('Oui.', outils(), fin2 + 11_000)).toBe(false);
    expect(termine).toBe(0);
  });
  it('essai 2 : un morceau vide (« . ») n’annule pas la confirmation', () => {
    demander();
    expect(commandeExamen('.', outils())).toBe(false);
    attendre(4_000);
    expect(commandeExamen('Oui', outils())).toBe(true);
    expect(termine).toBe(1);
  });
  it('essai 2 : pendant la confirmation, la réponse de Gemini est retenue (confirmationEnAttente)', () => {
    expect(confirmationEnAttente()).toBe(false);
    commandeExamen('Terminer la défense', outils());
    expect(confirmationEnAttente()).toBe(true);
    attendre(100); socrateParle(); attendre(5_000); socrateAFiniDeParler();
    commandeExamen('Oui', outils());
    expect(confirmationEnAttente()).toBe(false);
    commandeExamen('Terminer la défense', outils()); commandeExamen('Non', outils());
    expect(confirmationEnAttente()).toBe(false);
  });
  afterAll(() => vi.restoreAllMocks());
});

describe('Essai 3 : « défense » mal transcrit par Gemini', () => {
  it.each(['Terminé la defensa.', 'Terminer la défence', 'Terminez la défenses', 'Termine la défense orale', 'Fin de la defensa'])('%s', (t) =>
    expect(reconnaitreExamen(t)).toBe('terminer'));
  it('phrase exacte de l’essai, puis « Oui. » : la défense est envoyée', () => {
    let termine = 0; const dits: string[] = [];
    const ex = { dire: (t: string) => { dits.push(t); }, noter: () => {}, terminer: () => { termine++; }, secondes: () => 0 };
    oublierAttenteExamen();
    expect(commandeExamen('Terminé la defensa.', ex)).toBe(true);
    expect(dits[0]).toBe(PHRASES_EXAMEN.terminer);
    socrateParle(); socrateAFiniDeParler();
    expect(commandeExamen('Oui.', ex)).toBe(true);
    expect(termine).toBe(1);
  });
  it('les réponses restent des réponses', () => {
    expect(reconnaitreExamen('Ma défense du projet est terminée depuis hier soir avec mes collègues')).toBeNull();
    expect(reconnaitreExamen('La défense des enfants')).toBeNull();
  });
});

describe('Essai 2, défaut 2 : formules de politesse autour des commandes', () => {
  it.each([
    ['Parlez lentement, s’il vous plaît.', 'lentement'],
    ['Parlez lentement svp', 'lentement'],
    ['Plus lentement, merci.', 'lentement'],
    ['Socrate, parlez moins vite, s’il vous plaît', 'lentement'],
    ['Merci, combien de temps ?', 'temps'],
    ['Combien de temps, s’il vous plaît ?', 'temps'],
    ['Excusez-moi, pouvez-vous répéter la question ?', 'repeter'],
    ['Terminez la défense, merci.', 'terminer'],
    ['S’il vous plaît, taisez-vous.', 'silence'],
  ])('%s', (t, c) => expect(reconnaitreExamen(t)).toBe(c));
  it('les réponses restent des réponses', () => {
    expect(reconnaitreExamen('Il faut parler lentement aux personnes âgées, merci')).toBeNull();
    expect(reconnaitreExamen('Merci beaucoup')).toBeNull();
  });
});

describe('Défense orale : exécution', () => {
  let envoyes: string[]; let notes: string[]; let termine: number;
  const outils = () => ({ dire: (t: string) => { envoyes.push(t); }, noter: (t: string) => { notes.push(t); }, terminer: () => { termine++; }, secondes: () => 185 });
  beforeEach(() => { envoyes = []; notes = []; termine = 0; oublierAttenteExamen(); });

  it('« termine la défense » demande « oui » ; « oui » termine, « non » continue', () => {
    expect(commandeExamen('Termine la défense', outils())).toBe(true);
    expect(envoyes.at(-1)).toMatch(/Dites « oui » pour terminer/);
    expect(termine).toBe(0);
    expect(commandeExamen('Non, pas maintenant', outils())).toBe(true);
    expect(envoyes.at(-1)).toMatch(/la défense continue/);
    expect(commandeExamen('Oui', outils())).toBe(false); // plus rien en attente : « oui » est une réponse
    expect(commandeExamen("J'ai fini", outils())).toBe(true);
    expect(commandeExamen('Oui, termine', outils())).toBe(true);
    expect(termine).toBe(1);
  });
  it('temps écoulé, parler lentement, interdites ; « répète » laissé à Socrate', () => {
    commandeExamen('Combien de temps ?', outils());
    expect(envoyes.at(-1)).toMatch(/La défense dure depuis 3 minutes et 5 secondes/);
    commandeExamen('Parle plus lentement', outils());
    expect(envoyes.at(-1)).toBe("D'accord, je vais parler plus lentement.");
    expect(commandeExamen('Ouvre la semaine 3', outils())).toBe(true);
    expect(envoyes.at(-1)).toMatch(/Pendant la défense orale, je ne peux pas faire cela/);
    expect(commandeExamen('Répète la question', outils())).toBe(false);
    expect(commandeExamen('Mon projet aide les élèves à réviser', outils())).toBe(false);
    expect(termine).toBe(0);
  });

  it('défaut 1 : seule la réponse prévue parle ; Gemini ne reçoit qu’une note silencieuse', () => {
    for (const t of ['Ouvrez la semaine 2', 'Terminez la défense', 'Non', 'Combien de temps ?', 'Taisez-vous', 'Parlez plus lentement']) {
      envoyes = []; notes = [];
      expect(commandeExamen(t, outils()), t).toBe(true);
      expect(envoyes, t).toHaveLength(1); // une seule phrase, la phrase prévue
      expect(Object.values(PHRASES_EXAMEN).some((p) => (typeof p === 'function' ? p(185) : p) === envoyes[0]), t).toBe(true);
      expect(notes, t).toHaveLength(1);
      expect(notes[0], t).toMatch(/^\[NOTE DE L'APPLICATION — ne réponds pas/);
      expect(notes[0], t).not.toMatch(/Dis à l'élève/);
    }
    // Après « terminez la défense », Gemini est prévenu de ne pas dire que la défense est terminée.
    commandeExamen('Terminez la défense', outils());
    expect(notes.at(-1)).toMatch(/ne dis surtout pas que la défense est terminée/);
  });

  it('défaut 2 : vouvoiement dans toutes les phrases de la défense', () => {
    const phrases = Object.values(PHRASES_EXAMEN).map((p) => (typeof p === 'function' ? p(185) : p));
    for (const p of phrases) expect(p, p).not.toMatch(/\b(tu|te|toi|ton|ta|tes|dis|veux|termine)\b|\bt['’]/i);
    expect(PHRASES_EXAMEN.terminer).toMatch(/Voulez-vous terminer/);
    // et les formes au « vous » de l'élève sont reconnues
    expect(reconnaitreExamen('Terminez la défense')).toBe('terminer');
    expect(reconnaitreExamen('Taisez-vous')).toBe('silence');
    expect(reconnaitreExamen('Répétez la question, s’il vous plaît')).toBe('repeter');
    expect(reconnaitreExamen('Pouvez-vous parler plus lentement ?')).toBe('lentement');
  });
});

describe('Défaut 3 : une espace entre deux phrases de la transcription', () => {
  it('joindreTexte', () => {
    expect(joindreTexte('Il semble que vous ayez répondu à côté.', 'Pendant la défense…')).toBe('Il semble que vous ayez répondu à côté. Pendant la défense…');
    expect(joindreTexte('Bien !', 'Question 2')).toBe('Bien ! Question 2');
    expect(joindreTexte('Bonjour', ' Paul')).toBe('Bonjour Paul');
    expect(joindreTexte('Bon', 'jour')).toBe('Bonjour'); // morceaux d'un même mot
    expect(joindreTexte('Fin.', ' Suite')).toBe('Fin. Suite');
    expect(joindreTexte('3.', '5')).toBe('3.5'); // nombre coupé en deux morceaux
    expect(joindreTexte('à 10:', '30')).toBe('à 10:30');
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
