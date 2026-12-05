'use client';

import { useEffect, useRef, useState } from 'react';
import { CLE_SUIVI, tempsRestant } from '@/lib/suivi-action';

type Etat = { action: string; debut: string; maj?: string; etapes: string[]; progression: number | null; fini: boolean; ok: boolean | null; message: string };

const PALIERS: [number, string][] = [[25, 'Un quart est fait.'], [50, 'La moitié est faite.'], [75, 'Les trois quarts sont faits.']];

/**
 * Avancement d'une action du responsable informatique (installation par clé USB…), affiché et dit à voix haute.
 * L'installation redémarre le site : le suivi est noté dans le navigateur et reprend tout seul après le retour du site.
 */
export default function SuiviAction() {
  const [etat, setEtat] = useState<Etat | null>(null);
  const [attente, setAttente] = useState(false); // le site ne répond pas (redémarrage)
  const [actif, setActif] = useState(false);
  const file = useRef<Promise<void>>(Promise.resolve());

  type Suivi = { depuis: number; dites: number; palier?: number };
  const lire = () => { try { return JSON.parse(localStorage.getItem(CLE_SUIVI) || 'null') as Suivi | null; } catch { return null; } };
  const ecrire = (v: Suivi | null) => { try { v ? localStorage.setItem(CLE_SUIVI, JSON.stringify(v)) : localStorage.removeItem(CLE_SUIVI); } catch {} };

  const dire = (texte: string) => {
    file.current = file.current.then(async () => {
      try {
        const r = await fetch('/api/speech', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: texte }) });
        const d = await r.json();
        if (!d?.audioContent) return;
        const type = String(d.audioContent).startsWith('UklGR') ? 'audio/wav' : 'audio/mpeg';
        const a = new Audio(`data:${type};base64,${d.audioContent}`);
        await new Promise<void>((fin) => { a.onended = () => fin(); a.onerror = () => fin(); a.play().catch(() => fin()); });
      } catch {}
    });
  };

  useEffect(() => {
    const demarrer = () => { if (lire()) setActif(true); };
    demarrer();
    window.addEventListener('savoiria:suivi-action', demarrer);
    return () => window.removeEventListener('savoiria:suivi-action', demarrer);
  }, []);

  useEffect(() => {
    if (!actif) return;
    let vivant = true;
    const tour = async () => {
      const suivi = lire();
      if (!suivi || Date.now() - suivi.depuis > 3 * 3600_000) { ecrire(null); setActif(false); return; }
      try {
        const r = await fetch('/api/responsable?info=suivi', { cache: 'no-store', signal: AbortSignal.timeout(5000) });
        if (!r.ok) throw new Error('site');
        const e: Etat | null = (await r.json())?.etat ?? null;
        setAttente(false);
        // Un ancien état (action précédente) n'est pas annoncé.
        if (!e || new Date(e.debut).getTime() < suivi.depuis - 10_000) return;
        setEtat(e);
        const nouvelles = e.etapes.slice(suivi.dites);
        nouvelles.forEach(dire);
        if (e.fini) { dire(e.message); ecrire(null); setActif(false); return; }
        // Paliers dits à voix haute (un quart, la moitié, trois quarts), une seule fois chacun.
        let palier = suivi.palier ?? 0;
        for (const [p, phrase] of PALIERS) if (e.progression !== null && e.progression >= p && palier < p) { palier = p; if (!nouvelles.length) dire(phrase); }
        ecrire({ ...suivi, dites: e.etapes.length, palier });
      } catch {
        setAttente(true);
      }
    };
    tour();
    const t = setInterval(() => { if (vivant) tour(); }, 2000);
    return () => { vivant = false; clearInterval(t); };
  }, [actif]);

  if (!etat && !attente) return null;
  return (
    <div className="fixed bottom-4 right-4 z-[90] w-[min(24rem,calc(100vw-2rem))] rounded-2xl border border-border bg-card p-4 shadow-xl text-sm space-y-2" role="status" aria-live="polite">
      <div className="flex items-center justify-between gap-2">
        <span className="font-bold">🛠️ Responsable informatique</span>
        {etat?.fini && <button type="button" onClick={() => setEtat(null)} className="text-xs underline text-muted-foreground">Fermer</button>}
      </div>
      {attente && <p className="text-amber-700">Le site redémarre… je reprends dès qu&apos;il répond.</p>}
      {etat && etat.progression !== null && (
        <div className="space-y-1">
          <div className="h-3 w-full rounded-full bg-muted overflow-hidden" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={etat.progression} aria-label="Avancement">
            <div className={`h-full transition-all duration-700 ${etat.fini && !etat.ok ? 'bg-rose-500' : 'bg-primary'}`} style={{ width: `${etat.progression}%` }} />
          </div>
          <p className="text-xs flex justify-between">
            <span className="font-bold">{etat.progression} %</span>
            {!etat.fini && <span className="text-muted-foreground">{tempsRestant(etat.debut, Date.now(), etat.progression) ? `Encore ${tempsRestant(etat.debut, Date.now(), etat.progression)}` : 'Calcul du temps restant…'}</span>}
          </p>
        </div>
      )}
      {etat && (
        <ul className="space-y-1 text-xs text-muted-foreground">
          {etat.etapes.map((x, i) => <li key={i}>• {x}</li>)}
        </ul>
      )}
      {etat?.fini && <p className={etat.ok ? 'font-bold text-emerald-700' : 'font-bold text-rose-700'}>{etat.ok ? '✅' : '⚠️'} {etat.message}</p>}
    </div>
  );
}
