'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Loader2, Volume2, AlertTriangle } from 'lucide-react';
import { useGeminiLive } from '@/hooks/useGeminiLive';

// Petit serveur vocal séparé (appareil sans Internet relié à un Socrate local) : sa consigne est fixe,
// la règle des deux langues lui est donc rappelée avec le contexte. Sur l'ordinateur SavoirIA, elle vient du serveur.
const BILINGUE = "(Réponds en français ; donne le terme anglais de CS50 entre parenthèses quand c'est utile, ex. « boucle (loop) » ; si l'élève demande l'anglais, explique en anglais puis reviens au français ; guide par des questions.) ";
import { detecterMode, demanderSocrateLocal, demanderSocrateSite, prechaufferTuteur, ORDINATEUR_LOCAL, type ModeSocrate } from '@/lib/socrate-local';
import { creerConversation, type Conversation, type EtatConversation } from '@/lib/conversation-locale';
import { signalerActivite } from '@/lib/session-inactivite';
import { lireMode, noterMoteur } from '@/lib/choix-moteur';
import BadgeMoteur from '@/components/moteur-ia/badge-moteur';
import { commandeGeminiLive } from '@/lib/commandes-navigateur';
import { blocCarnet } from '@/lib/carnet-texte';
import { remarquerMaintenant } from '@/lib/carnet-remarque-client';
import AideCommandes from '@/components/responsable/aide-commandes';

/**
 * Ordinateur d'école, mode Auto ou Gemini : Gemini Live est-il possible ? (jeton demandé au site en ligne
 * avec la clé de poste, voir /api/live-token). Réponse attendue 5 s au plus ; sinon Socrate local.
 */
async function liveSurLePoste(): Promise<boolean> {
  if (lireMode() === 'gemma' || (typeof navigator !== 'undefined' && navigator.onLine === false)) return false;
  try {
    const r = await fetch('/api/live-token', { cache: 'no-store', signal: AbortSignal.timeout(6000) });
    return r.ok;
  } catch {
    return false;
  }
}

interface Props {
  moduleId: number;
  /** Contexte fourni directement (formations SavoirIA) : pas de chargement CS50. */
  context?: string;
  systemPrompt?: string;
  idleLabel?: string;
  hint?: string;
  /** Appelé quand la conversation démarre (ex. mettre la vidéo en pause). */
  onActive?: () => void;
}

const LABELS = {
  idle: 'Poser ma question à voix haute',
  connecting: 'Connexion…',
  listening: 'Je vous écoute…',
  speaking: 'Le tuteur répond…',
  error: 'Réessayer',
} as const;

