'use client';

import React, { useRef, useState } from 'react';
import Link from 'next/link';
import { motion } from 'motion/react';
import { clsx } from 'clsx';
import {
  Bell,
  Building2,
  CalendarClock,
  Check,
  ChevronDown,
  FolderKanban,
  Languages,
  LogOut,
  MessageSquare,
  Plus,
  Settings,
  Sparkles,
  User,
} from 'lucide-react';
import { CircleButton } from '@/components/primitives/CircleButton';
import { AnchoredPopover } from '@/components/overlays/AnchoredPopover';
import { SyncStatusBadge } from '@/components/sync/SyncStatusBadge';
import { TrialBanner } from '@/components/clinic/TrialBanner';
import type { TrialStatus } from '@/modules/onboarding/schemas';
import type { StaffOrgSummary } from '@/lib/auth/context';
import { getDictionary, type Locale } from '@/i18n';

export type ClinicTabId = 'schedule' | 'patients' | 'reception' | 'ai' | 'settings';

export interface ClinicNotchNavbarProps {
  activeTab: ClinicTabId;
  onTabChange: (tab: ClinicTabId) => void;
  locale: Locale;
  onToggleLocale: () => void;
  doctorDisplayName: string;
  doctorEmail?: string;
  doctorAvatarUrl?: string;
  onSignOut: () => void;
  onAddPatient: () => void;
  unreadCount?: number;
  receptionBadgeCount?: number;
  trial?: TrialStatus | null;
  availableOrgs?: StaffOrgSummary[];
  activeOrgId?: string;
  onSwitchOrg?: (orgId: string) => void;
  canOpenSettings?: boolean;
}

function ActiveTabNotchFillets() {
  return (
    <>
      <svg
        aria-hidden="true"
        viewBox="0 0 16 16"
        className="absolute bottom-0 -left-[16px] w-4 h-4 pointer-events-none select-none"
      >
        <path
          d="M 16 0 L 16 16 L 0 16 L 0 15.5 A 15.5 15.5 0 0 0 15.5 0 Z"
          fill="var(--color-canvas)"
        />
        <path
          d="M 0 15.5 A 15.5 15.5 0 0 0 15.5 0"
          fill="none"
          stroke="var(--color-border-hairline)"
          strokeWidth="1"
        />
      </svg>
      <svg
        aria-hidden="true"
        viewBox="0 0 16 16"
        className="absolute bottom-0 -right-[16px] w-4 h-4 pointer-events-none select-none"
      >
        <path
          d="M 0 0 L 0 16 L 16 16 L 16 15.5 A 15.5 15.5 0 0 1 0.5 0 Z"
          fill="var(--color-canvas)"
        />
        <path
          d="M 16 15.5 A 15.5 15.5 0 0 1 0.5 0"
          fill="none"
          stroke="var(--color-border-hairline)"
          strokeWidth="1"
        />
      </svg>
    </>
  );
}

