import { redirect } from 'next/navigation';
import Link from 'next/link';
import Header from '@/components/header';
import Footer from '@/components/footer';
import { roleActuel } from '@/lib/securite';
import { etatAction, journalActions } from '@/lib/responsable';

export const dynamic = 'force-dynamic';

/** Ordinateur d'école : journal des actions du responsable informatique (mise à jour par clé USB…). */
export default async function ResponsablePage() {
  const role = await roleActuel();
  if (!role) redirect('/auth/login');
  if (role !== 'ADMIN') redirect('/admin');
  const local = process.env.SAVOIRIA_LOCAL === '1';
  const [journal, etat] = local ? await Promise.all([journalActions(), etatAction()]) : [[], null];
  return (
    <div className="min-h-screen bg-background">
      <Header />
      <main className="max-w-3xl mx-auto px-4 py-10 space-y-6">
        <Link href="/admin" className="text-sm underline text-muted-foreground">← Administration</Link>
        <h1 className="text-2xl font-bold">Responsable informatique</h1>
        {!local ? (
          <p className="text-sm text-muted-foreground">Ces commandes n’existent que sur un ordinateur d’école SavoirIA.</p>
        ) : (
          <>
            <div className="text-sm text-muted-foreground space-y-1">
              <p>Dites à Socrate, dans « Demande au prof » ou sur une page de leçon :</p>
              <p>« Quelle version est installée ? », « Tout fonctionne-t-il ? », « Combien d’élèves aujourd’hui ? »</p>
              <p>Avec code PIN puis « oui » : « Vérifie la clé USB », « Installe la mise à jour depuis la clé USB », « Synchronise avec le serveur », « Reviens à la version précédente ».</p>
            </div>
            {etat && !etat.fini && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm">
                <p className="font-bold">Action en cours : {etat.action}</p>
                <p>{etat.message}</p>
                {etat.progression !== null && (
                  <div className="mt-2 h-3 w-full rounded-full bg-amber-100 overflow-hidden" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={etat.progression}>
                    <div className="h-full bg-amber-500" style={{ width: `${etat.progression}%` }} />
                  </div>
                )}
                {etat.progression !== null && <p className="text-xs mt-1">{etat.progression} %</p>}
              </div>
            )}
            <section className="space-y-2">
              <h2 className="font-bold">Journal des actions</h2>
              {journal.length === 0 ? <p className="text-sm text-muted-foreground">Aucune action pour le moment.</p> : (
                <table className="w-full text-sm border border-border rounded-xl overflow-hidden">
                  <thead className="bg-muted text-left"><tr><th className="p-2">Date</th><th className="p-2">Action</th><th className="p-2">Résultat</th><th className="p-2">Détail</th></tr></thead>
                  <tbody>
                    {journal.map((l, i) => (
                      <tr key={i} className="border-t border-border align-top">
                        <td className="p-2 whitespace-nowrap">{new Date(l.date).toLocaleString('fr-FR')}</td>
                        <td className="p-2">{l.action}</td>
                        <td className={`p-2 font-bold ${l.resultat === 'réussi' ? 'text-emerald-700' : 'text-rose-700'}`}>{l.resultat}</td>
                        <td className="p-2">{l.message}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          </>
        )}
      </main>
      <Footer />
    </div>
  );
}
