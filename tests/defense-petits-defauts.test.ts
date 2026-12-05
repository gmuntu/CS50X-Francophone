// Petits défauts relevés pendant les essais réels de la défense orale (corrigés après poste-v10).
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { reconnaitreCommande } from '@/lib/commandes-vocales';
import { defensePrompt } from '@/lib/courses/final-project';
import { motsEvalues, MOTS_MIN_DEFENSE } from '@/lib/transcription';
import { PHRASES_EXAMEN } from '@/lib/commandes-examen';

const lire = (f: string) => readFileSync(f, 'utf8');
const TU = /(^|[^a-zà-ÿ])(tu|toi|ton|ta|tes|te)(?=[^a-zà-ÿ]|$)|\bt['’]|t&apos;|\b(Appuie|Parle|Dis|Retiens|Oublie|Lance|Mets|Reprends|Répète|Tais)\b/i;

describe('1. Vouvoiement sur la page de la formation', () => {
  it('aide des commandes et tuteur vocal : plus aucun « tu »', () => {
    const aide = lire('components/responsable/aide-commandes.tsx');
    const eleve = aide.slice(aide.indexOf('const ELEVE'), aide.indexOf('const RESPONSABLE'));
    expect(eleve).not.toMatch(TU);
    expect(aide).toMatch(/Vous pouvez dire à Socrate/);
    const tuteur = lire('components/voice-tutor/voice-tutor.tsx').split('\n').filter((l) => !/^\s*(\/\/|\*|import)/.test(l) && /<|'|"/.test(l)).join('\n');
    for (const t of ['Tu peux', 'Toi :', 'Appuie pour', 't&apos;aide']) expect(tuteur).not.toContain(t);
  });
  it('chaque commande affichée au vouvoiement est bien reconnue (et l’ancienne forme au « tu » aussi)', () => {
    const aide = lire('components/responsable/aide-commandes.tsx');
    const eleve = aide.slice(aide.indexOf('const ELEVE'), aide.indexOf('const RESPONSABLE'));
    const exemples = [...eleve.matchAll(/«\s*([^»]+?)\s*»/g)].map((m) => m[1].replace('…', 'j’aime les maths').replace(/\s+/g, ' '));
    expect(exemples.length).toBeGreaterThanOrEqual(13);
    for (const e of exemples) expect(reconnaitreCommande(e), e).not.toBeNull();
    for (const e of ['Ouvre la semaine 3', 'Lance la vidéo', 'Tais-toi', 'Retiens que j’aime les maths', 'Oublie ça'])
      expect(reconnaitreCommande(e), e).not.toBeNull();
  });
});

describe('2. Socrate pendant la défense', () => {
  const c = defensePrompt('ia-essentiels', {} as any);
  it('remarque de langue seulement pour une vraie autre langue', () => {
    expect(c).toMatch(/français familier, le tutoiement, l'argot, les jurons[^\n]*ne sont PAS une autre langue/);
  });
  it('jamais la même question plus de 2 fois ; mot isolé : « pouvez-vous répéter ? »', () => {
    expect(c).toMatch(/Ne pose JAMAIS la même question plus de 2 fois/);
    expect(c).toMatch(/Passons à la question suivante/);
    expect(c).toMatch(/Pouvez-vous répéter \?/);
  });
  it('reste calme si l’élève s’énerve', () => expect(c).toMatch(/reste calme et bienveillant/));
});

describe('3. Une question de Socrate n’est jamais collée à une ligne de commande', () => {
  it('les lignes de Socrate (Gemini) ne sont jamais marquées commande', () => {
    const hook = lire('hooks/useGeminiLive.ts');
    expect(hook).not.toContain('reponseCommandeRef');
    expect(hook).toMatch(/addLine\('socrate', ecrit\)/);
    // une ligne marquée (réponse prévue) et une ligne non marquée ne fusionnent jamais
    expect(hook).toMatch(/!!last\.commande === !!o\.commande/);
  });
});

describe('4. Défense trop courte : la conversation continue', () => {
  it('même compte de mots sur la page et sur le serveur (commandes exclues)', () => {
    const t = [
      { who: 'eleve', text: 'un deux trois' },
      { who: 'eleve', text: 'Combien de temps ?', commande: true },
      { who: 'socrate', text: 'beaucoup de mots ici qui ne comptent pas' },
      { who: 'eleve', text: ' quatre  cinq ' },
    ];
    expect(motsEvalues(t)).toBe(5);
    expect(motsEvalues([])).toBe(0);
    expect(MOTS_MIN_DEFENSE).toBe(30);
    expect(lire('app/api/formations/projet/defense/route.ts')).toMatch(/motsEvalues\(transcript\) < MOTS_MIN_DEFENSE/);
  });
  it('la page vérifie AVANT de couper la conversation, et le dit en vouvoyant', () => {
    const d = lire('components/formations/ia/oral-defense.tsx');
    const f = d.slice(d.indexOf('const finish = async'));
    expect(f.indexOf('motsEvalues(envoye) < MOTS_MIN_DEFENSE')).toBeGreaterThan(0);
    expect(f.indexOf('motsEvalues(envoye) < MOTS_MIN_DEFENSE')).toBeLessThan(f.indexOf('stop();'));
    expect(PHRASES_EXAMEN.tropCourte).toMatch(/Répondez aux questions de Socrate, puis dites « terminez la défense »/);
  });
});

describe('5. Une seule conversation en direct si l’élève ne dit aucune commande', () => {
  it('le lecteur n’est pas ouvert au début ; il s’ouvre à la première phrase à dire', () => {
    const d = lire('components/formations/ia/oral-defense.tsx');
    const begin = d.slice(d.indexOf('const begin = async'), d.indexOf('const finishRef'));
    expect(begin).not.toMatch(/\.ouvrir\(\)/);
    expect(lire('lib/lecteur-live.ts')).toMatch(/async dire\(texte: string\)[\s\S]*?await this\.ouvrir\(\)/);
  });
});
