'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Mic, Loader2, Square } from 'lucide-react';
import { useGeminiLive } from '@/hooks/useGeminiLive';
import { startRecorder, uploadVoice } from '@/lib/recorder';
import { openCamera, snapshot } from '@/lib/camera';
import { commandeExamen, socrateAFiniDeParler, socrateParle } from '@/lib/commandes-examen';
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
  const stopCam = () => {
    timersRef.current.forEach(clearTimeout); timersRef.current = [];
    camRef.current?.getTracks().forEach((t) => t.stop()); camRef.current = null; setCamOn(false);
  };
  useEffect(() => () => stopCam(), []);
  const begin = async () => {
    setMsg('');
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
    start();
  };
  // Commandes vocales permises pendant l'examen (« combien de temps ? », « termine la défense »…).
  // Les fonctions changent à chaque rendu : on garde les plus récentes dans des références.
  const finishRef = useRef<() => void>(() => {});
  const secondsRef = useRef(0);
  const envoyerRef = useRef<(t: string, reponse?: boolean) => boolean>(() => false);
  const ajouterRef = useRef<(who: 'eleve' | 'socrate', t: string, o?: { commande?: boolean; nouvelle?: boolean }) => void>(() => {});
  const micRef = useRef<(coupe: boolean) => void>(() => {});
  // Réponse PRÉVUE à une commande : dite par la voix du site (jamais par Gemini, qui pourrait ajouter ses
  // propres mots), micro coupé pendant ce temps (Gemini ne l'entend pas), écrite dans la transcription.
  const fileVoix = useRef<Promise<void>>(Promise.resolve());
  const direPrevu = useCallback((texte: string) => {
    ajouterRef.current('socrate', texte, { commande: true, nouvelle: true });
    fileVoix.current = fileVoix.current.then(async () => {
      micRef.current(true);
      socrateParle(); // « Voulez-vous terminer ? » : les 10 s pour dire « oui » partent quand cette phrase est finie
      try {
        const r = await fetch('/api/speech', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: texte }) });
        const d = await r.json().catch(() => null);
        if (d?.audioContent) {
          const type = String(d.audioContent).startsWith('UklGR') ? 'audio/wav' : 'audio/mpeg';
          const a = new Audio(`data:${type};base64,${d.audioContent}`);
          await new Promise<void>((fin) => { a.onended = () => fin(); a.onerror = () => fin(); a.play().catch(() => fin()); });
        }
      } catch {} finally { micRef.current(false); socrateAFiniDeParler(); }
    });
  }, []);
  const surCommande = useCallback((texte: string) => commandeExamen(texte, {
    dire: direPrevu,
    noter: (t) => { envoyerRef.current(t, false); },
    terminer: () => finishRef.current(),
    secondes: () => secondsRef.current,
  }), [direPrevu]);
  const { status, error, start, stop, transcript, envoyerTexte, ajouterLigne, couperMicro } = useGeminiLive('', systemPrompt, {
    transcript: true,
    surCommande,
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

  const finish = async () => {
    const voice = recRef.current ? await recRef.current.done().catch(() => null) : null;
    recRef.current = null;
    stopCam();
    stop();
    setSending(true);
    setMsg('');
    try {
      if (voice && voice.size > 2000) await uploadVoice(course, 'defense', voice);
      const res = await fetch('/api/formations/projet/defense', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ course, transcript }),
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

  finishRef.current = () => { void finish(); };
  secondsRef.current = seconds;
  envoyerRef.current = envoyerTexte;
  ajouterRef.current = ajouterLigne;
  micRef.current = couperMicro;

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
          <button onClick={finish} className="rounded-xl bg-white px-4 py-2 text-sm font-extrabold text-blue-700 flex items-center gap-1.5"><Square className="h-3.5 w-3.5" /> Terminer</button>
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
      <p className="text-[11px] text-muted-foreground">🔒 Votre visage et votre voix sont comparés à votre empreinte SavoirIA. Elle n'est jamais partagée et elle est supprimée 6 mois après la validation.</p>
    </div>
  );
}
