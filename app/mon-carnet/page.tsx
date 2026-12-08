'use client';

// Page « Mon carnet » : l'élève voit tout ce que Socrate sait de lui et peut l'effacer (une note, ou tout).
// La progression et les quiz sont lus dans ses résultats : ils s'affichent ici mais ne s'effacent pas.
// Sur l'ordinateur d'école, la page fonctionne sans Internet (le site tourne sur l'ordinateur).
import { useCallback, useEffect, useState } from 'react';
import { useSession } from 'next-auth/react';
import Link from 'next/link';
import { Brain, NotebookPen, Sparkles, Trash2 } from 'lucide-react';
import Header from '@/components/header';
import Footer from '@/components/footer';

type Note = { texte: string; date: string; origine: 'eleve' | 'socrate' };
type Carnet = { progression: string[]; notes: Note[] };

const dateCourte = (d: string) => {
  const t = new Date(d);
  return Number.isNaN(t.getTime()) || t.getTime() === 0 ? '' : t.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
};

async function envoyer(corps: Record<string, unknown>): Promise<{ phrase?: string; erreur?: string; refuse?: boolean }> {
  try {
    const r = await fetch('/api/carnet', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps) });
    return await r.json();
  } catch {
    return { erreur: "Votre carnet n'est pas joignable pour le moment. Vérifiez votre connexion." };
  }
}

