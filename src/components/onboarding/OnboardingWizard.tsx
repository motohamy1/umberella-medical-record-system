'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { AppFrame } from '@/components/primitives/AppFrame';
import { NotchHeader } from '@/components/primitives/NotchHeader';
import { PillTabs } from '@/components/primitives/PillTabs';
import { ModuleCard } from '@/components/cards/ModuleCard';
import { LoadingSkeleton } from '@/components/state/LoadingSkeleton';
import { getDictionary, type Locale } from '@/i18n';
import { applyDocumentLocale, getClientLocale, setClientLocale } from '@/i18n/client';
import type { SpecialtyOption } from '@/modules/config/repository';
import type { BookingMode, BotAutonomyLevel, ClinicOrgType } from '@/modules/config/schemas';
import {
  loadOnboardingAction,
  preloadSpecialtyDraftAction,
  publishOnboardingAction,
  sendOnboardingChatAction,
  updateOnboardingDraftAction,
} from '@/modules/onboarding/actions';
import type { OnboardingSessionRecord } from '@/modules/onboarding/repository';
import {
  generateWeekPreview,
  listMissingProfileItems,
  type ClinicOperatingProfile,
  type OnboardingMode,
  type OnboardingStep,
} from '@/modules/onboarding/schemas';
import {
  Bot,
  Check,
  CheckCircle2,
  ListChecks,
  MessageSquare,
  Rocket,
  Send,
  Sparkles,
  Trash2,
} from 'lucide-react';

const STEPS: OnboardingStep[] = [
  'specialty',
  'shape',
  'branches',
  'providers',
  'hours',
  'visit_types',
  'rules',
  'review',
];

