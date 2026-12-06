'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Mic, Loader2, Square } from 'lucide-react';
import { useGeminiLive } from '@/hooks/useGeminiLive';
import { startRecorder, uploadVoice } from '@/lib/recorder';
import { openCamera, snapshot } from '@/lib/camera';
import { commandeExamen, confirmationEnAttente, NOTE_TROP_COURTE, PHRASES_EXAMEN, socrateAFiniDeParler, socrateParle } from '@/lib/commandes-examen';
import { LecteurLive } from '@/lib/lecteur-live';
import { marquerDernierEleve, MOTS_MIN_DEFENSE, motsEvalues } from '@/lib/transcription';
import AideCommandes from '@/components/responsable/aide-commandes';

// Défense orale avec Socrate : conversation vocale en direct + transcription écrite (voix enregistrée pour la vérification).
export default function OralDefense({ course, systemPrompt, onDone }: { course: string; systemPrompt: string; onDone: () => void }) {
  const recRef = useRef<{ done: () => Promise<Blob> } | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const camRef = useRef<MediaStream | null>(null);
  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const [camOn, setCamOn] = useState(false);

  // Photo du visage envoyée pour la vérification d'identité (avant l'examen, puis 3 au hasard).
  const sendPhoto = async (first = false) => {
    const v = videoRef.current;
    if (!v) return;
    const b = await snapshot(v);
    if (!b) return;
    const fd = new FormData();
    fd.append('course', course); fd.append('photo', b, 'visage.jpg'); if (first) fd.append('first', 'true');
    await fetch('/api/formations/projet/photo', { method: 'POST', body: fd }).catch(() => {});
  };
  useEffect(() => () => lecteurRef.current?.fermer(), []);
  const stopCam = () => {
    timersRef.current.forEach(clearTimeout); timersRef.current = [];
    camRef.current?.getTracks().forEach((t) => t.stop()); camRef.current = null; setCamOn(false);
  };
  useEffect(() => () => stopCam(), []);
  const begin = async () => {
    setMsg('');
    // Lecteur des réponses prévues : son lecteur audio est créé pendant le clic (règle des navigateurs).
    try {
      const AC: typeof AudioContext = (window as any).AudioContext || (window as any).webkitAudioContext;
      const ctx = new AC({ sampleRate: 24000 }); ctx.resume?.().catch(() => {});
      lecteurRef.current?.fermer(); lecteurRef.current = new LecteurLive(ctx);
    } catch { lecteurRef.current = null; }
    try {
      camRef.current = await openCamera(videoRef.current!);
      setCamOn(true);
    } catch {
      setMsg("La caméra est obligatoire pour l'examen. Autorisez-la dans la barre d'adresse.");
      return;
    }
    await new Promise((r) => setTimeout(r, 1200));
    await sendPhoto(true);
    // 3 contrôles du visage à des moments imprévisibles pendant l'examen
    [0, 1, 2].forEach((i) => {
      const at = (40 + i * 150 + Math.floor(Math.random() * 120)) * 1000;
      timersRef.current.push(setTimeout(() => { sendPhoto(); }, at));
    });
    setSeconds(0);
    start(); // le lecteur ne s'ouvre qu'à la première commande (une conversation en direct de moins sinon)
  };
  // Commandes vocales permises pendant l'examen (« combien de temps ? », « termine la défense »…).
  // Les fonctions changent à chaque rendu : on garde les plus récentes dans des références.
  const finishRef = useRef<() => void>(() => {});
  // « Oui » : envoi 0,4 s plus tard, le temps que la ligne « Oui » soit écrite et marquée dans la transcription.
  const finishRef2 = useRef<() => void>(() => {});
  const secondsRef = useRef(0);
  const envoyerRef = useRef<(t: string, reponse?: boolean) => boolean>(() => false);
  const ajouterRef = useRef<(who: 'eleve' | 'socrate', t: string, o?: { commande?: boolean; nouvelle?: boolean }) => void>(() => {});
  // Réponse PRÉVUE à une commande : lue par le lecteur Gemini Live (MÊME voix que Socrate, il ne fait que
  // lire), jamais inventée par Socrate ; écrite dans la transcription. Le micro reste ouvert : l'élève peut
  // dire « oui » pendant la question. Lecteur indisponible : voix de l'ordinateur, en secours.
  const lecteurRef = useRef<LecteurLive | null>(null);
  const fileVoix = useRef<Promise<void>>(Promise.resolve());
  const nouvelleRef = useRef<() => void>(() => {});
  const direPrevu = useCallback((texte: string) => {
    ajouterRef.current('socrate', texte, { commande: true, nouvelle: true });
    fileVoix.current = fileVoix.current.then(async () => {
      socrateParle(); // « Voulez-vous terminer ? » : les 10 s pour dire « oui » partent quand cette phrase est finie
      try {
        if (await lecteurRef.current?.dire(texte)) return;
        const r = await fetch('/api/speech', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: texte }) });
        const d = await r.json().catch(() => null);
        if (d?.audioContent) {
          const type = String(d.audioContent).startsWith('UklGR') ? 'audio/wav' : 'audio/mpeg';
          const a = new Audio(`data:${type};base64,${d.audioContent}`);
          await new Promise<void>((fin) => { a.onended = () => fin(); a.onerror = () => fin(); a.play().catch(() => fin()); });
        }
      } catch {} finally { socrateAFiniDeParler(); nouvelleRef.current(); }
    });
  }, []);
  const surCommande = useCallback((texte: string, debut: number) => commandeExamen(texte, {
    dire: direPrevu,
    noter: (t) => { envoyerRef.current(t, false); },
    terminer: () => finishRef.current(),
    secondes: () => secondsRef.current,
  }, debut), [direPrevu]);
  const { status, error, start, stop, transcript, envoyerTexte, ajouterLigne, nouvellePhrase } = useGeminiLive('', systemPrompt, {
    transcript: true,
    surCommande,
    retenir: confirmationEnAttente,
    onStream: (s) => { try { recRef.current = startRecorder(s); } catch { recRef.current = null; } },
    opening: "Bonjour Socrate, je suis prêt pour la défense orale de mon projet final.",
  });
  const [sending, setSending] = useState(false);
  const [msg, setMsg] = useState('');
  const [seconds, setSeconds] = useState(0);
  const endRef = useRef<HTMLDivElement>(null);
  const active = status === 'connecting' || status === 'listening' || status === 'speaking';

  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [active]);
  useEffect(() => { endRef.current?.scrollIntoView({ block: 'nearest' }); }, [transcript]);

  const finish = async (parCommande = false) => {
    // « Oui » (confirmation vocale) : cette phrase est une commande, hors note.
    const envoye = parCommande ? marquerDernierEleve(transcript) : transcript;
    // Trop courte : on ne coupe PAS la conversation (sinon tout est à recommencer) ; la défense continue.
    if (motsEvalues(envoye) < MOTS_MIN_DEFENSE) {
      setMsg(`La défense est encore trop courte (${motsEvalues(envoye)} mots de réponses sur ${MOTS_MIN_DEFENSE}) : répondez aux questions de Socrate, puis terminez.`);
      if (parCommande) { envoyerRef.current(NOTE_TROP_COURTE, false); direPrevu(PHRASES_EXAMEN.tropCourte); }
      return;
    }
    const voice = recRef.current ? await recRef.current.done().catch(() => null) : null;
    recRef.current = null;
    stopCam();
    stop();
    lecteurRef.current?.fermer();
    setSending(true);
    setMsg('');
    try {
      if (voice && voice.size > 2000) await uploadVoice(course, 'defense', voice);
      const res = await fetch('/api/formations/projet/defense', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ course, transcript: envoye }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d?.error || 'Erreur');
      onDone();
    } catch (e: any) {
      setMsg(e?.message || "L'envoi a échoué.");
    } finally {
      setSending(false);
    }
  };

  finishRef.current = () => { setTimeout(() => finishRef2.current(), 400); };
  finishRef2.current = () => { void finish(true); };
  secondsRef.current = seconds;
  envoyerRef.current = envoyerTexte;
  ajouterRef.current = ajouterLigne;
  nouvelleRef.current = nouvellePhrase;

  const mmss = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-4 rounded-2xl bg-gradient-to-br from-blue-900 via-blue-600 to-sky-500 p-4 text-white">
        <div className={`flex h-14 w-14 items-center justify-center rounded-full bg-white/20 ${status === 'listening' ? 'animate-pulse' : ''}`}>
          {status === 'connecting' ? <Loader2 className="h-6 w-6 animate-spin" /> : <Mic className="h-6 w-6" />}
        </div>
        <div className="flex-1">
          <p className="font-bold">{status === 'listening' ? 'Socrate vous écoute…' : status === 'speaking' ? 'Socrate parle…' : status === 'connecting' ? 'Connexion…' : 'Prêt pour la défense orale'}</p>
          <p className="text-xs text-white/85">Présentez votre projet, puis répondez aux 5 questions de Socrate · ⏱ {mmss}</p>
        </div>
        <span className="bg-white/90 rounded-full"><AideCommandes mode="examen" /></span>
        {!active ? (
          <button onClick={begin} disabled={sending} className="rounded-xl bg-white px-4 py-2 text-sm font-extrabold text-blue-700">Commencer</button>
        ) : (
          <button onClick={() => finish()} className="rounded-xl bg-white px-4 py-2 text-sm font-extrabold text-blue-700 flex items-center gap-1.5"><Square className="h-3.5 w-3.5" /> Terminer</button>
        )}
      </div>
      <div className={`flex items-center gap-3 ${camOn ? '' : 'hidden'}`}>
        <video ref={videoRef} className="h-24 w-32 rounded-lg bg-black object-cover -scale-x-100" playsInline muted />
        <p className="text-xs text-muted-foreground">📷 Caméra allumée : votre visage est vérifié avant et pendant l'examen.</p>
      </div>
      {(transcript.length > 0) && (
        <div className="max-h-72 overflow-y-auto space-y-2 rounded-xl border border-border bg-card p-3">
          {transcript.map((l, i) => (
            <p key={i} className={`rounded-xl px-3 py-2 text-sm ${l.who === 'socrate' ? 'bg-blue-50 dark:bg-blue-950/40' : 'bg-muted ml-6'}`}>
              <b>{l.who === 'socrate' ? 'Socrate : ' : 'Vous : '}</b>{l.text}
            </p>
          ))}
          <div ref={endRef} />
        </div>
      )}
      {(error || msg) && <p className="text-sm text-red-600">{error || msg}</p>}
      {sending && <p className="text-sm text-muted-foreground flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" /> Envoi de la défense…</p>}
      <p className="text-[11px] text-muted-foreground">🔒 Votre visage et votre voix sont comparés à votre empreinte SavoirIA. Elle n'est jamais partagée. Votre empreinte, vos photos et votre voix d'examen sont supprimées 6 mois après la validation de votre projet final.</p>
    </div>
  );
}
