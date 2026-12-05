// Essai 2 : défense toujours en français (défaut 3) ; réponses prévues avec la voix de Socrate (défaut 4).
import { describe, expect, it } from 'vitest';
import { defensePrompt } from '@/lib/courses/final-project';
import { CONSIGNE_LECTEUR, messageLecteur, setupLecteur, VOIX_LIVE } from '@/lib/voix-live';
import { readFileSync } from 'node:fs';

describe('Défaut 3 : toujours en français', () => {
  it('la consigne de Socrate impose le français, même si l’élève parle italien', () => {
    const c = defensePrompt('ia-essentiels', {} as any);
    expect(c).toMatch(/TOUJOURS en français pendant toute la défense/);
    expect(c).toMatch(/italien/);
    expect(c).toMatch(/termes techniques peuvent rester en anglais/);
    expect(c).toMatch(/Pendant la défense, nous parlons en français/);
  });
});

describe('Défaut 4 : même voix que Gemini Live', () => {
  it('le lecteur utilise le même nom de voix et le même modèle que Socrate', () => {
    const s = setupLecteur('modele-live-x');
    expect(s.setup.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName).toBe(VOIX_LIVE);
    expect(s.setup.model).toBe('models/modele-live-x');
    expect(s.setup.generationConfig.responseModalities).toEqual(['AUDIO']);
    // Socrate utilise la même constante (aucun autre nom de voix écrit en dur)
    const hook = readFileSync('hooks/useGeminiLive.ts', 'utf8');
    expect(hook).toMatch(/voiceName: VOIX_LIVE/);
    expect(hook).not.toMatch(/voiceName: '/);
  });
  it('le lecteur lit mot pour mot, rien d’autre', () => {
    expect(CONSIGNE_LECTEUR).toMatch(/EXACTEMENT, mot pour mot/);
    expect(CONSIGNE_LECTEUR).toMatch(/N'ajoute rien/);
    expect(messageLecteur('Voulez-vous terminer ?').clientContent.turns[0].parts[0].text).toBe('« Voulez-vous terminer ? »');
  });
  it('la défense dit les réponses prévues avec le lecteur (la voix de l’ordinateur n’est qu’un secours)', () => {
    const d = readFileSync('components/formations/ia/oral-defense.tsx', 'utf8');
    expect(d.indexOf('lecteurRef.current?.dire(texte)')).toBeGreaterThan(0);
    expect(d.indexOf('lecteurRef.current?.dire(texte)')).toBeLessThan(d.indexOf("fetch('/api/speech'"));
  });
});
