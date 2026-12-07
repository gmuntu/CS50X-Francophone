'use client';

// Animation d'accueil au lancement (environ 7 s) : le logo SavoirIA s'allume comme un circuit, se réduit ;
// « Propulsé par la technologie » et CGG+ Live (étoiles, « + » formé par 2 crochets) ; puis SavoirIA revient au
// centre avec un seul éclat et « Bonjour [prénom], bienvenue sur SavoirIA. » est dit à voix haute.
// CSS et SVG seulement (rien à télécharger hors du site) ; voix du système (synthèse vocale locale, hors ligne).
// Une fois par session ; « Passer » ou Échap ; « Réduire les animations » : logos fixes + salutation.
// Sur l'ordinateur SavoirIA, Gemma commence à se charger dans Chrome dès le début de l'accueil.
// À la fin, l'image reste affichée jusqu'à un toucher, un clic ou une touche (« Touchez l'écran pour commencer »).
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { useSession } from 'next-auth/react';
import { prechargerGemmaNavigateur } from '@/lib/choix-moteur';
import {
  ACCUEIL_DEPART, CLASSE_ACCUEIL, CLE_SESSION, TEXTE_INDICE, indiceAccueil, salutation, suiteAccueil, T,
  type EtatAccueil, type EvenementAccueil,
} from '@/lib/accueil/accueil';
import { ETOILES_CGG } from '@/lib/accueil/cgg-etoiles';
import { SAVOIRIA } from '@/lib/accueil/savoiria-traces';
import s from './intro-accueil.module.css';

const ETOILE = 'M0 -1C.14 -.14 .14 -.14 1 0C.14 .14 .14 .14 0 1C-.14 .14 -.14 .14 -1 0C-.14 -.14 -.14 -.14 0 -1Z';
// « + » d'origine : centre (1141, 1358), bras de 62 d'épaisseur, de 1027 à 1256 et de 1239 à 1478.
const PX = 1141, PY = 1358, BRAS = 84;
const v = (vars: Record<string, string | number>) => vars as CSSProperties;

/** Dit le texte avec la voix du système. `bloque` : Chrome refuse de parler avant un premier clic ou une touche
 *  (« not-allowed », règle de lecture automatique) — sauf sur les ordinateurs d'école où le son est autorisé. */
function parler(texte: string, fini: () => void, bloque: () => void = fini, debut: () => void = () => {}) {
  const synth = typeof window !== 'undefined' ? window.speechSynthesis : undefined;
  if (!synth) return fini();
  const lancer = () => {
    const voix = synth.getVoices().filter((x) => x.lang?.toLowerCase().startsWith('fr'));
    const u = new SpeechSynthesisUtterance(texte);
    u.lang = 'fr-FR';
    u.rate = 0.95;
    // Voix installée sur l'ordinateur d'abord : elle marche sans Internet.
    u.voice = voix.find((x) => x.localService && x.lang === 'fr-FR') ?? voix.find((x) => x.localService) ?? voix[0] ?? null;
    u.onstart = debut;
    u.onend = fini;
    u.onerror = (e) => (e.error === 'not-allowed' ? bloque() : fini());
    synth.cancel();
    synth.speak(u);
  };
  if (synth.getVoices().length) lancer();
  else {
    let fait = false;
    const une = () => { if (!fait) { fait = true; lancer(); } };
    synth.addEventListener('voiceschanged', une, { once: true });
    setTimeout(une, 400);
  }
}

