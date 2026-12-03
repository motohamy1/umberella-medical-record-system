'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { AppFrame } from '@/components/primitives/AppFrame';
import {
  TimePicker,
  formatDurationBadge,
  formatTime12h,
} from '@/components/primitives/DateTimePickers';
import { NotchHeader } from '@/components/primitives/NotchHeader';
import {
  ChipToggle,
  CustomSelect,
  FieldGroup,
  SegmentedControl,
  TextArea,
  TextInput,
  ToggleSwitch,
} from '@/components/primitives/FormControls';
import { LoadingSkeleton } from '@/components/state/LoadingSkeleton';
import { getDictionary, type Locale } from '@/i18n';
import { applyDocumentLocale, getClientLocale, setClientLocale } from '@/i18n/client';
import {
  bulkReplaceWorkingHoursAction,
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
  updateWorkingHoursAction,
} from '@/modules/config/actions';
import type { ClinicConfigurationSnapshot } from '@/modules/config/repository';
import {
  getShiftDurationMinutes,
  isOvernightShift,
  isValidWorkingShift,
  type BookingMode,
  type BotAutonomyLevel,
  type ClinicOrgType,
  type FollowupPolicyMode,
} from '@/modules/config/schemas';
import {
  saveTelegramChannelAction,
  saveWhatsAppChannelAction,
} from '@/modules/bot/actions';
import {
  createStaffInvitationAction,
  listTeamAction,
  removeMembershipAction,
  revokeInvitationAction,
} from '@/modules/team/actions';
import type { StaffInvitationRecord, TeamMemberRecord } from '@/modules/team/repository';
import type { StaffRole } from '@/lib/auth/role';
import {
  Bell,
  Building2,
  CalendarClock,
  Check,
  Copy,
  MessageSquare,
  Pencil,
  Plus,
  Send,
  Shield,
  Trash2,
  Users,
} from 'lucide-react';

type SettingsSection = 'clinic' | 'schedule' | 'channels' | 'team';

