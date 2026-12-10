'use client';

import PasswordInput from '@/components/password-input';
import React, { useState, useEffect, useSyncExternalStore } from 'react';
import { signIn } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { BrandMark, BrandName } from '@/components/brand-logo';
import {
  ArrowLeft, ArrowRight, BookOpen, Check,
  Shield, ShieldCheck, AlertTriangle, X, Loader2, RefreshCw,
  User, GraduationCap, CreditCard, Lock, Sparkles, FolderCheck,
  Building2, Phone, Calendar, Globe, ZoomIn
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import GoogleAuthModal from '@/components/google-auth-modal';
import { estKiosque, retenirKiosque } from '@/lib/session-inactivite';
import { AGE_MINIMUM_ECOLE, AGE_MINIMUM_EN_LIGNE, erreurDateNaissance, erreurTelephone } from '@/lib/controle-inscription';
import { FORMATION_PAR_DEFAUT, FORMATIONS_OUVERTES, formationOuverte, libellePrix } from '@/lib/formations';

// Poste d'école hors ligne : l'âge minimum y est plus bas qu'en ligne (l'élève est encadré).
const POSTE_ECOLE = process.env.NEXT_PUBLIC_SAVOIRIA_LOCAL === '1';
import {
  AFRICAN_COUNTRIES, CountryOption, generateDossierNumber,
  PARTNER_UNIVERSITIES
} from '@/config/african-countries';

// Vrai seulement une fois la page active dans le navigateur (faux pendant le rendu du serveur).
const abonnementVide = () => () => {};
function useEstDansLeNavigateur(): boolean {
  return useSyncExternalStore(abonnementVide, () => true, () => false);
}

export default function SignupPage() {
  // Le numéro de dossier est tiré au hasard dans le navigateur : on ne l'affiche qu'une fois la page active,
  // sinon le serveur et le navigateur montrent deux numéros différents (erreur d'affichage au chargement).
  const dansLeNavigateur = useEstDansLeNavigateur();
  const router = useRouter();
  const [currentStep, setCurrentStep] = useState<1 | 2 | 3 | 4>(1);
  const [loading, setLoading] = useState(false);
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [error, setError] = useState('');
  const [causes, setCauses] = useState<string[]>([]);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  // Configuration Pays & Dossier
  const defaultCountry = AFRICAN_COUNTRIES[0]; // RDC par défaut (+243)
  const [selectedCountry, setSelectedCountry] = useState<CountryOption>(defaultCountry);

  // État du formulaire d'admission
  const [formData, setFormData] = useState({
    firstName: '',
    lastName: '',
    email: '',
    password: '',
    confirmPassword: '',
    birthDate: '',
    countryCode: defaultCountry.code,
    dialCode: defaultCountry.dialCode,
    phone: '',
    dossierNumber: generateDossierNumber(defaultCountry.prefixDossier),
    formation: FORMATION_PAR_DEFAUT,
    studentType: 'LIBRE' as 'LIBRE' | 'UNIVERSITAIRE',
    university: PARTNER_UNIVERSITIES[0],
    customUniversity: '',
    studentMatricule: '',
    partnerCode: '',
    paymentMethod: 'MPESA',
    mobileMoneyPhone: '',
    paymentAmount: 500,
    academicHonorCodeAccepted: false,
  });

  // Modales
  const [isGoogleModalOpen, setIsGoogleModalOpen] = useState(false);
  const [providersStatus, setProvidersStatus] = useState<{ hasGoogleOAuth: boolean; hasGithubOAuth: boolean }>({
    hasGoogleOAuth: false,
    hasGithubOAuth: false,
  });

  // Établissements partenaires gérés dans /admin/partners (repli : liste statique)
  const [partnerOptions, setPartnerOptions] = useState<string[]>(PARTNER_UNIVERSITIES);
  useEffect(() => {
    fetch('/api/partners')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const names: string[] = (d?.institutions ?? []).map((i: any) => i.name);
        if (names.length > 0) {
          setPartnerOptions([...names, 'Autre université (saisie libre)']);
          setFormData((prev: any) => ({ ...prev, university: names[0] }));
        }
      })
      .catch(() => {});
  }, []);

  // Âge minimum : c'est le serveur qui décide (14 ans en ligne, 10 ans sur un poste d'école) ; on affiche sa règle.
  const [ageMinimum, setAgeMinimum] = useState<number>(POSTE_ECOLE ? AGE_MINIMUM_ECOLE : AGE_MINIMUM_EN_LIGNE);
  // Formations où la bourse universitaire est proposée : réglage de l'admin, lu auprès du serveur (catalogue en attendant).
  const [bourses, setBourses] = useState<string[]>(() => FORMATIONS_OUVERTES.filter((f) => f.bourseUniversitaire).map((f) => f.id));
  useEffect(() => {
    fetch('/api/signup')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.ageMinimum === AGE_MINIMUM_ECOLE || d?.ageMinimum === AGE_MINIMUM_EN_LIGNE) setAgeMinimum(d.ageMinimum);
        if (Array.isArray(d?.bourses)) setBourses(d.bourses.filter((x: unknown) => typeof x === 'string'));
      })
      .catch(() => {});
  }, []);

  // Formation choisie : celle de l'adresse (/auth/signup?formation=…) si elle est ouverte, sinon CS50x.
  useEffect(() => {
    const demandee = formationOuverte(new URLSearchParams(window.location.search).get('formation'));
    if (demandee) queueMicrotask(() => setFormData((prev) => ({ ...prev, formation: demandee.id, studentType: 'LIBRE' })));
  }, []);
  const formation = formationOuverte(formData.formation) ?? FORMATIONS_OUVERTES[0];
  const convention = bourses.includes(formation.id);
  const prixLibre = libellePrix(formation.prixUsd);
  const choisirFormation = (id: string) =>
    setFormData((prev) => ({ ...prev, formation: id, studentType: bourses.includes(id) ? prev.studentType : 'LIBRE' }));

  useEffect(() => {
    // Chromebook en kiosque : seulement l'identifiant et le mot de passe SavoirIA. Les pages de Google ou de
    // GitHub permettraient de sortir de SavoirIA, et un compte Google resterait ouvert pour l'élève suivant.
    retenirKiosque(window.location.search);
    if (estKiosque()) return;
    fetch('/api/auth/providers-status')
      .then((res) => res.json())
      .then((data) => setProvidersStatus(data))
      .catch(() => {});
  }, []);

  const updateField = (field: string, value: any) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
    if (fieldErrors[field]) {
      setFieldErrors((prev) => {
        const next = { ...prev };
        delete next[field];
        return next;
      });
    }
    if (causes.length > 0) {
      setCauses([]);
    }
  };

  const handleCountryChange = (countryCode: string) => {
    const country = AFRICAN_COUNTRIES.find((c) => c.code === countryCode) || defaultCountry;
    setSelectedCountry(country);
    setFormData((prev) => ({
      ...prev,
      countryCode: country.code,
      dialCode: country.dialCode,
      dossierNumber: generateDossierNumber(country.prefixDossier),
    }));
  };

  const handleRegenerateDossier = () => {
    setFormData((prev) => ({
      ...prev,
      dossierNumber: generateDossierNumber(selectedCountry.prefixDossier),
    }));
  };

  // Validation par étape
  const validateStep = (step: number): boolean => {
    const stepCauses: string[] = [];
    const localFieldErrors: Record<string, string> = {};

    if (step === 1) {
      if (!formData.firstName.trim()) {
        stepCauses.push("Prénom manquant : Veuillez saisir votre prénom.");
        localFieldErrors.firstName = "Le prénom est obligatoire.";
      }
      if (!formData.lastName.trim()) {
        stepCauses.push("Nom manquant : Veuillez saisir votre nom de famille.");
        localFieldErrors.lastName = "Le nom de famille est obligatoire.";
      }
      if (!formData.phone.trim()) {
        stepCauses.push("Téléphone manquant : Le numéro de téléphone avec indicatif est requis.");
        localFieldErrors.phone = "Le téléphone est obligatoire.";
      } else {
        const erreurTel = erreurTelephone(formData.phone);
        if (erreurTel) {
          stepCauses.push(`Téléphone : ${erreurTel}`);
          localFieldErrors.phone = erreurTel;
        }
      }
      if (!formData.birthDate) {
        stepCauses.push("Date de naissance manquante : Veuillez indiquer votre date de naissance.");
        localFieldErrors.birthDate = "La date de naissance est obligatoire.";
      } else {
        const erreurDate = erreurDateNaissance(formData.birthDate, new Date(), ageMinimum);
        if (erreurDate) {
          stepCauses.push(`Date de naissance : ${erreurDate}`);
          localFieldErrors.birthDate = erreurDate;
        }
      }
    }

    if (step === 2) {
      if (!formData.academicHonorCodeAccepted) {
        stepCauses.push("Charte anti-plagiat non acceptée : Vous devez souscrire à la charte d'intégrité académique pour continuer.");
        localFieldErrors.academicHonorCodeAccepted = "Signature de la charte requise.";
      }
    }

    if (step === 3) {
      if (formData.studentType === 'UNIVERSITAIRE') {
        const univ = formData.university === 'Autre université (saisie libre)'
          ? formData.customUniversity.trim()
          : formData.university;
        if (!univ) {
          stepCauses.push("Université requise : Veuillez spécifier le nom de votre établissement partenaire.");
          localFieldErrors.university = "Université obligatoire.";
        }
      }
    }

    if (step === 4) {
      const email = formData.email.trim().toLowerCase();
      if (!email) {
        stepCauses.push("Email manquant : L'adresse email est requise.");
        localFieldErrors.email = "L'adresse email est obligatoire.";
      } else if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
        stepCauses.push("Format d'email invalide : Veuillez saisir une adresse valide.");
        localFieldErrors.email = "Format d'email invalide.";
      }

      if ((formData.password?.length ?? 0) < 10) {
        stepCauses.push("Mot de passe trop court : Au moins 10 caractères requis.");
        localFieldErrors.password = "Au moins 10 caractères.";
      }

      if (formData.password !== formData.confirmPassword) {
        stepCauses.push("Confirmation incorrecte : Les mots de passe ne correspondent pas.");
        localFieldErrors.confirmPassword = "Mots de passe non identiques.";
      }
    }

    if (stepCauses.length > 0) {
      setCauses(stepCauses);
      setFieldErrors(localFieldErrors);
      return false;
    }

    setCauses([]);
    setFieldErrors({});
    return true;
  };

  const handleNextStep = () => {
    if (validateStep(currentStep)) {
      setCurrentStep((prev) => Math.min(prev + 1, 4) as 1 | 2 | 3 | 4);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handlePrevStep = () => {
    setCurrentStep((prev) => Math.max(prev - 1, 1) as 1 | 2 | 3 | 4);
    setCauses([]);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Soumission finale de l'admission
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateStep(4)) return;
    if (!acceptTerms) {
      setError("Veuillez accepter les Conditions d'utilisation et la Politique de confidentialité.");
      return;
    }

    setLoading(true);
    setError('');
    setCauses([]);

    const resolvedUniversity = formData.studentType === 'UNIVERSITAIRE'
      ? (formData.university === 'Autre université (saisie libre)' ? formData.customUniversity.trim() : formData.university)
      : null;

    try {
      const res = await fetch('/api/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          firstName: formData.firstName.trim(),
          lastName: formData.lastName.trim(),
          name: `${formData.firstName.trim()} ${formData.lastName.trim()}`.trim(),
          email: formData.email.trim().toLowerCase(),
          password: formData.password,
          birthDate: formData.birthDate || null,
          countryCode: formData.countryCode,
          dialCode: formData.dialCode,
          phone: `${formData.dialCode} ${formData.phone.trim()}`,
          dossierNumber: formData.dossierNumber,
          partnerCode: formData.studentType === 'UNIVERSITAIRE' ? formData.partnerCode.trim() : undefined,
          studentType: formData.studentType,
          formation: formData.formation,
          university: resolvedUniversity,
          paymentMethod: formData.studentType === 'UNIVERSITAIRE' ? 'EXEMPT_UNIVERSITY' : 'A_CONVENIR',
          academicHonorCodeAccepted: formData.academicHonorCodeAccepted,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        const serverCauses = Array.isArray(data?.causes) && data.causes.length > 0
          ? data.causes
          : [data?.error || "Erreur lors de la création du dossier d'admission."];
        setCauses(serverCauses);
        if (data?.field) {
          setFieldErrors({ [data.field]: serverCauses[0] });
        }
        return;
      }

      // En ligne : l'adresse doit d'abord être confirmée par le lien reçu par email (aucun compte n'existe encore).
      if (data?.confirmation) {
        router.replace('/auth/confirmer');
        return;
      }

      // Poste hors ligne : le compte « en attente » vient d'être créé.
      const signInRes = await signIn('credentials', {
        email: formData.email.trim().toLowerCase(),
        password: formData.password,
        redirect: false,
      });

      if (signInRes?.error) {
        router.replace('/auth/login?registered=true');
      } else {
        router.replace('/dashboard');
      }
    } catch {
      setCauses(["Une erreur réseau imprévue est survenue. Veuillez vérifier votre connexion."]);
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleClick = () => {
    if (providersStatus.hasGoogleOAuth) {
      signIn('google', { redirectTo: '/dashboard' });
    } else {
      setIsGoogleModalOpen(true);
    }
  };

  // Calcul indicateur force mot de passe
  const getPasswordStrength = (pass: string) => {
    if (!pass) return 0;
    let score = 0;
    if (pass.length >= 6) score += 25;
    if (pass.length >= 10) score += 25;
    if (/[A-Z]/.test(pass) && /[a-z]/.test(pass)) score += 25;
    if (/[0-9]/.test(pass) || /[^A-Za-z0-9]/.test(pass)) score += 25;
    return score;
  };
  const passwordScore = getPasswordStrength(formData.password);

  const stepsInfo = [
    { num: 1, title: 'Identité', subtitle: 'Dossier académique', icon: User },
    { num: 2, title: 'Intégrité', subtitle: 'Charte et identité', icon: ShieldCheck },
    { num: 3, title: 'Scolarité', subtitle: 'Financement & Statut', icon: GraduationCap },
    { num: 4, title: 'Accès', subtitle: 'Identifiants & Validation', icon: Lock },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-background text-foreground">
      {/* En-tête officiel */}
      <header className="border-b border-border/80 bg-card/60 backdrop-blur-md py-4 px-4 sm:px-6">
        <div className="max-w-4xl mx-auto flex items-center justify-between">
          <Link href="/" className="inline-flex items-center gap-2.5 text-foreground hover:opacity-90 transition">
            <BrandMark className="w-10 h-10" />
            <div>
              <BrandName className="text-base font-extrabold tracking-tight" />
              <p className="text-[10px] text-muted-foreground font-semibold">Portail d'Admission SavoirIA</p>
            </div>
          </Link>

          <div className="hidden sm:flex items-center gap-2 px-3 py-1 rounded-full bg-primary/10 text-primary text-xs font-bold border border-primary/20">
            <GraduationCap className="w-3.5 h-3.5" />
            Accompagnement vers le certificat {formation.certificat}
          </div>
        </div>
      </header>

      {/* Contenu principal */}
      <main className="flex-1 max-w-3xl w-full mx-auto px-4 py-8 sm:py-12">
        <div className="mb-6">
          <Link href="/" className="inline-flex items-center text-xs font-semibold text-muted-foreground hover:text-foreground transition">
            <ArrowLeft className="w-3.5 h-3.5 mr-1.5" /> Retour à l'accueil
          </Link>
        </div>

        {/* Stepper Progress Bar */}
        <div className="bg-card border border-border/80 rounded-3xl p-5 sm:p-6 mb-8 shadow-sm">
          <div className="grid grid-cols-4 gap-2 sm:gap-4 relative">
            {stepsInfo.map((s) => {
              const Icon = s.icon;
              const isDone = currentStep > s.num;
              const isCurrent = currentStep === s.num;
              return (
                <div key={s.num} className="flex flex-col items-center text-center relative z-10">
                  <div className={`w-10 h-10 rounded-2xl flex items-center justify-center font-bold text-xs transition-all duration-300 shadow-sm ${
                    isDone
                      ? 'bg-emerald-500 text-white shadow-emerald-500/20'
                      : isCurrent
                      ? 'bg-primary text-primary-foreground shadow-primary/25 scale-105 ring-4 ring-primary/15'
                      : 'bg-muted text-muted-foreground border border-border/70'
                  }`}>
                    {isDone ? <Check className="w-5 h-5" /> : <Icon className="w-4 h-4" />}
                  </div>
                  <span className={`text-xs font-bold mt-2 truncate w-full ${isCurrent ? 'text-primary' : isDone ? 'text-foreground' : 'text-muted-foreground'}`}>
                    {s.title}
                  </span>
                  <span className="text-[10px] text-muted-foreground hidden sm:block truncate w-full mt-0.5">
                    {s.subtitle}
                  </span>
                </div>
              );
            })}
          </div>

          <div className="mt-5 w-full bg-muted/70 rounded-full h-1.5 overflow-hidden">
            <div
              className="bg-primary h-full transition-all duration-500 ease-out"
              style={{ width: `${((currentStep - 1) / 3) * 100}%` }}
            />
          </div>
        </div>

        {/* Bannière d'alerte des causes de rejet */}
        {causes.length > 0 && (
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            className="mb-6 p-5 rounded-2xl bg-rose-500/10 border-2 border-rose-500/30 text-rose-300 space-y-2.5 shadow-sm"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-bold text-xs text-rose-400">
                <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0" />
                <span>{causes.length > 1 ? `${causes.length} points à corriger avant de continuer` : 'Un point à corriger avant de continuer'}</span>
              </div>
              <button
                type="button"
                onClick={() => setCauses([])}
                className="p-1 text-rose-400 hover:bg-rose-500/20 rounded-lg transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <ul className="space-y-1.5 pt-1 text-xs text-rose-200">
              {causes.map((c, i) => (
                <li key={i} className="flex items-start gap-2">
                  <span className="font-bold text-rose-400">•</span>
                  <span>{c}</span>
                </li>
              ))}
            </ul>
          </motion.div>
        )}

        {/* Formulaire Multi-Étapes */}
        <Link href="/auth/testeur" className="mb-4 flex items-center justify-between gap-3 rounded-2xl border border-primary/30 bg-primary/10 px-4 py-3 text-sm text-foreground hover:bg-primary/15 transition">
          <span><strong>Vous êtes testeur ?</strong> Inscription express avec votre code : 4 champs, accès immédiat.</span>
          <span className="shrink-0 font-bold text-primary">Par ici →</span>
        </Link>
        <form onSubmit={handleSubmit} className="bg-card border border-border/80 rounded-3xl p-6 sm:p-8 shadow-sm space-y-6">
          <AnimatePresence mode="wait">
            {/* ========================================================
                ÉTAPE 1 : IDENTITÉ & DOSSIER ACADÉMIQUE
                ======================================================== */}
            {currentStep === 1 && (
              <motion.div
                key="step1"
                initial={{ opacity: 0, x: 20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -20 }}
                transition={{ duration: 0.25 }}
                className="space-y-6"
              >
                <div className="border-b border-border/70 pb-4">
                  <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-primary/10 text-primary uppercase tracking-wider">
                    Étape 1 sur 4
                  </span>
                  <h2 className="text-xl sm:text-2xl font-extrabold text-foreground mt-2 tracking-tight">
                    Identité & Dossier de Candidature
                  </h2>
                  <p className="text-xs sm:text-sm text-muted-foreground mt-1">
                    Renseignez vos coordonnées certifiées pour l'enregistrement officiel de votre dossier d'admission.
                  </p>
                </div>

                {/* Numéro de dossier académique officiel auto-généré */}
                <div className="p-4 rounded-2xl bg-muted/40 border border-border/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                      <FolderCheck className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-foreground">Numéro de dossier académique</span>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                          Attribué
                        </span>
                      </div>
                      <p className="text-sm font-mono font-black text-primary tracking-wider mt-0.5">
                        {dansLeNavigateur ? formData.dossierNumber : '…'}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleRegenerateDossier}
                    className="self-start sm:self-auto px-3 py-1.5 text-xs font-semibold rounded-xl bg-background border border-border hover:bg-muted text-muted-foreground hover:text-foreground transition flex items-center gap-1.5"
                    title="Générer un autre numéro de dossier conforme au pays"
                  >
                    <RefreshCw className="w-3.5 h-3.5" /> Régénérer
                  </button>
                </div>

                {/* Prénom & Nom */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-foreground">
                      Prénom <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      value={formData.firstName}
                      onChange={(e) => updateField('firstName', e.target.value)}
                      placeholder="Ex: David"
                      className={`w-full px-4 py-3 rounded-xl bg-background border text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary ${
                        fieldErrors.firstName ? 'border-rose-500 bg-rose-500/5 ring-1 ring-rose-500' : 'border-border'
                      }`}
                    />
                    {fieldErrors.firstName && <p className="text-[11px] text-rose-500 font-semibold">{fieldErrors.firstName}</p>}
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-foreground">
                      Nom de famille <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      value={formData.lastName}
                      onChange={(e) => updateField('lastName', e.target.value)}
                      placeholder="Ex: Malan"
                      className={`w-full px-4 py-3 rounded-xl bg-background border text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary ${
                        fieldErrors.lastName ? 'border-rose-500 bg-rose-500/5 ring-1 ring-rose-500' : 'border-border'
                      }`}
                    />
                    {fieldErrors.lastName && <p className="text-[11px] text-rose-500 font-semibold">{fieldErrors.lastName}</p>}
                  </div>
                </div>

                {/* Date de naissance */}
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-primary" />
                    Date de naissance <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="date"
                    value={formData.birthDate}
                    onChange={(e) => updateField('birthDate', e.target.value)}
                    max={new Date().toISOString().split('T')[0]}
                    className={`w-full px-4 py-3 rounded-xl bg-background border text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary ${
                      fieldErrors.birthDate ? 'border-rose-500 bg-rose-500/5' : 'border-border'
                    }`}
                  />
                  {fieldErrors.birthDate && <p className="text-[11px] text-rose-500 font-semibold">{fieldErrors.birthDate}</p>}
                </div>

                {/* Pays de résidence & Indicatif */}
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground flex items-center gap-1.5">
                    <Globe className="w-3.5 h-3.5 text-primary" />
                    Pays de résidence & Indicatif <span className="text-rose-500">*</span>
                  </label>
                  <select
                    value={formData.countryCode}
                    onChange={(e) => handleCountryChange(e.target.value)}
                    className="w-full px-4 py-3 rounded-xl bg-background border border-border text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                  >
                    {AFRICAN_COUNTRIES.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.flag} {c.name} ({c.dialCode})
                      </option>
                    ))}
                  </select>
                </div>

                {/* Numéro de téléphone international */}
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground flex items-center gap-1.5">
                    <Phone className="w-3.5 h-3.5 text-primary" />
                    Numéro de téléphone <span className="text-rose-500">*</span>
                  </label>
                  <div className="flex gap-2">
                    <span className="px-3.5 py-3 rounded-xl bg-muted border border-border text-sm font-mono font-bold text-foreground shrink-0 flex items-center gap-1.5">
                      {selectedCountry.flag} {selectedCountry.dialCode}
                    </span>
                    <input
                      type="tel"
                      value={formData.phone}
                      onChange={(e) => updateField('phone', e.target.value)}
                      placeholder={selectedCountry.phonePlaceholder}
                      className={`flex-1 px-4 py-3 rounded-xl bg-background border text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary ${
                        fieldErrors.phone ? 'border-rose-500 bg-rose-500/5 ring-1 ring-rose-500' : 'border-border'
                      }`}
                    />
                  </div>
                  {fieldErrors.phone && <p className="text-[11px] text-rose-500 font-semibold">{fieldErrors.phone}</p>}
                </div>
              </motion.div>
            )}

            {/* ========================================================
                ÉTAPE 2 : CHARTE D'INTÉGRITÉ ET VÉRIFICATION D'IDENTITÉ
                ======================================================== */}
            {currentStep === 2 && (
              <motion.div
                key="step2"
                initial={{ opacity: 0, x: 20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -20 }}
                transition={{ duration: 0.25 }}
                className="space-y-6"
              >
                <div className="border-b border-border/70 pb-4">
                  <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-primary/10 text-primary uppercase tracking-wider">
                    Étape 2 sur 4
                  </span>
                  <h2 className="text-xl sm:text-2xl font-extrabold text-foreground mt-2 tracking-tight">
                    Charte d'intégrité et vérification d'identité
                  </h2>
                  <p className="text-xs sm:text-sm text-muted-foreground mt-1">
                    Comment SavoirIA vérifie que c'est bien vous qui rendez vos travaux et passez vos examens.
                  </p>
                </div>

                {/* Vérification d'identité : expliquée honnêtement, faite après l'inscription */}
                <div className="p-4 rounded-2xl bg-primary/5 border border-primary/20 flex gap-3 items-start">
                  <ShieldCheck className="w-5 h-5 text-primary shrink-0 mt-0.5" />
                  <div className="text-xs text-foreground/90 leading-relaxed space-y-1.5">
                    <p>
                      <strong className="text-primary font-bold">Votre empreinte SavoirIA, après l'inscription :</strong> une fois votre compte validé,
                      vous enregistrerez votre voix (quelques phrases à lire) et une photo de votre visage, avec votre accord.
                    </p>
                    <p>
                      Pour rendre un travail ou passer un examen, vous lirez à voix haute quelques chiffres affichés à l'écran : cela permet de
                      vérifier que c'est bien vous. En cas de doute, c'est toujours un formateur qui examine, jamais une machine seule qui décide.
                    </p>
                  </div>
                </div>

                {/* Charte d'Intégrité Académique & Engagement Anti-Plagiat */}
                <div className="p-5 rounded-2xl border border-border/80 bg-card space-y-3 shadow-sm">
                  <div className="flex items-center gap-2">
                    <Shield className="w-4 h-4 text-primary" />
                    <h3 className="text-xs font-bold text-foreground uppercase tracking-wider">
                      Charte d'intégrité académique (inspirée de la politique d'honnêteté académique de CS50)
                    </h3>
                  </div>

                  <div className="p-3.5 rounded-xl bg-muted/40 border border-border/60 text-xs text-muted-foreground space-y-2 leading-relaxed">
                    <p>
                      <strong className="text-foreground">1. Travaux Originaux :</strong> Tout travail remis sur SavoirIA doit être réalisé personnellement par l'étudiant.
                    </p>
                    <p>
                      <strong className="text-foreground">2. Règle Anti-Plagiat :</strong> L'emprunt ou la copie de code tiers disponible en ligne ou produit par autrui est formellement interdit et sanctionné par l'exclusion.
                    </p>
                    <p>
                      <strong className="text-foreground">3. Utilisation Responsable de l'IA :</strong> Le tuteur Socrate IA est votre mentor socratique : il guide votre raisonnement sans générer de solutions prêtes à l'emploi.
                    </p>
                  </div>

                  <label className="flex items-start gap-3 p-3 rounded-xl border border-border hover:bg-muted/40 transition cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formData.academicHonorCodeAccepted}
                      onChange={(e) => updateField('academicHonorCodeAccepted', e.target.checked)}
                      className="mt-0.5 w-4 h-4 rounded text-primary focus:ring-primary border-border"
                    />
                    <span className="text-xs text-foreground font-semibold leading-snug">
                      Je souscris solennellement à la Charte d'Intégrité Académique et m'engage à respecter les normes strictes de non-plagiat pour l'obtention de mon certificat.
                    </span>
                  </label>
                  {fieldErrors.academicHonorCodeAccepted && (
                    <p className="text-xs text-rose-500 font-bold">{fieldErrors.academicHonorCodeAccepted}</p>
                  )}
                </div>
              </motion.div>
            )}

            {/* ========================================================
                ÉTAPE 3 : SCOLARITÉ & MODES DE PAIEMENT
                ======================================================== */}
            {currentStep === 3 && (
              <motion.div
                key="step3"
                initial={{ opacity: 0, x: 20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -20 }}
                transition={{ duration: 0.25 }}
                className="space-y-6"
              >
                <div className="border-b border-border/70 pb-4">
                  <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-primary/10 text-primary uppercase tracking-wider">
                    Étape 3 sur 4
                  </span>
                  <h2 className="text-xl sm:text-2xl font-extrabold text-foreground mt-2 tracking-tight">
                    Statut Académique & Financement
                  </h2>
                  <p className="text-xs sm:text-sm text-muted-foreground mt-1">
                    Choisissez votre modalité de scolarité : admission autonome ou bourse conventionnée universitaire.
                  </p>
                </div>

                {/* Choix de la formation */}
                <div className="space-y-2">
                  <h3 className="text-xs font-bold text-foreground uppercase tracking-wider">Votre formation</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3" role="radiogroup" aria-label="Formation choisie">
                    {FORMATIONS_OUVERTES.map((f) => {
                      const choisie = f.id === formation.id;
                      return (
                        <button
                          key={f.id}
                          type="button"
                          role="radio"
                          aria-checked={choisie}
                          onClick={() => choisirFormation(f.id)}
                          className={`p-4 rounded-2xl border-2 text-left transition-all ${choisie ? 'border-primary bg-primary/5 shadow-md shadow-primary/10' : 'border-border/80 hover:border-primary/40 bg-card'}`}
                        >
                          <span className="flex items-start justify-between gap-2">
                            <span className="font-bold text-sm text-foreground">{f.titre}</span>
                            <span className="text-sm font-black text-foreground whitespace-nowrap">{libellePrix(f.prixUsd)}</span>
                          </span>
                          <span className="block text-xs text-muted-foreground mt-1">Prépare au certificat {f.certificat} · {f.note}</span>
                        </button>
                      );
                    })}
                  </div>
                  <p className="text-[11px] text-muted-foreground">Vous pourrez demander une autre formation plus tard, depuis votre espace.</p>
                </div>

                {/* Sélecteur de typologie d'étudiant */}
                <div className={`grid grid-cols-1 ${convention ? 'sm:grid-cols-2' : ''} gap-4`}>
                  {/* Option 1 : Candidat Libre (500 USD) */}
                  <div
                    onClick={() => updateField('studentType', 'LIBRE')}
                    className={`p-5 rounded-2xl border-2 transition-all cursor-pointer flex flex-col justify-between ${
                      formData.studentType === 'LIBRE'
                        ? 'border-primary bg-primary/5 shadow-md shadow-primary/10'
                        : 'border-border/80 hover:border-primary/40 bg-card'
                    }`}
                  >
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20">
                          Autonome
                        </span>
                        <span className="text-lg font-black text-foreground">{prixLibre}</span>
                      </div>
                      <h3 className="font-bold text-sm text-foreground">Candidat Libre</h3>
                      <p className="text-xs text-muted-foreground leading-relaxed">
                        {formation.id === 'cs50x'
                          ? "Accès permanent aux 11 modules CS50, tuteur Socrate IA illimité, correction de devoirs et accompagnement jusqu'au certificat CS50x (délivré gratuitement par CS50)."
                          : `Accès à la formation « ${formation.titre} » (${formation.note}) et accompagnement vers le certificat ${formation.certificat}.`}
                      </p>
                    </div>

                    <div className="mt-4 pt-3 border-t border-border/60 flex items-center justify-between text-xs font-semibold text-primary">
                      <span>Règlement direct</span>
                      <span className="w-5 h-5 rounded-full border border-primary flex items-center justify-center">
                        {formData.studentType === 'LIBRE' && <span className="w-2.5 h-2.5 rounded-full bg-primary" />}
                      </span>
                    </div>
                  </div>

                  {/* Option 2 : Étudiant Universitaire Partenaire (0 USD) — seulement pour la formation couverte par les conventions */}
                  {convention && <div
                    onClick={() => updateField('studentType', 'UNIVERSITAIRE')}
                    className={`p-5 rounded-2xl border-2 transition-all cursor-pointer flex flex-col justify-between ${
                      formData.studentType === 'UNIVERSITAIRE'
                        ? 'border-emerald-500 bg-emerald-500/5 shadow-md shadow-emerald-500/10'
                        : 'border-border/80 hover:border-emerald-500/40 bg-card'
                    }`}
                  >
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                          Bourse Universitaire
                        </span>
                        <span className="text-lg font-black text-emerald-600 dark:text-emerald-400">0 USD</span>
                      </div>
                      <h3 className="font-bold text-sm text-foreground">Étudiant Conventionné</h3>
                      <p className="text-xs text-muted-foreground leading-relaxed">
                        Prise en charge intégrale à 100 % dans le cadre des accords de partenariat avec les universités africaines.
                      </p>
                    </div>

                    <div className="mt-4 pt-3 border-t border-border/60 flex items-center justify-between text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                      <span>Convention Partenaire</span>
                      <span className="w-5 h-5 rounded-full border border-emerald-500 flex items-center justify-center">
                        {formData.studentType === 'UNIVERSITAIRE' && <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />}
                      </span>
                    </div>
                  </div>}
                </div>

                {/* Détails pour Étudiant Universitaire */}
                {formData.studentType === 'UNIVERSITAIRE' && (
                  <motion.div
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="p-5 rounded-2xl bg-emerald-500/5 border border-emerald-500/20 space-y-4"
                  >
                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-foreground flex items-center gap-1.5">
                        <Building2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                        Université Partenaire Conventionnée <span className="text-rose-500">*</span>
                      </label>
                      <select
                        value={formData.university}
                        onChange={(e) => updateField('university', e.target.value)}
                        className="w-full px-4 py-3 rounded-xl bg-background border border-border text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      >
                        {partnerOptions.map((u) => (
                          <option key={u} value={u}>{u}</option>
                        ))}
                      </select>
                    </div>

                    {formData.university === 'Autre université (saisie libre)' && (
                      <div className="space-y-1.5">
                        <label className="text-xs font-bold text-foreground">
                          Nom de votre université / institut <span className="text-rose-500">*</span>
                        </label>
                        <input
                          type="text"
                          value={formData.customUniversity}
                          onChange={(e) => updateField('customUniversity', e.target.value)}
                          placeholder="Ex: Université de Kisangani (UNIKIS)"
                          className="w-full px-4 py-3 rounded-xl bg-background border border-border text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-emerald-500"
                        />
                      </div>
                    )}

                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-foreground">
                        Code de convention fourni par votre université <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="text"
                        value={formData.partnerCode}
                        onChange={(e) => updateField('partnerCode', e.target.value)}
                        placeholder="Ex : UOM-CS50X-S1-2027-7Q4K9X"
                        autoComplete="off"
                        className="w-full px-4 py-3 rounded-xl bg-background border border-border text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-foreground">
                        Matricule ou Faculté étudiante (optionnel)
                      </label>
                      <input
                        type="text"
                        value={formData.studentMatricule}
                        onChange={(e) => updateField('studentMatricule', e.target.value)}
                        placeholder="Ex: FSI-2026-089"
                        className="w-full px-4 py-3 rounded-xl bg-background border border-border text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      />
                    </div>
                  </motion.div>
                )}

                {/* Détails pour Candidat Libre (Modes de Paiement) */}
                {formData.studentType === 'LIBRE' && (
                  <motion.div
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="p-5 rounded-2xl bg-card border border-border/80 space-y-4 shadow-sm"
                  >
                    <h3 className="text-xs font-bold text-foreground uppercase tracking-wider flex items-center gap-2">
                      <CreditCard className="w-4 h-4 text-primary" /> Règlement des frais ({prixLibre})
                    </h3>
                    <p className="text-sm text-muted-foreground leading-relaxed">
                      Aucun paiement n'est demandé maintenant. Après votre inscription, l'administration vous contacte pour le règlement ; votre accès aux cours est ouvert une fois le paiement confirmé.
                    </p>
                  </motion.div>
                )}
              </motion.div>
            )}

            {/* ========================================================
                ÉTAPE 4 : SÉCURITÉ DU COMPTE & VALIDATION FINALE
                ======================================================== */}
            {currentStep === 4 && (
              <motion.div
                key="step4"
                initial={{ opacity: 0, x: 20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -20 }}
                transition={{ duration: 0.25 }}
                className="space-y-6"
              >
                <div className="border-b border-border/70 pb-4">
                  <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-primary/10 text-primary uppercase tracking-wider">
                    Étape 4 sur 4
                  </span>
                  <h2 className="text-xl sm:text-2xl font-extrabold text-foreground mt-2 tracking-tight">
                    Identifiants & Validation du Dossier
                  </h2>
                  <p className="text-xs sm:text-sm text-muted-foreground mt-1">
                    Définissez vos accès sécurisés et confirmez votre dossier d'admission.
                  </p>
                </div>

                {/* Synthèse du Dossier Étudiant */}
                <div className="p-4 rounded-2xl bg-muted/40 border border-border/80 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <div className="w-12 h-12 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                      <User className="w-6 h-6" />
                    </div>
                    <div>
                      <p className="text-sm font-extrabold text-foreground">
                        {formData.firstName} {formData.lastName}
                      </p>
                      <p className="text-xs font-mono font-bold text-primary">
                        Dossier : {formData.dossierNumber}
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        {formation.titre} · {formData.studentType === 'UNIVERSITAIRE'
                          ? `Partenariat : ${formData.university}`
                          : `Candidat Libre (${prixLibre})`}
                      </p>
                    </div>
                  </div>
                  <span className="text-[10px] font-bold px-2.5 py-1 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 whitespace-nowrap">
                    Dossier Complet
                  </span>
                </div>

                {/* Email */}
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground">
                    Adresse email officielle <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="email"
                    value={formData.email}
                    onChange={(e) => updateField('email', e.target.value)}
                    placeholder="etudiant@domaine.com"
                    className={`w-full px-4 py-3 rounded-xl bg-background border text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary ${
                      fieldErrors.email ? 'border-rose-500 bg-rose-500/5 ring-1 ring-rose-500' : 'border-border'
                    }`}
                  />
                  {fieldErrors.email && <p className="text-[11px] text-rose-500 font-semibold">{fieldErrors.email}</p>}
                </div>

                {/* Mot de passe & Indicateur de force */}
                <div className="space-y-2">
                  <label className="text-xs font-bold text-foreground">
                    Mot de passe <span className="text-rose-500">*</span>
                  </label>
                  <PasswordInput
                    value={formData.password}
                    onChange={(e) => updateField('password', e.target.value)}
                    placeholder="Minimum 10 caractères"
                    className={`w-full px-4 py-3 rounded-xl bg-background border text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary ${
                      fieldErrors.password ? 'border-rose-500 bg-rose-500/5 ring-1 ring-rose-500' : 'border-border'
                    }`}
                  />
                  {fieldErrors.password && <p className="text-[11px] text-rose-500 font-semibold">{fieldErrors.password}</p>}

                  {formData.password && (
                    <div className="space-y-1 pt-1">
                      <div className="flex justify-between text-[10px] font-bold text-muted-foreground">
                        <span>Sécurité du mot de passe</span>
                        <span>{passwordScore <= 25 ? 'Faible' : passwordScore <= 50 ? 'Moyen' : passwordScore <= 75 ? 'Bon' : 'Excellent'}</span>
                      </div>
                      <div className="w-full bg-muted rounded-full h-1.5 overflow-hidden">
                        <div
                          className={`h-full transition-all duration-300 ${
                            passwordScore <= 25
                              ? 'bg-rose-500 w-1/4'
                              : passwordScore <= 50
                              ? 'bg-amber-500 w-2/4'
                              : passwordScore <= 75
                              ? 'bg-blue-500 w-3/4'
                              : 'bg-emerald-500 w-full'
                          }`}
                        />
                      </div>
                    </div>
                  )}
                </div>

                {/* Confirmation Mot de passe */}
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground">
                    Confirmer le mot de passe <span className="text-rose-500">*</span>
                  </label>
                  <PasswordInput
                    value={formData.confirmPassword}
                    onChange={(e) => updateField('confirmPassword', e.target.value)}
                    placeholder="Répétez le mot de passe"
                    className={`w-full px-4 py-3 rounded-xl bg-background border text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary ${
                      formData.confirmPassword && formData.password !== formData.confirmPassword
                        ? 'border-rose-500 bg-rose-500/5'
                        : formData.confirmPassword && formData.password === formData.confirmPassword
                        ? 'border-emerald-500 bg-emerald-500/5'
                        : 'border-border'
                    }`}
                  />
                  {formData.confirmPassword && (
                    <p className={`text-[11px] font-semibold flex items-center gap-1 ${
                      formData.password === formData.confirmPassword ? 'text-emerald-500' : 'text-rose-500'
                    }`}>
                      {formData.password === formData.confirmPassword
                        ? '✓ Mots de passe identiques'
                        : '✗ Les mots de passe ne correspondent pas'}
                    </p>
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Boutons de navigation et de soumission */}
          <div className="pt-4 border-t border-border/70 flex items-center justify-between gap-3">
            {currentStep > 1 ? (
              <button
                type="button"
                onClick={handlePrevStep}
                className="px-5 py-3 rounded-2xl bg-muted hover:bg-muted/80 text-foreground font-bold text-xs transition shadow-sm border border-border/80 flex items-center gap-1.5"
              >
                <ArrowLeft className="w-3.5 h-3.5" /> Précédent
              </button>
            ) : (
              <div />
            )}

            {currentStep === 4 && (
              <label className="flex items-start gap-2 text-xs text-muted-foreground sm:max-w-xs">
                <input type="checkbox" checked={acceptTerms} onChange={(e) => setAcceptTerms(e.target.checked)} className="mt-0.5 h-4 w-4 accent-blue-600" required />
                <span>J'accepte les <a href="/conditions" target="_blank" className="font-semibold text-blue-700 dark:text-blue-300 underline">Conditions d'utilisation</a> et la <a href="/confidentialite" target="_blank" className="font-semibold text-blue-700 dark:text-blue-300 underline">Politique de confidentialité</a>.</span>
              </label>
            )}
            {currentStep < 4 ? (
              <button
                type="button"
                onClick={handleNextStep}
                className="px-6 py-3 rounded-2xl bg-primary hover:bg-primary/90 text-primary-foreground font-bold text-xs transition-all shadow-md shadow-primary/25 flex items-center gap-2"
              >
                Continuer <ArrowRight className="w-3.5 h-3.5" />
              </button>
            ) : (
              <button
                type="submit"
                disabled={loading}
                className="px-7 py-3.5 rounded-2xl bg-primary hover:bg-primary/90 text-primary-foreground font-bold text-sm transition-all shadow-xl shadow-primary/25 disabled:opacity-50 flex items-center gap-2"
              >
                {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                {loading ? "Envoi de votre dossier..." : "Envoyer mon dossier d'inscription"}
              </button>
            )}
          </div>
        </form>

        {/* Connexion alternative & Lien compte existant */}
        <div className="mt-8 text-center space-y-4">
          {providersStatus.hasGoogleOAuth && (<div className="flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={handleGoogleClick}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-card hover:bg-muted text-foreground text-xs font-semibold border border-border transition shadow-sm"
            >
              <svg className="w-3.5 h-3.5" viewBox="0 0 24 24">
                <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 01-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z" fill="#4285F4"/>
                <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/>
                <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05"/>
                <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/>
              </svg>
              Continuer avec Google
            </button>
          </div>)}

          <p className="text-xs text-muted-foreground">
            Vous disposez déjà d'un compte ou d'un dossier étudiant ?{' '}
            <Link href="/auth/login" className="text-primary font-bold hover:underline">
              Se connecter
            </Link>
          </p>
        </div>
      </main>

      {/* Modale Google Auth */}
      <GoogleAuthModal
        isOpen={isGoogleModalOpen}
        onClose={() => setIsGoogleModalOpen(false)}
        defaultEmail={formData.email || 'gmuntusip@gmail.com'}
      />
    </div>
  );
}