export default function IntroAccueil() {
  const [actif, setActif] = useState(false);
  const [calme, setCalme] = useState(false);
  const [etape, setEtape] = useState<'compo' | 'fin'>('compo');
  const [sortie, setSortie] = useState(false);
  const [indice, setIndice] = useState(false);
  const { data: session, status } = useSession();
  const statusRef = useRef(status);
  statusRef.current = status;
  const nomRef = useRef<string | null | undefined>(undefined);
  nomRef.current = session?.user?.name;
  const minuteurs = useRef<number[]>([]);
  const fermeRef = useRef(false);
  const passerRef = useRef<HTMLButtonElement>(null);

  const fermer = useCallback(() => {
    if (fermeRef.current) return;
    fermeRef.current = true;
    minuteurs.current.forEach(clearTimeout);
    try { window.speechSynthesis?.cancel(); } catch {}
    setSortie(true);
    window.setTimeout(() => {
      setActif(false);
      document.documentElement.classList.remove(CLASSE_ACCUEIL);
    }, 300);
  }, []);

  useEffect(() => {
    if (!document.documentElement.classList.contains(CLASSE_ACCUEIL)) return;
    try { sessionStorage.setItem(CLE_SESSION, '1'); } catch {}
    const reduit = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    setCalme(reduit);
    setActif(true);
    // Ordinateur SavoirIA : Gemma se charge dans Chrome pendant l'accueil (prêt pour la première question).
    prechargerGemmaNavigateur();
    const plus = (ms: number, f: () => void) => { minuteurs.current.push(window.setTimeout(f, ms)); };
    // Réduire les animations : SavoirIA, « Propulsé par la technologie » et CGG+ Live fixes, puis SavoirIA seul + salutation.
    const tSalut = reduit ? 2.2 : T.salutation;
    const tFin = reduit ? 5 : T.fin;
    if (reduit) plus(2200, () => setEtape('fin'));

    // Fin de l'accueil : voir suiteAccueil (la phrase n'est jamais coupée ; on entre après un geste de l'élève).
    let etat: EtatAccueil = ACCUEIL_DEPART;
    let filet: number | undefined;
    const texteDit = () => salutation(statusRef.current === 'authenticated' ? nomRef.current : null).dit;
    const dire = (bloque?: () => void) => parler(texteDit(), () => envoyer('finParole'), bloque, () => envoyer('debutParole'));
    const envoyer = (ev: EvenementAccueil) => {
      const r = suiteAccueil(etat, ev);
      etat = r.etat;
      setIndice(indiceAccueil(etat));
      if (ev === 'debutParole' || r.parler) {
        // filet : si la voix du système ne signale jamais sa fin
        window.clearTimeout(filet);
        filet = window.setTimeout(() => envoyer('finParole'), T.paroleMax * 1000);
        minuteurs.current.push(filet);
      }
      if (r.parler) dire();
      if (r.fermer) fermer();
    };
    plus(tFin * 1000, () => envoyer('minimum'));
    // Toucher, clic ou touche du clavier (sauf Échap et « Passer », qui ferment tout de suite).
    const geste = (e: Event) => {
      const surPasser = !!(e.target as Element | null)?.closest?.('[data-passer]');
      if (e instanceof KeyboardEvent) {
        if (e.key === 'Escape' || e.repeat) return;
        // « Passer » a le focus : seules Entrée et Espace l'activent ; toute autre touche est un geste.
        if (surPasser && (e.key === 'Enter' || e.key === ' ')) return;
      } else if (surPasser) return;
      envoyer('geste');
    };
    window.addEventListener('pointerup', geste, true);
    window.addEventListener('keydown', geste, true);
    // La salutation attend (au plus 1,5 s de plus) de savoir si un élève est connecté.
    // Voix bloquée par Chrome (« not-allowed ») : elle partira au premier geste.
    const saluer = (essai = 0) => {
      if (statusRef.current === 'loading' && essai < 6) return plus(250, () => saluer(essai + 1));
      dire(() => envoyer('bloquee'));
    };
    plus(tSalut * 1000, () => saluer());
    const touche = (e: KeyboardEvent) => { if (e.key === 'Escape') fermer(); };
    window.addEventListener('keydown', touche);
    return () => {
      window.removeEventListener('keydown', touche);
      window.removeEventListener('pointerup', geste, true);
      window.removeEventListener('keydown', geste, true);
      minuteurs.current.forEach(clearTimeout);
    };
  }, [fermer]);

  useEffect(() => { if (actif) passerRef.current?.focus({ preventScroll: true }); }, [actif]);

  if (!actif) return null;
  const texte = salutation(status === 'authenticated' ? session?.user?.name : null).ecrit;

  return (
    <div className={`${s.voile} ${calme ? s.calme : ''} ${sortie ? s.sortie : ''}`} role="dialog" aria-modal="true" aria-label="Accueil de SavoirIA"
      style={v({ '--rd': `${T.reduit}s`, '--rv': `${T.retour}s`, '--tx': `${T.texte}s`, '--cg': `${T.cgg}s`, '--cr': `${T.crochets}s`,
        '--ec': `${T.eclat}s`, '--fc': `${T.finCgg}s`, '--ha': `${T.halo}s`, '--ef': `${T.eclatFinal}s`, '--sa': `${T.salutation}s` })}>
      <button ref={passerRef} type="button" data-passer className={s.passer} onClick={fermer}>Passer</button>

      {/* a) b) SavoirIA s'allume ; c) il se réduit ; h) il revient au centre avec un seul éclat */}
      <div className={`${s.scene} ${s.sav}`} aria-hidden="true">
        <div className={`${s.savBloc} ${calme && etape === 'compo' ? s.petit : ''}`}>
        <div className={s.halo} />
        <svg viewBox="0 0 2048 2048" className={s.savLogo}>
          <defs>
            <linearGradient id="acc-bleu" gradientUnits="userSpaceOnUse" x1="0" y1="2048" x2="2048" y2="0">
              <stop offset="0" stopColor="#2B2F7A" />
              <stop offset=".55" stopColor="#3B55B5" />
              <stop offset="1" stopColor="#6FB3DF" />
            </linearGradient>
            <radialGradient id="acc-page" gradientUnits="userSpaceOnUse" cx="1090" cy="1700" r="1100">
              <stop offset="0" stopColor="#cfeaff" stopOpacity=".4" />
              <stop offset="1" stopColor="#6FB3DF" stopOpacity="0" />
            </radialGradient>
          </defs>
          {/* Lumière qui se répand dans les pages */}
          <g className={s.pages} style={v({ '--d': `${T.livre + 0.2}s` })}>
            {SAVOIRIA.pages.map((d, i) => <path key={i} d={d} fill="url(#acc-page)" />)}
          </g>
          {/* Éteint */}
          <g fill="none" stroke="#27305e" strokeWidth="42" strokeLinecap="round" strokeLinejoin="round" opacity=".7">
            {SAVOIRIA.pistes.map((p, i) => <path key={i} d={p.d} />)}
            {SAVOIRIA.livre.map((d, i) => <path key={`l${i}`} d={d} />)}
            {SAVOIRIA.ronds.map((r, i) => <circle key={`r${i}`} cx={r.x} cy={r.y} r={SAVOIRIA.rayon} strokeWidth="40" />)}
          </g>
          {/* Allumé : le courant parcourt chaque piste */}
          <g fill="none" stroke="url(#acc-bleu)" strokeWidth="42" strokeLinecap="round" strokeLinejoin="round">
            {SAVOIRIA.pistes.map((p, i) => (
              <path key={i} d={p.d} pathLength={1} className={s.piste} style={v({ '--d': `${T.courant + p.debut}s`, '--t': `${p.duree}s` })} />
            ))}
            {SAVOIRIA.livre.map((d, i) => (
              <path key={`l${i}`} d={d} pathLength={1} className={s.piste}
                style={v({ '--d': `${T.livre + (i === 0 ? 0 : 0.15 + i * 0.04)}s`, '--t': i === 0 ? '0.25s' : '0.45s' })} />
            ))}
          </g>
          {/* L'étincelle du courant (tête lumineuse) */}
          <g fill="none" stroke="#d8f1ff" strokeWidth="26" strokeLinecap="round" className={s.etincelles}>
            {SAVOIRIA.pistes.map((p, i) => (
              <path key={i} d={p.d} pathLength={1} className={s.etincelle} style={v({ '--d': `${T.courant + p.debut}s`, '--t': `${p.duree}s` })} />
            ))}
          </g>
          {/* Les ronds s'allument comme des LED */}
          {SAVOIRIA.ronds.map((r, i) => {
            const d = { '--d': `${T.courant + r.debut}s` };
            return (
              <g key={i}>
                <circle cx={r.x} cy={r.y} r={SAVOIRIA.rayon} fill="none" stroke="url(#acc-bleu)" strokeWidth="40" className={s.led} style={v(d)} />
                <circle cx={r.x} cy={r.y} r="27" fill="#bfe6ff" className={s.ledCoeur} style={v(d)} />
                <circle cx={r.x} cy={r.y} r={SAVOIRIA.rayon} fill="none" stroke="#fff" strokeWidth="18" className={s.ledEclat} style={v(d)} />
              </g>
            );
          })}
        </svg>
        <div className={s.eclatFinal} />
        </div>
      </div>


      {/* c) d) e) f) g) « Propulsé par la technologie » puis CGG+ Live, sous SavoirIA réduit */}
      <p className={`${s.propulse} ${calme && etape === 'fin' ? s.cache : ''}`} aria-hidden="true">Propulsé par la technologie</p>
      <div className={`${s.scene} ${s.cgg} ${calme && etape === 'fin' ? s.cache : ''}`} aria-hidden="true">
        <div className={s.cggCadre}>
          {/* Logo d'origine sans les étoiles autour du guépard ni le « + » (redessinés ci-dessous). */}
          <img src="/brand/cgg-live-fond.svg" alt="" className={s.cggFond} decoding="async" />
          <svg viewBox="0 0 2288 1856" className={s.cggDessus}>
            <defs>
              <radialGradient id="acc-eclat">
                <stop offset="0" stopColor="#fff" />
                <stop offset=".35" stopColor="#fff6c8" stopOpacity=".85" />
                <stop offset="1" stopColor="#fff" stopOpacity="0" />
              </radialGradient>
            </defs>
            {/* Étoiles blanches sur le guépard (trous du logo d'origine) */}
            {[[780, 530, 22], [910, 620, 17]].map(([x, y, r], i) => (
              <g key={`b${i}`} transform={`translate(${x} ${y}) scale(${r})`}>
                <path d={ETOILE} fill="#fff" className={s.etoile} style={v({ '--d': `${T.etoiles + 0.3 + i * 0.4}s`, '--sc': `${1.1 + i * 0.3}s` })} />
              </g>
            ))}
            {ETOILES_CGG.map((e, i) => (
              <g key={i} transform={`translate(${e.x} ${e.y}) scale(${e.r})`}>
                <path d={ETOILE} fill={e.c} className={s.etoile}
                  style={v({ '--d': `${T.etoiles + ((i * 7) % ETOILES_CGG.length) * T.pasEtoile}s`, '--sc': `${0.9 + ((i * 13) % 7) * 0.12}s` })} />
              </g>
            ))}
            {/* Le « + » : 2 crochets qui glissent depuis « CGG » et « Live » */}
            <g className={`${s.crochet} ${s.crochetG}`} strokeWidth="62" strokeLinecap="round">
              <line x1={PX - BRAS} y1={PY} x2={PX} y2={PY} stroke="#EA4335" />
              <line x1={PX} y1={PY} x2={PX} y2={PY + BRAS + 6} stroke="#FBBC04" />
            </g>
            <g className={`${s.crochet} ${s.crochetD}`} strokeWidth="62" strokeLinecap="round">
              <line x1={PX} y1={PY - BRAS - 6} x2={PX} y2={PY} stroke="#4285F4" />
              <line x1={PX} y1={PY} x2={PX + BRAS} y2={PY} stroke="#34A853" />
            </g>
            <circle cx={PX} cy={PY} r="230" fill="url(#acc-eclat)" className={s.eclat} />
          </svg>
        </div>
      </div>

      {/* i) Salutation : écrite sous le logo (élèves sans son ou malentendants) et dite à voix haute */}
      <div className={`${s.salut} ${calme && etape === 'compo' ? s.cache : ''}`}>
        <p className={s.salutTexte} aria-live="polite">{texte}</p>
        {indice && !sortie && <p className={s.indice}>{TEXTE_INDICE}</p>}
      </div>
    </div>
  );
}