const WEEKDAYS_AR = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const WEEKDAYS_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function OnboardingWizard() {
  const [locale, setLocale] = useState<Locale>('ar');
  const [session, setSession] = useState<OnboardingSessionRecord | null>(null);
  const [specialties, setSpecialties] = useState<SpecialtyOption[]>([]);
  const [mode, setMode] = useState<OnboardingMode>('guided');
  const [step, setStep] = useState<OnboardingStep>('specialty');
  const [draft, setDraft] = useState<ClinicOperatingProfile | null>(null);
  const [chatInput, setChatInput] = useState('');
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [publishedOrgId, setPublishedOrgId] = useState<string | null>(null);

  // Quick-add sub-forms
  const [newBranch, setNewBranch] = useState({ nameAr: '', nameEn: '', area: '', phone: '' });
  const [newProvider, setNewProvider] = useState({ displayNameAr: '', displayNameEn: '' });
  const [newHour, setNewHour] = useState({
    weekday: 6,
    startTime: '18:00',
    endTime: '22:00',
    bookingMode: 'slots' as BookingMode,
    capacity: 20,
  });
  const [newVt, setNewVt] = useState({ nameAr: '', nameEn: '', durationMin: 15, priceEgp: 400 });

  const dict = getDictionary(locale);
  const t = dict.onboarding;
  const s = dict.settings;
  const isAr = locale === 'ar';
  const weekdays = isAr ? WEEKDAYS_AR : WEEKDAYS_EN;

  useEffect(() => {
    const saved = getClientLocale();
    setLocale(saved);
    applyDocumentLocale(saved);
  }, []);

  useEffect(() => {
    let cancelled = false;
    loadOnboardingAction().then((res) => {
      if (cancelled) return;
      if (res.success && res.data) {
        setSession(res.data.session);
        setDraft(res.data.session.draftProfile);
        setMode(res.data.session.mode);
        setStep(res.data.session.step);
        setSpecialties(res.data.specialties);
      } else {
        setError(res.error || 'Failed to load onboarding');
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const persistDraft = async (
    nextProfile: ClinicOperatingProfile,
    nextStep: OnboardingStep = step,
    nextMode: OnboardingMode = mode
  ) => {
    setDraft(nextProfile);
    if (!session) return;
    const res = await updateOnboardingDraftAction({
      sessionId: session.id,
      draftProfile: nextProfile,
      step: nextStep,
      mode: nextMode,
    });
    if (res.success && res.data) {
      setSession(res.data);
      setError(null);
    } else if (res.error) {
      setError(res.error);
    }
  };

  const handleSelectSpecialty = async (key: string) => {
    if (!session) return;
    setIsBusy(true);
    const res = await preloadSpecialtyDraftAction({ sessionId: session.id, specialtyKey: key });
    setIsBusy(false);
    if (res.success && res.data) {
      setSession(res.data);
      setDraft(res.data.draftProfile);
      setError(null);
    } else {
      setError(res.error || 'Failed to load template');
    }
  };

  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session || !chatInput.trim() || isBusy) return;
    setIsBusy(true);
    setError(null);
    const msg = chatInput.trim();
    setChatInput('');
    const res = await sendOnboardingChatAction({
      sessionId: session.id,
      message: msg,
      locale,
    });
    setIsBusy(false);
    if (res.success && res.data) {
      setSession(res.data.session);
      setDraft(res.data.session.draftProfile);
    } else {
      setError(res.error || 'Chat extraction failed');
    }
  };

  const handlePublish = async (isSandbox: boolean) => {
    if (!session || !draft || isBusy) return;
    setIsBusy(true);
    setError(null);
    await persistDraft(draft, 'review', mode);
    const res = await publishOnboardingAction({ sessionId: session.id, isSandbox });
    setIsBusy(false);
    if (res.success && res.data) {
      setSession(res.data.session);
      setPublishedOrgId(res.data.orgId);
    } else {
      setError(res.error || 'Failed to publish clinic');
    }
  };

  const weekPreview = useMemo(
    () => (draft ? generateWeekPreview(draft, locale) : []),
    [draft, locale]
  );

  const missingItems = useMemo(
    () => (draft ? listMissingProfileItems(draft, locale) : []),
    [draft, locale]
  );

  const toggleLocale = () => {
    const next: Locale = isAr ? 'en' : 'ar';
    setLocale(next);
    setClientLocale(next);
  };

  const stepTabs = [
    { id: 'specialty', label: t.stepSpecialty },
    { id: 'shape', label: t.stepShape },
    { id: 'branches', label: t.stepBranches },
    { id: 'providers', label: t.stepProviders },
    { id: 'hours', label: t.stepHours },
    { id: 'visit_types', label: t.stepVisitTypes },
    { id: 'rules', label: t.stepRules },
    { id: 'review', label: t.stepReview },
  ];

  const input =
    'w-full px-3.5 py-2 rounded-[var(--radius-pill)] bg-[var(--color-surface)] border border-[var(--color-border-hairline)] text-xs text-[var(--color-ink)]';

  return (
    <div dir={isAr ? 'rtl' : 'ltr'} className="w-full min-h-[100dvh] flex flex-col">
      <AppFrame>
        <NotchHeader
          title={t.pageTitle}
          controls={
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={toggleLocale}
                className="px-3 py-1.5 rounded-[var(--radius-pill)] bg-[var(--color-surface)] text-xs font-bold text-[var(--color-ink)] cursor-pointer"
              >
                {isAr ? 'EN' : 'عربي'}
              </button>
              <Link
                href="/clinic"
                className="px-3.5 py-1.5 rounded-[var(--radius-pill)] bg-[var(--color-primary)] text-[var(--color-on-primary)] text-xs font-bold"
              >
                {t.backToClinic}
              </Link>
            </div>
          }
        />

        <main className="flex-1 p-4 sm:p-6 space-y-5 overflow-y-auto">
          {/* Mode Switcher: Guided vs Conversational (same underlying draft profile) */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex p-1 rounded-[var(--radius-pill)] bg-[var(--color-surface)] border border-[var(--color-border-hairline)]">
              <button
                type="button"
                onClick={() => setMode('guided')}
                className={`px-3.5 py-1.5 rounded-[var(--radius-pill)] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${
                  mode === 'guided'
                    ? 'bg-[var(--color-white)] text-[var(--color-ink)] shadow-xs'
                    : 'text-[var(--color-ink-muted)]'
                }`}
              >
                <ListChecks className="w-3.5 h-3.5" />
                {t.modeGuided}
              </button>
              <button
                type="button"
                onClick={() => setMode('conversational')}
                className={`px-3.5 py-1.5 rounded-[var(--radius-pill)] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${
                  mode === 'conversational'
                    ? 'bg-[var(--color-white)] text-[var(--color-ink)] shadow-xs'
                    : 'text-[var(--color-ink-muted)]'
                }`}
              >
                <MessageSquare className="w-3.5 h-3.5" />
                {t.modeChat}
              </button>
            </div>

            {mode === 'guided' && (
              <PillTabs
                tabs={stepTabs}
                activeTab={step}
                onChange={(id) => setStep(id as OnboardingStep)}
              />
            )}
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-[var(--color-status-critical-soft)] text-[var(--color-status-critical-ink)] text-xs font-semibold">
              {error}
            </div>
          )}

          {publishedOrgId ? (
            <ModuleCard title={t.publishedTitle}>
              <div className="space-y-4 mt-3">
                <div className="flex items-center gap-2 text-sm font-bold text-[var(--color-status-success-ink)]">
                  <CheckCircle2 className="w-5 h-5" />
                  <span>{draft?.orgName}</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Link
                    href="/clinic/board"
                    className="px-4 py-2 rounded-[var(--radius-pill)] bg-[var(--color-primary)] text-[var(--color-on-primary)] text-xs font-bold"
                  >
                    {t.openBoardBtn}
                  </Link>
                  <Link
                    href="/clinic/inbox"
                    className="px-4 py-2 rounded-[var(--radius-pill)] bg-[var(--color-surface)] border border-[var(--color-border-hairline)] text-xs font-bold text-[var(--color-ink)]"
                  >
                    {dict.inbox.pageTitle}
                  </Link>
                  <Link
                    href="/clinic/settings"
                    className="px-4 py-2 rounded-[var(--radius-pill)] bg-[var(--color-surface)] border border-[var(--color-border-hairline)] text-xs font-bold text-[var(--color-ink)]"
                  >
                    {t.openSettingsBtn}
                  </Link>
                </div>
              </div>
            </ModuleCard>
          ) : !draft || !session ? (
            <LoadingSkeleton />
          ) : mode === 'conversational' ? (
            /* CONVERSATIONAL ONBOARDING MODE */
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              <div className="lg:col-span-2">
                <ModuleCard title={t.chatTitle}>
                  <div className="space-y-3 mt-3">
                    <div className="p-3 rounded-xl bg-[var(--color-primary-soft)] text-[var(--color-primary-ink)] text-xs flex items-start gap-2">
                      <Bot className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{t.chatWelcome}</span>
                    </div>

                    <div className="space-y-2 max-h-72 overflow-y-auto">
                      {session.transcript.map((turn) => (
                        <div
                          key={turn.id}
                          className={`p-3 rounded-xl text-xs ${
                            turn.role === 'user'
                              ? 'bg-[var(--color-ink)] text-[var(--color-white)] ms-8'
                              : 'bg-[var(--color-surface)] text-[var(--color-ink)] me-8 border border-[var(--color-border-hairline)]'
                          }`}
                        >
                          {turn.text}
                        </div>
                      ))}
                    </div>

                    <form onSubmit={handleSendChat} className="space-y-2">
                      <textarea
                        rows={3}
                        value={chatInput}
                        onChange={(e) => setChatInput(e.target.value)}
                        placeholder={t.chatPlaceholder}
                        className="w-full p-3 rounded-2xl bg-[var(--color-surface)] border border-[var(--color-border-hairline)] text-xs text-[var(--color-ink)]"
                      />
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <button
                          type="submit"
                          disabled={isBusy || !chatInput.trim()}
                          className="px-4 py-2 rounded-[var(--radius-pill)] bg-[var(--color-primary)] text-[var(--color-on-primary)] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          <Send className="w-3.5 h-3.5" />
                          {t.chatSend}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setMode('guided');
                            setStep('review');
                          }}
                          className="px-4 py-2 rounded-[var(--radius-pill)] bg-[var(--color-ink)] text-[var(--color-white)] text-xs font-bold cursor-pointer"
                        >
                          {t.stepReview} →
                        </button>
                      </div>
                    </form>
                  </div>
                </ModuleCard>
              </div>

              <ModuleCard title={t.reviewTitle}>
                <div className="space-y-2 mt-3 text-xs">
                  <div>
                    <span className="text-[var(--color-ink-muted)]">{s.orgName}: </span>
                    <span className="font-bold">{draft.orgName || '—'}</span>
                  </div>
                  <div>
                    <span className="text-[var(--color-ink-muted)]">{s.tabBranches}: </span>
                    <span className="font-bold">{draft.branches.length}</span>
                  </div>
                  <div>
                    <span className="text-[var(--color-ink-muted)]">{s.tabProviders}: </span>
                    <span className="font-bold">{draft.providers.length}</span>
                  </div>
                  <div>
                    <span className="text-[var(--color-ink-muted)]">{s.tabHours}: </span>
                    <span className="font-bold">{draft.workingHours.length}</span>
                  </div>
                  <div>
                    <span className="text-[var(--color-ink-muted)]">{s.tabVisitTypes}: </span>
                    <span className="font-bold">{draft.visitTypes.length}</span>
                  </div>
                </div>
              </ModuleCard>
            </div>
          ) : (
            /* GUIDED STEPS MODE */
            <div className="space-y-4">
              {step === 'specialty' && (
                <ModuleCard title={t.stepSpecialty}>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 mt-3">
                    {specialties.map((sp) => {
                      const active = draft.specialtyKey === sp.key;
                      return (
                        <button
                          key={sp.id}
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleSelectSpecialty(sp.key)}
                          className={`p-4 rounded-2xl border text-start cursor-pointer transition-all ${
                            active
                              ? 'bg-[var(--color-accent)] border-[var(--color-primary)] font-bold'
                              : 'bg-[var(--color-surface)] border-[var(--color-border-hairline)] hover:bg-[var(--color-white)]'
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-sm font-bold text-[var(--color-ink)]">
                              {isAr ? sp.nameAr : sp.nameEn}
                            </span>
                            {active && <Check className="w-4 h-4 text-[var(--color-primary-ink)]" />}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </ModuleCard>
              )}

              {step === 'shape' && (
                <ModuleCard title={t.stepShape}>
                  <div className="space-y-3 mt-3 max-w-lg">
                    <input
                      placeholder={s.orgName}
                      value={draft.orgName}
                      onChange={(e) => setDraft({ ...draft, orgName: e.target.value })}
                      className={input}
                    />
                    <select
                      value={draft.orgType}
                      onChange={(e) => setDraft({ ...draft, orgType: e.target.value as ClinicOrgType })}
                      className={input}
                    >
                      <option value="solo">{s.typeSolo}</option>
                      <option value="multi_branch">{s.typeMultiBranch}</option>
                      <option value="center">{s.typeCenter}</option>
                    </select>
                  </div>
                </ModuleCard>
              )}

              {step === 'branches' && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <ModuleCard title={t.stepBranches}>
                    <div className="space-y-2 mt-3">
                      {draft.branches.map((b) => (
                        <div
                          key={b.tempId}
                          className="p-3 rounded-xl bg-[var(--color-surface)] flex items-center justify-between text-xs"
                        >
                          <span className="font-bold">{isAr ? b.nameAr : b.nameEn} {b.area ? `· ${b.area}` : ''}</span>
                          <button
                            type="button"
                            onClick={() =>
                              persistDraft({
                                ...draft,
                                branches: draft.branches.filter((x) => x.tempId !== b.tempId),
                              })
                            }
                            className="text-[var(--color-status-critical-ink)] cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </ModuleCard>
                  <ModuleCard title={s.addBranchTitle}>
                    <div className="space-y-2 mt-3">
                      <input
                        placeholder={s.branchNameAr}
                        value={newBranch.nameAr}
                        onChange={(e) => setNewBranch({ ...newBranch, nameAr: e.target.value })}
                        className={input}
                      />
                      <input
                        placeholder={s.branchNameEn}
                        value={newBranch.nameEn}
                        onChange={(e) => setNewBranch({ ...newBranch, nameEn: e.target.value })}
                        className={input}
                      />
                      <input
                        placeholder={s.branchArea}
                        value={newBranch.area}
                        onChange={(e) => setNewBranch({ ...newBranch, area: e.target.value })}
                        className={input}
                      />
                      <button
                        type="button"
                        onClick={() => {
                          if (!newBranch.nameAr.trim() && !newBranch.nameEn.trim()) return;
                          const next = {
                            ...draft,
                            branches: [
                              ...draft.branches,
                              {
                                tempId: `br-${Date.now()}`,
                                nameAr: newBranch.nameAr || newBranch.nameEn,
                                nameEn: newBranch.nameEn || newBranch.nameAr,
                                area: newBranch.area,
                                address: '',
                                phone: newBranch.phone,
                              },
                            ],
                          };
                          setNewBranch({ nameAr: '', nameEn: '', area: '', phone: '' });
                          persistDraft(next);
                        }}
                        className="px-4 py-2 rounded-[var(--radius-pill)] bg-[var(--color-primary)] text-[var(--color-on-primary)] text-xs font-bold cursor-pointer"
                      >
                        {s.addBtn}
                      </button>
                    </div>
                  </ModuleCard>
                </div>
              )}

              {step === 'providers' && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <ModuleCard title={t.stepProviders}>
                    <div className="space-y-2 mt-3">
                      {draft.providers.map((p) => (
                        <div
                          key={p.tempId}
                          className="p-3 rounded-xl bg-[var(--color-surface)] flex items-center justify-between text-xs"
                        >
                          <span className="font-bold">{isAr ? p.displayNameAr : p.displayNameEn}</span>
                          <button
                            type="button"
                            onClick={() =>
                              persistDraft({
                                ...draft,
                                providers: draft.providers.filter((x) => x.tempId !== p.tempId),
                              })
                            }
                            className="text-[var(--color-status-critical-ink)] cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </ModuleCard>
                  <ModuleCard title={s.addProviderTitle}>
                    <div className="space-y-2 mt-3">
                      <input
                        placeholder={s.providerNameAr}
                        value={newProvider.displayNameAr}
                        onChange={(e) => setNewProvider({ ...newProvider, displayNameAr: e.target.value })}
                        className={input}
                      />
                      <input
                        placeholder={s.providerNameEn}
                        value={newProvider.displayNameEn}
                        onChange={(e) => setNewProvider({ ...newProvider, displayNameEn: e.target.value })}
                        className={input}
                      />
                      <button
                        type="button"
                        onClick={() => {
                          if (!newProvider.displayNameAr.trim() && !newProvider.displayNameEn.trim()) return;
                          const next = {
                            ...draft,
                            providers: [
                              ...draft.providers,
                              {
                                tempId: `prv-${Date.now()}`,
                                displayNameAr: newProvider.displayNameAr || newProvider.displayNameEn,
                                displayNameEn: newProvider.displayNameEn || newProvider.displayNameAr,
                                branchTempIds: draft.branches.map((b) => b.tempId),
                              },
                            ],
                          };
                          setNewProvider({ displayNameAr: '', displayNameEn: '' });
                          persistDraft(next);
                        }}
                        className="px-4 py-2 rounded-[var(--radius-pill)] bg-[var(--color-primary)] text-[var(--color-on-primary)] text-xs font-bold cursor-pointer"
                      >
                        {s.addBtn}
                      </button>
                    </div>
                  </ModuleCard>
                </div>
              )}

              {step === 'hours' && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <ModuleCard title={t.stepHours}>
                    <div className="space-y-2 mt-3">
                      {draft.workingHours.map((w) => (
                        <div
                          key={w.tempId}
                          className="p-3 rounded-xl bg-[var(--color-surface)] flex items-center justify-between text-xs"
                        >
                          <span className="font-bold">
                            {weekdays[w.weekday]} · {w.startTime}–{w.endTime} ({w.bookingMode})
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              persistDraft({
                                ...draft,
                                workingHours: draft.workingHours.filter((x) => x.tempId !== w.tempId),
                              })
                            }
                            className="text-[var(--color-status-critical-ink)] cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </ModuleCard>
                  <ModuleCard title={s.addHoursTitle}>
                    <div className="space-y-2 mt-3">
                      <div className="grid grid-cols-3 gap-2">
                        <select
                          value={newHour.weekday}
                          onChange={(e) => setNewHour({ ...newHour, weekday: Number(e.target.value) })}
                          className={input}
                        >
                          {weekdays.map((d, idx) => (
                            <option key={d} value={idx}>
                              {d}
                            </option>
                          ))}
                        </select>
                        <input
                          value={newHour.startTime}
                          onChange={(e) => setNewHour({ ...newHour, startTime: e.target.value })}
                          className={input}
                        />
                        <input
                          value={newHour.endTime}
                          onChange={(e) => setNewHour({ ...newHour, endTime: e.target.value })}
                          className={input}
                        />
                      </div>
                      <select
                        value={newHour.bookingMode}
                        onChange={(e) => setNewHour({ ...newHour, bookingMode: e.target.value as BookingMode })}
                        className={input}
                      >
                        <option value="slots">{s.modeSlots}</option>
                        <option value="queue">{s.modeQueue}</option>
                        <option value="hybrid">{s.modeHybrid}</option>
                        <option value="waves">{s.modeWaves}</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => {
                          const prv = draft.providers[0]?.tempId || 'prv-1';
                          const br = draft.branches[0]?.tempId || 'br-1';
                          persistDraft({
                            ...draft,
                            workingHours: [
                              ...draft.workingHours,
                              {
                                tempId: `wh-${Date.now()}`,
                                providerTempId: prv,
                                branchTempId: br,
                                ...newHour,
                              },
                            ],
                          });
                        }}
                        className="px-4 py-2 rounded-[var(--radius-pill)] bg-[var(--color-primary)] text-[var(--color-on-primary)] text-xs font-bold cursor-pointer"
                      >
                        {s.addBtn}
                      </button>
                    </div>
                  </ModuleCard>
                </div>
              )}

              {step === 'visit_types' && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <ModuleCard title={t.stepVisitTypes}>
                    <div className="space-y-2 mt-3">
                      {draft.visitTypes.map((v) => (
                        <div
                          key={v.tempId}
                          className="p-3 rounded-xl bg-[var(--color-surface)] flex items-center justify-between text-xs"
                        >
                          <span className="font-bold">
                            {isAr ? v.nameAr : v.nameEn} · {v.durationMin}m · {v.priceEgp} EGP
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              persistDraft({
                                ...draft,
                                visitTypes: draft.visitTypes.filter((x) => x.tempId !== v.tempId),
                              })
                            }
                            className="text-[var(--color-status-critical-ink)] cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </ModuleCard>
                  <ModuleCard title={s.addVisitTypeTitle}>
                    <div className="space-y-2 mt-3">
                      <input
                        placeholder={s.visitNameAr}
                        value={newVt.nameAr}
                        onChange={(e) => setNewVt({ ...newVt, nameAr: e.target.value })}
                        className={input}
                      />
                      <input
                        placeholder={s.visitNameEn}
                        value={newVt.nameEn}
                        onChange={(e) => setNewVt({ ...newVt, nameEn: e.target.value })}
                        className={input}
                      />
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="number"
                          value={newVt.durationMin}
                          onChange={(e) => setNewVt({ ...newVt, durationMin: Number(e.target.value) })}
                          className={input}
                        />
                        <input
                          type="number"
                          value={newVt.priceEgp}
                          onChange={(e) => setNewVt({ ...newVt, priceEgp: Number(e.target.value) })}
                          className={input}
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          if (!newVt.nameAr.trim() && !newVt.nameEn.trim()) return;
                          persistDraft({
                            ...draft,
                            visitTypes: [
                              ...draft.visitTypes,
                              {
                                tempId: `vt-${Date.now()}`,
                                nameAr: newVt.nameAr || newVt.nameEn,
                                nameEn: newVt.nameEn || newVt.nameAr,
                                durationMin: newVt.durationMin,
                                priceEgp: newVt.priceEgp,
                                color: '#00C2CB',
                                requiresPriorVisit: false,
                                bookableByBot: true,
                              },
                            ],
                          });
                          setNewVt({ nameAr: '', nameEn: '', durationMin: 15, priceEgp: 400 });
                        }}
                        className="px-4 py-2 rounded-[var(--radius-pill)] bg-[var(--color-primary)] text-[var(--color-on-primary)] text-xs font-bold cursor-pointer"
                      >
                        {s.addBtn}
                      </button>
                    </div>
                  </ModuleCard>
                </div>
              )}

              {step === 'rules' && (
                <ModuleCard title={t.stepRules}>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3 text-xs max-w-2xl">
                    <label className="space-y-1">
                      <span className="font-semibold text-[var(--color-ink-muted)]">{s.dailyCapacity}</span>
                      <input
                        type="number"
                        value={draft.bookingRules.daily_capacity}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            bookingRules: { ...draft.bookingRules, daily_capacity: Number(e.target.value) },
                          })
                        }
                        className={input}
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="font-semibold text-[var(--color-ink-muted)]">{s.followupFreeDays}</span>
                      <input
                        type="number"
                        value={draft.bookingRules.followup_free_within_days}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            bookingRules: {
                              ...draft.bookingRules,
                              followup_free_within_days: Number(e.target.value),
                            },
                          })
                        }
                        className={input}
                      />
                    </label>
                    <label className="space-y-1 sm:col-span-2">
                      <span className="font-semibold text-[var(--color-ink-muted)]">{s.autonomyLevel}</span>
                      <select
                        value={draft.automationSettings.botAutonomyLevel}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            automationSettings: {
                              ...draft.automationSettings,
                              botAutonomyLevel: Number(e.target.value) as BotAutonomyLevel,
                            },
                          })
                        }
                        className={input}
                      >
                        <option value={1}>{s.autonomy1}</option>
                        <option value={2}>{s.autonomy2}</option>
                        <option value={3}>{s.autonomy3}</option>
                      </select>
                    </label>
                  </div>
                </ModuleCard>
              )}

              {step === 'review' && (
                <div className="space-y-4">
                  <ModuleCard title={t.reviewTitle}>
                    <div className="space-y-3 mt-3 text-xs">
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        <div className="p-3 rounded-xl bg-[var(--color-surface)]">
                          <div className="text-[var(--color-ink-muted)]">{s.orgName}</div>
                          <div className="font-bold text-sm">{draft.orgName || '—'}</div>
                        </div>
                        <div className="p-3 rounded-xl bg-[var(--color-surface)]">
                          <div className="text-[var(--color-ink-muted)]">{s.tabBranches}</div>
                          <div className="font-bold text-sm">{draft.branches.length}</div>
                        </div>
                        <div className="p-3 rounded-xl bg-[var(--color-surface)]">
                          <div className="text-[var(--color-ink-muted)]">{s.tabProviders}</div>
                          <div className="font-bold text-sm">{draft.providers.length}</div>
                        </div>
                        <div className="p-3 rounded-xl bg-[var(--color-surface)]">
                          <div className="text-[var(--color-ink-muted)]">{s.tabVisitTypes}</div>
                          <div className="font-bold text-sm">{draft.visitTypes.length}</div>
                        </div>
                      </div>

                      {missingItems.length > 0 && (
                        <div className="p-3 rounded-xl bg-[var(--color-status-warning-soft)] text-[var(--color-status-warning-ink)]">
                          <span className="font-bold">{t.missingItems} </span>
                          {missingItems.join(' · ')}
                        </div>
                      )}

                      <div className="flex flex-wrap gap-2 pt-2">
                        <button
                          type="button"
                          disabled={isBusy || missingItems.length > 0}
                          onClick={() => handlePublish(false)}
                          className="px-4 py-2 rounded-[var(--radius-pill)] bg-[var(--color-primary)] text-[var(--color-on-primary)] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          <Rocket className="w-3.5 h-3.5" />
                          {t.launchLiveBtn}
                        </button>
                        <button
                          type="button"
                          disabled={isBusy || missingItems.length > 0}
                          onClick={() => handlePublish(true)}
                          className="px-4 py-2 rounded-[var(--radius-pill)] bg-[var(--color-ink)] text-[var(--color-white)] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          <Sparkles className="w-3.5 h-3.5" />
                          {t.trySandboxBtn}
                        </button>
                      </div>
                    </div>
                  </ModuleCard>

                  <ModuleCard title={t.weekPreviewTitle}>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-2 mt-3 text-xs">
                      {weekPreview.map((day) => (
                        <div
                          key={day.weekday}
                          className="p-2.5 rounded-xl bg-[var(--color-surface)] border border-[var(--color-border-hairline)] space-y-1.5"
                        >
                          <div className="font-bold text-[var(--color-ink)]">
                            {isAr ? day.labelAr : day.labelEn}
                          </div>
                          {day.sessions.length === 0 ? (
                            <div className="text-[11px] text-[var(--color-ink-muted)]">{t.noSessionsDay}</div>
                          ) : (
                            day.sessions.map((sess, i) => (
                              <div key={i} className="p-1.5 rounded-lg bg-[var(--color-white)] text-[11px]">
                                <div className="font-bold font-mono">
                                  {sess.startTime}–{sess.endTime}
                                </div>
                                <div className="text-[var(--color-ink-muted)] truncate">{sess.branchName}</div>
                                <div className="text-[10px] text-[var(--color-primary-ink)] font-semibold">
                                  {sess.bookingMode}
                                </div>
                              </div>
                            ))
                          )}
                        </div>
                      ))}
                    </div>
                  </ModuleCard>
                </div>
              )}

              {/* Step navigation footer */}
              <div className="flex items-center justify-between pt-2">
                <button
                  type="button"
                  disabled={STEPS.indexOf(step) === 0}
                  onClick={() => {
                    const prev = STEPS[STEPS.indexOf(step) - 1];
                    if (prev) {
                      setStep(prev);
                      persistDraft(draft, prev, mode);
                    }
                  }}
                  className="px-4 py-2 rounded-[var(--radius-pill)] bg-[var(--color-surface)] border border-[var(--color-border-hairline)] text-xs font-bold cursor-pointer disabled:opacity-40"
                >
                  {t.prevStep}
                </button>
                <button
                  type="button"
                  disabled={STEPS.indexOf(step) === STEPS.length - 1}
                  onClick={() => {
                    const next = STEPS[STEPS.indexOf(step) + 1];
                    if (next) {
                      setStep(next);
                      persistDraft(draft, next, mode);
                    }
                  }}
                  className="px-4 py-2 rounded-[var(--radius-pill)] bg-[var(--color-ink)] text-[var(--color-white)] text-xs font-bold cursor-pointer disabled:opacity-40"
                >
                  {t.nextStep}
                </button>
              </div>
            </div>
          )}
        </main>
      </AppFrame>
    </div>
  );
}
