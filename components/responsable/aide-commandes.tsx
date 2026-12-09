'use client';

import { useState } from 'react';
import { useSession } from 'next-auth/react';

const ELEVE = [
  ['« Ouvrez la semaine 3 »', 'ouvre la leçon de cette semaine'],
  ['« Salle d’étude »', 'ouvre la Salle d’étude'],
  ['« Lancez la vidéo » / « Mettez la vidéo en pause »', ''],
  ['« Reprenez »', 'retourne où vous vous étiez arrêté'],
  ['« Où j’en suis ? »', 'votre progression'],
  ['« Lisez-moi cette page »', 'lecture à voix haute'],
  ['« Répétez »', 'Socrate redit sa réponse'],
  ['« Taisez-vous »', 'Socrate s’arrête'],
  ['« Retenez que … »', 'Socrate le note dans votre carnet'],
  ['« Que savez-vous de moi ? »', 'Socrate lit votre carnet'],
  ['« Ouvrez mon carnet »', 'la page où vous voyez et effacez vos notes'],
  ['« Oubliez ça » / « Oubliez tout »', 'efface vos notes (jamais vos quiz ni votre progression)'],
];
const RESPONSABLE = [
  ['« Quelle version est installée ? »', ''],
  ['« Tout fonctionne-t-il ? »', 'site, Gemma, voix, Whisper, vidéos, disque'],
  ['« Combien d’élèves aujourd’hui ? »', ''],
  ['« Vérifie la clé USB » 🔐', ''],
  ['« Installe la mise à jour depuis la clé USB » 🔐', ''],
  ['« Synchronise avec le serveur » 🔐', ''],
  ['« Reviens à la version précédente » 🔐', ''],
];

const EXAMEN = [
  ['« Taisez-vous » / « Stop »', 'Socrate se tait et vous écoute'],
  ['« Répétez la question »', ''],
  ['« Parlez plus lentement »', ''],
  ['« Combien de temps ? »', 'temps écoulé depuis le début'],
  ['« Terminez la défense »', 'puis « oui » dans les 10 secondes : la défense est envoyée'],
];

/** Bouton « ? » : les commandes vocales possibles, selon le rôle (élève, ou responsable sur un ordinateur d'école),
 * ou seulement celles permises pendant la défense orale (mode « examen »). */
export default function AideCommandes({ mode }: { mode?: 'examen' } = {}) {
  const [ouvert, setOuvert] = useState(false);
  const { data } = useSession();
  const responsable = process.env.NEXT_PUBLIC_SAVOIRIA_LOCAL === '1' && (data?.user as any)?.role === 'ADMIN';
  const ligne = ([phrase, effet]: string[], i: number) => (
    <li key={i}><span className="font-semibold">{phrase}</span>{effet ? <span className="text-muted-foreground"> — {effet}</span> : null}</li>
  );
  return (
    <span className="relative inline-block">
      <button type="button" onClick={() => setOuvert((o) => !o)} aria-expanded={ouvert} aria-label="Commandes vocales possibles"
        className="w-6 h-6 rounded-full border border-border text-xs font-bold text-muted-foreground hover:bg-muted">?</button>
      {ouvert && (
        <div className="absolute z-50 right-0 mt-2 w-80 max-h-96 overflow-auto rounded-xl border border-border bg-card p-3 shadow-xl text-xs space-y-2 text-left">
          {mode === 'examen' ? (
            <>
              <p className="font-bold">Pendant la défense orale, vous pouvez dire :</p>
              <ul className="space-y-1">{EXAMEN.map(ligne)}</ul>
              <p className="text-muted-foreground">Ces phrases ne comptent pas dans la note. Les autres commandes (ouvrir une page, carnet…) attendent la fin de la défense.</p>
            </>
          ) : (
            <>
          <p className="font-bold">Vous pouvez dire à Socrate :</p>
          <ul className="space-y-1">{ELEVE.map(ligne)}</ul>
            </>
          )}
          {mode !== 'examen' && responsable && (
            <>
              <p className="font-bold pt-2 border-t border-border">Responsable informatique :</p>
              <ul className="space-y-1">{RESPONSABLE.map(ligne)}</ul>
              <p className="text-muted-foreground">🔐 : code PIN tapé à l’écran, puis « oui » pour commencer.</p>
            </>
          )}
        </div>
      )}
    </span>
  );
}
