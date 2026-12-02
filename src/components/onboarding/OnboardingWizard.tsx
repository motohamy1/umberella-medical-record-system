'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { AppFrame } from '@/components/primitives/AppFrame';
import { NotchHeader } from '@/components/primitives/NotchHeader';
import {
  ChipToggle,
  CustomSelect,
  FieldGroup,
  SegmentedControl,
  TextArea,
  TextInput,
} from '@/components/primitives/FormControls';
import { LoadingSkeleton } from '@/components/state/LoadingSkeleton';
import { getDictionary, type Locale } from '@/i18n';
import { applyDocumentLocale, getClientLocale, setClientLocale } from '@/i18n/client';
import type { SpecialtyOption } from '@/modules/config/repository';
import type {
  BookingMode,
  BotAutonomyLevel,
  ClinicOrgType,
  FollowupPolicyMode,
} from '@/modules/config/schemas';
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
} from '@/modules/onboarding/schemas';
import {
  ArrowLeft,
  ArrowRight,
  Bot,
  Building2,
  CalendarClock,
  Check,
  ListChecks,
  MessageSquare,
  Plus,
  Rocket,
  Send,
  Sparkles,
  Stethoscope,
  Trash2,
} from 'lucide-react';

type VisualStep = 1 | 2 | 3;

const EGYPT_WEEKDAYS = [
  { weekday: 6, ar: 'السبت', en: 'Sat' },
  { weekday: 0, ar: 'الأحد', en: 'Sun' },
  { weekday: 1, ar: 'الاثنين', en: 'Mon' },
  { weekday: 2, ar: 'الثلاثاء', en: 'Tue' },
  { weekday: 3, ar: 'الأربعاء', en: 'Wed' },
  { weekday: 4, ar: 'الخميس', en: 'Thu' },
  { weekday: 5, ar: 'الجمعة', en: 'Fri' },
];