const WEEKDAYS_AR = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const WEEKDAYS_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function ClinicSettingsWorkspace({
  embedded = false,
  externalLocale,
  canManageTeam = true,
  canManageSettings = true,
}: {
  embedded?: boolean;
  externalLocale?: Locale;
  canManageTeam?: boolean;
  canManageSettings?: boolean;
} = {}) {
  const [internalLocale, setLocale] = useState<Locale>(() =>
    typeof window !== 'undefined' ? getClientLocale() : 'ar'
  );
  const locale = externalLocale ?? internalLocale;
  const [section, setSection] = useState<SettingsSection>(canManageSettings ? 'clinic' : 'team');
  const [snapshot, setSnapshot] = useState<ClinicConfigurationSnapshot | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Clinic & Branches
  const [orgName, setOrgName] = useState('');
  const [orgType, setOrgType] = useState<ClinicOrgType>('solo');
  const [branchForm, setBranchForm] = useState({ nameAr: '', area: '', address: '', phone: '' });
  const [providerForm, setProviderForm] = useState({ displayNameAr: '', phone: '', branchIds: [] as string[] });

  // Schedule & Pricing
  const [visitTypeForm, setVisitTypeForm] = useState({
    nameAr: '',
    durationMin: 20,
    priceEgp: 400,
    requiresPriorVisit: false,
  });
  const [hoursForm, setHoursForm] = useState({
    providerId: '',
    branchId: '',
    weekday: 6,
    startTime: '14:00',
    endTime: '21:00',
    bookingMode: 'hybrid' as BookingMode,
    capacity: 24,
  });
  const [editingHoursId, setEditingHoursId] = useState<string | null>(null);

  // Channels & Notifications
  const [waForm, setWaForm] = useState({ displayName: 'WhatsApp Clinic', phoneNumberId: '', accessToken: '' });
  const [waSaved, setWaSaved] = useState<{ accountId: string; verifyToken: string } | null>(null);
  const [tgForm, setTgForm] = useState({ displayName: 'Telegram Bot', botUsername: '', botToken: '' });
  const [tgSaved, setTgSaved] = useState<{ accountId: string; webhookSecret: string } | null>(null);

  // Team & Access
  const [members, setMembers] = useState<TeamMemberRecord[]>([]);
  const [invitations, setInvitations] = useState<StaffInvitationRecord[]>([]);
  const [inviteForm, setInviteForm] = useState({
    inviteeName: '',
    phone: '',
    email: '',
    role: 'secretary' as 'admin' | 'doctor' | 'secretary' | 'nurse',
    branchScopeIds: [] as string[],
  });
  const [generatedInvite, setGeneratedInvite] = useState<{
    invitePath: string;
    whatsappShareUrl: string;
  } | null>(null);

  const dict = getDictionary(locale);
  const s = dict.settings;
  const isAr = locale === 'ar';
  const weekdays = isAr ? WEEKDAYS_AR : WEEKDAYS_EN;

  useEffect(() => {
    applyDocumentLocale(locale);
  }, [locale]);

  const syncDefaults = (data: ClinicConfigurationSnapshot) => {
    setOrgName(data.organization.name);
    setOrgType(data.organization.type);
    setProviderForm((p) => ({
      ...p,
      branchIds: p.branchIds.length > 0 ? p.branchIds : data.branches[0] ? [data.branches[0].id] : [],
    }));
    setHoursForm((h) => ({
      ...h,
      providerId: h.providerId || data.providers[0]?.id || '',
      branchId: h.branchId || data.branches[0]?.id || '',
    }));
  };

  const loadTeam = useCallback(
    async (orgId: string) => {
      if (!canManageTeam) return;
      const res = await listTeamAction(orgId);
      if (res.success && res.data) {
        setMembers(res.data.members);
        setInvitations(res.data.invitations);
      }
    },
    [canManageTeam]
  );

  useEffect(() => {
    let cancelled = false;
    fetchClinicConfigAction()
      .then((res) => {
        if (cancelled) return;
        if (res.success && res.data) {
          setSnapshot(res.data);
          syncDefaults(res.data);
          void loadTeam(res.data.organization.id);
        } else {
          setError(res.error || 'Failed to load settings');
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [loadTeam]);

  const applyResult = (res: { success: boolean; data?: ClinicConfigurationSnapshot; error?: string }) => {
    if (res.success && res.data) {
      setSnapshot(res.data);
      syncDefaults(res.data);
      setError(null);
      setFeedback(s.savedSuccess);
      setTimeout(() => setFeedback(null), 2500);
    } else {
      setError(res.error || 'Operation failed');
    }
  };

  if (isLoading || !snapshot) {
    return <LoadingSkeleton />;
  }

  const orgId = snapshot.organization.id;
  const auto = snapshot.automationSettings;

  const content = (
    <div className="space-y-4">
      <div className="rounded-[var(--radius-card)] glass-card p-3.5 flex flex-wrap items-center justify-between gap-3">
        <SegmentedControl
          value={section}
          onChange={setSection}
          options={[
            ...(canManageSettings
              ? [
                  { id: 'clinic' as const, label: isAr ? 'العيادة والفروع' : 'Clinic & Branches', icon: <Building2 className="w-3.5 h-3.5" /> },
                  { id: 'schedule' as const, label: isAr ? 'المواعيد والأسعار' : 'Schedule & Pricing', icon: <CalendarClock className="w-3.5 h-3.5" /> },
                  { id: 'channels' as const, label: isAr ? 'واتساب والإشعارات' : 'Channels & Alerts', icon: <Bell className="w-3.5 h-3.5" /> },
                ]
              : []),
            ...(canManageTeam
              ? [{ id: 'team' as const, label: isAr ? 'الفريق والصلاحيات' : 'Team & Access', icon: <Users className="w-3.5 h-3.5" /> }]
              : []),
          ]}
        />

        {feedback && (
          <span className="px-3 py-1 rounded-full bg-[var(--color-brand-sage-soft)] text-[var(--color-status-success-ink)] text-xs font-bold inline-flex items-center gap-1">
            <Check className="w-3.5 h-3.5" />
            {feedback}
          </span>
        )}
      </div>

      {error && (
        <div className="p-3 rounded-[14px] bg-[var(--color-status-critical-soft)] text-[var(--color-status-critical-ink)] text-xs font-semibold">
          {error}
        </div>
      )}

      {/* SECTION 1: CLINIC & BRANCHES */}
      {section === 'clinic' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <section className="rounded-[var(--radius-card)] glass-card p-5 space-y-4">
            <h2 className="text-sm font-bold text-[var(--color-ink)]">{isAr ? 'بيانات العيادة' : 'Clinic Profile'}</h2>
            <FieldGroup label={s.orgName}>
              <TextInput value={orgName} onChange={(e) => setOrgName(e.target.value)} />
            </FieldGroup>
            <FieldGroup label={s.orgType}>
              <CustomSelect
                value={orgType}
                options={[
                  { value: 'solo', label: s.typeSolo },
                  { value: 'multi_branch', label: s.typeMultiBranch },
                  { value: 'center', label: s.typeCenter },
                ]}
                onChange={(v) => setOrgType(v as ClinicOrgType)}
              />
            </FieldGroup>
            <button
              type="button"
              onClick={async () =>
                applyResult(
                  await updateOrganizationAction(orgId, {
                    name: orgName,
                    type: orgType,
                    defaultLocale: snapshot.organization.defaultLocale,
                  })
                )
              }
              className="px-5 py-2.5 rounded-[var(--radius-pill)] glass-primary text-[var(--color-on-primary)] text-xs font-bold cursor-pointer active:scale-[0.96] transition-[transform,filter] duration-150 ease-out hover:brightness-95"
            >
              {s.saveBtn}
            </button>
          </section>

          <section className="rounded-[var(--radius-card)] glass-card p-5 space-y-4">
            <h2 className="text-sm font-bold text-[var(--color-ink)]">
              {s.tabBranches} ({snapshot.branches.length})
            </h2>
            <div className="space-y-2">
              {snapshot.branches.map((b) => (
                <div
                  key={b.id}
                  className="p-3 rounded-[12px] bg-[var(--color-white)]/55 border border-white/75 shadow-[var(--shadow-border)] flex items-center justify-between text-xs"
                >
                  <div>
                    <div className="font-bold text-[var(--color-ink)]">{isAr ? b.nameAr : b.nameEn}</div>
                    <div className="text-[11px] text-[var(--color-ink-muted)]">{b.area || b.address || '—'}</div>
                  </div>
                  {snapshot.branches.length > 1 && (
                    <button
                      type="button"
                      onClick={async () => applyResult(await deleteBranchAction(orgId, b.id))}
                      className="text-[var(--color-status-critical-ink)] cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <TextInput
                placeholder={isAr ? 'اسم الفرع' : 'Branch name'}
                value={branchForm.nameAr}
                onChange={(e) => setBranchForm({ ...branchForm, nameAr: e.target.value })}
              />
              <TextInput
                placeholder={isAr ? 'المنطقة / العنوان' : 'Area / Address'}
                value={branchForm.area}
                onChange={(e) => setBranchForm({ ...branchForm, area: e.target.value })}
              />
              <button
                type="button"
                onClick={async () => {
                  if (!branchForm.nameAr.trim()) return;
                  applyResult(
                    await createBranchAction(orgId, {
                      nameAr: branchForm.nameAr,
                      nameEn: branchForm.nameAr,
                      area: branchForm.area,
                      address: branchForm.area,
                      phone: branchForm.phone,
                    })
                  );
                  setBranchForm({ nameAr: '', area: '', address: '', phone: '' });
                }}
                className="h-10 px-4 rounded-[var(--radius-pill)] glass-dark text-[var(--color-white)] text-xs font-bold cursor-pointer active:scale-[0.96] transition-transform duration-150 ease-out"
              >
                {s.addBtn}
              </button>
            </div>
          </section>

          <section className="lg:col-span-2 rounded-[var(--radius-card)] glass-card p-5 space-y-4">
            <h2 className="text-sm font-bold text-[var(--color-ink)]">
              {s.tabProviders} ({snapshot.providers.length})
            </h2>
            <p className="text-xs text-[var(--color-ink-muted)]">
              {isAr
                ? 'تسجيل رقم واتساب الطبيب يسمح له بإرسال فويس نوت أو رسالة على واتساب لتعديل الجدول فوراً.'
                : 'Registering the doctor WhatsApp number enables voice/text timeline updates directly from WhatsApp.'}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {snapshot.providers.map((p) => (
                <div
                  key={p.id}
                  className="p-3 rounded-[12px] bg-[var(--color-white)]/55 border border-white/75 shadow-[var(--shadow-border)] flex items-center justify-between text-xs"
                >
                  <div>
                    <div className="font-bold text-[var(--color-ink)]">{isAr ? p.displayNameAr : p.displayNameEn}</div>
                    <div className="text-[11px] text-[var(--color-ink-muted)] font-mono">{p.phone || 'No WhatsApp linked'}</div>
                  </div>
                  {snapshot.providers.length > 1 && (
                    <button
                      type="button"
                      onClick={async () => applyResult(await deleteProviderAction(orgId, p.id))}
                      className="text-[var(--color-status-critical-ink)] cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 max-w-2xl">
              <TextInput
                placeholder={isAr ? 'اسم الطبيب' : 'Doctor name'}
                value={providerForm.displayNameAr}
                onChange={(e) => setProviderForm({ ...providerForm, displayNameAr: e.target.value })}
              />
              <TextInput
                dir="ltr"
                placeholder={isAr ? 'رقم واتساب الطبيب (010...)' : 'Doctor WhatsApp (010...)'}
                value={providerForm.phone}
                onChange={(e) => setProviderForm({ ...providerForm, phone: e.target.value })}
              />
              <button
                type="button"
                onClick={async () => {
                  if (!providerForm.displayNameAr.trim()) return;
                  applyResult(
                    await createProviderAction(orgId, {
                      displayNameAr: providerForm.displayNameAr,
                      displayNameEn: providerForm.displayNameAr,
                      phone: providerForm.phone,
                      languages: ['ar', 'en'],
                      branchIds: providerForm.branchIds,
                    })
                  );
                  setProviderForm({ ...providerForm, displayNameAr: '', phone: '' });
                }}
                className="h-10 px-4 rounded-[var(--radius-pill)] glass-dark text-[var(--color-white)] text-xs font-bold cursor-pointer active:scale-[0.96] transition-transform duration-150 ease-out"
              >
                {s.addBtn}
              </button>
            </div>
          </section>
        </div>
      )}

      {/* SECTION 2: SCHEDULE & PRICING */}
      {section === 'schedule' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <section className="rounded-[var(--radius-card)] glass-card p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-[var(--color-ink)]">{s.tabHours}</h2>
              {editingHoursId && (
                <span className="px-2.5 py-0.5 rounded-full bg-[var(--color-brand-teal-soft)] text-[var(--color-primary-ink)] text-[11px] font-bold">
                  {isAr ? `تعديل ${weekdays[hoursForm.weekday]}` : `Editing ${weekdays[hoursForm.weekday]}`}
                </span>
              )}
            </div>

            <div className="space-y-2 max-h-60 overflow-y-auto">
              {snapshot.workingHours.map((w) => {
                const isEditingRow = editingHoursId === w.id;
                return (
                  <div
                    key={w.id}
                    className={`p-3 rounded-[12px] border flex items-center justify-between gap-2 text-xs transition-colors ${
                      isEditingRow
                        ? 'bg-[var(--color-brand-teal-soft)]/50 border-[var(--color-primary-border)]'
                        : 'bg-[var(--color-surface)] border-[var(--color-border-hairline)]'
                    }`}
                  >
                    <span className="font-bold">
                      {weekdays[w.weekday]} · {formatTime12h(w.startTime, locale)} – {formatTime12h(w.endTime, locale)}
                      {isOvernightShift(w.startTime, w.endTime) ? ' (+1)' : ''}{' '}
                      <span className="text-[var(--color-ink-muted)] font-normal">({w.bookingMode})</span>
                    </span>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingHoursId(w.id);
                          setError(null);
                          setHoursForm({
                            providerId: w.providerId,
                            branchId: w.branchId,
                            weekday: w.weekday,
                            startTime: w.startTime,
                            endTime: w.endTime,
                            bookingMode: w.bookingMode,
                            capacity: w.capacity ?? 24,
                          });
                        }}
                        title={isAr ? 'تعديل' : 'Edit'}
                        aria-label={isAr ? 'تعديل الموعد' : 'Edit shift'}
                        className="p-1.5 rounded-[8px] hover:bg-[var(--color-white)] text-[var(--color-ink-muted)] hover:text-[var(--color-ink)] cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          if (editingHoursId === w.id) setEditingHoursId(null);
                          applyResult(await deleteWorkingHoursAction(orgId, w.id));
                        }}
                        title={isAr ? 'حذف' : 'Delete'}
                        aria-label={isAr ? 'حذف الموعد' : 'Delete shift'}
                        className="p-1.5 rounded-[8px] hover:bg-[var(--color-status-critical-soft)] text-[var(--color-status-critical-ink)] cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <FieldGroup label={isAr ? 'اليوم' : 'Weekday'}>
                <CustomSelect
                  value={String(hoursForm.weekday)}
                  options={weekdays.map((d, i) => ({ value: String(i), label: d }))}
                  onChange={(v) => setHoursForm({ ...hoursForm, weekday: Number(v) })}
                />
              </FieldGroup>
              <FieldGroup label={isAr ? 'نظام الحجز' : 'Booking Mode'}>
                <CustomSelect
                  value={hoursForm.bookingMode}
                  options={[
                    { value: 'slots', label: s.modeSlots },
                    { value: 'queue', label: s.modeQueue },
                    { value: 'waves', label: s.modeWaves },
                    { value: 'hybrid', label: s.modeHybrid },
                  ]}
                  onChange={(v) => setHoursForm({ ...hoursForm, bookingMode: v as BookingMode })}
                />
              </FieldGroup>
              <FieldGroup label={isAr ? 'بداية العمل' : 'Opens'}>
                <TimePicker
                  value={hoursForm.startTime}
                  locale={locale}
                  onChange={(val) => {
                    setError(null);
                    setHoursForm((h) => ({ ...h, startTime: val }));
                  }}
                />
              </FieldGroup>
              <FieldGroup label={isAr ? 'نهاية العمل' : 'Closes'}>
                <TimePicker
                  value={hoursForm.endTime}
                  locale={locale}
                  onChange={(val) => {
                    setError(null);
                    setHoursForm((h) => ({ ...h, endTime: val }));
                  }}
                />
              </FieldGroup>
            </div>

            {isOvernightShift(hoursForm.startTime, hoursForm.endTime) &&
              isValidWorkingShift(hoursForm.startTime, hoursForm.endTime) && (
                <div className="px-3 py-1.5 rounded-[10px] bg-[var(--color-brand-teal-soft)] text-[var(--color-primary-ink)] text-[11px] font-bold">
                  {isAr
                    ? `يمتد لبعد منتصف الليل (اليوم التالي) · ${formatDurationBadge(getShiftDurationMinutes(hoursForm.startTime, hoursForm.endTime), 'ar')}`
                    : `Extends past midnight (next day) · ${formatDurationBadge(getShiftDurationMinutes(hoursForm.startTime, hoursForm.endTime), 'en')}`}
                </div>
              )}

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={async () => {
                  if (!hoursForm.providerId || !hoursForm.branchId) {
                    setError(
                      isAr
                        ? 'يرجى التأكد من وجود فرع وطبيب قبل حفظ المواعيد.'
                        : 'Select a branch and clinician first.'
                    );
                    return;
                  }
                  if (!isValidWorkingShift(hoursForm.startTime, hoursForm.endTime)) {
                    setError(
                      isAr
                        ? 'وقت الإغلاق يجب أن يكون بعد وقت الفتح (أو حتى 6:00 ص لليوم التالي للشيفت الليلي).'
                        : 'Closing time must be after opening time (or up to 6:00 AM next day for overnight shifts).'
                    );
                    return;
                  }
                  if (editingHoursId) {
                    const res = await updateWorkingHoursAction(orgId, editingHoursId, {
                      weekday: hoursForm.weekday,
                      startTime: hoursForm.startTime,
                      endTime: hoursForm.endTime,
                      bookingMode: hoursForm.bookingMode,
                      capacity: hoursForm.capacity,
                    });
                    if (res.success) setEditingHoursId(null);
                    applyResult(res);
                  } else {
                    applyResult(await createWorkingHoursAction(orgId, hoursForm));
                  }
                }}
                className="px-4 py-2 rounded-[var(--radius-pill)] glass-dark text-[var(--color-white)] text-xs font-bold cursor-pointer active:scale-[0.96] transition-transform duration-150 ease-out"
              >
                {editingHoursId ? (isAr ? 'حفظ التعديل' : 'Save Changes') : s.addBtn}
              </button>

              {editingHoursId && (
                <button
                  type="button"
                  onClick={() => setEditingHoursId(null)}
                  className="px-3.5 py-2 rounded-[12px] bg-[var(--color-white)]/55 border border-white/75 shadow-[var(--shadow-border)] text-xs font-bold text-[var(--color-ink)] cursor-pointer"
                >
                  {isAr ? 'إلغاء' : 'Cancel'}
                </button>
              )}

              <button
                type="button"
                onClick={async () => {
                  if (!hoursForm.providerId || !hoursForm.branchId) return;
                  if (!isValidWorkingShift(hoursForm.startTime, hoursForm.endTime)) {
                    setError(
                      isAr
                        ? 'وقت الإغلاق يجب أن يكون بعد وقت الفتح (أو حتى 6:00 ص لليوم التالي للشيفت الليلي).'
                        : 'Closing time must be after opening time (or up to 6:00 AM next day for overnight shifts).'
                    );
                    return;
                  }
                  const openDays = Array.from(
                    new Set(
                      snapshot.workingHours
                        .filter(
                          (w) =>
                            w.providerId === hoursForm.providerId &&
                            w.branchId === hoursForm.branchId
                        )
                        .map((w) => w.weekday)
                    )
                  );
                  const weekdaysToUpdate = openDays.length > 0 ? openDays : [6, 0, 1, 2, 3, 4];
                  setEditingHoursId(null);
                  applyResult(
                    await bulkReplaceWorkingHoursAction(orgId, {
                      providerId: hoursForm.providerId,
                      branchId: hoursForm.branchId,
                      weekdays: weekdaysToUpdate,
                      startTime: hoursForm.startTime,
                      endTime: hoursForm.endTime,
                      bookingMode: hoursForm.bookingMode,
                      capacity: hoursForm.capacity,
                    })
                  );
                }}
                className="px-3.5 py-2 rounded-[12px] bg-[var(--color-surface)] hover:bg-[var(--color-brand-teal-soft)] border border-[var(--color-border-hairline)] text-xs font-bold text-[var(--color-primary-ink)] cursor-pointer"
              >
                {isAr ? 'تطبيق نفس المواعيد على كل الأيام المفتوحة' : 'Apply to all open days'}
              </button>
            </div>
          </section>

          <section className="rounded-[var(--radius-card)] glass-card p-5 space-y-4">
            <h2 className="text-sm font-bold text-[var(--color-ink)]">
              {s.tabVisitTypes} & {isAr ? 'سياسة الإعادة' : 'Follow-Up Policy'}
            </h2>
            <div className="space-y-2 max-h-44 overflow-y-auto">
              {snapshot.visitTypes.map((v) => (
                <div
                  key={v.id}
                  className="p-2.5 rounded-[12px] bg-[var(--color-white)]/55 border border-white/75 shadow-[var(--shadow-border)] flex items-center justify-between text-xs"
                >
                  <span className="font-bold">
                    {isAr ? v.nameAr : v.nameEn} · {v.durationMin}m · {v.priceEgp} EGP
                  </span>
                  <button
                    type="button"
                    onClick={async () => applyResult(await deleteVisitTypeAction(orgId, v.id))}
                    className="text-[var(--color-status-critical-ink)] cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
            <div className="grid grid-cols-4 gap-2">
              <TextInput
                className="col-span-2"
                placeholder={isAr ? 'اسم الزيارة' : 'Visit name'}
                value={visitTypeForm.nameAr}
                onChange={(e) => setVisitTypeForm({ ...visitTypeForm, nameAr: e.target.value })}
              />
              <TextInput
                type="number"
                value={visitTypeForm.durationMin}
                onChange={(e) => setVisitTypeForm({ ...visitTypeForm, durationMin: Number(e.target.value) })}
              />
              <TextInput
                type="number"
                value={visitTypeForm.priceEgp}
                onChange={(e) => setVisitTypeForm({ ...visitTypeForm, priceEgp: Number(e.target.value) })}
              />
            </div>
            <button
              type="button"
              onClick={async () => {
                if (!visitTypeForm.nameAr.trim()) return;
                applyResult(
                  await createVisitTypeAction(orgId, {
                    nameAr: visitTypeForm.nameAr,
                    nameEn: visitTypeForm.nameAr,
                    durationMin: visitTypeForm.durationMin,
                    priceEgp: visitTypeForm.priceEgp,
                    color: 'oklch(0.662 0.203 77.336)',
                    requiresPriorVisit: visitTypeForm.requiresPriorVisit,
                    bookableByBot: true,
                  })
                );
                setVisitTypeForm({ ...visitTypeForm, nameAr: '' });
              }}
              className="px-4 py-2 rounded-[var(--radius-pill)] glass-dark text-[var(--color-white)] text-xs font-bold cursor-pointer active:scale-[0.96] transition-transform duration-150 ease-out"
            >
              {s.addBtn}
            </button>

            <div className="pt-3 border-t border-[var(--color-border-grid)] space-y-3">
              <FieldGroup label={isAr ? 'تسعير الاستشارة / الإعادة' : 'Follow-Up Pricing Policy'}>
                <CustomSelect
                  value={auto.followupPolicyMode}
                  options={[
                    { value: 'custom_price', label: isAr ? 'سعر محدد للإعادة' : 'Custom Follow-Up Fee' },
                    { value: 'reduced_fee', label: isAr ? 'رسوم مخفضة خلال مدة' : 'Reduced Fee Within Window' },
                    { value: 'free_within_days', label: isAr ? 'مجانية خلال عدد أيام' : 'Free Within Days' },
                    { value: 'same_as_consultation', label: isAr ? 'نفس سعر الكشف' : 'Same as Consultation' },
                  ]}
                  onChange={async (v) =>
                    applyResult(
                      await saveAutomationSettingsAction(orgId, {
                        ...auto,
                        followupPolicyMode: v as FollowupPolicyMode,
                      })
                    )
                  }
                />
              </FieldGroup>
              <div className="grid grid-cols-2 gap-3">
                <FieldGroup label={isAr ? 'رسوم الإعادة (ج.م)' : 'Follow-Up Fee (EGP)'}>
                  <TextInput
                    type="number"
                    value={auto.followupPriceEgp}
                    onChange={(e) =>
                      setSnapshot({
                        ...snapshot,
                        automationSettings: { ...auto, followupPriceEgp: Number(e.target.value) || 0 },
                      })
                    }
                  />
                </FieldGroup>
                <FieldGroup label={s.dailyCapacity}>
                  <TextInput
                    type="number"
                    value={snapshot.bookingRules.daily_capacity}
                    onChange={(e) =>
                      setSnapshot({
                        ...snapshot,
                        bookingRules: { ...snapshot.bookingRules, daily_capacity: Number(e.target.value) || 25 },
                      })
                    }
                  />
                </FieldGroup>
              </div>
              <button
                type="button"
                onClick={async () => {
                  await saveBookingRulesAction(orgId, snapshot.bookingRules);
                  applyResult(await saveAutomationSettingsAction(orgId, auto));
                }}
                className="px-5 py-2 rounded-[var(--radius-pill)] glass-primary text-[var(--color-on-primary)] text-xs font-bold cursor-pointer active:scale-[0.96] transition-[transform,filter] duration-150 ease-out hover:brightness-95"
              >
                {s.saveBtn}
              </button>
            </div>
          </section>
        </div>
      )}

      {/* SECTION 3: CHANNELS & DYNAMIC NOTIFICATIONS */}
      {section === 'channels' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* WhatsApp Business Cloud API */}
          <section className="rounded-[var(--radius-card)] glass-card p-5 space-y-3">
            <h2 className="text-sm font-bold text-[var(--color-ink)] flex items-center gap-2">
              <MessageSquare className="w-4 h-4 text-[var(--color-status-success-ink)]" />
              <span>WhatsApp Business Cloud API</span>
            </h2>
            <FieldGroup label={isAr ? 'اسم الحساب' : 'Display Name'}>
              <TextInput
                value={waForm.displayName}
                onChange={(e) => setWaForm({ ...waForm, displayName: e.target.value })}
              />
            </FieldGroup>
            <FieldGroup label="Phone Number ID">
              <TextInput
                dir="ltr"
                placeholder="e.g., 4581234567890"
                value={waForm.phoneNumberId}
                onChange={(e) => setWaForm({ ...waForm, phoneNumberId: e.target.value })}
              />
            </FieldGroup>
            <FieldGroup label="Permanent Access Token">
              <TextInput
                dir="ltr"
                type="password"
                placeholder="EAAG..."
                value={waForm.accessToken}
                onChange={(e) => setWaForm({ ...waForm, accessToken: e.target.value })}
              />
            </FieldGroup>
            <button
              type="button"
              onClick={async () => {
                const res = await saveWhatsAppChannelAction({ orgId, ...waForm });
                if (res.success && res.data) {
                  setWaSaved(res.data);
                  setFeedback(s.savedSuccess);
                } else {
                  setError(res.error || 'Failed to save WhatsApp');
                }
              }}
              className="px-4 py-2 rounded-[var(--radius-pill)] glass-primary text-[var(--color-on-primary)] text-xs font-bold cursor-pointer active:scale-[0.96] transition-[transform,filter] duration-150 ease-out hover:brightness-95"
            >
              {isAr ? 'ربط واتساب العيادة' : 'Connect WhatsApp'}
            </button>
            {waSaved && (
              <div className="p-3 rounded-[12px] bg-[var(--color-primary-soft)] text-xs space-y-1">
                <div className="font-bold">Webhook URL & Verify Token:</div>
                <code className="block font-mono break-all">/api/webhooks/whatsapp/{waSaved.accountId}</code>
                <code className="block font-mono break-all">Verify Token: {waSaved.verifyToken}</code>
              </div>
            )}
          </section>

          {/* Telegram Bot */}
          <section className="rounded-[var(--radius-card)] glass-card p-5 space-y-3">
            <h2 className="text-sm font-bold text-[var(--color-ink)]">Telegram Bot (Optional)</h2>
            <FieldGroup label={isAr ? 'اسم البوت' : 'Bot Name'}>
              <TextInput
                value={tgForm.displayName}
                onChange={(e) => setTgForm({ ...tgForm, displayName: e.target.value })}
              />
            </FieldGroup>
            <FieldGroup label="Bot Username">
              <TextInput
                dir="ltr"
                placeholder="@MyClinicBot"
                value={tgForm.botUsername}
                onChange={(e) => setTgForm({ ...tgForm, botUsername: e.target.value })}
              />
            </FieldGroup>
            <FieldGroup label="Bot Token">
              <TextInput
                dir="ltr"
                type="password"
                placeholder="123456:ABC..."
                value={tgForm.botToken}
                onChange={(e) => setTgForm({ ...tgForm, botToken: e.target.value })}
              />
            </FieldGroup>
            <button
              type="button"
              onClick={async () => {
                const res = await saveTelegramChannelAction({ orgId, ...tgForm });
                if (res.success && res.data) {
                  setTgSaved(res.data);
                  setFeedback(s.savedSuccess);
                } else {
                  setError(res.error || 'Failed to save Telegram');
                }
              }}
              className="px-4 py-2 rounded-[var(--radius-pill)] glass-dark text-[var(--color-white)] text-xs font-bold cursor-pointer active:scale-[0.96] transition-transform duration-150 ease-out"
            >
              {isAr ? 'ربط تيليجرام' : 'Connect Telegram'}
            </button>
            {tgSaved && (
              <div className="p-3 rounded-[12px] bg-[var(--color-surface)] text-xs space-y-1">
                <code className="block font-mono break-all">/api/webhooks/telegram/{tgSaved.accountId}</code>
                <code className="block font-mono break-all">Secret: {tgSaved.webhookSecret}</code>
              </div>
            )}
          </section>

          {/* Dynamic Patient Notifications & Staff Alert Calmness */}
          <section className="lg:col-span-2 rounded-[var(--radius-card)] glass-card p-5 space-y-4">
            <h2 className="text-sm font-bold text-[var(--color-ink)]">
              {isAr ? 'التنبيهات الديناميكية للمرضى وخصوصية الفريق' : 'Dynamic Queue Notifications & Privacy'}
            </h2>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="divide-y divide-[var(--color-border-grid)]">
                <ToggleSwitch
                  checked={auto.reminder24hEnabled}
                  onChange={(val) =>
                    setSnapshot({ ...snapshot, automationSettings: { ...auto, reminder24hEnabled: val } })
                  }
                  label={isAr ? 'تذكير وتأكيد قبل الموعد بـ 24 ساعة' : '24-Hour Confirmation Reminder'}
                  description={isAr ? 'يرسل أزرار (هحضر / تغيير / إلغاء) على واتساب.' : 'Sends interactive Confirm / Reschedule / Cancel buttons.'}
                />
                <ToggleSwitch
                  checked={auto.reminder2hEnabled}
                  onChange={(val) =>
                    setSnapshot({ ...snapshot, automationSettings: { ...auto, reminder2hEnabled: val } })
                  }
                  label={isAr ? 'تذكير قبل الموعد بساعتين (بالعنوان المحدّث)' : '2-Hour Pre-Visit Reminder'}
                  description={isAr ? 'يشمل عنوان الفرع وأي تأخير حالي في العيادة.' : 'Includes clinic location and live delay offset.'}
                />
                <ToggleSwitch
                  checked={auto.queueTwoAheadEnabled}
                  onChange={(val) =>
                    setSnapshot({ ...snapshot, automationSettings: { ...auto, queueTwoAheadEnabled: val } })
                  }
                  label={isAr ? 'تنبيه "باقي حالتين قبلك"' : '2-Patients-Ahead Alert'}
                  description={isAr ? 'يساعد المريض يتحرك من بيته في الوقت المناسب.' : 'Lets upcoming patients head toward the clinic smoothly.'}
                />
                <ToggleSwitch
                  checked={auto.queueNextEnabled}
                  onChange={(val) =>
                    setSnapshot({ ...snapshot, automationSettings: { ...auto, queueNextEnabled: val } })
                  }
                  label={isAr ? 'تنبيه فوري "دورك الجاي"' : 'Live "You\'re Next!" Alert'}
                  description={isAr ? 'يُرسل لحظياً فور دخول المريض السابق للكشف.' : 'Triggers automatically when the previous patient enters visit.'}
                />
              </div>

              <div className="space-y-4">
                <div className="divide-y divide-[var(--color-border-grid)]">
                  <ToggleSwitch
                    checked={auto.staffMobileBriefEnabled}
                    onChange={(val) =>
                      setSnapshot({ ...snapshot, automationSettings: { ...auto, staffMobileBriefEnabled: val } })
                    }
                    label={isAr ? 'ملخصات واتساب للطبيب عند وصول المتابعة' : 'Mobile Exam-Room Briefs (WhatsApp)'}
                    description={isAr ? 'مغلق افتراضياً لمنع الإزعاج؛ يظهر الملخص على الشاشة.' : 'Off by default to prevent notification fatigue.'}
                  />
                  <ToggleSwitch
                    checked={auto.secretaryCanViewClinical}
                    onChange={(val) =>
                      setSnapshot({ ...snapshot, automationSettings: { ...auto, secretaryCanViewClinical: val } })
                    }
                    label={isAr ? 'السماح للسكرتارية بعرض الملف الطبي' : 'Allow Secretary Clinical Access'}
                    description={isAr ? 'مغلق افتراضياً لحماية خصوصية التاريخ المرضي.' : 'Off by default so secretaries only see scheduling & demographics.'}
                  />
                </div>

                <FieldGroup label={isAr ? 'استقلالية بوت الحجز' : 'Bot Booking Autonomy'}>
                  <CustomSelect
                    value={String(auto.botAutonomyLevel)}
                    options={[
                      { value: '2', label: isAr ? 'حجز تلقائي بعد تأكيد المريض' : 'Auto-book after patient confirms' },
                      { value: '1', label: isAr ? 'بموافقة السكرتيرة أولاً' : 'Require secretary approval' },
                    ]}
                    onChange={(v) =>
                      setSnapshot({
                        ...snapshot,
                        automationSettings: { ...auto, botAutonomyLevel: Number(v) as BotAutonomyLevel },
                      })
                    }
                  />
                </FieldGroup>

                <FieldGroup label={isAr ? 'رسالة ترحيب الواتساب (اختياري)' : 'Custom WhatsApp Welcome (Optional)'}>
                  <TextArea
                    rows={2}
                    placeholder={isAr ? 'أهلاً بحضرتك في عيادتنا...' : 'Welcome to our clinic...'}
                    value={auto.botWelcomeAr || ''}
                    onChange={(e) =>
                      setSnapshot({
                        ...snapshot,
                        automationSettings: { ...auto, botWelcomeAr: e.target.value || null },
                      })
                    }
                  />
                </FieldGroup>
              </div>
            </div>

            <button
              type="button"
              onClick={async () => applyResult(await saveAutomationSettingsAction(orgId, auto))}
              className="px-5 py-2.5 rounded-[var(--radius-pill)] glass-primary text-[var(--color-on-primary)] text-xs font-bold cursor-pointer active:scale-[0.96] transition-[transform,filter] duration-150 ease-out hover:brightness-95"
            >
              {s.saveBtn}
            </button>
          </section>
        </div>
      )}

      {/* SECTION 4: TEAM & MULTI-BRANCH ACCESS */}
      {section === 'team' && canManageTeam && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <section className="rounded-[var(--radius-card)] glass-card p-5 space-y-4">
            <h2 className="text-sm font-bold text-[var(--color-ink)] flex items-center gap-2">
              <Shield className="w-4 h-4 text-[var(--color-primary-ink)]" />
              <span>{isAr ? 'دعوة سكرتارية أو أطباء للعيادة' : 'Invite Staff or Associate Doctors'}</span>
            </h2>

            <div className="space-y-3">
              <FieldGroup label={isAr ? 'الاسم' : 'Staff Name'} required>
                <TextInput
                  placeholder={isAr ? 'مثال: أ. سارة (الاستقبال)' : 'e.g., Sara (Reception)'}
                  value={inviteForm.inviteeName}
                  onChange={(e) => setInviteForm({ ...inviteForm, inviteeName: e.target.value })}
                />
              </FieldGroup>

              <div className="grid grid-cols-2 gap-3">
                <FieldGroup label={isAr ? 'الصلاحية' : 'Role'}>
                  <CustomSelect
                    value={inviteForm.role}
                    options={[
                      { value: 'secretary', label: isAr ? 'سكرتارية / استقبال' : 'Secretary / Reception' },
                      { value: 'admin', label: isAr ? 'مدير فرع' : 'Branch Manager' },
                      { value: 'doctor', label: isAr ? 'طبيب مشارك' : 'Associate Doctor' },
                      { value: 'nurse', label: isAr ? 'تمريض' : 'Nurse' },
                    ]}
                    onChange={(v) => setInviteForm({ ...inviteForm, role: v as typeof inviteForm.role })}
                  />
                </FieldGroup>
                <FieldGroup label={isAr ? 'رقم الواتساب (اختياري)' : 'WhatsApp Phone (Optional)'}>
                  <TextInput
                    dir="ltr"
                    placeholder="010XXXXXXXX"
                    value={inviteForm.phone}
                    onChange={(e) => setInviteForm({ ...inviteForm, phone: e.target.value })}
                  />
                </FieldGroup>
              </div>

              {snapshot.branches.length > 1 && (
                <FieldGroup label={isAr ? 'نطاق الفروع المسموح بها (اتركه فارغاً لكل الفروع)' : 'Allowed Branches (empty = all)'}>
                  <div className="flex flex-wrap gap-1.5">
                    {snapshot.branches.map((b) => {
                      const selected = inviteForm.branchScopeIds.includes(b.id);
                      return (
                        <ChipToggle
                          key={b.id}
                          selected={selected}
                          onClick={() =>
                            setInviteForm({
                              ...inviteForm,
                              branchScopeIds: selected
                                ? inviteForm.branchScopeIds.filter((x) => x !== b.id)
                                : [...inviteForm.branchScopeIds, b.id],
                            })
                          }
                        >
                          {isAr ? b.nameAr : b.nameEn}
                        </ChipToggle>
                      );
                    })}
                  </div>
                </FieldGroup>
              )}

              <button
                type="button"
                onClick={async () => {
                  if (!inviteForm.inviteeName.trim()) return;
                  const res = await createStaffInvitationAction({
                    orgId,
                    inviteeName: inviteForm.inviteeName,
                    phone: inviteForm.phone,
                    email: inviteForm.email,
                    role: inviteForm.role as Exclude<StaffRole, 'owner'>,
                    branchScopeIds:
                      inviteForm.branchScopeIds.length > 0 ? inviteForm.branchScopeIds : null,
                  });
                  if (res.success && res.data) {
                    setGeneratedInvite({
                      invitePath: res.data.invitePath,
                      whatsappShareUrl: res.data.whatsappShareUrl,
                    });
                    setInviteForm({ ...inviteForm, inviteeName: '', phone: '', email: '' });
                    loadTeam(orgId);
                  } else {
                    setError(res.error || 'Failed to create invite');
                  }
                }}
                className="px-4 py-2.5 rounded-[12px] bg-[var(--color-primary)] text-[var(--color-on-primary)] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>{isAr ? 'إنشاء رابط دعوة' : 'Generate Invite Link'}</span>
              </button>

              {generatedInvite && (
                <div className="p-3.5 rounded-[14px] bg-[var(--color-primary-soft)] border border-[var(--color-primary-border)] space-y-2 text-xs">
                  <div className="font-bold text-[var(--color-primary-ink)]">
                    {isAr ? 'رابط الدعوة جاهز (صالح لمدة ٤٨ ساعة):' : 'Invite Link Ready (48h):'}
                  </div>
                  <code className="block font-mono text-[11px] break-all bg-[var(--color-white)] p-2 rounded-[8px]">
                    {typeof window !== 'undefined'
                      ? `${window.location.origin}${generatedInvite.invitePath}`
                      : generatedInvite.invitePath}
                  </code>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const url = `${window.location.origin}${generatedInvite.invitePath}`;
                        navigator.clipboard?.writeText(url);
                        setFeedback(isAr ? 'تم نسخ الرابط' : 'Copied');
                      }}
                      className="px-3 py-1.5 rounded-[10px] bg-[var(--color-white)] font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>{isAr ? 'نسخ الرابط' : 'Copy Link'}</span>
                    </button>
                    <a
                      href={`${generatedInvite.whatsappShareUrl}${encodeURIComponent(
                        typeof window !== 'undefined'
                          ? `${window.location.origin}${generatedInvite.invitePath}`
                          : generatedInvite.invitePath
                      )}`}
                      target="_blank"
                      rel="noreferrer"
                      className="px-3 py-1.5 rounded-[10px] bg-[var(--color-brand-sage)] text-[var(--color-on-primary)] font-bold inline-flex items-center gap-1"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>{isAr ? 'إرسال على واتساب' : 'Send on WhatsApp'}</span>
                    </a>
                  </div>
                </div>
              )}
            </div>
          </section>

          <section className="rounded-[var(--radius-card)] glass-card p-5 space-y-4">
            <h2 className="text-sm font-bold text-[var(--color-ink)]">
              {isAr ? 'أعضاء الفريق والدعوات' : 'Active Team & Invitations'}
            </h2>
            <div className="space-y-2">
              {members.map((m) => (
                <div
                  key={m.id}
                  className="p-3 rounded-[12px] bg-[var(--color-white)]/55 border border-white/75 shadow-[var(--shadow-border)] flex items-center justify-between text-xs"
                >
                  <div>
                    <div className="font-bold text-[var(--color-ink)]">{m.userId.slice(0, 14)}…</div>
                    <div className="text-[11px] text-[var(--color-ink-muted)]">
                      {m.role.toUpperCase()} ·{' '}
                      {m.branchScopeIds ? `${m.branchScopeIds.length} branch(es)` : 'All branches'}
                    </div>
                  </div>
                  {m.role !== 'owner' && (
                    <button
                      type="button"
                      onClick={async () => {
                        await removeMembershipAction(orgId, m.id);
                        loadTeam(orgId);
                      }}
                      className="text-[var(--color-status-critical-ink)] font-bold cursor-pointer"
                    >
                      {isAr ? 'سحب الصلاحية' : 'Revoke'}
                    </button>
                  )}
                </div>
              ))}
            </div>

            {invitations.filter((i) => i.status === 'pending').length > 0 && (
              <div className="pt-3 border-t border-[var(--color-border-grid)] space-y-2">
                <div className="text-[11px] font-bold text-[var(--color-ink-muted)]">
                  {isAr ? 'دعوات قيد الانتظار' : 'Pending Invitations'}
                </div>
                {invitations
                  .filter((i) => i.status === 'pending')
                  .map((inv) => (
                    <div
                      key={inv.id}
                      className="p-2.5 rounded-[10px] bg-[var(--color-surface)] flex items-center justify-between text-xs"
                    >
                      <span>
                        <strong>{inv.inviteeName}</strong> ({inv.role})
                      </span>
                      <button
                        type="button"
                        onClick={async () => {
                          await revokeInvitationAction(orgId, inv.id);
                          loadTeam(orgId);
                        }}
                        className="text-[var(--color-status-critical-ink)] font-bold cursor-pointer"
                      >
                        {isAr ? 'إلغاء' : 'Revoke'}
                      </button>
                    </div>
                  ))}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );

  if (embedded) return content;

  return (
    <div dir={isAr ? 'rtl' : 'ltr'} className="w-full min-h-[100dvh] flex flex-col">
      <AppFrame>
        <NotchHeader
          title={s.pageTitle}
          controls={
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const next: Locale = isAr ? 'en' : 'ar';
                  setLocale(next);
                  setClientLocale(next);
                }}
                className="px-3 py-1.5 rounded-[10px] bg-[var(--color-surface)] text-xs font-bold cursor-pointer"
              >
                {isAr ? 'EN' : 'عربي'}
              </button>
              <Link
                href="/clinic"
                className="px-3.5 py-1.5 rounded-[10px] bg-[var(--color-primary)] text-[var(--color-on-primary)] text-xs font-bold"
              >
                {s.backToClinic}
              </Link>
            </div>
          }
        />
        <main className="flex-1 p-4 sm:p-6 overflow-y-auto">{content}</main>
      </AppFrame>
    </div>
  );
}
