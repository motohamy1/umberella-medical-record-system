'use client';

import React, { useRef, useState } from 'react';
import Link from 'next/link';
import { motion } from 'motion/react';
import { clsx } from 'clsx';
import {
  Bell,
  Bot,
  CalendarClock,
  ChevronDown,
  Crown,
  FolderKanban,
  Languages,
  LogOut,
  MessageSquare,
  Plus,
  ShieldCheck,
  Sparkles,
  User,
  Users,
} from 'lucide-react';
import { CircleButton } from '@/components/primitives/CircleButton';
import { AnchoredPopover } from '@/components/overlays/AnchoredPopover';
import { SyncStatusBadge } from '@/components/sync/SyncStatusBadge';
import { getDictionary, type Locale } from '@/i18n';

export type ClinicTabId = 'schedule' | 'patients' | 'intake';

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
}

/**
 * Physical left/right concave inverted-radius fillets anchored to the active tab's
 * bottom corners so it merges seamlessly into the canvas below in both LTR & RTL.
 */
function ActiveTabNotchFillets() {
  return (
    <>
      <svg
        aria-hidden="true"
        viewBox="0 0 16 16"
        className="absolute bottom-0 -left-[16px] w-4 h-4 pointer-events-none select-none"
      >
        <path d="M16 0 L16 16 L0 16 A16 16 0 0 0 16 0 Z" fill="var(--color-canvas)" />
      </svg>
      <svg
        aria-hidden="true"
        viewBox="0 0 16 16"
        className="absolute bottom-0 -right-[16px] w-4 h-4 pointer-events-none select-none"
      >
        <path d="M0 0 L0 16 L16 16 A16 16 0 0 1 0 0 Z" fill="var(--color-canvas)" />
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
}: ClinicNotchNavbarProps) {
  const dict = getDictionary(locale);
  const [isDoctorMenuOpen, setIsDoctorMenuOpen] = useState(false);
  const [isNotifOpen, setIsNotifOpen] = useState(false);
  const [isSubOpen, setIsSubOpen] = useState(false);

  const doctorMenuRef = useRef<HTMLDivElement>(null);
  const notifRef = useRef<HTMLDivElement>(null);
  const subRef = useRef<HTMLDivElement>(null);

  const tabs: { id: ClinicTabId; label: string; icon: React.ReactNode }[] = [
    {
      id: 'schedule',
      label: dict.platform.tabSchedule,
      icon: <CalendarClock className="w-4 h-4 shrink-0" />,
    },
    {
      id: 'patients',
      label: dict.platform.tabPatients,
      icon: <FolderKanban className="w-4 h-4 shrink-0" />,
    },
    {
      id: 'intake',
      label: dict.platform.tabIntake,
      icon: <Bot className="w-4 h-4 shrink-0" />,
    },
  ];

  return (
    <header className="relative w-full bg-[var(--color-frame)] text-[var(--color-ink)] z-40">
      <div className="w-full px-3 sm:px-5 pt-2 flex flex-wrap xl:flex-nowrap items-end justify-between gap-x-3 gap-y-1.5">
        {/* 1. START: Profile Section + Notification */}
        <div className="flex items-center gap-2 pb-2 shrink-0">
          {/* Profile Dropdown */}
          <div className="relative" ref={doctorMenuRef}>
            <button
              type="button"
              onClick={() => setIsDoctorMenuOpen((prev) => !prev)}
              className="flex items-center gap-2 px-2.5 py-1 rounded-[var(--radius-pill)] bg-[var(--color-surface-raised)] border border-[var(--color-border-hairline)] text-xs font-semibold text-[var(--color-ink)] hover:bg-[var(--color-white)] transition-colors select-none cursor-pointer shadow-[var(--shadow-control)]"
              aria-haspopup="true"
              aria-expanded={isDoctorMenuOpen}
            >
              <div className="w-6 h-6 rounded-full overflow-hidden bg-[var(--color-surface)] border border-[var(--color-border-hairline)] flex items-center justify-center shrink-0">
                {doctorAvatarUrl ? (
                  <img src={doctorAvatarUrl} alt={doctorDisplayName} className="w-full h-full object-cover" />
                ) : (
                  <User className="w-3.5 h-3.5 text-[var(--color-primary)]" />
                )}
              </div>
              <span className="hidden sm:inline font-bold truncate max-w-[96px] 2xl:max-w-[140px]">
                {doctorDisplayName}
              </span>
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
              className="w-52 rounded-xl bg-[var(--color-white)] border border-[var(--color-border-hairline)] shadow-[var(--shadow-overlay)] py-1.5 text-xs"
            >
              <div className="px-3 py-2 border-b border-[var(--color-border-grid)]">
                <span className="font-bold text-[var(--color-ink)] block truncate">{doctorDisplayName}</span>
                <span className="text-[10px] text-[var(--color-ink-muted)] block truncate">
                  {doctorEmail || dict.roles.doctor}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setIsDoctorMenuOpen(false)}
                className="w-full px-3 py-1.5 text-start font-medium text-[var(--color-ink)] hover:bg-[var(--color-surface)] flex items-center gap-2 cursor-pointer"
                role="menuitem"
              >
                <MessageSquare className="w-3.5 h-3.5 text-[var(--color-ink-muted)]" />
                <span>{dict.doctorMenu.communication}</span>
              </button>
              <Link
                href="/onboarding"
                onClick={() => setIsDoctorMenuOpen(false)}
                className="w-full px-3 py-1.5 text-start font-medium text-[var(--color-ink)] hover:bg-[var(--color-surface)] flex items-center gap-2 cursor-pointer"
                role="menuitem"
              >
                <Sparkles className="w-3.5 h-3.5 text-[var(--color-primary)]" />
                <span>{dict.onboarding.pageTitle}</span>
              </Link>
              <Link
                href="/clinic/inbox"
                onClick={() => setIsDoctorMenuOpen(false)}
                className="w-full px-3 py-1.5 text-start font-medium text-[var(--color-ink)] hover:bg-[var(--color-surface)] flex items-center gap-2 cursor-pointer"
                role="menuitem"
              >
                <MessageSquare className="w-3.5 h-3.5 text-[var(--color-primary)]" />
                <span>{dict.inbox.pageTitle}</span>
              </Link>
              <Link
                href="/clinic/board"
                onClick={() => setIsDoctorMenuOpen(false)}
                className="w-full px-3 py-1.5 text-start font-medium text-[var(--color-ink)] hover:bg-[var(--color-surface)] flex items-center gap-2 cursor-pointer"
                role="menuitem"
              >
                <Users className="w-3.5 h-3.5 text-[var(--color-primary)]" />
                <span>{dict.board.pageTitle}</span>
              </Link>
              <Link
                href="/clinic/settings"
                onClick={() => setIsDoctorMenuOpen(false)}
                className="w-full px-3 py-1.5 text-start font-medium text-[var(--color-ink)] hover:bg-[var(--color-surface)] flex items-center gap-2 cursor-pointer"
                role="menuitem"
              >
                <ShieldCheck className="w-3.5 h-3.5 text-[var(--color-primary)]" />
                <span>{dict.settings.pageTitle}</span>
              </Link>
              <button
                type="button"
                onClick={() => setIsDoctorMenuOpen(false)}
                className="w-full px-3 py-1.5 text-start font-medium text-[var(--color-ink)] hover:bg-[var(--color-surface)] flex items-center gap-2 cursor-pointer"
                role="menuitem"
              >
                <Users className="w-3.5 h-3.5 text-[var(--color-ink-muted)]" />
                <span>{dict.doctorMenu.members}</span>
              </button>
              <button
                type="button"
                onClick={() => setIsDoctorMenuOpen(false)}
                className="w-full px-3 py-1.5 text-start font-medium text-[var(--color-ink)] hover:bg-[var(--color-surface)] flex items-center gap-2 cursor-pointer"
                role="menuitem"
              >
                <ShieldCheck className="w-3.5 h-3.5 text-[var(--color-ink-muted)]" />
                <span>{dict.doctorMenu.audit}</span>
              </button>
              <div className="my-1 border-t border-[var(--color-border-grid)]" />
              <button
                type="button"
                onClick={onSignOut}
                className="w-full px-3 py-1.5 text-start font-medium text-[var(--color-status-critical)] hover:bg-[var(--color-status-critical-soft)] flex items-center gap-2 cursor-pointer"
                role="menuitem"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>{dict.doctorMenu.signOut}</span>
              </button>
            </AnchoredPopover>
          </div>

          {/* Notification Bell */}
          <div className="relative" ref={notifRef}>
            <CircleButton
              size="sm"
              icon={<Bell className="w-3.5 h-3.5 text-[var(--color-ink)]" />}
              label="Notifications"
              onClick={() => setIsNotifOpen((prev) => !prev)}
            />
            {unreadCount > 0 && (
              <span className="absolute top-0.5 end-0.5 w-2 h-2 rounded-full bg-[var(--color-status-critical)] ring-2 ring-[var(--color-frame)] pointer-events-none" />
            )}

            <AnchoredPopover
              open={isNotifOpen}
              onClose={() => setIsNotifOpen(false)}
              anchorRef={notifRef}
              align="start"
              offset={8}
              ariaLabel="Notifications"
              className="w-64 rounded-xl bg-[var(--color-white)] border border-[var(--color-border-hairline)] shadow-[var(--shadow-overlay)] p-3 text-xs space-y-2"
            >
              <div className="flex items-center justify-between border-b border-[var(--color-border-grid)] pb-1.5">
                <span className="font-bold text-[var(--color-ink)]">
                  {locale === 'ar' ? 'التنبيهات السريرية' : 'Clinical Alerts'}
                </span>
                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded-full bg-[var(--color-primary-soft)] text-[var(--color-primary)] font-bold">
                  {unreadCount}
                </span>
              </div>
              <p className="text-[11px] text-[var(--color-ink-muted)] leading-relaxed">
                {dict.platform.notificationsEmpty}
              </p>
            </AnchoredPopover>
          </div>
        </div>

        {/* 2. CENTER: Fluid iPhone-Notch Tab Switcher */}
        <nav
          aria-label="Primary Clinic Services"
          role="tablist"
          className="order-last xl:order-none w-full xl:w-auto flex items-end justify-center gap-1 sm:gap-2 px-5 pt-1 overflow-visible shrink-0"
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
                  'relative flex items-center justify-center gap-2 px-4 sm:px-5 py-2.5 text-xs sm:text-[13px] font-bold transition-colors whitespace-nowrap cursor-pointer select-none shrink-0',
                  isActive
                    ? 'text-[var(--color-ink)] bg-[var(--color-canvas)] rounded-t-[20px] z-10'
                    : 'text-[var(--color-ink-muted)] hover:text-[var(--color-ink)] hover:bg-[var(--color-surface)]/55 rounded-t-[16px] mb-1'
                )}
              >
                {isActive && <ActiveTabNotchFillets />}

                {isActive && (
                  <motion.span
                    layoutId="clinic-notch-indicator"
                    transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                    className="absolute top-1.5 inset-x-5 h-[3px] rounded-full bg-[var(--color-primary)]"
                  />
                )}

                <span className={clsx('mt-0.5', isActive ? 'text-[var(--color-primary)]' : 'text-[var(--color-ink-muted)]')}>
                  {tab.icon}
                </span>
                <span className="mt-0.5">{tab.label}</span>
              </button>
            );
          })}
        </nav>

        {/* 3. END: Subscription Icon Section + Switches */}
        <div className="flex items-center gap-2 pb-2 shrink-0">
          {/* Subscription Icon Button & Plan Popover */}
          <div className="relative" ref={subRef}>
            <button
              type="button"
              onClick={() => setIsSubOpen((prev) => !prev)}
              aria-label={dict.platform.subscriptionPlan}
              title={dict.platform.subscriptionPlan}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[var(--radius-pill)] bg-[var(--color-primary-soft)] border border-[var(--color-primary-border)] text-[var(--color-primary)] text-xs font-bold hover:bg-[var(--color-accent)] transition-colors cursor-pointer"
            >
              <Crown className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden 2xl:inline">{dict.platform.subscriptionPlan}</span>
            </button>

            <AnchoredPopover
              open={isSubOpen}
              onClose={() => setIsSubOpen(false)}
              anchorRef={subRef}
              align="end"
              offset={8}
              ariaLabel={dict.platform.subscriptionPlan}
              className="w-60 rounded-xl bg-[var(--color-white)] border border-[var(--color-border-hairline)] shadow-[var(--shadow-overlay)] p-3 text-xs space-y-2"
            >
              <div className="flex items-center justify-between">
                <span className="font-bold text-[var(--color-ink)] inline-flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-[var(--color-primary)]" />
                  {dict.platform.subscriptionPlan}
                </span>
                <span className="px-2 py-0.5 rounded-full bg-[var(--color-status-success-soft)] text-[var(--color-status-success-ink)] text-[10px] font-bold">
                  {dict.platform.subscriptionActive}
                </span>
              </div>
              <p className="text-[11px] text-[var(--color-ink-muted)]">
                {dict.platform.subscriptionRooms}
              </p>
            </AnchoredPopover>
          </div>

          {/* Compact Sync Status Switch */}
          <SyncStatusBadge showText={false} />

          {/* Language Switch (AR / EN) */}
          <button
            type="button"
            onClick={onToggleLocale}
            aria-label={dict.doctorMenu.language}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[var(--radius-pill)] bg-[var(--color-surface-raised)] border border-[var(--color-border-hairline)] text-xs font-bold text-[var(--color-ink)] hover:bg-[var(--color-white)] transition-colors cursor-pointer"
          >
            <Languages className="w-3.5 h-3.5 text-[var(--color-primary)]" />
            <span>{locale === 'ar' ? 'EN' : 'AR'}</span>
          </button>

          {/* Quick Add Patient Action */}
          <button
            type="button"
            onClick={onAddPatient}
            aria-label={dict.common.addPatient}
            title={dict.common.addPatient}
            className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-[var(--color-primary)] text-[var(--color-on-primary)] hover:bg-[var(--color-primary-hover)] transition-colors cursor-pointer shadow-[var(--shadow-control)]"
          >
            <Plus className="w-4 h-4 stroke-[2.5]" />
          </button>
        </div>
      </div>
    </header>
  );
}
