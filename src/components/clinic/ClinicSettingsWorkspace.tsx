'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { AppFrame } from '@/components/primitives/AppFrame';
import { NotchHeader } from '@/components/primitives/NotchHeader';
import { PillTabs } from '@/components/primitives/PillTabs';
import { ModuleCard } from '@/components/cards/ModuleCard';
import { LoadingSkeleton } from '@/components/state/LoadingSkeleton';
import { getDictionary, type Locale } from '@/i18n';
import { applyDocumentLocale, getClientLocale, setClientLocale } from '@/i18n/client';
import {
  applySpecialtyTemplateAction,
  createBranchAction,
  createProviderAction,
  createVisitTypeAction,
  createWorkingHoursAction,
  deleteBranchAction,
  deleteProviderAction,
  deleteVisitTypeAction,
  deleteWorkingHoursAction,
  fetchClinicConfigAction,
  saveAutomationSettingsAction,
  saveBookingRulesAction,
  updateOrganizationAction,
} from '@/modules/config/actions';
import type { ClinicConfigurationSnapshot } from '@/modules/config/repository';
import type { BookingMode, BotAutonomyLevel, ClinicOrgType } from '@/modules/config/schemas';
import { ClinicInsightsCard } from './ClinicInsightsCard';
import { TrialBanner } from './TrialBanner';
import { computeTrialStatus } from '@/modules/onboarding/schemas';
import {
  Building2,
  CalendarClock,
  Check,
  Clock,
  Sliders,
  Sparkles,
  Stethoscope,
  Trash2,
  Users,
} from 'lucide-react';

type SettingsTab = 'overview' | 'branches' | 'providers' | 'hours' | 'visitTypes' | 'rules';

