import { describe, it, expect } from 'vitest';
import { ACTIONS, reconnaitreCommande } from '@/lib/commandes-vocales';
import { creerDetecteurDePriseDeParole, creerDetecteurDeSilence } from '@/lib/conversation-locale';
import { enMorceaux } from '@/lib/commandes-navigateur';

const action = (t: string) => reconnaitreCommande(t)?.action ?? null;

describe('Commandes vocales : reconnues par les mots', () => {
  it('ouvrir une semaine (chiffres, lettres, 7½, bonus, formules de politesse)', () => {
    expect(reconnaitreCommande('Ouvre la semaine 3.')).toEqual({ action: 'ouvrir_semaine', semaine: '3' });
    expect(reconnaitreCommande("Socrate, est-ce que tu peux ouvrir la semaine trois s'il te plaît ?")).toEqual({ action: 'ouvrir_semaine', semaine: '3' });
    expect(reconnaitreCommande('Va à la semaine sept et demie')).toEqual({ action: 'ouvrir_semaine', semaine: '7½' });
    expect(reconnaitreCommande('Ouvre la semaine 7½')).toEqual({ action: 'ouvrir_semaine', semaine: '7½' });
    expect(reconnaitreCommande('Semaine zéro')).toEqual({ action: 'ouvrir_semaine', semaine: '0' });
    expect(reconnaitreCommande('Ouvre le bonus')).toEqual({ action: 'ouvrir_semaine', semaine: 'bonus' });
    // Autres façons de le dire (essai réel sur le Chromebook : la page ne changeait pas)
    for (const t of ['Ouvrez la semaine 2.', 'Allez à la semaine 2', 'Ouvre la semaine numéro 2.', 'Ouvre la deuxième semaine.',
      'La deuxième semaine', 'Ouvre la 2e semaine', 'Ouvre la semaine de.', 'Montrez-moi la semaine 2',
      "Est-ce que tu peux m'ouvrir la semaine 2 ?", 'Ouvre-moi la semaine 2.', 'Ouvre la semaine2.', 'Bonjour Socrate, ouvre la semaine 2.'])
      expect(reconnaitreCommande(t), t).toEqual({ action: 'ouvrir_semaine', semaine: '2' });
    expect(reconnaitreCommande('Ouvre la première semaine')).toEqual({ action: 'ouvrir_semaine', semaine: '1' });
    expect(reconnaitreCommande('Ouvre la semaine de Noël')).toBeNull();
    expect(reconnaitreCommande('La deuxième semaine était difficile')).toBeNull();
  });

  it('les autres commandes de l’élève', () => {
    expect(action("Ouvre la salle d'étude")).toBe('salle_etude');
    expect(action('Lance la vidéo.')).toBe('lancer_video');
    expect(action('Reprends la vidéo')).toBe('lancer_video');
    expect(action('Mets la vidéo en pause')).toBe('pause_video');
    expect(action('Reprends là où je me suis arrêté')).toBe('reprendre');
    expect(action("Où j'en suis ?")).toBe('ou_j_en_suis');
    expect(action('Lis-moi cette page.')).toBe('lire_page');
    expect(action('Tu peux répéter ?')).toBe('repeter');
    expect(action('Tais-toi')).toBe('silence');
    expect(action('Je veux voir ma progression')).toBe('ou_j_en_suis');
    expect(action('Lis la page')).toBe('lire_page');
    expect(reconnaitreCommande('Mets la semaine 4')).toEqual({ action: 'ouvrir_semaine', semaine: '4' });
  });

  it('une vraie question reste une question pour Socrate', () => {
    for (const q of [
      "C'est quoi une variable ?",
      'Dans la semaine 3, peux-tu m’expliquer le tri par sélection en détail ?',
      'Pourquoi la semaine 3 parle de tri ?',
      'Continue',
      'Comment on lit une page web en C ?',
    ]) expect(reconnaitreCommande(q)).toBeNull();
    expect(reconnaitreCommande('La page 3 du cours parle de quoi ?')).toBeNull();
  });
});

describe('Commandes vocales : liste fermée', () => {
  it('aucune action ne supprime, ne modifie ni n’affiche de donnée secrète', () => {
    for (const a of ACTIONS) expect(a).not.toMatch(/suppr|effac|delete|remove|cle|key|mot_de_passe|password|secret|modif/);
  });
});

describe('Interruption : l’élève coupe la parole à Socrate', () => {
  const mesurer = (d: (v: number) => number | null, volume: number, n: number) => {
    let r: number | null = null;
    for (let i = 0; i < n && r === null; i++) r = d(volume);
    return r;
  };
  it('une voix nette pendant 0,4 s coupe Socrate ; un bruit bref ou l’écho de sa voix, non', () => {
    let d = creerDetecteurDePriseDeParole();
    expect(mesurer(d, 0.02, 3)).toBeNull();          // fond : salle + écho de Socrate
    expect(mesurer(d, 0.03, 20)).toBeNull();         // l'écho continue : on ne coupe pas
    expect(mesurer(d, 0.2, 2)).toBeNull();           // toux brève
    expect(mesurer(d, 0.02, 1)).toBeNull();
    expect(mesurer(d, 0.2, 4)).not.toBeNull();       // l'élève parle
    d = creerDetecteurDePriseDeParole();
    mesurer(d, 0.08, 3);                             // haut-parleurs forts : le seuil monte
    expect(mesurer(d, 0.15, 10)).toBeNull();
    expect(mesurer(d, 0.3, 4)).not.toBeNull();
  });
  it('après l’interruption, la fin de la phrase de l’élève est détectée sans recalibrer', () => {
    let t = 0;
    const d = creerDetecteurDeSilence(() => t, { seuil: 0.03 });
    let v: string | null = null;
    for (let i = 0; i < 10 && !v; i++) { t += 100; v = d(0.1); }
    expect(v).toBeNull();
    for (let i = 0; i < 20 && !v; i++) { t += 100; v = d(0.005); }
    expect(v).toBe('fin');
  });
});

describe('Lis-moi cette page', () => {
  it('découpe en morceaux d’environ 280 caractères, entre deux phrases', () => {
    const texte = Array.from({ length: 30 }, (_, i) => `Phrase numéro ${i} du cours.`).join(' ');
    const m = enMorceaux(texte);
    expect(m.join(' ')).toBe(texte);
    for (const x of m) { expect(x.length).toBeLessThanOrEqual(300); expect(x).toMatch(/\.$/); }
  });
});
