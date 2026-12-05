// Socrate vouvoie l'élève partout, à l'écrit comme à l'oral, dans toutes les formations.
// Les commandes vocales au « tu » restent reconnues.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { REGLE_VOUVOIEMENT } from '@/lib/vouvoiement';
import { CONSIGNE_SOCRATE_VOCAL, CONSIGNE_SOCRATE_VOCAL_LOCAL, MANIERE_SOCRATE_LOCAL, REPONSE_VOCALE_COURTE } from '@/lib/socrate-vocal';
import { IA_SYSTEM_PROMPT } from '@/lib/courses/ia-essentiels';
import { defensePrompt } from '@/lib/courses/final-project';
import { reconnaitreCommande } from '@/lib/commandes-vocales';

const lire = (f: string) => readFileSync(f, 'utf8');
// Un « tu » adressé à l'élève dans une phrase entre guillemets (on ignore les expressions régulières).
const TU = /(^|[^a-zà-ÿ])(tu|toi|ton|ta|tes|te)(?=[^a-zà-ÿ]|$)|(?<![a-zà-ÿ])t['’]|-toi\b|(?<![a-zà-ÿ])(Dis|Redis|Pose|Tape|Appuie|Parle|Connecte)(-moi|-toi)?(?![a-zà-ÿ])/i; // (« étape » n'est pas « tape »)
const phrases = (src: string) =>
  src.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*\*)/.test(l) && !/\.test\(|new RegExp|=\s*\/\^|\/\^\(/.test(l))
    .flatMap((l) => [...l.matchAll(/(["`])((?:(?!\1).)*?)\1/g)].map((m) => m[2]))
    .filter((t) => /[a-zà-ÿ] [a-zà-ÿ]/i.test(t) && !/^[a-z0-9_.:/@ -]+$/i.test(t))
    // consignes adressées à Gemini (« Dis à l'élève… », notes) : pas des phrases dites à l'élève
    .filter((t) => !/^(\[COMMANDE\]|\[NOTE|\$\{NOTE\})/.test(t));

describe('Consignes de Socrate : vouvoiement partout', () => {
  it('chaque consigne contient la règle', () => {
    for (const c of [CONSIGNE_SOCRATE_VOCAL, CONSIGNE_SOCRATE_VOCAL_LOCAL, IA_SYSTEM_PROMPT, defensePrompt('ia-essentiels', {} as any)])
      expect(c).toContain(REGLE_VOUVOIEMENT);
    for (const f of ['lib/tuteur-contexte.ts', 'lib/messaging/tutor-reply.ts', 'app/courses/cs50x/problemes/_components/problem-socrate.tsx',
      'components/approfondir/tuteur-vocal.tsx', 'lib/content-generator.ts'])
      expect(lire(f), f).toContain('${REGLE_VOUVOIEMENT}');
    expect(lire('lib/tuteur-contexte.ts').match(/\$\{REGLE_VOUVOIEMENT\}/g)).toHaveLength(2); // les deux tuteurs
    expect(REGLE_VOUVOIEMENT).toMatch(/jamais « tu »/);
  });
  it('les exemples donnés à Socrate vouvoient', () => {
    const exemples = [...MANIERE_SOCRATE_LOCAL.matchAll(/Socrate : « ([^»]+) »/g)].map((m) => m[1]).filter((e) => !/^Of course/.test(e));
    expect(exemples.length).toBeGreaterThanOrEqual(3);
    for (const e of exemples) expect(e, e).not.toMatch(TU);
    expect(REPONSE_VOCALE_COURTE).toMatch(/Vouvoie toujours l'élève/);
    expect(REPONSE_VOCALE_COURTE).not.toMatch(/Tutoie/);
  });
});

describe('Phrases dites par Socrate : vouvoiement', () => {
  it.each(['lib/commandes-navigateur.ts', 'lib/carnet.ts', 'app/api/carnet/route.ts', 'app/api/tutor/progression/route.ts', 'app/api/responsable/route.ts', 'lib/commandes-examen.ts'])('%s', (f) => {
    const ps = phrases(lire(f));
    expect(ps.length, f).toBeGreaterThan(0);
    for (const p of ps) expect(p, `${f} : ${p}`).not.toMatch(TU);
  });
});

describe('Les commandes de l’élève au « tu » restent reconnues', () => {
  it.each(['Ouvre la semaine 3', 'Lance la vidéo', 'Mets la vidéo en pause', 'Reprends', 'Lis-moi cette page', 'Répète', 'Tais-toi',
    'Retiens que j’aime les maths', 'Qu’est-ce que tu sais de moi ?', 'Oublie ça', 'Oublie tout'])('%s', (t) => expect(reconnaitreCommande(t)).not.toBeNull());
});