export function OnboardingWizard() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const isNewClinic = searchParams.get('new') === '1';

  const [locale, setLocale] = useState<Locale>(() =>
    typeof window !== 'undefined' ? getClientLocale() : 'ar'
  );
  const [session, setSession] = useState<OnboardingSessionRecord | null>(null);
  const [specialties, setSpecialties] = useState<SpecialtyOption[]>([]);
  const [mode, setMode] = useState<OnboardingMode>('guided');
  const [visualStep, setVisualStep] = useState<VisualStep>(1);
  const [draft, setDraft] = useState<ClinicOperatingProfile | null>(null);
  const [chatInput, setChatInput] = useState('');
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Quick-add states
  const [branchName, setBranchName] = useState('');
  const [branchArea, setBranchArea] = useState('');
  const [doctorName, setDoctorName] = useState('');

  const [shiftStart, setShiftStart] = useState('18:00');
  const [shiftEnd, setShiftEnd] = useState('22:00');
  const [shiftMode, setShiftMode] = useState<BookingMode>('slots');
  const [selectedWeekdays, setSelectedWeekdays] = useState<number[]>([6, 0, 1, 2, 3, 4]);

  const [newVtName, setNewVtName] = useState('');
  const [newVtDuration, setNewVtDuration] = useState('20');
  const [newVtPrice, setNewVtPrice] = useState('400');

  const dict = getDictionary(locale);
  const t = dict.onboarding;
  const isAr = locale === 'ar';

  useEffect(() => {
    applyDocumentLocale(locale);
  }, [locale]);

  useEffect(() => {
    let cancelled = false;
    loadOnboardingAction({ createNew: isNewClinic }).then((res) => {
      if (cancelled) return;
      if (res.success && res.data) {
        const s = res.data.session;
        const prof = structuredClone(s.draftProfile);
        if (prof.branches.length === 0) {
          prof.branches.push({
            tempId: 'br-1',
            nameAr: 'الفرع الرئيسي',
            nameEn: 'Main Branch',
            area: '',
            address: '',
            phone: '',
          });
        }
        if (prof.providers.length === 0) {
          prof.providers.push({
            tempId: 'prv-1',
            displayNameAr: 'الطبيب الرئيسي',
            displayNameEn: 'Lead Doctor',
            branchTempIds: prof.branches.map((b) => b.tempId),
          });
        }
        if (prof.visitTypes.length === 0) {
          prof.visitTypes.push(
            {
              tempId: 'vt-1',
              nameAr: 'كشف جديد',
              nameEn: 'New Consultation',
              durationMin: 20,
              priceEgp: 400,
              color: '#00C2CB',
              requiresPriorVisit: false,
              bookableByBot: true,
            },
            {
              tempId: 'vt-2',
              nameAr: 'إعادة / متابعة',
              nameEn: 'Follow-up / Retake',
              durationMin: 15,
              priceEgp: 150,
              color: '#A7C957',
              requiresPriorVisit: true,
              bookableByBot: true,
            }
          );
        }
        setSession(s);
        setDraft(prof);
        setMode(s.mode);
        setSpecialties(res.data.specialties);
        if (prof.workingHours.length > 0) {
          setSelectedWeekdays(Array.from(new Set(prof.workingHours.map((w) => w.weekday))));
          setShiftStart(prof.workingHours[0].startTime);
          setShiftEnd(prof.workingHours[0].endTime);
          setShiftMode(prof.workingHours[0].bookingMode);
        }
      } else {
        setError(res.error || 'Failed to load onboarding');
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isNewClinic]);

  const persistDraft = async (nextProfile: ClinicOperatingProfile, nextMode: OnboardingMode = mode) => {
    setDraft(nextProfile);
    if (!session) return;
    const res = await updateOnboardingDraftAction({
      sessionId: session.id,
      draftProfile: nextProfile,
      step: visualStep === 1 ? 'shape' : visualStep === 2 ? 'hours' : 'review',
      mode: nextMode,
    });
    if (res.success && res.data) {
      setSession(res.data);
      setError(null);
    } else if (res.error) {
      setError(res.error);
    }
  };

  const syncHoursToDraft = (
    base: ClinicOperatingProfile,
    days: number[],
    start: string,
    end: string,
    bMode: BookingMode
  ): ClinicOperatingProfile => {
    const prvId = base.providers[0]?.tempId || 'prv-1';
    const brId = base.branches[0]?.tempId || 'br-1';
    return {
      ...base,
      workingHours: days.map((wd) => ({
        tempId: `wh-${wd}`,
        providerTempId: prvId,
        branchTempId: brId,
        weekday: wd,
        startTime: start,
        endTime: end,
        bookingMode: bMode,
        capacity: base.bookingRules.daily_capacity,
      })),
    };
  };

  const handleSelectSpecialty = async (key: string) => {
    if (!session || !draft) return;
    setIsBusy(true);
    const res = await preloadSpecialtyDraftAction({ sessionId: session.id, specialtyKey: key });
    setIsBusy(false);
    if (res.success && res.data) {
      const merged: ClinicOperatingProfile = {
        ...res.data.draftProfile,
        orgName: draft.orgName || res.data.draftProfile.orgName,
        orgType: draft.orgType,
        branches: draft.branches.length > 0 ? draft.branches : res.data.draftProfile.branches,
        providers: draft.providers.length > 0 ? draft.providers : res.data.draftProfile.providers,
        workingHours:
          draft.workingHours.length > 0 ? draft.workingHours : res.data.draftProfile.workingHours,
      };
      setSession(res.data);
      setDraft(merged);
      setError(null);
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

  const handlePublish = async (isSandbox = false) => {
    if (!session || !draft || isBusy) return;
    setIsBusy(true);
    setError(null);

    const prepared =
      draft.workingHours.length === 0
        ? syncHoursToDraft(draft, selectedWeekdays, shiftStart, shiftEnd, shiftMode)
        : draft;

    await persistDraft(prepared, mode);
    const res = await publishOnboardingAction({ sessionId: session.id, isSandbox });
    setIsBusy(false);
    if (res.success && res.data) {
      router.replace('/clinic');
    } else {
      setError(res.error || 'Failed to launch clinic');
    }
  };

  const weekPreview = useMemo(() => (draft ? generateWeekPreview(draft, locale) : []), [draft, locale]);
  const missingItems = useMemo(
    () => (draft ? listMissingProfileItems(draft, locale) : []),
    [draft, locale]
  );

  const toggleLocale = () => {
    const next: Locale = isAr ? 'en' : 'ar';
    setLocale(next);
    setClientLocale(next);
  };

  const stepHeaders = [
    { id: 1 as VisualStep, title: isAr ? 'هوية العيادة والفروع' : 'Clinic & Specialty', icon: Building2 },
    { id: 2 as VisualStep, title: isAr ? 'المواعيد والأسعار' : 'Hours & Visit Types', icon: CalendarClock },
    { id: 3 as VisualStep, title: isAr ? 'نظام الاستقبال والانطلاق' : 'Reception & Launch', icon: Rocket },
  ];

  const timeOptions = Array.from({ length: 16 }, (_, idx) => {
    const h = idx + 8;
    const val = `${String(h).padStart(2, '0')}:00`;
    const h12 = h > 12 ? h - 12 : h;
    const suffix = h >= 12 ? (isAr ? 'م' : 'PM') : isAr ? 'ص' : 'AM';
    return { value: val, label: `${h12}:00 ${suffix}` };
  });

  return (
    <div dir={isAr ? 'rtl' : 'ltr'} className="w-full min-h-[100dvh] flex flex-col">
      <AppFrame>
        <NotchHeader
          title={isNewClinic ? (isAr ? 'إنشاء عيادة جديدة' : 'New Clinic Setup') : t.pageTitle}
          controls={
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={toggleLocale}
                className="px-3 py-1.5 rounded-[10px] bg-[var(--color-white)] border border-[var(--color-border-hairline)] text-xs font-bold text-[var(--color-ink)] cursor-pointer"
              >
                {isAr ? 'EN' : 'عربي'}
              </button>
              <Link
                href="/clinic"
                className="px-3.5 py-1.5 rounded-[10px] bg-[var(--color-surface)] border border-[var(--color-border-hairline)] text-xs font-bold text-[var(--color-ink)] hover:bg-[var(--color-white)]"
              >
                {t.backToClinic}
              </Link>
            </div>
          }
        />

        <main className="flex-1 px-4 py-6 sm:px-8 overflow-y-auto">
          <div className="max-w-4xl mx-auto space-y-6">
            {/* Top Mode Switcher + Stepper */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h1 className="text-xl sm:text-2xl font-bold text-[var(--color-ink)] tracking-tight">
                  {isAr ? 'جهّز عيادتك في ٣ خطوات بسيطة' : 'Set up your clinic in 3 clean steps'}
                </h1>
                <p className="text-xs text-[var(--color-ink-muted)] mt-1">
                  {isAr
                    ? 'املأ البيانات السريعة أو احكي للمساعد الذكي نظام شغلك وهو يجهز كل حاجة.'
                    : 'Use the quick 3-step setup or describe how your clinic runs in plain words.'}
                </p>
              </div>

              <SegmentedControl
                value={mode}
                onChange={(m) => setMode(m)}
                options={[
                  { id: 'guided', label: isAr ? 'إعداد سريع (٣ خطوات)' : '3-Step Setup', icon: <ListChecks className="w-3.5 h-3.5" /> },
                  { id: 'conversational', label: isAr ? 'احكي للذكاء الاصطناعي' : 'Describe to AI', icon: <MessageSquare className="w-3.5 h-3.5" /> },
                ]}
              />
            </div>

            {error && (
              <div className="p-3.5 rounded-[14px] bg-[var(--color-status-critical-soft)] border border-[var(--color-status-critical-border)] text-[var(--color-status-critical-ink)] text-xs font-semibold">
                {error}
              </div>
            )}

            {!draft || !session ? (
              <LoadingSkeleton />
            ) : mode === 'conversational' ? (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                <section className="lg:col-span-8 rounded-[20px] bg-[var(--color-white)] border border-[var(--color-border-hairline)] p-5 shadow-xs space-y-4">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl bg-[var(--color-primary-soft)] text-[var(--color-primary-ink)] flex items-center justify-center">
                      <Bot className="w-5 h-5" />
                    </div>
                    <div>
                      <h2 className="text-sm font-bold text-[var(--color-ink)]">
                        {isAr ? 'احكي نظام عيادتك بالمصري' : 'Describe your clinic workflow'}
                      </h2>
                      <p className="text-[11px] text-[var(--color-ink-muted)]">
                        {isAr
                          ? 'مثال: "عيادة د. أحمد باطنة في المعادي، شغالين سبت واتنين وأربع من 6 لـ 10 مساءً، الكشف 400 جنيه والإعادة 150 جنيه"'
                          : 'Example: "Dr. Ahmed Cardiology in Maadi, Sat/Mon/Wed 6-10 PM, New visit 400 EGP, follow-up 150 EGP"'}
                      </p>
                    </div>
                  </div>

                  <div className="space-y-2.5 max-h-80 overflow-y-auto p-3.5 rounded-[14px] bg-[var(--color-surface)] border border-[var(--color-border-grid)]">
                    {session.transcript.length === 0 ? (
                      <p className="text-xs text-[var(--color-ink-muted)] leading-relaxed">
                        {t.chatWelcome}
                      </p>
                    ) : (
                      session.transcript.map((turn) => (
                        <div
                          key={turn.id}
                          className={`p-3 rounded-[12px] text-xs leading-relaxed ${
                            turn.role === 'user'
                              ? 'bg-[var(--color-ink)] text-[var(--color-white)] ms-8'
                              : 'bg-[var(--color-white)] text-[var(--color-ink)] me-8 border border-[var(--color-border-hairline)]'
                          }`}
                        >
                          {turn.text}
                        </div>
                      ))
                    )}
                  </div>

                  <form onSubmit={handleSendChat} className="space-y-3">
                    <TextArea
                      rows={3}
                      value={chatInput}
                      onChange={(e) => setChatInput(e.target.value)}
                      placeholder={t.chatPlaceholder}
                    />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="submit"
                        disabled={isBusy || !chatInput.trim()}
                        className="px-4 py-2.5 rounded-[12px] bg-[var(--color-primary)] text-[var(--color-on-primary)] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>{isBusy ? (isAr ? 'جاري التحليل...' : 'Analyzing...') : t.chatSend}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setMode('guided');
                          setVisualStep(3);
                        }}
                        className="px-4 py-2.5 rounded-[12px] bg-[var(--color-ink)] text-[var(--color-white)] text-xs font-bold cursor-pointer"
                      >
                        {isAr ? 'مراجعة وتشغيل العيادة ←' : 'Review & Launch →'}
                      </button>
                    </div>
                  </form>
                </section>

                <aside className="lg:col-span-4 rounded-[20px] bg-[var(--color-white)] border border-[var(--color-border-hairline)] p-5 shadow-xs space-y-3">
                  <h3 className="text-xs font-bold text-[var(--color-ink)] uppercase tracking-wider">
                    {isAr ? 'ملخص المسودة المباشر' : 'Live Draft Summary'}
                  </h3>
                  <div className="space-y-2 text-xs">
                    <div className="flex justify-between py-1.5 border-b border-[var(--color-border-grid)]">
                      <span className="text-[var(--color-ink-muted)]">{isAr ? 'الاسم' : 'Clinic'}</span>
                      <span className="font-bold text-[var(--color-ink)]">{draft.orgName || '—'}</span>
                    </div>
                    <div className="flex justify-between py-1.5 border-b border-[var(--color-border-grid)]">
                      <span className="text-[var(--color-ink-muted)]">{isAr ? 'الفروع' : 'Branches'}</span>
                      <span className="font-bold">{draft.branches.length}</span>
                    </div>
                    <div className="flex justify-between py-1.5 border-b border-[var(--color-border-grid)]">
                      <span className="text-[var(--color-ink-muted)]">{isAr ? 'ساعات العمل' : 'Shifts'}</span>
                      <span className="font-bold">{draft.workingHours.length}</span>
                    </div>
                    <div className="flex justify-between py-1.5">
                      <span className="text-[var(--color-ink-muted)]">{isAr ? 'أنواع الزيارات' : 'Visit Types'}</span>
                      <span className="font-bold">{draft.visitTypes.length}</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={isBusy || !draft.orgName.trim()}
                    onClick={() => handlePublish(false)}
                    className="w-full py-2.5 rounded-[12px] bg-[var(--color-primary)] text-[var(--color-on-primary)] text-xs font-bold cursor-pointer disabled:opacity-40"
                  >
                    {isAr ? 'تشغيل العيادة الآن' : 'Launch Clinic'}
                  </button>
                </aside>
              </div>
            ) : (
              /* MODERN 3-STEP GUIDED FLOW */
              <div className="space-y-5">
                {/* Visual 3-Step Indicator */}
                <div className="grid grid-cols-3 gap-2.5">
                  {stepHeaders.map((s) => {
                    const Icon = s.icon;
                    const active = visualStep === s.id;
                    const done = visualStep > s.id;
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => setVisualStep(s.id)}
                        className={`p-3.5 rounded-[16px] border text-start transition-all cursor-pointer flex items-center gap-3 ${
                          active
                            ? 'bg-[var(--color-white)] border-[var(--color-primary-ink)] ring-2 ring-[var(--color-primary)]/20 shadow-xs'
                            : done
                              ? 'bg-[var(--color-brand-sage-soft)]/60 border-[var(--color-status-success-border)]'
                              : 'bg-[var(--color-surface)] border-[var(--color-border-hairline)] opacity-80'
                        }`}
                      >
                        <div
                          className={`w-8 h-8 rounded-[10px] flex items-center justify-center shrink-0 ${
                            active
                              ? 'bg-[var(--color-primary)] text-[var(--color-on-primary)]'
                              : done
                                ? 'bg-[var(--color-brand-sage)] text-[var(--color-on-primary)]'
                                : 'bg-[var(--color-white)] text-[var(--color-ink-muted)]'
                          }`}
                        >
                          {done ? <Check className="w-4 h-4" /> : <Icon className="w-4 h-4" />}
                        </div>
                        <div className="min-w-0">
                          <div className="text-[10px] font-bold text-[var(--color-ink-muted)]">
                            {isAr ? `خطوة ${s.id} من ٣` : `Step ${s.id} of 3`}
                          </div>
                          <div className="text-xs font-bold text-[var(--color-ink)] truncate">{s.title}</div>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* STEP 1: CLINIC IDENTITY & BRANCHES */}
                {visualStep === 1 && (
                  <section className="rounded-[22px] bg-[var(--color-white)] border border-[var(--color-border-hairline)] p-6 shadow-xs space-y-6">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <FieldGroup label={isAr ? 'اسم العيادة أو المركز' : 'Clinic / Practice Name'} required>
                        <TextInput
                          placeholder={isAr ? 'مثال: عيادة د. كريم للباطنة' : 'e.g., Nile Heart Clinic'}
                          value={draft.orgName}
                          onChange={(e) => setDraft({ ...draft, orgName: e.target.value })}
                        />
                      </FieldGroup>

                      <FieldGroup label={isAr ? 'اسم الطبيب الرئيسي' : 'Lead Doctor Name'}>
                        <TextInput
                          placeholder={isAr ? 'د. كريم محمود' : 'Dr. Kareem Mahmoud'}
                          value={doctorName || draft.providers[0]?.displayNameAr || ''}
                          onChange={(e) => {
                            const val = e.target.value;
                            setDoctorName(val);
                            const nextProviders = draft.providers.map((p, idx) =>
                              idx === 0 ? { ...p, displayNameAr: val || 'الطبيب الرئيسي', displayNameEn: val || 'Lead Doctor' } : p
                            );
                            setDraft({ ...draft, providers: nextProviders });
                          }}
                        />
                      </FieldGroup>
                    </div>

                    <FieldGroup label={isAr ? 'التخصص الطبي (يجهّز أنواع الزيارات تلقائياً)' : 'Medical Specialty'}>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                        {specialties.map((sp) => {
                          const active = draft.specialtyKey === sp.key;
                          return (
                            <button
                              key={sp.id}
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleSelectSpecialty(sp.key)}
                              className={`p-3.5 rounded-[14px] border text-start cursor-pointer transition-all flex items-center justify-between gap-2 ${
                                active
                                  ? 'bg-[var(--color-primary-soft)] border-[var(--color-primary-ink)] font-bold'
                                  : 'bg-[var(--color-surface)] border-[var(--color-border-hairline)] hover:bg-[var(--color-white)]'
                              }`}
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <Stethoscope className="w-4 h-4 text-[var(--color-primary-ink)] shrink-0" />
                                <span className="text-xs font-bold text-[var(--color-ink)] truncate">
                                  {isAr ? sp.nameAr : sp.nameEn}
                                </span>
                              </div>
                              {active && <Check className="w-4 h-4 text-[var(--color-primary-ink)] shrink-0" />}
                            </button>
                          );
                        })}
                      </div>
                    </FieldGroup>

                    <FieldGroup label={isAr ? 'شكل العيادة' : 'Clinic Structure'}>
                      <SegmentedControl
                        value={draft.orgType}
                        onChange={(val) => setDraft({ ...draft, orgType: val as ClinicOrgType })}
                        options={[
                          { id: 'solo', label: isAr ? 'عيادة فردية (فرع واحد)' : 'Solo Clinic' },
                          { id: 'multi_branch', label: isAr ? 'أكثر من فرع' : 'Multi-Branch' },
                          { id: 'center', label: isAr ? 'مركز طبي / عدة أطباء' : 'Medical Center' },
                        ]}
                      />
                    </FieldGroup>

                    {/* Branches management (expanded when multi_branch/center or user wants to customize) */}
                    <div className="p-4 rounded-[16px] bg-[var(--color-surface)] border border-[var(--color-border-grid)] space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-[var(--color-ink)]">
                          {isAr ? 'الفروع' : 'Branches'} ({draft.branches.length})
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {draft.branches.map((b, idx) => (
                          <div
                            key={b.tempId}
                            className="px-3 py-1.5 rounded-[10px] bg-[var(--color-white)] border border-[var(--color-border-hairline)] text-xs font-semibold flex items-center gap-2"
                          >
                            <span>{isAr ? b.nameAr : b.nameEn}{b.area ? ` · ${b.area}` : ''}</span>
                            {draft.branches.length > 1 && idx > 0 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setDraft({
                                    ...draft,
                                    branches: draft.branches.filter((x) => x.tempId !== b.tempId),
                                  })
                                }
                                className="text-[var(--color-status-critical-ink)] cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <TextInput
                          placeholder={isAr ? 'اسم الفرع (مثلاً: المعادي)' : 'Branch name (e.g., Maadi)'}
                          value={branchName}
                          onChange={(e) => setBranchName(e.target.value)}
                        />
                        <TextInput
                          placeholder={isAr ? 'المنطقة / العنوان' : 'Area / District'}
                          value={branchArea}
                          onChange={(e) => setBranchArea(e.target.value)}
                        />
                        <button
                          type="button"
                          onClick={() => {
                            if (!branchName.trim()) return;
                            setDraft({
                              ...draft,
                              branches: [
                                ...draft.branches,
                                {
                                  tempId: `br-${Date.now()}`,
                                  nameAr: branchName.trim(),
                                  nameEn: branchName.trim(),
                                  area: branchArea.trim(),
                                  address: branchArea.trim(),
                                  phone: '',
                                },
                              ],
                            });
                            setBranchName('');
                            setBranchArea('');
                          }}
                          className="h-10 px-4 rounded-[12px] bg-[var(--color-ink)] text-[var(--color-white)] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>{isAr ? 'إضافة فرع' : 'Add Branch'}</span>
                        </button>
                      </div>
                    </div>

                    <div className="flex justify-end pt-2">
                      <button
                        type="button"
                        onClick={() => {
                          persistDraft(draft);
                          setVisualStep(2);
                        }}
                        className="px-6 py-2.5 rounded-[12px] bg-[var(--color-primary)] text-[var(--color-on-primary)] text-xs font-bold inline-flex items-center gap-2 cursor-pointer hover:bg-[var(--color-primary-hover)]"
                      >
                        <span>{isAr ? 'التالي: المواعيد والأسعار' : 'Next: Hours & Pricing'}</span>
                        {isAr ? <ArrowLeft className="w-4 h-4" /> : <ArrowRight className="w-4 h-4" />}
                      </button>
                    </div>
                  </section>
                )}

                {/* STEP 2: HOURS, BOOKING MODE, VISIT TYPES & FLEXIBLE FOLLOW-UP PRICING */}
                {visualStep === 2 && (
                  <section className="rounded-[22px] bg-[var(--color-white)] border border-[var(--color-border-hairline)] p-6 shadow-xs space-y-6">
                    <FieldGroup label={isAr ? 'أيام العمل الأسبوعية' : 'Working Days'}>
                      <div className="flex flex-wrap gap-2">
                        {EGYPT_WEEKDAYS.map((d) => {
                          const selected = selectedWeekdays.includes(d.weekday);
                          return (
                            <ChipToggle
                              key={d.weekday}
                              selected={selected}
                              onClick={() => {
                                const next = selected
                                  ? selectedWeekdays.filter((x) => x !== d.weekday)
                                  : [...selectedWeekdays, d.weekday];
                                setSelectedWeekdays(next);
                                setDraft(syncHoursToDraft(draft, next, shiftStart, shiftEnd, shiftMode));
                              }}
                            >
                              {isAr ? d.ar : d.en}
                            </ChipToggle>
                          );
                        })}
                      </div>
                    </FieldGroup>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                      <FieldGroup label={isAr ? 'بداية الشيفت' : 'Shift Start'}>
                        <CustomSelect
                          value={shiftStart}
                          options={timeOptions}
                          onChange={(val) => {
                            setShiftStart(val);
                            setDraft(syncHoursToDraft(draft, selectedWeekdays, val, shiftEnd, shiftMode));
                          }}
                        />
                      </FieldGroup>
                      <FieldGroup label={isAr ? 'نهاية الشيفت' : 'Shift End'}>
                        <CustomSelect
                          value={shiftEnd}
                          options={timeOptions}
                          onChange={(val) => {
                            setShiftEnd(val);
                            setDraft(syncHoursToDraft(draft, selectedWeekdays, shiftStart, val, shiftMode));
                          }}
                        />
                      </FieldGroup>
                      <FieldGroup label={isAr ? 'نظام الحجز' : 'Booking Mode'}>
                        <CustomSelect
                          value={shiftMode}
                          options={[
                            { value: 'slots', label: isAr ? 'بالميعاد المحدد (Slots)' : 'Timed Slots' },
                            { value: 'queue', label: isAr ? 'بالدور / الأسبقية (Queue)' : 'Walk-in Queue' },
                            { value: 'waves', label: isAr ? 'موجات كل ساعة (Waves)' : 'Hourly Waves' },
                            { value: 'hybrid', label: isAr ? 'مختلط (مواعيد + دور)' : 'Hybrid' },
                          ]}
                          onChange={(val) => {
                            const m = val as BookingMode;
                            setShiftMode(m);
                            setDraft(syncHoursToDraft(draft, selectedWeekdays, shiftStart, shiftEnd, m));
                          }}
                        />
                      </FieldGroup>
                    </div>

                    {/* Visit Types & Flexible Follow-up Policy */}
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                      <div className="p-4 rounded-[16px] bg-[var(--color-surface)] border border-[var(--color-border-grid)] space-y-3">
                        <div className="text-xs font-bold text-[var(--color-ink)]">
                          {isAr ? 'أنواع الكشف والأسعار (ج.م)' : 'Visit Types & Fees (EGP)'}
                        </div>
                        <div className="space-y-2">
                          {draft.visitTypes.map((vt) => (
                            <div
                              key={vt.tempId}
                              className="px-3 py-2 rounded-[10px] bg-[var(--color-white)] border border-[var(--color-border-hairline)] flex items-center justify-between gap-2 text-xs"
                            >
                              <div className="min-w-0">
                                <div className="font-bold text-[var(--color-ink)] truncate">
                                  {isAr ? vt.nameAr : vt.nameEn}
                                </div>
                                <div className="text-[11px] text-[var(--color-ink-muted)] font-mono">
                                  {vt.durationMin}m · {vt.priceEgp} EGP
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() =>
                                  setDraft({
                                    ...draft,
                                    visitTypes: draft.visitTypes.filter((x) => x.tempId !== vt.tempId),
                                  })
                                }
                                className="text-[var(--color-status-critical-ink)] cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ))}
                        </div>
                        <div className="grid grid-cols-4 gap-2 pt-1">
                          <TextInput
                            className="col-span-2"
                            placeholder={isAr ? 'الاسم (مثلاً: سونار)' : 'Name'}
                            value={newVtName}
                            onChange={(e) => setNewVtName(e.target.value)}
                          />
                          <TextInput
                            type="number"
                            placeholder="Min"
                            value={newVtDuration}
                            onChange={(e) => setNewVtDuration(e.target.value)}
                          />
                          <TextInput
                            type="number"
                            placeholder="EGP"
                            value={newVtPrice}
                            onChange={(e) => setNewVtPrice(e.target.value)}
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            if (!newVtName.trim()) return;
                            setDraft({
                              ...draft,
                              visitTypes: [
                                ...draft.visitTypes,
                                {
                                  tempId: `vt-${Date.now()}`,
                                  nameAr: newVtName.trim(),
                                  nameEn: newVtName.trim(),
                                  durationMin: Number(newVtDuration) || 20,
                                  priceEgp: Number(newVtPrice) || 0,
                                  color: '#00C2CB',
                                  requiresPriorVisit: false,
                                  bookableByBot: true,
                                },
                              ],
                            });
                            setNewVtName('');
                          }}
                          className="h-9 px-3.5 rounded-[10px] bg-[var(--color-ink)] text-[var(--color-white)] text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>{isAr ? 'إضافة نوع كشف' : 'Add Visit Type'}</span>
                        </button>
                      </div>

                      <div className="p-4 rounded-[16px] bg-[var(--color-surface)] border border-[var(--color-border-grid)] space-y-3">
                        <div className="text-xs font-bold text-[var(--color-ink)]">
                          {isAr ? 'سياسة الاستشارة / الإعادة' : 'Follow-Up / Retake Policy'}
                        </div>
                        <FieldGroup label={isAr ? 'كيف تُحسب الإعادة؟' : 'How are follow-ups priced?'}>
                          <CustomSelect
                            value={draft.automationSettings.followupPolicyMode}
                            options={[
                              { value: 'custom_price', label: isAr ? 'سعر محدد للاستشارة / الإعادة' : 'Custom Follow-Up Fee' },
                              { value: 'reduced_fee', label: isAr ? 'رسوم مخفضة خلال فترة محددة' : 'Reduced Fee Within Window' },
                              { value: 'free_within_days', label: isAr ? 'مجانية خلال عدد أيام محدد' : 'Free Within X Days' },
                              { value: 'same_as_consultation', label: isAr ? 'نفس سعر الكشف العادي' : 'Same as New Consultation' },
                            ]}
                            onChange={(val) =>
                              setDraft({
                                ...draft,
                                automationSettings: {
                                  ...draft.automationSettings,
                                  followupPolicyMode: val as FollowupPolicyMode,
                                },
                              })
                            }
                          />
                        </FieldGroup>

                        {draft.automationSettings.followupPolicyMode !== 'free_within_days' &&
                          draft.automationSettings.followupPolicyMode !== 'same_as_consultation' && (
                            <FieldGroup label={isAr ? 'سعر الإعادة (جنيه مصري)' : 'Follow-Up Fee (EGP)'}>
                              <TextInput
                                type="number"
                                value={draft.automationSettings.followupPriceEgp}
                                onChange={(e) =>
                                  setDraft({
                                    ...draft,
                                    automationSettings: {
                                      ...draft.automationSettings,
                                      followupPriceEgp: Number(e.target.value) || 0,
                                    },
                                  })
                                }
                              />
                            </FieldGroup>
                          )}

                        {(draft.automationSettings.followupPolicyMode === 'free_within_days' ||
                          draft.automationSettings.followupPolicyMode === 'reduced_fee') && (
                          <FieldGroup label={isAr ? 'صالحة خلال (أيام)' : 'Valid Within (Days)'}>
                            <TextInput
                              type="number"
                              value={draft.bookingRules.followup_free_within_days}
                              onChange={(e) =>
                                setDraft({
                                  ...draft,
                                  bookingRules: {
                                    ...draft.bookingRules,
                                    followup_free_within_days: Number(e.target.value) || 0,
                                  },
                                })
                              }
                            />
                          </FieldGroup>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-between pt-2">
                      <button
                        type="button"
                        onClick={() => setVisualStep(1)}
                        className="px-4 py-2.5 rounded-[12px] bg-[var(--color-surface)] border border-[var(--color-border-hairline)] text-xs font-bold text-[var(--color-ink)] cursor-pointer"
                      >
                        {isAr ? 'السابق' : 'Back'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const synced =
                            draft.workingHours.length === 0
                              ? syncHoursToDraft(draft, selectedWeekdays, shiftStart, shiftEnd, shiftMode)
                              : draft;
                          persistDraft(synced);
                          setVisualStep(3);
                        }}
                        className="px-6 py-2.5 rounded-[12px] bg-[var(--color-primary)] text-[var(--color-on-primary)] text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
                      >
                        <span>{isAr ? 'التالي: الاستقبال والانطلاق' : 'Next: Reception & Launch'}</span>
                        {isAr ? <ArrowLeft className="w-4 h-4" /> : <ArrowRight className="w-4 h-4" />}
                      </button>
                    </div>
                  </section>
                )}

                {/* STEP 3: RECEPTION MODE, SUMMARY & LAUNCH */}
                {visualStep === 3 && (
                  <section className="rounded-[22px] bg-[var(--color-white)] border border-[var(--color-border-hairline)] p-6 shadow-xs space-y-6">
                    <FieldGroup label={isAr ? 'طريقة تأكيد حجوزات الواتساب' : 'WhatsApp Booking Confirmation Mode'}>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {[
                          {
                            level: 2 as BotAutonomyLevel,
                            title: isAr ? 'حجز ذكي تلقائي بعد تأكيد المريض' : 'Smart Auto-Book After Patient Confirms',
                            desc: isAr
                              ? 'البوت يعرض المواعيد المتاحة ويؤكد مع المريض خطوة بخطوة ثم يثبت الموعد في الجدول.'
                              : 'Bot checks live slots, confirms details with the patient, and locks the slot.',
                          },
                          {
                            level: 1 as BotAutonomyLevel,
                            title: isAr ? 'بموافقة السكرتيرة أولاً' : 'Require Secretary Approval',
                            desc: isAr
                              ? 'كل طلب حجز يصل لقائمة الاستقبال للموافقة بضغطة واحدة قبل تأكيد الموعد للمريض.'
                              : 'Every booking request lands in Reception for 1-click approval.',
                          },
                        ].map((opt) => {
                          const active = draft.automationSettings.botAutonomyLevel === opt.level;
                          return (
                            <button
                              key={opt.level}
                              type="button"
                              onClick={() =>
                                setDraft({
                                  ...draft,
                                  automationSettings: {
                                    ...draft.automationSettings,
                                    botAutonomyLevel: opt.level,
                                  },
                                })
                              }
                              className={`p-4 rounded-[16px] border text-start cursor-pointer transition-all space-y-1 ${
                                active
                                  ? 'bg-[var(--color-primary-soft)] border-[var(--color-primary-ink)]'
                                  : 'bg-[var(--color-surface)] border-[var(--color-border-hairline)]'
                              }`}
                            >
                              <div className="flex items-center justify-between">
                                <span className="text-xs font-bold text-[var(--color-ink)]">{opt.title}</span>
                                {active && <Check className="w-4 h-4 text-[var(--color-primary-ink)]" />}
                              </div>
                              <p className="text-[11px] text-[var(--color-ink-muted)] leading-relaxed">{opt.desc}</p>
                            </button>
                          );
                        })}
                      </div>
                    </FieldGroup>

                    {/* Week Preview */}
                    <div className="p-4 rounded-[16px] bg-[var(--color-surface)] border border-[var(--color-border-grid)] space-y-2.5">
                      <div className="text-xs font-bold text-[var(--color-ink)] flex items-center gap-1.5">
                        <Sparkles className="w-4 h-4 text-[var(--color-primary-ink)]" />
                        <span>{isAr ? 'معاينة جدول الأسبوع' : 'Weekly Schedule Preview'}</span>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
                        {weekPreview.map((day) => (
                          <div
                            key={day.weekday}
                            className="p-2.5 rounded-[12px] bg-[var(--color-white)] border border-[var(--color-border-hairline)] text-xs space-y-1"
                          >
                            <div className="font-bold text-[var(--color-ink)]">
                              {isAr ? day.labelAr : day.labelEn}
                            </div>
                            {day.sessions.length === 0 ? (
                              <div className="text-[10px] text-[var(--color-ink-soft)]">
                                {isAr ? 'إجازة' : 'Off'}
                              </div>
                            ) : (
                              day.sessions.map((s, idx) => (
                                <div key={idx} className="text-[10px] font-mono text-[var(--color-primary-ink)] font-semibold">
                                  {s.startTime}–{s.endTime}
                                </div>
                              ))
                            )}
                          </div>
                        ))}
                      </div>
                    </div>

                    {missingItems.length > 0 && (
                      <div className="p-3 rounded-[12px] bg-[var(--color-status-warning-soft)] text-[var(--color-status-warning-ink)] text-xs font-semibold">
                        {isAr ? `مطلوب إكمال: ${missingItems.join('، ')}` : `Still needed: ${missingItems.join(', ')}`}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                      <button
                        type="button"
                        onClick={() => setVisualStep(2)}
                        className="px-4 py-2.5 rounded-[12px] bg-[var(--color-surface)] border border-[var(--color-border-hairline)] text-xs font-bold text-[var(--color-ink)] cursor-pointer"
                      >
                        {isAr ? 'السابق' : 'Back'}
                      </button>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={isBusy || missingItems.length > 0}
                          onClick={() => handlePublish(false)}
                          className="px-6 py-3 rounded-[12px] bg-[var(--color-primary)] text-[var(--color-on-primary)] text-xs sm:text-sm font-bold inline-flex items-center gap-2 cursor-pointer hover:bg-[var(--color-primary-hover)] disabled:opacity-40 shadow-xs"
                        >
                          <Rocket className="w-4 h-4" />
                          <span>{isBusy ? (isAr ? 'جاري التشغيل...' : 'Launching...') : isAr ? 'تشغيل العيادة والدخول للجدول' : 'Launch Clinic'}</span>
                        </button>
                      </div>
                    </div>
                  </section>
                )}
              </div>
            )}
          </div>
        </main>
      </AppFrame>
    </div>
  );
}