const WEEKDAYS_AR = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const WEEKDAYS_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function ClinicSettingsWorkspace() {
  const [locale, setLocale] = useState<Locale>('ar');
  const [activeTab, setActiveTab] = useState<SettingsTab>('overview');
  const [snapshot, setSnapshot] = useState<ClinicConfigurationSnapshot | null>(null);
  const [selectedOrgId, setSelectedOrgId] = useState<string | undefined>(undefined);
  const [isLoading, setIsLoading] = useState(true);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Form states
  const [orgName, setOrgName] = useState('');
  const [orgType, setOrgType] = useState<ClinicOrgType>('solo');
  const [selectedTemplateKey, setSelectedTemplateKey] = useState('');

  const [branchForm, setBranchForm] = useState({ nameAr: '', nameEn: '', area: '', address: '', phone: '' });
  const [providerForm, setProviderForm] = useState({
    displayNameAr: '',
    displayNameEn: '',
    specialtyId: '',
    phone: '',
    branchIds: [] as string[],
  });
  const [visitTypeForm, setVisitTypeForm] = useState({
    nameAr: '',
    nameEn: '',
    durationMin: 15,
    priceEgp: 400,
    requiresPriorVisit: false,
    bookableByBot: true,
  });
  const [hoursForm, setHoursForm] = useState({
    providerId: '',
    branchId: '',
    weekday: 6,
    startTime: '17:00',
    endTime: '21:00',
    bookingMode: 'slots' as BookingMode,
    capacity: 20,
  });

  const dict = getDictionary(locale);
  const s = dict.settings;
  const weekdays = locale === 'ar' ? WEEKDAYS_AR : WEEKDAYS_EN;

  useEffect(() => {
    const saved = getClientLocale();
    setLocale(saved);
    applyDocumentLocale(saved);
  }, []);

  const syncFormDefaults = (data: ClinicConfigurationSnapshot) => {
    setOrgName(data.organization.name);
    setOrgType(data.organization.type);
    setSelectedTemplateKey((prev) => prev || data.specialties[0]?.key || '');
    setProviderForm((prev) => ({
      ...prev,
      specialtyId: prev.specialtyId || data.specialties[0]?.id || '',
      branchIds: prev.branchIds.length > 0 ? prev.branchIds : data.branches[0] ? [data.branches[0].id] : [],
    }));
    setHoursForm((prev) => ({
      ...prev,
      providerId: prev.providerId || data.providers[0]?.id || '',
      branchId: prev.branchId || data.branches[0]?.id || '',
    }));
  };

  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    fetchClinicConfigAction(selectedOrgId)
      .then((res) => {
        if (cancelled) return;
        if (res.success && res.data) {
          setSnapshot(res.data);
          syncFormDefaults(res.data);
          setError(null);
        } else {
          setError(res.error || 'Failed to load configuration');
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedOrgId]);

  const applyResult = (res: { success: boolean; data?: ClinicConfigurationSnapshot; error?: string }) => {
    if (res.success && res.data) {
      setSnapshot(res.data);
      syncFormDefaults(res.data);
      setError(null);
      setFeedback(s.savedSuccess);
      setTimeout(() => setFeedback(null), 2500);
    } else {
      setError(res.error || 'Operation failed');
    }
  };

  const toggleLocale = () => {
    const next: Locale = locale === 'ar' ? 'en' : 'ar';
    setLocale(next);
    setClientLocale(next);
  };

  const tabs = [
    { id: 'overview', label: s.tabOverview, icon: <Sparkles className="w-3.5 h-3.5" /> },
    { id: 'branches', label: s.tabBranches, icon: <Building2 className="w-3.5 h-3.5" /> },
    { id: 'providers', label: s.tabProviders, icon: <Users className="w-3.5 h-3.5" /> },
    { id: 'hours', label: s.tabHours, icon: <CalendarClock className="w-3.5 h-3.5" /> },
    { id: 'visitTypes', label: s.tabVisitTypes, icon: <Stethoscope className="w-3.5 h-3.5" /> },
    { id: 'rules', label: s.tabRules, icon: <Sliders className="w-3.5 h-3.5" /> },
  ];

  const orgId = snapshot?.organization.id || '';

  return (
    <div dir={locale === 'ar' ? 'rtl' : 'ltr'} className="w-full min-h-[100dvh] flex flex-col">
      <AppFrame>
        <NotchHeader
          title={s.pageTitle}
          controls={
            <div className="flex items-center gap-2">
              {snapshot && snapshot.availableOrganizations.length > 1 && (
                <select
                  aria-label={s.orgSwitcherLabel}
                  value={snapshot.organization.id}
                  onChange={(e) => setSelectedOrgId(e.target.value)}
                  className="px-3 py-1.5 rounded-[var(--radius-pill)] bg-[var(--color-white)] text-xs font-bold text-[var(--color-ink)] border border-[var(--color-border-hairline)]"
                >
                  {snapshot.availableOrganizations.map((org) => (
                    <option key={org.id} value={org.id}>
                      {org.name} ({org.type})
                    </option>
                  ))}
                </select>
              )}
              <Link
                href="/clinic/board"
                className="px-3 py-1.5 rounded-[var(--radius-pill)] bg-[var(--color-surface)] text-xs font-bold text-[var(--color-ink)]"
              >
                {dict.board.pageTitle}
              </Link>
              <Link
                href="/clinic/inbox"
                className="px-3 py-1.5 rounded-[var(--radius-pill)] bg-[var(--color-surface)] text-xs font-bold text-[var(--color-ink)]"
              >
                {dict.inbox.pageTitle}
              </Link>
              <button
                type="button"
                onClick={toggleLocale}
                className="px-3 py-1.5 rounded-[var(--radius-pill)] bg-[var(--color-surface)] text-xs font-bold text-[var(--color-ink)] cursor-pointer"
              >
                {locale === 'ar' ? 'EN' : 'عربي'}
              </button>
              <Link
                href="/clinic"
                className="px-3.5 py-1.5 rounded-[var(--radius-pill)] bg-[var(--color-primary)] text-[var(--color-on-primary)] text-xs font-bold"
              >
                {s.backToClinic}
              </Link>
            </div>
          }
        />

        <main className="flex-1 p-4 sm:p-6 space-y-5 overflow-y-auto">
          {snapshot && (
            <TrialBanner trial={computeTrialStatus(snapshot.organization.trialEndsAt)} locale={locale} />
          )}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <PillTabs
              tabs={tabs}
              activeTab={activeTab}
              onChange={(id) => setActiveTab(id as SettingsTab)}
            />
            {feedback && (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-[var(--radius-pill)] bg-[var(--color-accent)] text-[var(--color-ink)] text-xs font-bold">
                <Check className="w-3.5 h-3.5" />
                {feedback}
              </span>
            )}
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-[var(--color-status-critical-soft)] text-[var(--color-status-critical)] text-xs font-semibold">
              {error}
            </div>
          )}

          {isLoading || !snapshot ? (
            <LoadingSkeleton />
          ) : (
            <>
              {/* OVERVIEW & SPECIALTY TEMPLATE */}
              {activeTab === 'overview' && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <ModuleCard title={s.orgProfileTitle}>
                    <div className="space-y-3 mt-3">
                      <div className="inline-flex items-center gap-2 px-3 py-1 rounded-[var(--radius-pill)] bg-[var(--color-primary-soft)] text-[var(--color-primary)] text-xs font-bold">
                        <Clock className="w-3.5 h-3.5" />
                        <span>
                          {s.trialBadge} · {new Date(snapshot.organization.trialEndsAt).toLocaleDateString(locale === 'ar' ? 'ar-EG' : 'en-GB')}
                        </span>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-[var(--color-ink-muted)] mb-1">
                          {s.orgName}
                        </label>
                        <input
                          type="text"
                          value={orgName}
                          onChange={(e) => setOrgName(e.target.value)}
                          className="w-full px-3.5 py-2 rounded-[var(--radius-pill)] bg-[var(--color-surface)] border border-[var(--color-border-hairline)] text-sm text-[var(--color-ink)]"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-[var(--color-ink-muted)] mb-1">
                          {s.orgType}
                        </label>
                        <select
                          value={orgType}
                          onChange={(e) => setOrgType(e.target.value as ClinicOrgType)}
                          className="w-full px-3.5 py-2 rounded-[var(--radius-pill)] bg-[var(--color-surface)] border border-[var(--color-border-hairline)] text-sm text-[var(--color-ink)]"
                        >
                          <option value="solo">{s.typeSolo}</option>
                          <option value="multi_branch">{s.typeMultiBranch}</option>
                          <option value="center">{s.typeCenter}</option>
                        </select>
                      </div>

                      <button
                        type="button"
                        onClick={async () =>
                          applyResult(
                            await updateOrganizationAction(orgId, {
                              name: orgName,
                              type: orgType,
                              defaultLocale: locale,
                            })
                          )
                        }
                        className="px-4 py-2 rounded-[var(--radius-pill)] bg-[var(--color-primary)] text-[var(--color-on-primary)] text-xs font-bold cursor-pointer"
                      >
                        {s.saveBtn}
                      </button>
                    </div>
                  </ModuleCard>

                  <ModuleCard title={s.applyTemplateTitle}>
                    <div className="space-y-3 mt-3">
                      <p className="text-xs text-[var(--color-ink-muted)]">{s.applyTemplateHint}</p>
                      <select
                        value={selectedTemplateKey}
                        onChange={(e) => setSelectedTemplateKey(e.target.value)}
                        className="w-full px-3.5 py-2 rounded-[var(--radius-pill)] bg-[var(--color-surface)] border border-[var(--color-border-hairline)] text-sm text-[var(--color-ink)]"
                      >
                        {snapshot.specialties.map((sp) => (
                          <option key={sp.id} value={sp.key}>
                            {locale === 'ar' ? sp.nameAr : sp.nameEn}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={async () =>
                          applyResult(await applySpecialtyTemplateAction(orgId, selectedTemplateKey))
                        }
                        className="px-4 py-2 rounded-[var(--radius-pill)] bg-[var(--color-ink)] text-[var(--color-white)] text-xs font-bold cursor-pointer"
                      >
                        {s.applyTemplateBtn}
                      </button>
                    </div>
                  </ModuleCard>
                </div>
              )}

              {/* BRANCHES */}
              {activeTab === 'branches' && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <ModuleCard title={s.tabBranches}>
                    <div className="space-y-2 mt-3">
                      {snapshot.branches.length === 0 ? (
                        <p className="text-xs text-[var(--color-ink-muted)]">{s.emptyState}</p>
                      ) : (
                        snapshot.branches.map((b) => (
                          <div
                            key={b.id}
                            className="p-3 rounded-xl bg-[var(--color-surface)] border border-[var(--color-border-hairline)] flex items-center justify-between gap-2"
                          >
                            <div>
                              <div className="text-sm font-bold text-[var(--color-ink)]">
                                {locale === 'ar' ? b.nameAr : b.nameEn}
                              </div>
                              <div className="text-xs text-[var(--color-ink-muted)]">
                                {[b.area, b.address, b.phone].filter(Boolean).join(' · ')}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={async () => applyResult(await deleteBranchAction(orgId, b.id))}
                              className="p-1.5 rounded-full text-[var(--color-status-critical)] hover:bg-[var(--color-status-critical-soft)] cursor-pointer"
                              aria-label={s.deleteBtn}
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        ))
                      )}
                    </div>
                  </ModuleCard>

                  <ModuleCard title={s.addBranchTitle}>
                    <form
                      className="space-y-3 mt-3"
                      onSubmit={async (e) => {
                        e.preventDefault();
                        const res = await createBranchAction(orgId, branchForm);
                        applyResult(res);
                        if (res.success) setBranchForm({ nameAr: '', nameEn: '', area: '', address: '', phone: '' });
                      }}
                    >
                      <input
                        required
                        placeholder={s.branchNameAr}
                        value={branchForm.nameAr}
                        onChange={(e) => setBranchForm({ ...branchForm, nameAr: e.target.value })}
                        className="w-full px-3.5 py-2 rounded-[var(--radius-pill)] bg-[var(--color-surface)] border border-[var(--color-border-hairline)] text-xs"
                      />
                      <input
                        required
                        placeholder={s.branchNameEn}
                        value={branchForm.nameEn}
                        onChange={(e) => setBranchForm({ ...branchForm, nameEn: e.target.value })}
                        className="w-full px-3.5 py-2 rounded-[var(--radius-pill)] bg-[var(--color-surface)] border border-[var(--color-border-hairline)] text-xs"
                      />
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          placeholder={s.branchArea}
                          value={branchForm.area}
                          onChange={(e) => setBranchForm({ ...branchForm, area: e.target.value })}
                          className="w-full px-3.5 py-2 rounded-[var(--radius-pill)] bg-[var(--color-surface)] border border-[var(--color-border-hairline)] text-xs"
                        />
                        <input
                          placeholder={s.branchPhone}
                          value={branchForm.phone}
                          onChange={(e) => setBranchForm({ ...branchForm, phone: e.target.value })}
                          className="w-full px-3.5 py-2 rounded-[var(--radius-pill)] bg-[var(--color-surface)] border border-[var(--color-border-hairline)] text-xs"
                        />
                      </div>
                      <input
                        placeholder={s.branchAddress}
                        value={branchForm.address}
                        onChange={(e) => setBranchForm({ ...branchForm, address: e.target.value })}
                        className="w-full px-3.5 py-2 rounded-[var(--radius-pill)] bg-[var(--color-surface)] border border-[var(--color-border-hairline)] text-xs"
                      />
                      <button
                        type="submit"
                        className="px-4 py-2 rounded-[var(--radius-pill)] bg-[var(--color-primary)] text-[var(--color-on-primary)] text-xs font-bold cursor-pointer"
                      >
                        {s.addBtn}
                      </button>
                    </form>
                  </ModuleCard>
                </div>
              )}

              {/* PROVIDERS */}
              {activeTab === 'providers' && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <ModuleCard title={s.tabProviders}>
                    <div className="space-y-2 mt-3">
                      {snapshot.providers.length === 0 ? (
                        <p className="text-xs text-[var(--color-ink-muted)]">{s.emptyState}</p>
                      ) : (
                        snapshot.providers.map((p) => {
                          const sp = snapshot.specialties.find((x) => x.id === p.specialtyId);
                          return (
                            <div
                              key={p.id}
                              className="p-3 rounded-xl bg-[var(--color-surface)] border border-[var(--color-border-hairline)] flex items-center justify-between gap-2"
                            >
                              <div>
                                <div className="text-sm font-bold text-[var(--color-ink)]">
                                  {locale === 'ar' ? p.displayNameAr : p.displayNameEn}
                                </div>
                                <div className="text-xs text-[var(--color-ink-muted)]">
                                  {sp ? (locale === 'ar' ? sp.nameAr : sp.nameEn) : '—'} · {p.branchIds.length} {s.tabBranches}
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={async () => applyResult(await deleteProviderAction(orgId, p.id))}
                                className="p-1.5 rounded-full text-[var(--color-status-critical)] hover:bg-[var(--color-status-critical-soft)] cursor-pointer"
                                aria-label={s.deleteBtn}
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </ModuleCard>

                  <ModuleCard title={s.addProviderTitle}>
                    <form
                      className="space-y-3 mt-3"
                      onSubmit={async (e) => {
                        e.preventDefault();
                        const res = await createProviderAction(orgId, {
                          displayNameAr: providerForm.displayNameAr,
                          displayNameEn: providerForm.displayNameEn,
                          specialtyId: providerForm.specialtyId || null,
                          languages: ['ar', 'en'],
                          phone: providerForm.phone,
                          branchIds: providerForm.branchIds,
                        });
                        applyResult(res);
                        if (res.success) {
                          setProviderForm({
                            ...providerForm,
                            displayNameAr: '',
                            displayNameEn: '',
                            phone: '',
                          });
                        }
                      }}
                    >
                      <input
                        required
                        placeholder={s.providerNameAr}
                        value={providerForm.displayNameAr}
                        onChange={(e) => setProviderForm({ ...providerForm, displayNameAr: e.target.value })}
                        className="w-full px-3.5 py-2 rounded-[var(--radius-pill)] bg-[var(--color-surface)] border border-[var(--color-border-hairline)] text-xs"
                      />
                      <input
                        required
                        placeholder={s.providerNameEn}
                        value={providerForm.displayNameEn}
                        onChange={(e) => setProviderForm({ ...providerForm, displayNameEn: e.target.value })}
                        className="w-full px-3.5 py-2 rounded-[var(--radius-pill)] bg-[var(--color-surface)] border border-[var(--color-border-hairline)] text-xs"
                      />
                      <select
                        value={providerForm.specialtyId}
                        onChange={(e) => setProviderForm({ ...providerForm, specialtyId: e.target.value })}
                        className="w-full px-3.5 py-2 rounded-[var(--radius-pill)] bg-[var(--color-surface)] border border-[var(--color-border-hairline)] text-xs"
                      >
                        {snapshot.specialties.map((sp) => (
                          <option key={sp.id} value={sp.id}>
                            {locale === 'ar' ? sp.nameAr : sp.nameEn}
                          </option>
                        ))}
                      </select>
                      <button
                        type="submit"
                        className="px-4 py-2 rounded-[var(--radius-pill)] bg-[var(--color-primary)] text-[var(--color-on-primary)] text-xs font-bold cursor-pointer"
                      >
                        {s.addBtn}
                      </button>
                    </form>
                  </ModuleCard>
                </div>
              )}

              {/* WORKING HOURS */}
              {activeTab === 'hours' && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <ModuleCard title={s.tabHours}>
                    <div className="space-y-2 mt-3">
                      {snapshot.workingHours.length === 0 ? (
                        <p className="text-xs text-[var(--color-ink-muted)]">{s.emptyState}</p>
                      ) : (
                        snapshot.workingHours.map((w) => {
                          const prv = snapshot.providers.find((p) => p.id === w.providerId);
                          const br = snapshot.branches.find((b) => b.id === w.branchId);
                          return (
                            <div
                              key={w.id}
                              className="p-3 rounded-xl bg-[var(--color-surface)] border border-[var(--color-border-hairline)] flex items-center justify-between gap-2"
                            >
                              <div>
                                <div className="text-sm font-bold text-[var(--color-ink)]">
                                  {weekdays[w.weekday]} · {w.startTime}–{w.endTime} ({w.bookingMode})
                                </div>
                                <div className="text-xs text-[var(--color-ink-muted)]">
                                  {prv ? (locale === 'ar' ? prv.displayNameAr : prv.displayNameEn) : w.providerId} ·{' '}
                                  {br ? (locale === 'ar' ? br.nameAr : br.nameEn) : w.branchId}
                                  {w.capacity ? ` · cap ${w.capacity}` : ''}
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={async () => applyResult(await deleteWorkingHoursAction(orgId, w.id))}
                                className="p-1.5 rounded-full text-[var(--color-status-critical)] hover:bg-[var(--color-status-critical-soft)] cursor-pointer"
                                aria-label={s.deleteBtn}
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </ModuleCard>

                  <ModuleCard title={s.addHoursTitle}>
                    <form
                      className="space-y-3 mt-3"
                      onSubmit={async (e) => {
                        e.preventDefault();
                        applyResult(await createWorkingHoursAction(orgId, hoursForm));
                      }}
                    >
                      <div className="grid grid-cols-2 gap-2">
                        <select
                          value={hoursForm.providerId}
                          onChange={(e) => setHoursForm({ ...hoursForm, providerId: e.target.value })}
                          className="w-full px-3 py-2 rounded-[var(--radius-pill)] bg-[var(--color-surface)] border border-[var(--color-border-hairline)] text-xs"
                        >
                          {snapshot.providers.map((p) => (
                            <option key={p.id} value={p.id}>
                              {locale === 'ar' ? p.displayNameAr : p.displayNameEn}
                            </option>
                          ))}
                        </select>
                        <select
                          value={hoursForm.branchId}
                          onChange={(e) => setHoursForm({ ...hoursForm, branchId: e.target.value })}
                          className="w-full px-3 py-2 rounded-[var(--radius-pill)] bg-[var(--color-surface)] border border-[var(--color-border-hairline)] text-xs"
                        >
                          {snapshot.branches.map((b) => (
                            <option key={b.id} value={b.id}>
                              {locale === 'ar' ? b.nameAr : b.nameEn}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="grid grid-cols-3 gap-2">
                        <select
                          value={hoursForm.weekday}
                          onChange={(e) => setHoursForm({ ...hoursForm, weekday: Number(e.target.value) })}
                          className="w-full px-3 py-2 rounded-[var(--radius-pill)] bg-[var(--color-surface)] border border-[var(--color-border-hairline)] text-xs"
                        >
                          {weekdays.map((day, idx) => (
                            <option key={day} value={idx}>
                              {day}
                            </option>
                          ))}
                        </select>
                        <input
                          value={hoursForm.startTime}
                          onChange={(e) => setHoursForm({ ...hoursForm, startTime: e.target.value })}
                          placeholder="17:00"
                          className="w-full px-3 py-2 rounded-[var(--radius-pill)] bg-[var(--color-surface)] border border-[var(--color-border-hairline)] text-xs"
                        />
                        <input
                          value={hoursForm.endTime}
                          onChange={(e) => setHoursForm({ ...hoursForm, endTime: e.target.value })}
                          placeholder="21:00"
                          className="w-full px-3 py-2 rounded-[var(--radius-pill)] bg-[var(--color-surface)] border border-[var(--color-border-hairline)] text-xs"
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <select
                          value={hoursForm.bookingMode}
                          onChange={(e) => setHoursForm({ ...hoursForm, bookingMode: e.target.value as BookingMode })}
                          className="w-full px-3 py-2 rounded-[var(--radius-pill)] bg-[var(--color-surface)] border border-[var(--color-border-hairline)] text-xs"
                        >
                          <option value="slots">{s.modeSlots}</option>
                          <option value="queue">{s.modeQueue}</option>
                          <option value="hybrid">{s.modeHybrid}</option>
                          <option value="waves">{s.modeWaves}</option>
                        </select>
                        <input
                          type="number"
                          min={1}
                          value={hoursForm.capacity}
                          onChange={(e) => setHoursForm({ ...hoursForm, capacity: Number(e.target.value) })}
                          placeholder={s.capacityLabel}
                          className="w-full px-3 py-2 rounded-[var(--radius-pill)] bg-[var(--color-surface)] border border-[var(--color-border-hairline)] text-xs"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={!hoursForm.providerId || !hoursForm.branchId}
                        className="px-4 py-2 rounded-[var(--radius-pill)] bg-[var(--color-primary)] text-[var(--color-on-primary)] text-xs font-bold cursor-pointer disabled:opacity-50"
                      >
                        {s.addBtn}
                      </button>
                    </form>
                  </ModuleCard>
                </div>
              )}

              {/* VISIT TYPES */}
              {activeTab === 'visitTypes' && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <ModuleCard title={s.tabVisitTypes}>
                    <div className="space-y-2 mt-3">
                      {snapshot.visitTypes.length === 0 ? (
                        <p className="text-xs text-[var(--color-ink-muted)]">{s.emptyState}</p>
                      ) : (
                        snapshot.visitTypes.map((vt) => (
                          <div
                            key={vt.id}
                            className="p-3 rounded-xl bg-[var(--color-surface)] border border-[var(--color-border-hairline)] flex items-center justify-between gap-2"
                          >
                            <div>
                              <div className="text-sm font-bold text-[var(--color-ink)]">
                                {locale === 'ar' ? vt.nameAr : vt.nameEn}
                              </div>
                              <div className="text-xs text-[var(--color-ink-muted)] font-mono">
                                {vt.durationMin}m · {vt.priceEgp} EGP
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={async () => applyResult(await deleteVisitTypeAction(orgId, vt.id))}
                              className="p-1.5 rounded-full text-[var(--color-status-critical)] hover:bg-[var(--color-status-critical-soft)] cursor-pointer"
                              aria-label={s.deleteBtn}
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        ))
                      )}
                    </div>
                  </ModuleCard>

                  <ModuleCard title={s.addVisitTypeTitle}>
                    <form
                      className="space-y-3 mt-3"
                      onSubmit={async (e) => {
                        e.preventDefault();
                        const res = await createVisitTypeAction(orgId, {
                          ...visitTypeForm,
                          color: '#0F6B6E',
                        });
                        applyResult(res);
                        if (res.success) {
                          setVisitTypeForm({
                            nameAr: '',
                            nameEn: '',
                            durationMin: 15,
                            priceEgp: 400,
                            requiresPriorVisit: false,
                            bookableByBot: true,
                          });
                        }
                      }}
                    >
                      <input
                        required
                        placeholder={s.visitNameAr}
                        value={visitTypeForm.nameAr}
                        onChange={(e) => setVisitTypeForm({ ...visitTypeForm, nameAr: e.target.value })}
                        className="w-full px-3.5 py-2 rounded-[var(--radius-pill)] bg-[var(--color-surface)] border border-[var(--color-border-hairline)] text-xs"
                      />
                      <input
                        required
                        placeholder={s.visitNameEn}
                        value={visitTypeForm.nameEn}
                        onChange={(e) => setVisitTypeForm({ ...visitTypeForm, nameEn: e.target.value })}
                        className="w-full px-3.5 py-2 rounded-[var(--radius-pill)] bg-[var(--color-surface)] border border-[var(--color-border-hairline)] text-xs"
                      />
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="number"
                          min={5}
                          max={240}
                          value={visitTypeForm.durationMin}
                          onChange={(e) => setVisitTypeForm({ ...visitTypeForm, durationMin: Number(e.target.value) })}
                          placeholder={s.durationMin}
                          className="w-full px-3.5 py-2 rounded-[var(--radius-pill)] bg-[var(--color-surface)] border border-[var(--color-border-hairline)] text-xs"
                        />
                        <input
                          type="number"
                          min={0}
                          value={visitTypeForm.priceEgp}
                          onChange={(e) => setVisitTypeForm({ ...visitTypeForm, priceEgp: Number(e.target.value) })}
                          placeholder={s.priceEgpInfo}
                          className="w-full px-3.5 py-2 rounded-[var(--radius-pill)] bg-[var(--color-surface)] border border-[var(--color-border-hairline)] text-xs"
                        />
                      </div>
                      <button
                        type="submit"
                        className="px-4 py-2 rounded-[var(--radius-pill)] bg-[var(--color-primary)] text-[var(--color-on-primary)] text-xs font-bold cursor-pointer"
                      >
                        {s.addBtn}
                      </button>
                    </form>
                  </ModuleCard>
                </div>
              )}

              {/* BOOKING RULES & AUTOMATION */}
              {activeTab === 'rules' && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <ModuleCard title={s.bookingRulesTitle}>
                    <div className="space-y-3 mt-3">
                      <div className="grid grid-cols-2 gap-3 text-xs">
                        <label className="space-y-1">
                          <span className="text-[var(--color-ink-muted)] font-semibold">{s.dailyCapacity}</span>
                          <input
                            type="number"
                            value={snapshot.bookingRules.daily_capacity}
                            onChange={(e) =>
                              setSnapshot({
                                ...snapshot,
                                bookingRules: { ...snapshot.bookingRules, daily_capacity: Number(e.target.value) },
                              })
                            }
                            className="w-full px-3 py-2 rounded-[var(--radius-pill)] bg-[var(--color-surface)] border border-[var(--color-border-hairline)]"
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="text-[var(--color-ink-muted)] font-semibold">{s.urgentReserved}</span>
                          <input
                            type="number"
                            value={snapshot.bookingRules.urgent_reserved}
                            onChange={(e) =>
                              setSnapshot({
                                ...snapshot,
                                bookingRules: { ...snapshot.bookingRules, urgent_reserved: Number(e.target.value) },
                              })
                            }
                            className="w-full px-3 py-2 rounded-[var(--radius-pill)] bg-[var(--color-surface)] border border-[var(--color-border-hairline)]"
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="text-[var(--color-ink-muted)] font-semibold">{s.minNoticeMin}</span>
                          <input
                            type="number"
                            value={snapshot.bookingRules.min_notice_minutes}
                            onChange={(e) =>
                              setSnapshot({
                                ...snapshot,
                                bookingRules: { ...snapshot.bookingRules, min_notice_minutes: Number(e.target.value) },
                              })
                            }
                            className="w-full px-3 py-2 rounded-[var(--radius-pill)] bg-[var(--color-surface)] border border-[var(--color-border-hairline)]"
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="text-[var(--color-ink-muted)] font-semibold">{s.followupFreeDays}</span>
                          <input
                            type="number"
                            value={snapshot.bookingRules.followup_free_within_days}
                            onChange={(e) =>
                              setSnapshot({
                                ...snapshot,
                                bookingRules: {
                                  ...snapshot.bookingRules,
                                  followup_free_within_days: Number(e.target.value),
                                },
                              })
                            }
                            className="w-full px-3 py-2 rounded-[var(--radius-pill)] bg-[var(--color-surface)] border border-[var(--color-border-hairline)]"
                          />
                        </label>
                      </div>
                      <button
                        type="button"
                        onClick={async () => applyResult(await saveBookingRulesAction(orgId, snapshot.bookingRules))}
                        className="px-4 py-2 rounded-[var(--radius-pill)] bg-[var(--color-primary)] text-[var(--color-on-primary)] text-xs font-bold cursor-pointer"
                      >
                        {s.saveBtn}
                      </button>
                    </div>
                  </ModuleCard>

                  <ModuleCard title={s.automationTitle}>
                    <div className="space-y-3 mt-3 text-xs">
                      <label className="block space-y-1">
                        <span className="text-[var(--color-ink-muted)] font-semibold">{s.autonomyLevel}</span>
                        <select
                          value={snapshot.automationSettings.botAutonomyLevel}
                          onChange={(e) =>
                            setSnapshot({
                              ...snapshot,
                              automationSettings: {
                                ...snapshot.automationSettings,
                                botAutonomyLevel: Number(e.target.value) as BotAutonomyLevel,
                              },
                            })
                          }
                          className="w-full px-3.5 py-2 rounded-[var(--radius-pill)] bg-[var(--color-surface)] border border-[var(--color-border-hairline)]"
                        >
                          <option value={1}>{s.autonomy1}</option>
                          <option value={2}>{s.autonomy2}</option>
                          <option value={3}>{s.autonomy3}</option>
                        </select>
                      </label>

                      <div className="grid grid-cols-2 gap-3">
                        <label className="space-y-1">
                          <span className="text-[var(--color-ink-muted)] font-semibold">{s.reminderHoursBefore}</span>
                          <input
                            type="number"
                            min={1}
                            max={168}
                            value={snapshot.automationSettings.reminderHoursBefore}
                            onChange={(e) =>
                              setSnapshot({
                                ...snapshot,
                                automationSettings: {
                                  ...snapshot.automationSettings,
                                  reminderHoursBefore: Number(e.target.value),
                                },
                              })
                            }
                            className="w-full px-3 py-2 rounded-[var(--radius-pill)] bg-[var(--color-surface)] border border-[var(--color-border-hairline)]"
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="text-[var(--color-ink-muted)] font-semibold">{s.delayThresholdMin}</span>
                          <input
                            type="number"
                            min={5}
                            max={180}
                            value={snapshot.automationSettings.delayThresholdMin}
                            onChange={(e) =>
                              setSnapshot({
                                ...snapshot,
                                automationSettings: {
                                  ...snapshot.automationSettings,
                                  delayThresholdMin: Number(e.target.value),
                                },
                              })
                            }
                            className="w-full px-3 py-2 rounded-[var(--radius-pill)] bg-[var(--color-surface)] border border-[var(--color-border-hairline)]"
                          />
                        </label>
                      </div>

                      <button
                        type="button"
                        onClick={async () =>
                          applyResult(await saveAutomationSettingsAction(orgId, snapshot.automationSettings))
                        }
                        className="px-4 py-2 rounded-[var(--radius-pill)] bg-[var(--color-primary)] text-[var(--color-on-primary)] text-xs font-bold cursor-pointer"
                      >
                        {s.saveBtn}
                      </button>
                    </div>
                  </ModuleCard>

                  <div className="lg:col-span-2">
                    <ClinicInsightsCard orgId={orgId} locale={locale} />
                  </div>
                </div>
              )}
            </>
          )}
        </main>
      </AppFrame>
    </div>
  );
}
