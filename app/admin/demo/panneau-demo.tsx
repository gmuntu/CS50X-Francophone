'use client';

import { useEffect, useState } from 'react';

type Acces = { email: string; motDePasse: string; expireLe: string };

const quand = (d: string) => new Date(d).toLocaleString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

export default function PanneauDemo() {
  const [etat, setEtat] = useState<{ existe: boolean; ouvert?: boolean; expireLe?: string | null } | null>(null);
  const [acces, setAcces] = useState<Acces | null>(null);
  const [encours, setEncours] = useState(false);
  const [erreur, setErreur] = useState('');

  useEffect(() => {
    fetch('/api/admin/demo', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then((d) => setEtat(d)).catch(() => setEtat(null));
  }, []);

  const remettre = async () => {
    setEncours(true); setErreur(''); setAcces(null);
    try {
      const r = await fetch('/api/admin/demo', { method: 'POST' });
      const d = await r.json();
      if (!r.ok) throw new Error(d?.error || 'Erreur');
      setAcces(d);
      setEtat({ existe: true, ouvert: true, expireLe: d.expireLe });
    } catch (e: any) {
      setErreur(e?.message || "La remise à zéro n'a pas pu se faire.");
    } finally {
      setEncours(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="rounded-xl border bg-card p-5 text-sm">
        <p className="font-bold">Au départ de chaque démo, Moseka :</p>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          <li>a terminé les semaines 0 à 3 de CS50 et suit la semaine 4, « La Mémoire » ;</li>
          <li>a réussi ses quiz, sauf celui sur la mémoire (4 sur 10) ;</li>
          <li>a deux notes : son projet d&apos;application pour le marché de son quartier, et ses révisions du soir ;</li>
          <li>Socrate a remarqué qu&apos;il comprend mieux avec des exemples de la vie courante et qu&apos;il a du mal avec les pointeurs.</li>
        </ul>
        <p className="mt-3 text-muted-foreground">
          À sa première question, Socrate lui rappellera ce point. Tout ce que Moseka fait pendant la démo est effacé à la prochaine remise à zéro.
        </p>
      </div>

      {etat?.existe && !acces && (
        <p className="text-sm text-muted-foreground">
          {etat.ouvert && etat.expireLe
            ? `Le compte de Moseka est ouvert jusqu'au ${quand(etat.expireLe)}.`
            : 'Le compte de Moseka est fermé : remettez-le à zéro avant la prochaine démo.'}
        </p>
      )}

      <button
        type="button" onClick={remettre} disabled={encours}
        className="w-full rounded-xl bg-primary px-4 py-3 font-bold text-primary-foreground disabled:opacity-60"
      >
        {encours ? 'Remise à zéro…' : etat?.existe ? 'Remettre Moseka à zéro' : 'Créer Moseka'}
      </button>
      {erreur && <p role="alert" className="text-sm text-red-600">{erreur}</p>}

      {acces && (
        <div className="rounded-xl border-2 border-primary bg-primary/5 p-5 text-sm">
          <p className="font-bold">Moseka est prêt. Connectez-vous avec :</p>
          <p className="mt-2">Adresse : <code className="select-all font-mono">{acces.email}</code></p>
          <p>Mot de passe : <code className="select-all font-mono">{acces.motDePasse}</code></p>
          <p className="mt-3 text-muted-foreground">
            Le compte se fermera tout seul le {quand(acces.expireLe)} : quelqu&apos;un qui aurait vu ce mot de passe pendant la
            démo ne pourra pas s&apos;en servir ensuite. Notez-le maintenant : il change à chaque remise à zéro et ne sera plus
            affiché. Conseil : ouvrez une fenêtre de
            navigation privée pour vous connecter en Moseka, et gardez cette page ouverte ailleurs.
          </p>
        </div>
      )}
    </div>
  );
}