function ListeNotes({ titre, icone, notes, vide, surEffacer }: {
  titre: string; icone: React.ReactNode; notes: Note[]; vide: string; surEffacer: (n: Note) => void;
}) {
  return (
    <section className="rounded-2xl border bg-card p-5">
      <h2 className="mb-3 flex items-center gap-2 text-lg font-bold">{icone}{titre}</h2>
      {notes.length === 0 ? <p className="text-sm text-muted-foreground">{vide}</p> : (
        <ul className="space-y-2">
          {[...notes].reverse().map((n) => (
            <li key={`${n.date}-${n.texte}`} className="flex items-start justify-between gap-3 rounded-xl bg-muted/50 px-3 py-2">
              <div>
                <p className="text-sm">{n.texte}</p>
                {dateCourte(n.date) && <p className="text-xs text-muted-foreground">{dateCourte(n.date)}</p>}
              </div>
              <button
                type="button" onClick={() => surEffacer(n)}
                className="shrink-0 rounded-lg p-2 text-muted-foreground hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950"
                aria-label={`Effacer : ${n.texte}`} title="Effacer"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default function MonCarnetPage() {
  const { status } = useSession();
  const [carnet, setCarnet] = useState<Carnet | null | undefined>(undefined);
  const [message, setMessage] = useState('');
  const [nouvelle, setNouvelle] = useState('');
  const [confirmer, setConfirmer] = useState(false);

  const charger = useCallback(async () => {
    try {
      const r = await fetch('/api/carnet?detail=1', { cache: 'no-store' });
      const d = r.ok ? await r.json() : null;
      setCarnet(d ? { progression: Array.isArray(d.progression) ? d.progression : [], notes: Array.isArray(d.notes) ? d.notes : [] } : null);
    } catch {
      setCarnet(null);
    }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- chargement du carnet une fois connecté
  useEffect(() => { if (status === 'authenticated') charger(); }, [status, charger]);

  const effacer = async (n: Note) => {
    const d = await envoyer({ action: 'supprimer', date: n.date, texte: n.texte });
    setMessage(d.phrase ?? d.erreur ?? '');
    charger();
  };
  const toutEffacer = async () => {
    setConfirmer(false);
    const d = await envoyer({ action: 'oublier_tout' });
    setMessage(d.phrase ?? d.erreur ?? '');
    charger();
  };
  const ajouter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nouvelle.trim()) return;
    const d = await envoyer({ action: 'ajouter', texte: nouvelle });
    setMessage(d.phrase ?? d.erreur ?? '');
    if (d.phrase && !d.refuse) setNouvelle('');
    charger();
  };

  const dictees = carnet?.notes.filter((n) => n.origine === 'eleve') ?? [];
  const remarques = carnet?.notes.filter((n) => n.origine === 'socrate') ?? [];

  return (
    <div className="min-h-screen bg-background">
      <Header />
      <main className="mx-auto max-w-2xl px-4 py-10">
        <h1 className="flex items-center gap-2 text-2xl font-extrabold"><NotebookPen className="h-6 w-6 text-primary" />Mon carnet</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Voici tout ce que Socrate sait de vous pour mieux vous aider. Vous pouvez l&apos;effacer à tout moment.
          Socrate ne retient jamais rien de personnel : ni santé, ni religion, ni famille, ni argent, ni coordonnées.
        </p>

        {status === 'unauthenticated' && (
          <p className="mt-6">Connectez-vous pour voir votre carnet. <Link href="/auth/login" className="text-blue-600 underline">Connexion</Link></p>
        )}
        {status !== 'unauthenticated' && carnet === undefined && <p className="mt-6 text-muted-foreground">Chargement…</p>}
        {carnet === null && <p className="mt-6 text-muted-foreground">Votre carnet n&apos;est pas disponible pour le moment. Vérifiez votre connexion, puis rechargez la page.</p>}

        {carnet && (
          <div className="mt-6 space-y-5">
            {message && <p role="status" className="rounded-xl border border-primary/30 bg-primary/5 px-4 py-2 text-sm">{message}</p>}

            <section className="rounded-2xl border bg-card p-5">
              <h2 className="mb-3 flex items-center gap-2 text-lg font-bold"><Brain className="h-5 w-5 text-primary" />Votre progression</h2>
              {carnet.progression.length === 0
                ? <p className="text-sm text-muted-foreground">Pas encore de résultats : commencez une semaine de cours.</p>
                : <ul className="list-disc space-y-1 pl-5 text-sm">{carnet.progression.map((l) => <li key={l}>{l}</li>)}</ul>}
              <p className="mt-3 text-xs text-muted-foreground">Lue directement dans vos résultats : elle ne s&apos;efface pas d&apos;ici.</p>
            </section>

            <ListeNotes
              titre="Ce que vous m'avez demandé de retenir" icone={<NotebookPen className="h-5 w-5 text-primary" />} notes={dictees}
              vide="Rien pour le moment. Dites à Socrate « Retenez que… », ou écrivez une note ci-dessous." surEffacer={effacer}
            />
            <form onSubmit={ajouter} className="flex gap-2">
              <input
                value={nouvelle} onChange={(e) => setNouvelle(e.target.value)} maxLength={200}
                placeholder="Exemple : je préfère les exemples de la vie courante"
                className="min-w-0 flex-1 rounded-xl border bg-background px-3 py-2 text-sm" aria-label="Nouvelle note"
              />
              <button type="submit" className="rounded-xl bg-primary px-4 py-2 text-sm font-bold text-primary-foreground">Retenir</button>
            </form>

            <ListeNotes
              titre="Ce que Socrate a remarqué" icone={<Sparkles className="h-5 w-5 text-primary" />} notes={remarques}
              vide="Rien pour le moment. Après quelques échanges, Socrate notera ici ce qui l'aide à mieux vous accompagner." surEffacer={effacer}
            />

            {(dictees.length > 0 || remarques.length > 0) && (
              <div className="rounded-2xl border border-red-200 p-5 dark:border-red-900">
                {!confirmer ? (
                  <button type="button" onClick={() => setConfirmer(true)} className="rounded-xl border border-red-300 px-4 py-2 text-sm font-bold text-red-700 dark:text-red-300">
                    Tout effacer
                  </button>
                ) : (
                  <div className="space-y-3">
                    <p className="text-sm">Voulez-vous vraiment effacer toutes vos notes et toutes les remarques de Socrate ? Votre progression et vos quiz ne changent pas.</p>
                    <div className="flex gap-2">
                      <button type="button" onClick={toutEffacer} className="rounded-xl bg-red-600 px-4 py-2 text-sm font-bold text-white">Oui, tout effacer</button>
                      <button type="button" onClick={() => setConfirmer(false)} className="rounded-xl border px-4 py-2 text-sm">Annuler</button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </main>
      <Footer />
    </div>
  );
}
