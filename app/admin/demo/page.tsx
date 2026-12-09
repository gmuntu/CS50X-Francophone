import { auth } from '@/auth';
import { redirect } from 'next/navigation';
import Link from 'next/link';
import Header from '@/components/header';
import Footer from '@/components/footer';
import PanneauDemo from './panneau-demo';

/** Mode démo : l'élève fictif Moseka, remis à zéro avant chaque présentation (administrateurs seulement). */
export default async function AdminDemoPage() {
  const session = await auth();
  if (!session?.user) redirect('/auth/login');
  if ((session.user as any)?.role !== 'ADMIN') redirect('/admin');
  return (
    <div className="min-h-screen bg-background">
      <Header />
      <main className="mx-auto max-w-xl space-y-6 px-4 py-10">
        <Link href="/admin" className="text-sm text-muted-foreground underline">← Administration</Link>
        <h1 className="text-2xl font-bold">Mode démo : Moseka</h1>
        <p className="text-sm text-muted-foreground">
          Moseka est un élève fictif, créé pour présenter Socrate et son carnet. Aucune vraie donnée d&apos;élève n&apos;est montrée,
          et Moseka n&apos;est compté dans aucune statistique.
        </p>
        <PanneauDemo />
      </main>
      <Footer />
    </div>
  );
}