export default function VoiceTutor({ moduleId, onActive, context: given, systemPrompt, idleLabel, hint }: Props) {
  const [context, setContext] = useState(given ?? '');

  useEffect(() => {
    if (given !== undefined) { setContext(given); return; }
    let alive = true;
    fetch(`/api/transcript-beta?module=${moduleId}`)
      .then((r) => r.json())
      .then((j) => {
        if (!alive) return;
        setContext(j?.context ?? '');
        try { localStorage.setItem(`socrate-contexte-${moduleId}`, String(j?.context ?? '').slice(0, 4000)); } catch {}
      })
      .catch(() => {
        // Sans Internet : on reprend le contexte gardé lors de la dernière visite.
        let garde = '';
        try { garde = localStorage.getItem(`socrate-contexte-${moduleId}`) ?? ''; } catch {}
        if (alive) setContext(garde);
      });
    return () => { alive = false; };
  }, [moduleId, given]);

  // Commandes vocales aussi en ligne (« ouvre la semaine 2 ») : même liste fermée qu'hors ligne.
  const liveRef = useRef<{ stop: () => void; envoyerTexte: (t: string) => boolean } | null>(null);
  const surCommande = useCallback((texte: string) => commandeGeminiLive(texte, {
    arreter: () => liveRef.current?.stop(),
    envoyerTexte: (t) => liveRef.current?.envoyerTexte(t) ?? false,
  }), []);
  // Carnet de l'élève (progression, quiz, ses notes) : relu au début de chaque conversation en direct.
  const [carnet, setCarnet] = useState('');
  // Première conversation de la journée : Socrate commence par rappeler un point du carnet (une seule fois).
  const [retour, setRetour] = useState(false);
  useEffect(() => {
    let vivant = true;
    fetch('/api/carnet', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then((d) => {
      if (!vivant) return;
      setCarnet(String(d?.resume ?? ''));
      setRetour(d?.retour === true);
    }).catch(() => {});
    return () => { vivant = false; };
  }, [moduleId]);
  const { status, error, start, stop, envoyerTexte, entendu } = useGeminiLive(`${context}${blocCarnet(carnet, { retour })}`, systemPrompt, { surCommande });
  liveRef.current = { stop, envoyerTexte };

  // Socrate hors ligne : 'en-ligne' (Gemini Live), 'local' (ordinateur SavoirIA), 'pause'
  // Sur l'ordinateur SavoirIA : tour par tour sur l'ordinateur (Whisper + IA + voix locale) par défaut ;
  // Gemini Live seulement en mode Auto ou Gemini, avec Internet et un jeton obtenu à temps.
  const [mode, setMode] = useState<ModeSocrate>(ORDINATEUR_LOCAL ? 'local' : 'en-ligne');
  useEffect(() => {
    let actif = true;
    if (ORDINATEUR_LOCAL) {
      // Vérifié à l'ouverture seulement : on ne coupe pas une conversation en cours.
      liveSurLePoste().then((ok) => { if (actif) setMode(ok ? 'en-ligne' : 'local'); });
      const horsLigne = () => setMode('local');
      window.addEventListener('offline', horsLigne);
      return () => { actif = false; window.removeEventListener('offline', horsLigne); };
    }
    const verifier = async () => { const m = await detecterMode(); if (actif) setMode(m); };
    verifier();
    window.addEventListener('online', verifier);
    window.addEventListener('offline', verifier);
    return () => { actif = false; window.removeEventListener('online', verifier); window.removeEventListener('offline', verifier); };
  }, []);
  // Poste : Live en panne (pas de jeton en 5 s, connexion coupée…) -> tour par tour local, sans rien demander.
  // L'erreur reste affichée par le hook jusqu'au prochain essai de Live, qui n'a plus lieu : on reste en local.
  const liveEchoue = ORDINATEUR_LOCAL && mode === 'en-ligne' && status === 'error';
  useEffect(() => {
    if (ORDINATEUR_LOCAL && mode === 'en-ligne' && status === 'listening') noterMoteur('gemini-live');
  }, [status, mode]);
  const active = status === 'connecting' || status === 'listening' || status === 'speaking';

  useEffect(() => { if (active) onActive?.(); }, [active, onActive]);
  // Conversation en direct commencée : le rappel du jour est fait (les suivantes n'en refont pas).
  useEffect(() => {
    if (status !== 'listening' || !retour) return;
    fetch('/api/carnet', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'retour_vu' }) }).catch(() => {});
    setRetour(false); // eslint-disable-line react-hooks/set-state-in-effect -- une seule fois, après le début de la conversation
  }, [status, retour]);
  // Ce que l'élève a dit pendant la conversation en direct (la phrase arrive mot par mot : on garde la plus complète).
  // À la fin de la conversation, Socrate en tire au plus une remarque pour le carnet (lib/carnet-remarque-client.ts).
  const dits = useRef<string[]>([]);
  useEffect(() => {
    if (!entendu) return;
    const l = dits.current;
    if (l.length && entendu.startsWith(l[l.length - 1])) l[l.length - 1] = entendu; else l.push(entendu);
  }, [entendu]);
  useEffect(() => {
    if (active || !dits.current.length) return;
    remarquerMaintenant(dits.current.map((content) => ({ role: 'user', content })));
    dits.current = [];
  }, [active]);
  // Changer de semaine coupe la conversation en cours.
  useEffect(() => () => stop(), [moduleId, stop]);

  const Icon = status === 'connecting' ? Loader2
    : status === 'speaking' ? Volume2
    : status === 'error' ? AlertTriangle
    : active ? MicOff : Mic;

  const color = status === 'listening' ? 'bg-emerald-600 hover:bg-emerald-700 animate-pulse'
    : status === 'speaking' ? 'bg-[#7c3aed] hover:bg-[#6d28d9]'
    : status === 'error' ? 'bg-amber-600 hover:bg-amber-700'
    : 'bg-primary hover:bg-primary/90';

  if (mode !== 'en-ligne' || liveEchoue) return <SocrateLocal mode={liveEchoue ? 'local' : mode} context={context} moduleId={moduleId} onActive={onActive} bureau={!systemPrompt} liveEchoue={liveEchoue} />;

  return (
    <div data-pas-lu className="flex flex-col gap-2 p-4 rounded-2xl border border-border/80 bg-card">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => (active ? stop() : start())}
          className={`px-5 py-3 rounded-xl text-sm font-bold text-white flex items-center gap-2 transition-all ${color}`}
          aria-pressed={active}
        >
          <Icon className={`w-4 h-4 ${status === 'connecting' ? 'animate-spin' : ''}`} />
          {status === 'idle' && idleLabel ? idleLabel : LABELS[status]}
        </button>
        {active && (
          <button type="button" onClick={stop} className="text-xs underline text-muted-foreground">
            Terminer
          </button>
        )}
        {ORDINATEUR_LOCAL && <BadgeMoteur className="ml-auto" />}
      </div>
      <p className="text-xs text-muted-foreground">
        {error ?? hint ?? 'Conversation vocale en direct. Parlez naturellement, vous pouvez interrompre Socrate.'}
      </p>
      {entendu && <p className="text-xs"><span className="font-bold">Vous :</span> {entendu}</p>}
      <p className="text-xs text-muted-foreground flex items-center gap-2">
        <span className="flex-1">Vous pouvez aussi lui dire : « ouvrez la semaine 3 », « lancez la vidéo », « où j&apos;en suis ? », « retenez que… ».</span>
        <AideCommandes />
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Socrate vocal sur l'ordinateur SavoirIA (sans Internet) : appuyer pour parler,
// appuyer encore pour envoyer ; Socrate répond phrase par phrase, à voix haute.
function SocrateLocal({ mode, context, moduleId, onActive, bureau, liveEchoue }: { mode: ModeSocrate; context: string; moduleId: number; onActive?: () => void; bureau?: boolean; liveEchoue?: boolean }) {
  // « Demande au prof » sur un ordinateur SavoirIA : conversation suivie, comme en ligne sur /agora.
  const suivi = !!bureau && ORDINATEUR_LOCAL;
  const [etat, setEtat] = useState<EtatConversation>('idle');
  const [question, setQuestion] = useState('');
  const [reponse, setReponse] = useState('');
  const conversation = useRef<Conversation | null>(null);
  // Toujours les dernières valeurs (le contenu de la leçon arrive après l'affichage).
  const donnees = useRef({ context, moduleId, onActive, bureau });
  useEffect(() => { donnees.current = { context, moduleId, onActive, bureau }; });
  useEffect(() => prechaufferTuteur({ moduleId, voix: true, bureau: suivi }), [moduleId, suivi]);
  // Quitter la page ferme le micro et fait taire Socrate.
  useEffect(() => () => { conversation.current?.terminer(); }, []);

  const obtenir = (): Conversation => {
    conversation.current ??= creerConversation({
      suivi,
      // 20 s au plus sur le poste : la route /api/stt refuse les enregistrements plus longs.
      dureeMaxMs: ORDINATEUR_LOCAL ? 20000 : 30000,
      demander: (audio, historique, surQuestion, surPhrase, signal) => {
        const d = donnees.current;
        // Sur l'ordinateur SavoirIA : le site lui-même (Whisper + Gemma + voix) ; sinon le petit serveur vocal local.
        if (!ORDINATEUR_LOCAL) return demanderSocrateLocal({ audio, contexte: d.bureau ? BILINGUE + d.context : d.context }, surQuestion, surPhrase);
        return demanderSocrateSite(
          suivi ? { audio, moduleId: d.moduleId, bureau: true, historique, signal } : { audio, contexte: d.context, moduleId: d.moduleId },
          surQuestion, surPhrase,
        );
      },
      // Parler avec Socrate compte comme une activité (fermeture automatique de session).
      surEtat: (e) => { setEtat(e); signalerActivite(); },
      surQuestion: setQuestion,
      surReponse: setReponse,
      surEcoute: () => donnees.current.onActive?.(),
    });
    return conversation.current;
  };
  const basculer = () => { if (mode === 'local') obtenir().basculer(); };

  if (mode === 'pause') {
    return (
      <div data-pas-lu className="flex flex-col gap-2 p-4 rounded-2xl border border-rose-200 bg-rose-50">
        <p className="text-sm font-bold text-rose-800">✈ Pas d&apos;Internet : Socrate est en pause sur cet appareil.</p>
        <p className="text-xs text-rose-700">Vous pouvez revoir la vidéo enregistrée. Socrate reviendra dès que vous serez connecté.</p>
      </div>
    );
  }

  const libelle = suivi
    ? { idle: 'Poser ma question à voix haute', listening: 'Je vous écoute…', thinking: 'Le tuteur réfléchit…', speaking: 'Le tuteur répond…' }[etat]
    : { idle: 'Poser ma question à voix haute', listening: 'Je t\'écoute… (appuie pour envoyer)', thinking: 'Le tuteur réfléchit…', speaking: 'Le tuteur répond…' }[etat];
  const couleur = etat === 'listening' ? 'bg-rose-600 animate-pulse' : etat === 'speaking' ? 'bg-[#7c3aed]' : etat === 'thinking' ? 'bg-slate-400' : 'bg-primary hover:bg-primary/90';
  return (
    <div data-pas-lu className="flex flex-col gap-2 p-4 rounded-2xl border border-amber-200 bg-card">
      <div className="flex items-center gap-2">
        <span className="self-start text-[10px] font-bold text-amber-700 bg-amber-500/15 px-2 py-0.5 rounded-full">✈ Socrate local · sans Internet</span>
        {ORDINATEUR_LOCAL && <BadgeMoteur className="ml-auto" />}
      </div>
      {liveEchoue && <p className="text-xs text-muted-foreground">La conversation en direct (Gemini Live) n’a pas répondu : Socrate continue sur cet ordinateur. Appuyez pour parler.</p>}
      <div className="flex items-center gap-3">
        <button type="button" onClick={basculer} aria-pressed={etat !== 'idle'} className={`px-5 py-3 rounded-xl text-sm font-bold text-white flex items-center gap-2 transition-all ${couleur}`}>
          {etat === 'thinking' ? <Loader2 className="w-4 h-4 animate-spin" /> : etat === 'speaking' ? <Volume2 className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
          {libelle}
        </button>
        {suivi && etat !== 'idle' && (
          <button type="button" onClick={() => conversation.current?.terminer()} className="text-xs underline text-muted-foreground">
            Terminer
          </button>
        )}
      </div>
      {question && <p className="text-xs"><span className="font-bold">Vous :</span> {question}</p>}
      {reponse && <p className="text-sm bg-muted/40 rounded-xl p-3"><span className="font-bold">Socrate :</span> {reponse}</p>}
      <p className="text-xs text-muted-foreground">
        {suivi
          ? 'Conversation vocale sur cet ordinateur. Parlez naturellement : Socrate répond quand vous vous taisez, puis vous écoute à nouveau. Parlez pendant qu’il répond pour l’interrompre.'
          : <>Pas d&apos;Internet : Socrate vous aide grâce à cet ordinateur. Appuyez pour parler, appuyez encore quand vous avez fini. Parlez pendant qu&apos;il répond pour l&apos;interrompre.</>}
      </p>
      {ORDINATEUR_LOCAL && (
        <p className="text-xs text-muted-foreground flex items-center gap-2">
          <span className="flex-1">Vous pouvez aussi lui dire : « ouvrez la semaine 3 », « lancez la vidéo », « où j&apos;en suis ? », « lisez-moi cette page », « retenez que… ».</span>
          <AideCommandes />
        </p>
      )}
    </div>
  );
}