export function ClinicNotchNavbar({
  activeTab,
  onTabChange,
  locale,
  onToggleLocale,
  doctorDisplayName,
  doctorEmail,
  doctorAvatarUrl,
  onSignOut,
  onAddPatient,
  unreadCount = 0,
  receptionBadgeCount = 0,
  trial = null,
  availableOrgs = [],
  activeOrgId,
  onSwitchOrg,
  canOpenSettings = true,
}: ClinicNotchNavbarProps) {
  const dict = getDictionary(locale);
  const [isDoctorMenuOpen, setIsDoctorMenuOpen] = useState(false);
  const [isNotifOpen, setIsNotifOpen] = useState(false);

  const doctorMenuRef = useRef<HTMLDivElement>(null);
  const notifRef = useRef<HTMLDivElement>(null);

  const tabs: {
    id: ClinicTabId;
    label: string;
    icon: React.ReactNode;
    barClass: string;
    iconClass: string;
    badge?: number;
  }[] = [
    {
      id: 'schedule',
      label: dict.platform.tabSchedule,
      icon: <CalendarClock className="w-4 h-4 shrink-0 stroke-[1.75]" />,
      barClass: 'bg-[var(--color-brand-teal)]',
      iconClass: 'text-[var(--color-status-info-ink)]',
    },
    {
      id: 'patients',
      label: dict.platform.tabPatients,
      icon: <FolderKanban className="w-4 h-4 shrink-0 stroke-[1.75]" />,
      barClass: 'bg-[var(--color-brand-sage)]',
      iconClass: 'text-[var(--color-status-success-ink)]',
    },
    {
      id: 'reception',
      label: dict.platform.tabReception,
      icon: <MessageSquare className="w-4 h-4 shrink-0 stroke-[1.75]" />,
      barClass: 'bg-[var(--color-brand-coral)]',
      iconClass: 'text-[var(--color-status-critical-ink)]',
      badge: receptionBadgeCount,
    },
    {
      id: 'ai',
      label: dict.platform.tabAI,
      icon: <Sparkles className="w-4 h-4 shrink-0 stroke-[1.75]" />,
      barClass: 'bg-[var(--color-brand-lilac)]',
      iconClass: 'text-[var(--color-brand-lilac-deep)]',
    },
  ];

  const activeOrgName = availableOrgs.find((o) => o.id === activeOrgId)?.name;

  return (
    <header className="relative w-full bg-[var(--color-canvas)] border-b border-[var(--color-border-hairline)] text-[var(--color-ink)] z-40">
      <div className="w-full px-3 sm:px-5 pt-2 flex flex-wrap xl:flex-nowrap items-end justify-between gap-x-3 gap-y-1.5">
        {/* 1. START: Profile + Workspace Switcher + Notifications */}
        <div className="flex items-center gap-1.5 pb-2 shrink-0">
          <div className="flex items-center gap-1.5 p-1 rounded-[var(--radius-pill)] glass-dock">
            <div className="relative" ref={doctorMenuRef}>
              <button
                type="button"
                onClick={() => setIsDoctorMenuOpen((prev) => !prev)}
                className="flex items-center gap-2 ps-1.5 pe-2.5 py-1 rounded-[var(--radius-pill)] pill-bevel text-xs font-semibold text-[var(--color-ink)] hover:shadow-[var(--shadow-border-hover)] active:scale-[0.96] transition-[transform,box-shadow] duration-150 ease-out select-none cursor-pointer"
                aria-haspopup="true"
                aria-expanded={isDoctorMenuOpen}
              >
                <div className="w-6 h-6 rounded-full overflow-hidden bg-[var(--color-brand-lilac)] flex items-center justify-center shrink-0">
                  {doctorAvatarUrl ? (
                    <img
                      src={doctorAvatarUrl}
                      alt={doctorDisplayName}
                      className="w-full h-full object-cover outline outline-1 -outline-offset-1 outline-[oklch(0_0_0/0.1)]"
                    />
                  ) : (
                    <User className="w-3.5 h-3.5 text-[var(--color-ink)] stroke-[2]" />
                  )}
                </div>
                <div className="hidden sm:flex flex-col items-start text-start leading-tight max-w-[130px]">
                  <span className="font-bold truncate w-full">{doctorDisplayName}</span>
                  {activeOrgName && (
                    <span className="text-[10px] text-[var(--color-ink-muted)] truncate w-full">
                      {activeOrgName}
                    </span>
                  )}
                </div>
                <ChevronDown
                  className={clsx(
                    'w-3 h-3 text-[var(--color-ink-muted)] transition-transform shrink-0',
                    isDoctorMenuOpen && 'rotate-180'
                  )}
                />
              </button>

              <AnchoredPopover
                open={isDoctorMenuOpen}
                onClose={() => setIsDoctorMenuOpen(false)}
                anchorRef={doctorMenuRef}
                align="start"
                offset={8}
                ariaLabel={dict.doctorMenu.doctorName}
                className="w-64 rounded-2xl glass-card py-1.5 text-xs"
              >
                <div className="px-3 py-2 border-b border-[var(--color-border-grid)]">
                  <span className="font-bold text-[var(--color-ink)] block truncate">
                    {doctorDisplayName}
                  </span>
                  <span className="text-[10px] text-[var(--color-ink-muted)] block truncate">
                    {doctorEmail || dict.roles.doctor}
                  </span>
                </div>

                {availableOrgs.length > 0 && (
                  <div className="py-1 border-b border-[var(--color-border-grid)]">
                    <div className="px-3 py-1 text-[10px] font-bold text-[var(--color-ink-muted)] uppercase tracking-wider">
                      {locale === 'ar' ? 'العيادات المتاحة' : 'Clinic Workspaces'}
                    </div>
                    {availableOrgs.map((org) => {
                      const isCurrent = org.id === activeOrgId;
                      return (
                        <button
                          key={org.id}
                          type="button"
                          onClick={() => {
                            onSwitchOrg?.(org.id);
                            setIsDoctorMenuOpen(false);
                          }}
                          className={clsx(
                            'w-full px-3 py-1.5 text-start flex items-center justify-between gap-2 cursor-pointer',
                            isCurrent
                              ? 'bg-[var(--color-primary-soft)] font-bold text-[var(--color-primary-ink)]'
                              : 'text-[var(--color-ink)] hover:bg-[var(--color-surface)]'
                          )}
                        >
                          <span className="inline-flex items-center gap-2 min-w-0">
                            <Building2 className="w-3.5 h-3.5 shrink-0" />
                            <span className="truncate">{org.name}</span>
                          </span>
                          {isCurrent && <Check className="w-3.5 h-3.5 shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                )}

                <Link
                  href="/onboarding?new=1"
                  onClick={() => setIsDoctorMenuOpen(false)}
                  className="w-full px-3 py-2 text-start font-medium text-[var(--color-ink)] hover:bg-[var(--color-surface)] flex items-center gap-2 cursor-pointer"
                  role="menuitem"
                >
                  <Plus className="w-3.5 h-3.5 text-[var(--color-primary-ink)]" />
                  <span>{locale === 'ar' ? 'إضافة عيادة جديدة' : 'Create Another Clinic'}</span>
                </Link>

                {canOpenSettings && (
                  <button
                    type="button"
                    onClick={() => {
                      onTabChange('settings');
                      setIsDoctorMenuOpen(false);
                    }}
                    className="w-full px-3 py-2 text-start font-medium text-[var(--color-ink)] hover:bg-[var(--color-surface)] flex items-center gap-2 cursor-pointer"
                    role="menuitem"
                  >
                    <Settings className="w-3.5 h-3.5 text-[var(--color-primary-ink)]" />
                    <span>{dict.settings.pageTitle}</span>
                  </button>
                )}

                <div className="my-1 border-t border-[var(--color-border-grid)]" />
                <button
                  type="button"
                  onClick={onSignOut}
                  className="w-full px-3 py-2 text-start font-medium text-[var(--color-status-critical-ink)] hover:bg-[var(--color-status-critical-soft)] flex items-center gap-2 cursor-pointer"
                  role="menuitem"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>{dict.doctorMenu.signOut}</span>
                </button>
              </AnchoredPopover>
            </div>

            <div className="relative" ref={notifRef}>
              <CircleButton
                size="sm"
                icon={<Bell className="w-3.5 h-3.5 text-[var(--color-ink)]" />}
                label="Notifications"
                onClick={() => setIsNotifOpen((prev) => !prev)}
              />
              {unreadCount > 0 && (
                <span className="absolute top-0.5 end-0.5 w-2 h-2 rounded-full bg-[var(--color-status-critical)] ring-2 ring-[var(--color-canvas)] pointer-events-none" />
              )}

              <AnchoredPopover
                open={isNotifOpen}
                onClose={() => setIsNotifOpen(false)}
                anchorRef={notifRef}
                align="start"
                offset={8}
                ariaLabel="Notifications"
                className="w-64 rounded-2xl glass-card p-3 text-xs space-y-2"
              >
                <div className="flex items-center justify-between border-b border-[var(--color-border-grid)] pb-1.5">
                  <span className="font-bold text-[var(--color-ink)]">
                    {locale === 'ar' ? 'تنبيهات العيادة' : 'Clinic Alerts'}
                  </span>
                  <span className="text-[10px] font-mono px-1.5 py-0.5 rounded-full bg-[var(--color-primary-soft)] text-[var(--color-primary-ink)] font-bold">
                    {unreadCount}
                  </span>
                </div>
                <p className="text-[11px] text-[var(--color-ink-muted)] leading-relaxed">
                  {dict.platform.notificationsEmpty}
                </p>
              </AnchoredPopover>
            </div>
          </div>
        </div>

        {/* 2. CENTER: Notched Inverted-Border 4-Tab Clinic Navigation */}
        <nav
          aria-label="Primary Clinic Services"
          role="tablist"
          className="order-last xl:order-none w-full xl:w-auto max-w-full flex items-end justify-start md:justify-center gap-1 sm:gap-2 px-5 pt-1 -mb-[1px] overflow-x-auto md:overflow-visible scrollbar-none shrink-0 z-10"
        >
          {tabs.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                data-testid={`nav-tab-${tab.id}`}
                onClick={() => onTabChange(tab.id)}
                className={clsx(
                  'relative flex items-center justify-center gap-1.5 ps-3.5 pe-4 sm:ps-4 sm:pe-5 py-2.5 text-xs sm:text-[13px] font-bold transition-[background-color,color,transform,box-shadow] duration-150 ease-out whitespace-nowrap cursor-pointer select-none shrink-0',
                  isActive
                    ? 'text-[var(--color-ink)] bg-[var(--color-canvas)] border-t border-x border-[var(--color-border-hairline)] shadow-[inset_0_1.5px_0_oklch(1_0_0/0.92)] rounded-t-[20px] z-10'
                    : 'text-[var(--color-ink-muted)] hover:text-[var(--color-ink)] hover:bg-[var(--color-white)]/50 active:scale-[0.96] rounded-t-[16px] mb-1.5'
                )}
              >
                {isActive && <ActiveTabNotchFillets />}

                {isActive && (
                  <motion.span
                    layoutId="clinic-notch-indicator"
                    transition={{ type: 'spring', duration: 0.3, bounce: 0 }}
                    className={clsx('absolute top-1.5 inset-x-4 h-[3px] rounded-full', tab.barClass)}
                  />
                )}

                <span className={clsx('mt-0.5', isActive ? tab.iconClass : 'text-[var(--color-ink-muted)]')}>
                  {tab.icon}
                </span>
                <span className="mt-0.5">{tab.label}</span>
                {tab.badge !== undefined && tab.badge > 0 && (
                  <span className="mt-0.5 px-1.5 py-0.5 rounded-full bg-[var(--color-status-critical-soft)] text-[var(--color-status-critical-ink)] text-[10px] font-mono font-bold">
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* 3. END: Trial + Sync + Language + Settings Gear + Quick Add Patient */}
        <div className="flex items-center gap-1.5 pb-2 shrink-0">
          <div className="flex items-center gap-1.5 p-1 rounded-[var(--radius-pill)] glass-dock">
            {trial && !trial.isExpired && <TrialBanner trial={trial} locale={locale} />}

            <SyncStatusBadge showText={false} />

            <button
              type="button"
              onClick={onToggleLocale}
              aria-label={dict.doctorMenu.language}
              className="inline-flex items-center gap-1.5 ps-2.5 pe-3 py-1.5 rounded-[var(--radius-pill)] pill-bevel text-xs font-bold text-[var(--color-ink)] hover:shadow-[var(--shadow-border-hover)] active:scale-[0.96] transition-[transform,box-shadow] duration-150 ease-out cursor-pointer"
            >
              <Languages className="w-3.5 h-3.5 text-[var(--color-status-info-ink)] stroke-[2]" />
              <span>{locale === 'ar' ? 'EN' : 'AR'}</span>
            </button>

            {canOpenSettings && (
              <button
                type="button"
                onClick={() => onTabChange('settings')}
                aria-label={dict.settings.pageTitle}
                title={dict.settings.pageTitle}
                data-testid="nav-tab-settings"
                className={clsx(
                  'inline-flex items-center justify-center w-8 h-8 rounded-full transition-[transform,background-color,box-shadow] duration-150 ease-out active:scale-[0.96] cursor-pointer',
                  activeTab === 'settings'
                    ? 'glass-dark text-[var(--color-white)]'
                    : 'pill-bevel text-[var(--color-ink)] hover:shadow-[var(--shadow-border-hover)]'
                )}
              >
                <Settings className="w-4 h-4 stroke-[1.75]" />
              </button>
            )}

            <button
              type="button"
              onClick={onAddPatient}
              aria-label={dict.common.addPatient}
              title={dict.common.addPatient}
              className="inline-flex items-center justify-center w-8 h-8 rounded-full glass-primary text-[var(--color-on-primary)] hover:brightness-95 active:scale-[0.96] transition-[transform,filter] duration-150 ease-out cursor-pointer"
            >
              <Plus className="w-4 h-4 stroke-[2.5]" />
            </button>
          </div>
        </div>
      </div>
    </header>
  );
}
